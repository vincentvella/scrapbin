// Saved ideas and their build guides, for inventory.ts. Drafts stay on the device until they're kept.
// `ideas.sync_id` is an idea's id everywhere, for good. `idea_sync` holds each one as it last was in both places.
import type { SQLiteDatabase } from 'expo-sqlite';

import type { Idea } from '../lib/ideas';
import { MAX, type Change, type SyncedIdea } from './definition';

type Row = { id: number; sync_id: string | null; request: string | null; created_at: string; idea_json: string; guide_json: string | null };
type Shadow = { sync_id: string; version: string; idea_json: string; guide_json: string | null };
type Links = { part_id: number; sync_id: string }[];

const savedIdeas = (db: SQLiteDatabase) => db.getAllAsync<Row>('SELECT * FROM ideas WHERE saved = 1 ORDER BY id');
const shadows = (db: SQLiteDatabase) => db.getAllAsync<Shadow>('SELECT * FROM idea_sync');
const links = (db: SQLiteDatabase): Promise<Links> => db.getAllAsync('SELECT part_id, sync_id FROM part_sync');
const setShadow = (db: SQLiteDatabase, s: Shadow) =>
  db.runAsync('INSERT OR REPLACE INTO idea_sync (sync_id, version, idea_json, guide_json) VALUES (?, ?, ?, ?)', s.sync_id, s.version, s.idea_json, s.guide_json);

const amount = (n: number) => Math.min(MAX.quantity, Math.max(1, Math.round(n) || 1));
/** An idea as it may be sent: parts by the id every device knows, and nothing over the limits, which would be refused. */
function outgoing(json: string, syncId: Map<number, string>): SyncedIdea {
  const idea = JSON.parse(json) as Idea;
  return {
    title: idea.title.slice(0, MAX.name),
    summary: idea.summary.slice(0, MAX.notes),
    difficulty: idea.difficulty,
    hours: Math.min(10_000, Math.max(0.5, idea.hours)),
    uses: idea.uses.slice(0, MAX.list).map((u) => ({ partId: syncId.get(u.partId) ?? null, quantity: amount(u.quantity), role: u.role.slice(0, MAX.name) })),
    missing: idea.missing.slice(0, MAX.list).map((m) => ({ name: m.name.slice(0, MAX.name), quantity: amount(m.quantity), why: m.why.slice(0, MAX.notes) })),
    steps: idea.steps.slice(0, MAX.list).map((s) => s.slice(0, MAX.notes)),
  };
}

/** What changed here since the last time, and how to remember that it was sent. */
export async function collectIdeas(db: SQLiteDatabase, uuid: () => string) {
  const syncId = new Map((await links(db)).map((l) => [l.part_id, l.sync_id]));
  const changes: Change[] = [];
  const updates: (() => Promise<unknown>)[] = [];
  const was = new Map((await shadows(db)).map((s) => [s.sync_id, s]));
  for (const row of await savedIdeas(db)) {
    const ideaId = row.sync_id ?? uuid();
    const before = was.get(ideaId);
    was.delete(ideaId);
    let version = before?.version ?? '';
    let guide = before?.guide_json ?? null;
    if (!before) {
      version = uuid();
      const request = row.request && row.request.slice(0, MAX.notes);
      changes.push({ id: version, type: 'add-idea', ideaId, request, createdAt: row.created_at, idea: outgoing(row.idea_json, syncId) });
      updates.push(() => db.runAsync('UPDATE ideas SET sync_id = ? WHERE id = ?', ideaId, row.id));
    } else if (row.idea_json !== before.idea_json || (guide && !row.guide_json)) {
      version = uuid();
      guide = null; // it was for the old version
      changes.push({ id: version, type: 'edit-idea', ideaId, idea: outgoing(row.idea_json, syncId) });
    }
    if (row.guide_json && row.guide_json !== guide && row.guide_json.length <= MAX.guide) {
      guide = row.guide_json;
      changes.push({ id: uuid(), type: 'guide', ideaId, version, guide });
    }
    if (version !== before?.version || guide !== before.guide_json) updates.push(() => setShadow(db, { sync_id: ideaId, version, idea_json: row.idea_json, guide_json: guide }));
  }
  for (const ideaId of was.keys()) {
    changes.push({ id: uuid(), type: 'remove-idea', ideaId });
    updates.push(() => db.runAsync('DELETE FROM idea_sync WHERE sync_id = ?', ideaId));
  }
  return { changes, updates };
}

