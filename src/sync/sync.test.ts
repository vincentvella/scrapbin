// tidesync tests the syncing itself; this covers what Scrapbin tells it.
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { join } from 'node:path';

import { act } from './actions';
import { allParts, definition, type Change } from './definition';

test('each action changes the parts as it should', async () => {
  const db = drizzle(new Database(':memory:'));
  migrate(db, { migrationsFolder: join(import.meta.dir, 'migrations') });
  const account = { signIn: async () => true, signOut: async () => {}, change: (c: Change) => definition.apply(db, definition.change.parse(c)) };
  const run = (action: Parameters<typeof act>[1]) => act(account, action, () => crypto.randomUUID());
  await run({ type: 'add', name: ' LED ', quantity: 3 });
  const [{ id, name }] = allParts(db);
  expect(name).toBe('LED');
  await run({ type: 'adjust', partId: id, by: 4 });
  expect(allParts(db)[0].quantity).toBe(7);
  await run({ type: 'adjust', partId: id, by: -50 });
  expect(allParts(db)[0].quantity).toBe(0);
  await expect(run({ type: 'adjust', partId: id, by: 1.5 })).rejects.toThrow();
  await run({ type: 'remove', partId: id });
  await run({ type: 'adjust', partId: id, by: 1 }); // already gone: ignored
  expect(allParts(db)).toEqual([]);
});
