// Live sync for the Mac app. It runs here, not in the app, because this process already owns the data and keeps running.
import { join } from 'node:path';
import { openSync } from 'tidesync/bun';

import { act, type Action, type SyncView } from '../src/sync/actions';
import { syncConfig } from '../src/sync/config';
import { allParts, definition } from '../src/sync/definition';

/** Null when sync isn't set up in this build. */
export async function macSync(data: string) {
  if (!syncConfig) return null;
  const account = await openSync({
    definition,
    config: syncConfig,
    database: join(data, 'sync.db'),
    migrationsFolder: join(import.meta.dir, '../src/sync/migrations'),
    service: 'com.vellapps.scrapbin.sync',
  });
  const view = (): SyncView => ({ version: account.version(), ...account.state(), parts: account.read(allParts) });
  return {
    act: (action: Action) => act(account, action, () => crypto.randomUUID()),
    view,
    async next(seen: number) {
      await account.updated(seen);
      return view();
    },
  };
}
