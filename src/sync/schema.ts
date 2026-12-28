// The tables, for the phone, the Mac and the cloud alike. After editing, run `bun run sync:schema`.
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

import type { Change } from './protocol';

/** The inventory as the cloud has it. */
export const parts = sqliteTable('parts', {
  id: text().primaryKey(),
  name: text().notNull(),
  quantity: integer().notNull(),
});

/** Cloud only: every change, in order. shortcut: grows for good; fold old ones into a snapshot once a log is slow to replay. */
export const log = sqliteTable('log', {
  seq: integer().primaryKey({ autoIncrement: true }),
  id: text().notNull().unique(),
  change: text({ mode: 'json' }).$type<Change>().notNull(),
});

/** Devices only: made here and not yet confirmed by the cloud. */
export const pending = sqliteTable('pending', {
  order: integer().primaryKey({ autoIncrement: true }),
  id: text().notNull().unique(),
  change: text({ mode: 'json' }).$type<Change>().notNull(),
});

/** Devices only: one row, the last change taken from the cloud. */
export const cursor = sqliteTable('cursor', { id: integer().primaryKey(), seq: integer().notNull() });
