// One device's synced inventory: who is signed in, and what the person can do with it. The phone and the Mac's server each run one.
import { z } from 'zod';

import { syncClient, type SyncStatus } from './client';
import type { SyncConfig } from './config';
import { changeSchema, partSchema, type Change, type SyncedPart } from './protocol';
import { cursor, parts, pending } from './schema';
import { refreshed, sessionSchema, signIn, SignedOut, type Device, type Session } from './sign-in';
import type { SyncDb } from './store';

const [, adjust, remove] = changeSchema.options;
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sign-in') }),
  z.object({ type: z.literal('sign-out') }),
  z.object({ type: z.literal('add'), name: partSchema.shape.name, quantity: partSchema.shape.quantity }),
  adjust.omit({ id: true }),
  remove.omit({ id: true }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Snapshot = { signedIn: boolean; status: SyncStatus; waiting: number; parts: SyncedPart[] };
/** What the Mac's server sends its app; `version` goes up with every update. */
export type SyncView = Snapshot & { version: number };

type Options = {
  db: SyncDb;
  config: SyncConfig;
  device: Device;
  /** A WebSocket that sends this header; how to ask for one differs by platform. */
  connect: (url: string, headers: { authorization: string }) => WebSocket;
};

export async function syncAccount({ db, config, device, connect }: Options) {
  const listeners = new Set<() => void>();
  let session: Session | null = null;
  const stored = await device.load();
  if (stored) session = sessionSchema.safeParse(JSON.parse(stored)).data ?? null;

  const keep = async (next: Session | null) => {
    await device.save(next && JSON.stringify(next));
    session = next;
  };
  const client = syncClient({
    db,
    onUpdate: () => listeners.forEach((l) => l()),
    open: async () => {
      if (!session) throw new SignedOut();
      // A refresh token works once, so the new one is kept before anything uses it.
      if (session.expires < Date.now() + 60_000) await keep(await refreshed(config, session));
      return connect(config.cloud, { authorization: `Bearer ${session.access}` });
    },
  });
  const forget = () =>
    db.transaction((tx) => {
      for (const table of [parts, pending, cursor]) tx.delete(table).run();
    });
  const change = (c: Change) => {
    if (!session) throw new Error('Sign in first.');
    client.change(c);
  };
  if (session) client.start();

  return {
    snapshot: (): Snapshot => ({ signedIn: !!session, status: client.status(), waiting: client.waiting(), parts: client.parts() }),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** Call when the device wakes, instead of waiting for the next try. */
    wake: () => {
      if (session) client.reconnect();
    },
    async act(action: Action) {
      switch (action.type) {
        case 'sign-in': {
          const next = await signIn(config, device);
          if (!next) return;
          client.stop();
          if (session?.user !== next.user) forget(); // never mix two people's parts
          await keep(next);
          return client.start();
        }
        case 'sign-out':
          client.stop();
          await keep(null);
          forget();
          return listeners.forEach((l) => l());
        case 'add':
          return change({ id: device.uuid(), type: 'add', part: { id: device.uuid(), name: action.name, quantity: action.quantity } });
        case 'adjust':
        case 'remove':
          return change({ ...action, id: device.uuid() });
        default:
          return action satisfies never;
      }
    },
  };
}
export type SyncAccount = Awaited<ReturnType<typeof syncAccount>>;
