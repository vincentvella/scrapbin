// What syncs, shared by the phone, the Mac's server and the cloud. After editing a table, run `bun run sync:schema`.
import { and, asc, eq, sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { defineSync, type SyncDb } from 'tidesync';
import { z } from 'zod';

import { DIFFICULTIES } from '../lib/ideas';
import { CATEGORIES } from '../lib/parts';

export const MAX = { quantity: 1_000_000, name: 300, key: 1500, notes: 5000, drawing: 5000, batch: 100, list: 200, guide: 60_000 } as const;

export const parts = sqliteTable('parts', {
  id: text().primaryKey(),
  /** `partKey` on the device that wrote it: parts with the same key are the same part. */
  key: text().notNull().unique(),
  name: text().notNull(),
  category: text({ enum: CATEGORIES }).notNull(),
  value: text(),
  package: text(),
  quantity: integer().notNull(),
  notes: text(),
  drawing: text(),
});
/** Two devices added the same part before hearing of each other's: `id` now means `into`, and brought `quantity` with it. */
export const merged = sqliteTable('merged', { id: text().primaryKey(), into: text().notNull(), quantity: integer().notNull() });
export type SyncedPart = typeof parts.$inferSelect;

const count = z.int().min(1).max(MAX.quantity);
const idea = z.object({
  title: z.string().min(1).max(MAX.name),
  summary: z.string().max(MAX.notes),
  difficulty: z.enum(DIFFICULTIES),
  hours: z.number().positive().max(10_000),
  /** `partId` is null for a part that was deleted. */
  uses: z.array(z.object({ partId: z.uuid().nullable(), quantity: count, role: z.string().max(MAX.name) })).max(MAX.list),
  missing: z.array(z.object({ name: z.string().max(MAX.name), quantity: count, why: z.string().max(MAX.notes) })).max(MAX.list),
  steps: z.array(z.string().max(MAX.notes)).max(MAX.list),
});
export type SyncedIdea = z.infer<typeof idea>;
/** Saved project ideas, each with its build guide. */
export const ideas = sqliteTable('ideas', {
  id: text().primaryKey(),
  /** The change that last set `idea`. A guide says which version it was made from. */
  version: text().notNull(),
  request: text(),
  createdAt: text().notNull(),
  idea: text({ mode: 'json' }).$type<SyncedIdea>().notNull(),
  /** soldermate's `Guide`, as JSON. */
  guide: text(),
});

const quantity = z.int().min(0).max(MAX.quantity);
/** What makes it the part it is. It changes as a whole, because the key comes from all of it. */
const identity = z.object({
  key: z.string().min(1).max(MAX.key),
  name: z.string().min(1).max(MAX.name),
  category: z.enum(CATEGORIES),
  value: z.string().max(MAX.name).nullable(),
  package: z.string().max(MAX.name).nullable(),
});
const notes = z.string().max(MAX.notes).nullable();
const drawing = z.string().max(MAX.drawing).nullable();
const change = z.discriminatedUnion('type', [
  z.object({ id: z.uuid(), type: z.literal('add'), parts: z.array(z.object({ id: z.uuid(), ...identity.shape, quantity, notes, drawing })).min(1).max(MAX.batch) }),
  z.object({ id: z.uuid(), type: z.literal('edit'), partId: z.uuid(), identity: identity.optional(), notes: notes.optional(), drawing: drawing.optional() }),
  z.object({ id: z.uuid(), type: z.literal('adjust'), partId: z.uuid(), by: z.int().min(-MAX.quantity).max(MAX.quantity) }),
  z.object({ id: z.uuid(), type: z.literal('remove'), partId: z.uuid() }),
  z.object({ id: z.uuid(), type: z.literal('add-idea'), ideaId: z.uuid(), request: z.string().max(MAX.notes).nullable(), createdAt: z.iso.datetime(), idea }),
  z.object({ id: z.uuid(), type: z.literal('edit-idea'), ideaId: z.uuid(), idea }),
  z.object({ id: z.uuid(), type: z.literal('guide'), ideaId: z.uuid(), version: z.uuid(), guide: z.string().min(1).max(MAX.guide) }),
  z.object({ id: z.uuid(), type: z.literal('remove-idea'), ideaId: z.uuid() }),
]);
export type Change = z.infer<typeof change>;

const plus = (by: number) => sql`min(${MAX.quantity}, max(0, ${parts.quantity} + ${by}))`;
const byKey = (db: SyncDb, key: string) => db.select().from(parts).where(eq(parts.key, key)).get();

/** Counts `from` into `into`, which keeps its own words where it has any. */
function merge(db: SyncDb, from: Pick<SyncedPart, 'id' | 'quantity' | 'notes' | 'drawing'>, into: SyncedPart) {
  db.update(merged).set({ into: into.id }).where(eq(merged.into, from.id)).run();
  db.insert(merged).values({ id: from.id, into: into.id, quantity: from.quantity }).onConflictDoNothing().run();
  db.update(parts).set({ quantity: plus(from.quantity), notes: into.notes ?? from.notes, drawing: into.drawing ?? from.drawing }).where(eq(parts.id, into.id)).run();
}

export const definition = defineSync<Change>({
  protocol: 1,
  change,
  tables: [parts, merged, ideas],
  apply(db, c) {
    switch (c.type) {
      case 'add':
        for (const part of c.parts) {
          const same = byKey(db, part.key);
          if (same) merge(db, part, same);
          else db.insert(parts).values(part).run();
        }
        return;
      case 'add-idea':
        return void db.insert(ideas).values({ id: c.ideaId, version: c.id, request: c.request, createdAt: c.createdAt, idea: c.idea }).onConflictDoNothing().run();
      case 'edit-idea':
        return void db.update(ideas).set({ version: c.id, idea: c.idea, guide: null }).where(eq(ideas.id, c.ideaId)).run();
      case 'guide': // ignored when another device has reworked the idea since
        return void db.update(ideas).set({ guide: c.guide }).where(and(eq(ideas.id, c.ideaId), eq(ideas.version, c.version))).run();
      case 'remove-idea':
        return void db.delete(ideas).where(eq(ideas.id, c.ideaId)).run();
    }
    const alias = db.select().from(merged).where(eq(merged.id, c.partId)).get();
    const id = alias?.into ?? c.partId;
    switch (c.type) {
      case 'edit': {
        const part = db.select().from(parts).where(eq(parts.id, id)).get();
        if (!part) return; // deleted elsewhere
        const next = { ...part, ...c.identity, ...(c.notes !== undefined && { notes: c.notes }), ...(c.drawing !== undefined && { drawing: c.drawing }) };
        const same = byKey(db, next.key);
        if (same && same.id !== id) {
          db.delete(parts).where(eq(parts.id, id)).run();
          return merge(db, next, same);
        }
        return void db.update(parts).set(next).where(eq(parts.id, id)).run();
      }
      case 'adjust':
        if (alias) db.update(merged).set({ quantity: sql`max(0, ${merged.quantity} + ${c.by})` }).where(eq(merged.id, alias.id)).run();
        return void db.update(parts).set({ quantity: plus(c.by) }).where(eq(parts.id, id)).run();
      case 'remove':
        // Whoever removed a merged part hadn't heard of the merge, so only what it brought goes.
        if (alias) {
          db.update(parts).set({ quantity: plus(-alias.quantity) }).where(eq(parts.id, id)).run();
          return void db.update(merged).set({ quantity: 0 }).where(eq(merged.id, alias.id)).run();
        }
        return void db.delete(parts).where(eq(parts.id, id)).run();
      default:
        return c satisfies never;
    }
  },
});

export const everything = (db: SyncDb) => ({
  parts: db.select().from(parts).orderBy(asc(parts.id)).all(),
  ideas: db.select().from(ideas).orderBy(asc(ideas.id)).all(),
  merged: new Map(db.select().from(merged).all().map((m) => [m.id, m.into])),
});