type Remote = { ideas: { id: string; version: string; request: string | null; createdAt: string; idea: SyncedIdea; guide: string | null }[]; merged: Map<string, string> };

/** Makes the saved ideas match the synced ones, after the parts do. True when that changed anything. */
export async function pullIdeas(db: SQLiteDatabase, { ideas, merged }: Remote) {
  const was = new Map((await shadows(db)).map((s) => [s.sync_id, s]));
  const partId = new Map((await links(db)).map((l) => [l.sync_id, l.part_id]));
  const changed = ideas.flatMap(({ id, version, request, createdAt, idea, guide }) => {
    // Worked out again every time, because a part may have been merged, deleted or come back since.
    const uses: Idea['uses'] = idea.uses.map((u) => ({ ...u, partId: (u.partId && partId.get(merged.get(u.partId) ?? u.partId)) || 0 }));
    const json = JSON.stringify({ ...idea, uses } satisfies Idea);
    const before = was.get(id);
    was.delete(id);
    const same = before?.version === version && before.guide_json === guide;
    return same && before.idea_json === json ? [] : [{ id, version, request, createdAt, json, guide, same }];
  });
  if (!changed.length && !was.size) return false;
  await db.withTransactionAsync(async () => {
    for (const id of was.keys()) {
      await db.runAsync('DELETE FROM ideas WHERE sync_id = ?', id);
      await db.runAsync('DELETE FROM idea_sync WHERE sync_id = ?', id);
    }
    for (const { id, version, request, createdAt, json, guide, same } of changed) {
      // `same`: a guide too big to send is still only here, so leave it.
      const { changes } = same
        ? await db.runAsync('UPDATE ideas SET idea_json = ? WHERE sync_id = ?', json, id)
        : await db.runAsync('UPDATE ideas SET idea_json = ?, guide_json = ? WHERE sync_id = ?', json, guide, id);
      if (!changes) await db.runAsync('INSERT INTO ideas (sync_id, request, idea_json, created_at, saved, guide_json) VALUES (?, ?, ?, ?, 1, ?)', id, request, json, createdAt, guide);
      await setShadow(db, { sync_id: id, version, idea_json: json, guide_json: guide });
    }
  });
  return true;
}

/** What an idea says, whichever ids its parts have. */
const wording = (idea: SyncedIdea) => JSON.stringify([idea.title, idea.summary, idea.difficulty, idea.hours, idea.uses.map((u) => [u.quantity, u.role]), idea.missing.map((m) => [m.name, m.quantity, m.why]), idea.steps]);

/**
 * First meeting of these ideas and this account, inside a transaction. One that no longer reads the same on both sides becomes two, so neither version is lost.
 * An inventory copied or restored from before it synced has the same ideas without their ids, so those are told by when they were made and what they say.
 */
export async function meetIdeas(db: SQLiteDatabase, { ideas }: Remote) {
  const known = new Map(ideas.map((i) => [i.id, i]));
  await db.runAsync('DELETE FROM idea_sync');
  const rows = await savedIdeas(db);
  const unclaimed = new Set(ideas);
  for (const row of rows) if (row.sync_id && known.has(row.sync_id)) unclaimed.delete(known.get(row.sync_id)!);
  for (const row of rows) {
    const says = wording(outgoing(row.idea_json, new Map()));
    let theirs = row.sync_id ? known.get(row.sync_id) : undefined;
    if (theirs && says !== wording(theirs.idea)) {
      await db.runAsync('UPDATE ideas SET sync_id = NULL WHERE id = ?', row.id);
      continue;
    }
    if (!theirs) {
      // Two different guides can't share an idea, so then both ideas stay.
      theirs = [...unclaimed].find((i) => i.createdAt === row.created_at && wording(i.idea) === says && (!i.guide || !row.guide_json || i.guide === row.guide_json));
      if (!theirs) continue; // sent as new
      unclaimed.delete(theirs);
      await db.runAsync('UPDATE ideas SET sync_id = ? WHERE id = ?', theirs.id, row.id);
    }
    await setShadow(db, { sync_id: theirs.id, version: theirs.version, idea_json: row.idea_json, guide_json: theirs.guide && row.guide_json });
  }
}
