// What a person can do with their account, on either app.
import type { SyncAccount, SyncState } from 'tidesync';
import { z } from 'zod';

import type { Change } from './definition';
import type { InventorySync, Join } from './inventory';

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('sign-in') }),
  z.object({ type: z.literal('sign-out') }),
  z.object({ type: z.literal('sign-out-others') }),
  z.object({ type: z.literal('delete-account') }),
  z.object({ type: z.literal('join'), how: z.enum(['same', 'add']) }),
]);
export type Action = z.infer<typeof actionSchema>;

export type Snapshot = Omit<SyncState, 'user'> & InventorySync;
/** What the Mac's server sends its app; `version` goes up with every update. */
export type SyncView = Snapshot & { version: number };

type Account = Pick<SyncAccount<Change>, 'signIn' | 'signOut' | 'signOutOthers' | 'deleteAccount'>;

export async function act(account: Account, inventory: { join: (how: Join) => Promise<void> }, action: Action) {
  switch (action.type) {
    case 'sign-in':
      return void (await account.signIn());
    case 'sign-out':
      return account.signOut();
    case 'sign-out-others':
      return account.signOutOthers();
    case 'delete-account':
      return account.deleteAccount();
    case 'join':
      return inventory.join(action.how);
    default:
      return action satisfies never;
  }
}
