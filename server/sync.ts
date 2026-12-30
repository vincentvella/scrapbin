// Live sync for the Mac app. It runs here, not in the app, because this process already owns the data and keeps running.
import type { SQLiteDatabase } from 'expo-sqlite';
import { dirname, join } from 'node:path';
import { openSync } from 'tidesync/bun';

import { watchData } from '../src/lib/db';
import { act, type Action, type SyncView } from '../src/sync/actions';
import { syncConfig } from '../src/sync/config';
import { definition } from '../src/sync/definition';
import { syncInventory } from '../src/sync/inventory';

// Compiled into the packaged Mac app, this file has no folder of its own; the migrations sit beside the program.
const MIGRATIONS = import.meta.dir.startsWith('/$bunfs') ? join(dirname(process.execPath), 'migrations') : join(import.meta.dir, '../src/sync/migrations');

const WAIT_MS = 25_000;

/** Null when sync isn't set up in this build. */
export async function macSync(data: string, db: SQLiteDatabase) {
  if (!syncConfig) return null;
  const account = await openSync({
    definition,
    config: syncConfig,
    database: join(data, 'sync.db'),
    migrationsFolder: MIGRATIONS,
    service: 'com.vellapps.scrapbin.sync',
  });
  let version = 1;
  let waiters: (() => void)[] = [];
  const changed = () => {
    version++;
    waiters.forEach((w) => w());
    waiters = [];
  };
  account.subscribe(changed);
  watchData(changed); // so the app's lists follow what other devices do
  const inventory = syncInventory(db, account, () => crypto.randomUUID(), changed);
  const view = (): SyncView => {
    const { signedIn, email, status, waiting } = account.state();
    return { version, signedIn, email, status, waiting, ...inventory.state() };
  };
  return {
    act: (action: Action) => act(account, inventory, action),
    view,
    /** Answers once there's something newer than `seen`, or after a while. */
    async next(seen: number) {
      if (seen === version) await Promise.race([new Promise<void>((r) => waiters.push(r)), Bun.sleep(WAIT_MS)]);
      return view();
    },
  };
}
