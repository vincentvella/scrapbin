// All storage goes through this module so the desktop (Basalt) build can swap expo-sqlite out later.
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Idea } from './ideas';
import { hardwareType, partKey, type Category, type DetectedPart } from './parts';

export type Part = {
  id: number;
  name: string;
  category: Category;
  value: string | null;
  package: string | null;
  quantity: number;
  notes: string | null;
  /** What soldermate draws for it, as JSON; see `PartLike` in drawing.ts. */
  drawing: string | null;
  created_at: string;
  updated_at: string;
};

export type ScanStatus = 'pending' | 'analyzed' | 'failed' | 'saved';
export type Scan = {
  id: number;
  photo_path: string;
  status: ScanStatus;
  model: string;
  raw_json: string | null;
  error: string | null;
  created_at: string;
};

export type ReviewItem = Pick<DetectedPart, 'name' | 'category' | 'value' | 'package' | 'quantity'> &
  Partial<Pick<DetectedPart, 'confidence' | 'quantityIsEstimate' | 'notes' | 'drawing'>> & {
    /** Save into this existing part instead of matching by key: add to its count, or replace it (a recount). */
    target?: { partId: number; mode: 'add' | 'set' };
  };

const MIGRATIONS: ((db: SQLiteDatabase) => Promise<void>)[] = [
  (db) =>
    db.execAsync(`
      CREATE TABLE parts (
        id INTEGER PRIMARY KEY,
        key TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        value TEXT,
        package TEXT,
        quantity INTEGER NOT NULL DEFAULT 0,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE scans (
        id INTEGER PRIMARY KEY,
        photo_path TEXT NOT NULL,
        status TEXT NOT NULL,
        model TEXT NOT NULL,
        raw_json TEXT,
        error TEXT,
        created_at TEXT NOT NULL
      );
      CREATE TABLE scan_items (
        id INTEGER PRIMARY KEY,
        scan_id INTEGER NOT NULL REFERENCES scans(id) ON DELETE CASCADE,
        part_id INTEGER NOT NULL REFERENCES parts(id) ON DELETE CASCADE,
        quantity INTEGER NOT NULL,
        confidence TEXT,
        quantity_is_estimate INTEGER NOT NULL DEFAULT 0
      );
      CREATE INDEX scan_items_part ON scan_items(part_id);
    `),
  // 2: screws, nuts etc. used to land in "other": move them to "hardware", which matches on type + size.
  async (db) => {
    const other = await db.getAllAsync<Part>(`SELECT * FROM parts WHERE category = 'other'`);
    for (const p of other) {
      if (hardwareType(p.name)) await db.runAsync(`UPDATE parts SET category = 'hardware' WHERE id = ?`, p.id);
    }
    await rekeyMerging(db, 'hardware');
  },
  // 3: saved project ideas
  (db) =>
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS ideas (
        id INTEGER PRIMARY KEY,
        request TEXT,
        idea_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      );
    `),
  // 4: brainstorms produce drafts you pick from; ideas saved before this stay saved
  async (db) => {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(ideas)`);
    if (!cols.some((c) => c.name === 'saved')) await db.execAsync(`ALTER TABLE ideas ADD COLUMN saved INTEGER NOT NULL DEFAULT 1`); // re-runnable, like 3
  },
  // 5: what you like and don't, fed to every brainstorm
  (db) =>
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS taste (
        id INTEGER PRIMARY KEY,
        liked INTEGER,
        idea TEXT,
        note TEXT,
        created_at TEXT NOT NULL
      );
    `),
  // 6: a step-by-step build guide per idea
  async (db) => {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(ideas)`);
    if (!cols.some((c) => c.name === 'guide_json')) await db.execAsync(`ALTER TABLE ideas ADD COLUMN guide_json TEXT`);
  },
  // 7: the drawing a scan chose for each part
  async (db) => {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(parts)`);
    if (!cols.some((c) => c.name === 'drawing')) await db.execAsync(`ALTER TABLE parts ADD COLUMN drawing TEXT`);
  },
  // 8: live sync's notes: each part as it last was in both places, what's still to send, and whose account it is
  (db) =>
    db.execAsync(`
      CREATE TABLE IF NOT EXISTS part_sync (
        sync_id TEXT PRIMARY KEY,
        part_id INTEGER NOT NULL UNIQUE,
        key TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        value TEXT,
        package TEXT,
        quantity INTEGER NOT NULL,
        notes TEXT,
        drawing TEXT
      );
      CREATE TABLE IF NOT EXISTS sync_outbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, change TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sync_user (id INTEGER PRIMARY KEY CHECK (id = 1), user TEXT NOT NULL);
    `),
  // 9: live sync for saved ideas and their guides
  async (db) => {
    const cols = await db.getAllAsync<{ name: string }>(`PRAGMA table_info(ideas)`);
    if (!cols.some((c) => c.name === 'sync_id')) await db.execAsync(`ALTER TABLE ideas ADD COLUMN sync_id TEXT`);
    await db.execAsync(`
      CREATE UNIQUE INDEX IF NOT EXISTS ideas_sync_id ON ideas(sync_id);
      CREATE TABLE IF NOT EXISTS idea_sync (sync_id TEXT PRIMARY KEY, version TEXT NOT NULL, idea_json TEXT NOT NULL, guide_json TEXT);
    `);
  },
];

/** Recompute keys for one category; parts that now share a key merge (quantities add, scan history moves). */
async function rekeyMerging(db: SQLiteDatabase, category: Category) {
  const rows = await db.getAllAsync<Part>(`SELECT * FROM parts WHERE category = ? ORDER BY id`, category);
  await db.runAsync(`UPDATE parts SET key = 'rekey:' || id WHERE category = ?`, category); // free the old keys
  const keepers = new Map<string, number>();
  for (const p of rows) {
    const key = partKey(p);
    const keep = keepers.get(key);
    if (keep === undefined) {
      keepers.set(key, p.id);
      await db.runAsync(`UPDATE parts SET key = ? WHERE id = ?`, key, p.id);
      continue;
    }
    await db.runAsync(`UPDATE parts SET quantity = quantity + ?, notes = IFNULL(notes, ?) WHERE id = ?`, p.quantity, p.notes, keep);
    await db.runAsync(`UPDATE scan_items SET part_id = ? WHERE part_id = ?`, keep, p.id);
    await db.runAsync(`DELETE FROM parts WHERE id = ?`, p.id);
  }
}

export async function migrate(db: SQLiteDatabase) {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  for (let v = row?.user_version ?? 0; v < MIGRATIONS.length; v++) {
    // One transaction per migration: a failure leaves the data as it was, never half-converted.
    await db.withTransactionAsync(async () => {
      await MIGRATIONS[v](db);
      await db.execAsync(`PRAGMA user_version = ${v + 1}`);
    });
  }
}

const now = () => new Date().toISOString();

const queues = new WeakMap<SQLiteDatabase, Promise<unknown>>();
/** One at a time: both apps share a connection, so anything else would land in a transaction that's already open. */
export function exclusive<T>(db: SQLiteDatabase, work: () => Promise<T>): Promise<T> {
  const mine = (queues.get(db) ?? Promise.resolve()).then(work);
  queues.set(db, mine.catch(() => {}));
  return mine;
}
const transaction = (db: SQLiteDatabase, work: () => Promise<void>) => exclusive(db, () => db.withTransactionAsync(work));

const watchers = new Set<() => void>();
/** Hears about every change to the parts and saved ideas, made here or synced from another device. */
export function watchData(watcher: () => void) {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
}
export const dataChanged = () => watchers.forEach((w) => w());

// Parts

export function listParts(db: SQLiteDatabase, search: string) {
  const q = `%${search.trim()}%`;
  return db.getAllAsync<Part>(
    `SELECT * FROM parts
     WHERE name LIKE ?1 OR IFNULL(value,'') LIKE ?1 OR IFNULL(package,'') LIKE ?1 OR category LIKE ?1
     ORDER BY category, name, value`,
    q,
  );
}

export const getPart = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<Part>('SELECT * FROM parts WHERE id = ?', id);

type Edit = Omit<Part, 'created_at' | 'updated_at'>;
/**
 * Changes only what the person changed since `was`, the part they started from: another device may have changed the rest meanwhile.
 * Throws if the edit would make it a duplicate of another part.
 */
export async function updatePart(db: SQLiteDatabase, edit: Edit, was: Edit) {
  await exclusive(db, async () => {
    const current = await getPart(db, edit.id);
    if (!current) throw new Error('This part was deleted.');
    const mine = <K extends keyof Edit>(k: K): Edit[K] => (edit[k] === was[k] ? current[k] : edit[k]);
    const p = { name: mine('name'), category: mine('category'), value: mine('value'), package: mine('package') };
    const quantity = Math.max(0, current.quantity + edit.quantity - was.quantity);
    try {
      await db.runAsync(
        `UPDATE parts SET key=?, name=?, category=?, value=?, package=?, quantity=?, notes=?, drawing=?, updated_at=? WHERE id=?`,
        partKey(p), p.name, p.category, p.value, p.package, quantity, mine('notes'), mine('drawing'), now(), edit.id,
      );
    } catch (e) {
      if (String(e).includes('UNIQUE')) throw new Error('Another part already has this name, value and package.');
      throw e;
    }
  });
  dataChanged();
}

/** Makes ideas that use one part use another, or none (0). Call it inside a transaction. */
export async function repointIdeas(db: SQLiteDatabase, from: number, into: number) {
  for (const row of await db.getAllAsync<{ id: number; sync_id: string | null; idea_json: string }>('SELECT id, sync_id, idea_json FROM ideas')) {
    const idea = JSON.parse(row.idea_json) as Idea;
    if (!idea.uses.some((u) => u.partId === from)) continue;
    const json = JSON.stringify({ ...idea, uses: idea.uses.map((u) => (u.partId === from ? { ...u, partId: into } : u)) });
    await db.runAsync('UPDATE ideas SET idea_json = ? WHERE id = ?', json, row.id);
    await db.runAsync('UPDATE idea_sync SET idea_json = ? WHERE sync_id = ?', json, row.sync_id); // the same idea still, so nothing to send
  }
}

/** SQLite gives a deleted part's number to the next new one, so ideas have to let go of it. Call it inside a transaction. */
export async function dropPart(db: SQLiteDatabase, id: number) {
  await repointIdeas(db, id, 0);
  await db.runAsync('DELETE FROM parts WHERE id = ?', id);
}

export async function deletePart(db: SQLiteDatabase, id: number) {
  await transaction(db, () => dropPart(db, id));
  dataChanged();
}

export const partScans = (db: SQLiteDatabase, partId: number) =>
  db.getAllAsync<{ scan_id: number; quantity: number; created_at: string; photo_path: string }>(
    `SELECT si.scan_id, si.quantity, s.created_at, s.photo_path
     FROM scan_items si JOIN scans s ON s.id = si.scan_id
     WHERE si.part_id = ? ORDER BY s.created_at DESC`,
    partId,
  );

// Scans

export async function createScan(db: SQLiteDatabase, photoPath: string, model: string) {
  const r = await db.runAsync(
    `INSERT INTO scans (photo_path, status, model, created_at) VALUES (?, 'pending', ?, ?)`,
    photoPath, model, now(),
  );
  return r.lastInsertRowId;
}

export const getScan = (db: SQLiteDatabase, id: number) =>
  db.getFirstAsync<Scan>('SELECT * FROM scans WHERE id = ?', id);

export const setScanAnalyzed = (db: SQLiteDatabase, id: number, model: string, rawJson: string) =>
  db.runAsync(`UPDATE scans SET status='analyzed', model=?, raw_json=?, error=NULL WHERE id=? AND status != 'saved'`, model, rawJson, id);

export const setScanFailed = (db: SQLiteDatabase, id: number, error: string) =>
  db.runAsync(`UPDATE scans SET status='failed', error=? WHERE id=? AND status != 'saved'`, error, id);

export const deleteScan = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM scans WHERE id = ?', id);

export const unsavedScans = (db: SQLiteDatabase) =>
  db.getAllAsync<Scan>(`SELECT * FROM scans WHERE status != 'saved' ORDER BY created_at DESC`);

type NewPart = Pick<ReviewItem, 'name' | 'category' | 'value' | 'package' | 'quantity' | 'notes' | 'drawing'>;

/** Adds a part, or adds to the count of the one that is the same. Returns its id. Call it inside a transaction. */
async function putPart(db: SQLiteDatabase, p: NewPart) {
  const ts = now();
  const row = await db.getFirstAsync<{ id: number }>(
    `INSERT INTO parts (key, name, category, value, package, quantity, notes, drawing, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET quantity = quantity + excluded.quantity, notes = IFNULL(parts.notes, excluded.notes),
       drawing = IFNULL(parts.drawing, NULLIF(excluded.drawing, 'null')),
       updated_at = excluded.updated_at
     RETURNING id`,
    partKey(p), p.name.trim(), p.category, p.value, p.package, p.quantity, p.notes?.trim() || null, p.drawing ?? null, ts, ts,
  );
  return row!.id;
}

/** A part typed in by hand. */
export async function addPart(db: SQLiteDatabase, part: NewPart) {
  if (!part.name.trim()) throw new Error('A part needs a name.');
  if (part.quantity < 1) throw new Error('Add at least one.');
  await transaction(db, async () => void (await putPart(db, part)));
  dataChanged();
}

/** Add reviewed items to the inventory in one transaction: matching parts gain quantity, new ones are created. */
export async function saveScan(db: SQLiteDatabase, scanId: number, items: ReviewItem[]) {
  await transaction(db, async () => {
    // Saving twice (double click, a stale window) would add every count again.
    const scan = await db.getFirstAsync<{ status: ScanStatus }>('SELECT status FROM scans WHERE id = ?', scanId);
    if (scan?.status !== 'analyzed') throw new Error(scan ? 'This scan is already in your inventory.' : 'Scan not found.');
    const ts = now();
    for (const it of items) {
      if (!it.name.trim() || it.quantity < 1) continue;
      if (it.target) {
        const sqlQty = it.target.mode === 'set' ? '?' : 'quantity + ?';
        const r = await db.runAsync(`UPDATE parts SET quantity = ${sqlQty}, updated_at = ? WHERE id = ?`, it.quantity, ts, it.target.partId);
        if (!r.changes) throw new Error(`A part you matched “${it.name}” to was deleted. Review the scan again.`);
        await db.runAsync(
          `INSERT INTO scan_items (scan_id, part_id, quantity, confidence, quantity_is_estimate) VALUES (?, ?, ?, ?, ?)`,
          scanId, it.target.partId, it.quantity, it.confidence ?? null, it.quantityIsEstimate ? 1 : 0,
        );
        continue;
      }
      const partId = await putPart(db, it);
      await db.runAsync(
        `INSERT INTO scan_items (scan_id, part_id, quantity, confidence, quantity_is_estimate) VALUES (?, ?, ?, ?, ?)`,
        scanId, partId, it.quantity, it.confidence ?? null, it.quantityIsEstimate ? 1 : 0,
      );
    }
    await db.runAsync(`UPDATE scans SET status='saved' WHERE id=?`, scanId);
  });
  dataChanged();
}

// Ideas

/** An idea from a brainstorm: a draft until `saved`. */
export type SavedIdea = Idea & { id: number; request: string | null; created_at: string; saved: boolean; hasGuide: boolean };

export async function saveIdeas(db: SQLiteDatabase, request: string, ideas: Idea[]) {
  const ts = now();
  await transaction(db, async () => {
    for (const idea of ideas) {
      await db.runAsync(`INSERT INTO ideas (request, idea_json, created_at, saved) VALUES (?, ?, ?, 0)`, request.trim() || null, JSON.stringify(idea), ts);
    }
  });
}

export async function listIdeas(db: SQLiteDatabase): Promise<SavedIdea[]> {
  const rows = await db.getAllAsync<{ id: number; request: string | null; idea_json: string; created_at: string; saved: number; has_guide: number }>(
    `SELECT id, request, idea_json, created_at, saved, guide_json IS NOT NULL AS has_guide FROM ideas ORDER BY created_at DESC, id`,
  );
  return rows.map((r) => ({ ...(JSON.parse(r.idea_json) as Idea), id: r.id, request: r.request, created_at: r.created_at, saved: !!r.saved, hasGuide: !!r.has_guide }));
}

// Taste: a rating of an idea (liked 1/0, with the idea's title and summary) or a plain note (liked null).

export type Taste = { id: number; liked: boolean | null; idea: string | null; note: string | null; created_at: string };

export async function listTaste(db: SQLiteDatabase): Promise<Taste[]> {
  const rows = await db.getAllAsync<Omit<Taste, 'liked'> & { liked: number | null }>(`SELECT * FROM taste ORDER BY created_at DESC, id DESC`);
  return rows.map((r) => ({ ...r, liked: r.liked === null ? null : !!r.liked }));
}

export const addTasteNote = (db: SQLiteDatabase, note: string) =>
  db.runAsync(`INSERT INTO taste (liked, idea, note, created_at) VALUES (NULL, NULL, ?, ?)`, note, now());

export const deleteTaste = (db: SQLiteDatabase, id: number) => db.runAsync('DELETE FROM taste WHERE id = ?', id);

/** Thumbs up saves the idea, thumbs down drops it; either way the verdict (and why) is remembered. */
export async function rateIdea(db: SQLiteDatabase, id: number, liked: boolean, note: string | null) {
  const row = await db.getFirstAsync<{ idea_json: string }>('SELECT idea_json FROM ideas WHERE id = ?', id);
  if (!row) throw new Error('That idea is gone.');
  const idea = JSON.parse(row.idea_json) as Idea;
  await transaction(db, async () => {
    await db.runAsync(`INSERT INTO taste (liked, idea, note, created_at) VALUES (?, ?, ?, ?)`, liked ? 1 : 0, `${idea.title}: ${idea.summary}`, note, now());
    if (liked) await db.runAsync('UPDATE ideas SET saved = 1 WHERE id = ?', id);
    else await db.runAsync('DELETE FROM ideas WHERE id = ?', id);
  });
  dataChanged();
}

/** Replace an idea's content (after refining it), keeping its id and whether it's saved. Its guide was for the old version, so it goes. */
export async function updateIdea(db: SQLiteDatabase, id: number, idea: Idea) {
  await exclusive(db, () => db.runAsync('UPDATE ideas SET idea_json = ?, guide_json = NULL WHERE id = ?', JSON.stringify(idea), id));
  dataChanged();
}

export const getGuide = async (db: SQLiteDatabase, id: number) =>
  (await db.getFirstAsync<{ guide_json: string | null }>('SELECT guide_json FROM ideas WHERE id = ?', id))?.guide_json ?? null;

/** `madeFrom` is the idea the guide was made for: another device may have reworked it meanwhile, and then the guide doesn't fit. */
export async function saveGuide(db: SQLiteDatabase, madeFrom: SavedIdea, guide: object) {
  const plan = (i: Idea) => JSON.stringify([i.title, i.summary, i.steps]);
  await exclusive(db, async () => {
    const now = (await listIdeas(db)).find((i) => i.id === madeFrom.id);
    if (!now) throw new Error('That idea was deleted.');
    if (plan(now) !== plan(madeFrom)) throw new Error('The idea changed on another device while Claude worked. Make the guide again.');
    await db.runAsync('UPDATE ideas SET guide_json = ? WHERE id = ?', JSON.stringify(guide), madeFrom.id);
  });
  dataChanged();
}

export async function deleteIdea(db: SQLiteDatabase, id: number) {
  await exclusive(db, () => db.runAsync('DELETE FROM ideas WHERE id = ?', id));
  dataChanged();
}

