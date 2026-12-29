// Keeps the inventory (src/lib/db.ts) and the synced copy (definition.ts) the same, on either app.
// The inventory stays the one the app reads and writes. `part_sync` holds each part as it last was in both, so what differs
// from it was changed here, and is sent as a change.
import type { SQLiteDatabase } from 'expo-sqlite';
import type { SyncAccount } from 'tidesync';

import { exclusive, partsChanged, watchParts, type Part } from '../lib/db';
import type { Idea } from '../lib/ideas';
import { everything, MAX, type Change, type SyncedPart } from './definition';

type Local = Omit<Part, 'created_at' | 'updated_at'> & { key: string };
type Shadow = Omit<SyncedPart, 'id'> & { sync_id: string; part_id: number };
/** What to do about parts that are both here and in the account when they first meet. */
export type Join = 'same' | 'add';
type Account = Pick<SyncAccount<Change>, 'state' | 'read' | 'change' | 'subscribe'>;

const clip = (s: string | null, max: number) => s && s.slice(0, max);
/** A part as it may be sent; anything longer than the limits would be refused. */
const clean = (p: Omit<SyncedPart, 'id'>): Omit<SyncedPart, 'id'> => ({
  key: p.key.slice(0, MAX.key),
  name: p.name.slice(0, MAX.name),
  category: p.category,
  value: clip(p.value, MAX.name),
  package: clip(p.package, MAX.name),
  quantity: Math.min(MAX.quantity, Math.max(0, p.quantity)),
  notes: clip(p.notes, MAX.notes),
  drawing: clip(p.drawing, MAX.drawing),
});
const IDENTITY = ['key', 'name', 'category', 'value', 'package'] as const;
const FIELDS = [...IDENTITY, 'quantity', 'notes', 'drawing'] as const;
const differs = (a: Omit<SyncedPart, 'id'>, b: Omit<SyncedPart, 'id'>, fields: readonly (typeof FIELDS)[number][] = FIELDS) => fields.some((f) => a[f] !== b[f]);

const LIST = FIELDS.join(', ');
const values = (p: Omit<SyncedPart, 'id'>) => FIELDS.map((f) => p[f]);
const setShadow = (db: SQLiteDatabase, syncId: string, partId: number, p: Omit<SyncedPart, 'id'>) =>
  db.runAsync(`INSERT OR REPLACE INTO part_sync (sync_id, part_id, ${LIST}) VALUES (?, ?, ${FIELDS.map(() => '?').join(', ')})`, syncId, partId, ...values(p));
