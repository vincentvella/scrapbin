import { eq } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';

import { applyTo, partIdOf, type Change } from './protocol';
import { parts } from './schema';

/** Any of the three databases: expo-sqlite, bun:sqlite or a Durable Object's. What a write returns differs between them; nothing here reads it. */
export type SyncDb = BaseSQLiteDatabase<'sync', any>;

export function store(db: SyncDb, change: Change) {
  const id = partIdOf(change);
  const before = db.select().from(parts).where(eq(parts.id, id)).get() ?? null;
  const after = applyTo(before, change);
  if (!after) db.delete(parts).where(eq(parts.id, id)).run();
  else db.insert(parts).values(after).onConflictDoUpdate({ target: parts.id, set: after }).run();
}
