import { randomUUID } from 'expo-crypto';
import type { SQLiteDatabase } from 'expo-sqlite';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { openSync } from 'tidesync/expo';

import { act, type Action, type Snapshot } from './actions';
import { syncConfig } from './config';
import { definition } from './definition';
import { syncInventory } from './inventory';
import migrations from './migrations.gen';

async function open(db: SQLiteDatabase) {
  if (!syncConfig) return null;
  const account = await openSync({ definition, migrations, config: syncConfig, scheme: 'scrapbin' });
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach((l) => l());
  account.subscribe(changed);
  const inventory = syncInventory(db, account, randomUUID, changed);
  return {
    act: (action: Action) => act(account, inventory, action),
    signInWith: account.signInWith,
    snapshot: (): Snapshot => ({ ...account.state(), ...inventory.state() }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
type PhoneSync = NonNullable<Awaited<ReturnType<typeof open>>>;

let opened: ReturnType<typeof open> | undefined;
/** One for the app's life. A failed start is tried again by the next screen that asks. */
const phoneSync = (db: SQLiteDatabase) => (opened ??= open(db).catch((e) => ((opened = undefined), Promise.reject(e))));

/** Syncs whenever the app is open, whichever screen it's on. */
export function SyncInBackground() {
  const db = useSQLiteContext();
  useEffect(() => {
    phoneSync(db).catch(() => {}); // Settings says what went wrong
  }, [db]);
  return null;
}

export function usePhoneSync() {
  const db = useSQLiteContext();
  const [sync, setSync] = useState<PhoneSync | null>(null);
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let stop = () => {};
    let gone = false;
    phoneSync(db).then(
      (s) => {
        if (!s || gone) return;
        const show = () => setSnapshot(s.snapshot());
        stop = s.subscribe(show);
        setSync(s);
        show();
      },
      (e) => setError(e instanceof Error ? e.message : String(e)),
    );
    return () => {
      gone = true;
      stop();
    };
  }, [db]);
  return {
    snapshot,
    error,
    act: async (action: Action) => sync?.act(action),
    /** Takes the token from Clerk's sign-in, once. */
    signInWith: async (token: string) => (await phoneSync(db))?.signInWith(token),
  };
}
