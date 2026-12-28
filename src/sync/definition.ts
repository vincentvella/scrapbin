// What syncs, shared by the phone, the Mac's server and the cloud. After editing the table, run `bun run sync:schema`.
import { asc, eq, sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { defineSync, type SyncDb } from 'tidesync';
import { z } from 'zod';

export const parts = sqliteTable('parts', { id: text().primaryKey(), name: text().notNull(), quantity: integer().notNull() });
export type SyncedPart = typeof parts.$inferSelect;

const name = z.string().trim().min(1).max(300);
const quantity = z.int().min(0).max(1_000_000);
const adjust = z.object({ id: z.uuid(), type: z.literal('adjust'), partId: z.uuid(), by: z.int().min(-1_000_000).max(1_000_000) });
const remove = z.object({ id: z.uuid(), type: z.literal('remove'), partId: z.uuid() });
const change = z.discriminatedUnion('type', [z.object({ id: z.uuid(), type: z.literal('add'), partId: z.uuid(), name, quantity }), adjust, remove]);
export type Change = z.infer<typeof change>;

export const definition = defineSync<Change>({
  protocol: 1,
  change,
  tables: [parts],
  apply(db, c) {
    switch (c.type) {
      case 'add':
        return void db.insert(parts).values({ id: c.partId, name: c.name, quantity: c.quantity }).run();
      case 'adjust':
        return void db.update(parts).set({ quantity: sql`min(1000000, max(0, ${parts.quantity} + ${c.by}))` }).where(eq(parts.id, c.partId)).run();
      case 'remove':
        return void db.delete(parts).where(eq(parts.id, c.partId)).run();
      default:
        return c satisfies never;
    }
  },
});

export const allParts = (db: SyncDb): SyncedPart[] => db.select().from(parts).orderBy(asc(parts.name), asc(parts.id)).all();
