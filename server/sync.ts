// Live sync for the Mac app. It runs here, not in the app, because this process already owns the data and keeps running.
import { Database } from 'bun:sqlite';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { syncAccount, type SyncView } from '../src/sync/account';
import { syncConfig, type SyncConfig } from '../src/sync/config';
import type { Device } from '../src/sync/sign-in';

const SIGN_IN_MS = 5 * 60_000;
const page = (text: string) => new Response(`<!doctype html><meta charset="utf-8"><title>Scrapbin</title><body style="font:16px system-ui;margin:20vh auto;max-width:24em">${text}`, { headers: { 'content-type': 'text/html' } });

/** Opens the browser and waits for it to come back to a one-off address on this Mac. */
let giveUp = () => {};
const browser = (open: (url: string) => void): Device['browse'] => (build) => {
  giveUp(); // a second click starts over
  return new Promise((resolve) => {
    const done = (result: { returnTo: string; url: string } | null) => {
      clearTimeout(timer);
      void listener.stop();
      resolve(result);
    };
    const listener = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch(req) {
        const url = new URL(req.url);
        if (url.pathname !== '/callback') return new Response(null, { status: 404 });
        setTimeout(done, 0, { returnTo, url: req.url });
        return page('You can close this tab and go back to Scrapbin.');
      },
    });
    const returnTo = `http://127.0.0.1:${listener.port}/callback`;
    const timer = setTimeout(done, SIGN_IN_MS, null);
    giveUp = () => done(null);
    open(build(returnTo));
  });
};

type Options = { data: string; config?: SyncConfig | null; open?: (url: string) => void };

/** Null when sync isn't set up in this build. */
export async function openSync({ data, config = syncConfig, open = (url) => void Bun.spawn(['open', url]) }: Options) {
  if (!config) return null;
  const file = new Database(join(data, 'sync.db'), { create: true });
  const db = drizzle(file);
  migrate(db, { migrationsFolder: join(import.meta.dir, '../src/sync/migrations') });
  const secret = { service: 'com.vellapps.scrapbin.sync', name: `${config.issuer} ${data}` };
  const account = await syncAccount({
    db,
    config,
    connect: (url, headers) => new WebSocket(url, { headers } as unknown as string[]), // Bun's own option, which the DOM types don't know
    device: {
      uuid: () => crypto.randomUUID(),
      sha256: async (text) => new Bun.CryptoHasher('sha256').update(text).digest('base64'),
      browse: browser(open),
      load: () => Bun.secrets.get(secret),
      save: async (value) => {
        if (value) await Bun.secrets.set({ ...secret, value });
        else await Bun.secrets.delete(secret);
      },
    },
  });

  let version = 1;
  account.subscribe(() => version++);
  const view = (): SyncView => ({ version, ...account.snapshot() });
  return {
    act: account.act,
    view,
    /** Answers when something is newer than `seen`, or after 25 s, so the app sees changes as they arrive. */
    async next(seen: number) {
      if (seen === version) {
        await new Promise<void>((resolve) => {
          const stop = account.subscribe(() => end());
          const timer = setTimeout(() => end(), 25_000);
          const end = () => {
            clearTimeout(timer);
            stop();
            resolve();
          };
        });
      }
      return view();
    },
  };
}