const setPart = (db: SQLiteDatabase, id: number, p: Omit<SyncedPart, 'id'>) =>
  db.runAsync(`UPDATE parts SET ${FIELDS.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...values(p), new Date().toISOString(), id);
const localParts = (db: SQLiteDatabase) => db.getAllAsync<Local>('SELECT * FROM parts ORDER BY id');
const shadows = (db: SQLiteDatabase) => db.getAllAsync<Shadow>('SELECT * FROM part_sync');

/** Writes down what changed here since the last time, in one step with remembering that it did. */
async function collect(db: SQLiteDatabase, uuid: () => string) {
  const local = new Map((await localParts(db)).map((p) => [p.id, clean(p)]));
  const changes: Change[] = [];
  const added: { id: string; partId: number; part: Omit<SyncedPart, 'id'> }[] = [];
  const updates: (() => Promise<unknown>)[] = [];
  const known = new Set<number>();
  for (const was of await shadows(db)) {
    known.add(was.part_id);
    const part = local.get(was.part_id);
    if (!part) {
      changes.push({ id: uuid(), type: 'remove', partId: was.sync_id });
      updates.push(() => db.runAsync('DELETE FROM part_sync WHERE sync_id = ?', was.sync_id));
      continue;
    }
    if (!differs(part, was)) continue;
    const { key, name, category, value, package: pack, notes, drawing } = part;
    if (differs(part, was, [...IDENTITY, 'notes', 'drawing'])) {
      changes.push({
        id: uuid(),
        type: 'edit',
        partId: was.sync_id,
        ...(differs(part, was, IDENTITY) && { identity: { key, name, category, value, package: pack } }),
        ...(notes !== was.notes && { notes }),
        ...(drawing !== was.drawing && { drawing }),
      });
    }
    if (part.quantity !== was.quantity) changes.push({ id: uuid(), type: 'adjust', partId: was.sync_id, by: part.quantity - was.quantity });
    updates.push(() => setShadow(db, was.sync_id, was.part_id, part));
  }
  for (const [partId, part] of local) if (!known.has(partId)) added.push({ id: uuid(), partId, part });
  for (let i = 0; i < added.length; i += MAX.batch) {
    changes.push({ id: uuid(), type: 'add', parts: added.slice(i, i + MAX.batch).map(({ id, part }) => ({ id, ...part })) });
  }
  if (!changes.length) return;
  await db.withTransactionAsync(async () => {
    for (const change of changes) await db.runAsync('INSERT INTO sync_outbox (change) VALUES (?)', JSON.stringify(change));
    for (const update of updates) await update();
    for (const { id, partId, part } of added) await setShadow(db, id, partId, part);
  });
}

/** Hands over what was written down. A crash in between hands it over again, which is harmless. */
async function deliver(db: SQLiteDatabase, account: Account) {
  for (const { seq, change } of await db.getAllAsync<{ seq: number; change: string }>('SELECT * FROM sync_outbox ORDER BY seq')) {
    account.change(JSON.parse(change) as Change);
    await db.runAsync('DELETE FROM sync_outbox WHERE seq = ?', seq);
  }
}

/** Two parts here turned out to be one: history and ideas follow it. */
async function fold(db: SQLiteDatabase, from: number, into: number) {
  await db.runAsync('UPDATE scan_items SET part_id = ? WHERE part_id = ?', into, from);
  for (const row of await db.getAllAsync<{ id: number; idea_json: string }>('SELECT id, idea_json FROM ideas')) {
    const idea = JSON.parse(row.idea_json) as Idea;
    const moved = idea.uses.find((u) => u.partId === from);
    if (!moved) continue;
    const other = idea.uses.find((u) => u.partId === into);
    const uses = other
      ? idea.uses.filter((u) => u !== moved).map((u) => (u === other ? { ...u, quantity: u.quantity + moved.quantity, role: `${u.role}, ${moved.role}` } : u))
      : idea.uses.map((u) => (u === moved ? { ...u, partId: into } : u));
    await db.runAsync('UPDATE ideas SET idea_json = ? WHERE id = ?', JSON.stringify({ ...idea, uses }), row.id);
  }
  await db.runAsync('DELETE FROM parts WHERE id = ?', from);
}

/** Makes the inventory match the synced copy. True when that changed anything. */
async function pull(db: SQLiteDatabase, account: Account) {
  const remote = account.read(everything);
  const byId = new Map(remote.parts.map((p) => [p.id, p]));
  let here = await shadows(db);
  const same = new Map(here.map((s) => [s.sync_id, s]));
  const stale = here.filter((s) => !byId.has(s.sync_id));
  const changed = remote.parts.filter((p) => !same.has(p.id) || differs(p, same.get(p.id)!));
  if (!stale.length && !changed.length) return false;
  await db.withTransactionAsync(async () => {
    for (const s of stale) {
      const into = remote.merged.get(s.sync_id);
      const target = into && here.find((h) => h.sync_id === into);
      await db.runAsync('DELETE FROM part_sync WHERE sync_id = ?', s.sync_id);
      here = here.filter((h) => h !== s);
      if (target) await fold(db, s.part_id, target.part_id);
      else if (into && byId.has(into)) {
        await setShadow(db, into, s.part_id, s);
        here.push({ ...s, sync_id: into });
      } else await db.runAsync('DELETE FROM parts WHERE id = ?', s.part_id);
    }
    const partOf = new Map(here.map((s) => [s.sync_id, s.part_id]));
    // Two parts may have swapped names, so every old key goes before any new one arrives.
    for (const p of changed) if (partOf.has(p.id)) await db.runAsync(`UPDATE parts SET key = 'syncing:' || id WHERE id = ?`, partOf.get(p.id)!);
    for (const p of changed) {
      let partId = partOf.get(p.id);
      if (partId === undefined) {
        const ts = new Date().toISOString();
        partId = (await db.runAsync(`INSERT INTO parts (${LIST}, created_at, updated_at) VALUES (${FIELDS.map(() => '?').join(', ')}, ?, ?)`, ...values(p), ts, ts)).lastInsertRowId;
      } else await setPart(db, partId, p);
      await setShadow(db, p.id, partId, p);
    }
  });
  return true;
}

/** First meeting of this inventory and this account. */
async function meet(db: SQLiteDatabase, account: Account, user: string, how: Join | null) {
  const remote = new Map(account.read(everything).parts.map((p) => [p.key, p]));
  const both = (await localParts(db)).filter((p) => remote.has(clean(p).key));
  if (both.length && !how) return both.length;
  await db.withTransactionAsync(async () => {
    await db.execAsync('DELETE FROM part_sync; DELETE FROM sync_outbox; DELETE FROM sync_user;');
    await db.runAsync('INSERT INTO sync_user (id, user) VALUES (1, ?)', user);
    if (how !== 'same') return; // sent as new parts, and the cloud adds them up
    for (const p of both) {
      const known = remote.get(clean(p).key)!;
      // The larger count wins: the smaller is likelier to have missed some.
      await setPart(db, p.id, { ...known, quantity: Math.max(p.quantity, known.quantity), notes: known.notes ?? p.notes, drawing: known.drawing ?? p.drawing });
      await setShadow(db, known.id, p.id, known);
    }
  });
  return 0;
}

export type InventorySync = {
  /** How many parts are both here and in the account, while that needs an answer. */
  inBoth: number;
  error: string | null;
};

export function syncInventory(db: SQLiteDatabase, account: Account, uuid: () => string, onUpdate = () => {}) {
  let state: InventorySync = { inBoth: 0, error: null };
  let answer: Join | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  const user = async () => (await db.getFirstAsync<{ user: string }>('SELECT user FROM sync_user'))?.user ?? null;

  async function once() {
    const now = account.state();
    if (!now.user) {
      if (await user()) await db.execAsync('DELETE FROM part_sync; DELETE FROM sync_outbox; DELETE FROM sync_user;'); // signed out: the parts stay
      return { inBoth: 0, error: null };
    }
    if ((await user()) !== now.user) {
      if (now.status !== 'live') return state; // the account isn't all here yet
      const inBoth = await meet(db, account, now.user, answer);
      if (inBoth) return { inBoth, error: null };
    }
    answer = null;
    await collect(db, uuid);
    if (account.state().user !== now.user) return state;
    await deliver(db, account);
    // Only a caught-up copy can be trusted about what's gone.
    const { status, user: still } = account.state();
    if (status === 'live' && still === now.user && (await pull(db, account))) partsChanged();
    return { inBoth: 0, error: null };
  }

  function run(): Promise<void> {
    again = true;
    return (running ??= (async () => {
      while (again) {
        again = false;
        const next = await exclusive(db, once).catch((e) => {
          again = false; // tried again at the next change or connection, not in a loop
          return { ...state, error: e instanceof Error ? e.message : String(e) };
        });
        if (next.inBoth !== state.inBoth || next.error !== state.error) {
          state = next;
          onUpdate();
        }
      }
    })().finally(() => (running = null)));
  }

  const stops = [account.subscribe(() => void run()), watchParts(() => void run())];
  void run();
  return {
    state: () => state,
    /** Answers `inBoth`. */
    join(how: Join) {
      answer = how;
      return run();
    },
    settled: run,
    stop: () => stops.forEach((s) => s()),
  };
}
