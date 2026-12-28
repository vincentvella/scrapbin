// What a person can do on the live sync page, on either app.
import type { SyncState } from 'tidesync';
import { z } from 'zod';

import type { Change, SyncedPart } from './definition';

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sign-in') }),
  z.object({ type: z.literal('sign-out') }),
  z.object({ type: z.literal('add'), name: z.string(), quantity: z.number() }),
  z.object({ type: z.literal('adjust'), partId: z.string(), by: z.number() }),
  z.object({ type: z.literal('remove'), partId: z.string() }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Snapshot = SyncState & { parts: SyncedPart[] };
/** What the Mac's server sends its app; `version` goes up with every update. */
export type SyncView = Snapshot & { version: number };

type Account = { signIn: () => Promise<boolean>; signOut: () => Promise<void>; change: (change: Change) => void };

export async function act(account: Account, action: Action, uuid: () => string) {
  switch (action.type) {
    case 'sign-in':
      return void (await account.signIn());
    case 'sign-out':
      return account.signOut();
    case 'add':
      return account.change({ ...action, id: uuid(), partId: uuid() });
    case 'adjust':
    case 'remove':
      return account.change({ ...action, id: uuid() });
    default:
      return action satisfies never;
  }
}
