// Live sync on the phone: its own database file, the system browser and the keychain.
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { migrate } from 'drizzle-orm/expo-sqlite/migrator';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseSync } from 'expo-sqlite';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { syncAccount, type Snapshot, type SyncAccount } from './account';
import { syncConfig, type SyncConfig } from './config';
import migrations from './migrations.gen';

const KEY = 'sync-session';
const RETURN_TO = 'scrapbin://signed-in';

async function open(config: SyncConfig) {
  const db = drizzle(openDatabaseSync('sync.db'));
  await migrate(db, migrations);
  const account = await syncAccount({
    db,
    config,
    // React Native takes headers as a third argument, which the DOM types don't know.
    connect: (url, headers) => new (WebSocket as unknown as new (u: string, p: undefined, o: { headers: object }) => WebSocket)(url, undefined, { headers }),
    device: {
      uuid: Crypto.randomUUID,
      sha256: (text) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, { encoding: Crypto.CryptoEncoding.BASE64 }),
      browse: async (page) => {
        const result = await WebBrowser.openAuthSessionAsync(page(RETURN_TO), RETURN_TO);
        return result.type === 'success' ? { returnTo: RETURN_TO, url: result.url } : null;
      },
      load: () => SecureStore.getItemAsync(KEY),
      save: (value) => (value ? SecureStore.setItemAsync(KEY, value) : SecureStore.deleteItemAsync(KEY)),
    },
  });
  AppState.addEventListener('change', (state) => {
    if (state === 'active') account.wake(); // the system drops connections in the background
  });
  return account;
}

let opened: Promise<SyncAccount> | undefined;

/** The one account for the app's life; null until it is open. */
export function useSync() {
  const [state, setState] = useState<{ account: SyncAccount; snapshot: Snapshot } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!syncConfig) return;
    let stop = () => {};
    let gone = false;
    (opened ??= open(syncConfig)).then(
      (account) => {
        if (gone) return;
        const show = () => setState({ account, snapshot: account.snapshot() });
        stop = account.subscribe(show);
        show();
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      gone = true;
      stop();
    };
  }, []);
  return { ...state, error };
}
