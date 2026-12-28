// What devices and the cloud say to each other. Both sides import this, so a change handled on only one of them doesn't compile;
// and both parse what arrives, because the other side may be an older or newer build.
import { z } from 'zod';

/** Raise it when an older build would misread a message, and keep the server reading the versions still in use. */
export const PROTOCOL = 1;

export const partSchema = z.object({ id: z.uuid(), name: z.string().trim().min(1).max(300), quantity: z.int().min(0).max(1_000_000) });
export type SyncedPart = z.infer<typeof partSchema>;

/** One edit. `id` makes sending it twice harmless. A count changes by an amount, so edits from two devices both survive. */
export const changeSchema = z.discriminatedUnion('type', [
  z.object({ id: z.uuid(), type: z.literal('add'), part: partSchema }),
  z.object({ id: z.uuid(), type: z.literal('adjust'), partId: z.uuid(), by: z.int().min(-1_000_000).max(1_000_000) }),
  z.object({ id: z.uuid(), type: z.literal('remove'), partId: z.uuid() }),
]);
export type Change = z.infer<typeof changeSchema>;

/** A change in the place the cloud gave it. Every device applies them in this order, so all end up the same. */
const loggedSchema = z.object({ seq: z.int().positive(), change: changeSchema });
export type Logged = z.infer<typeof loggedSchema>;

export const PUSH_LIMIT = 200;
export const fromDevice = z.discriminatedUnion('type', [
  /** First on every connection: send me everything after `since`, then keep going. */
  z.object({ type: z.literal('hello'), protocol: z.int(), since: z.int().min(0) }),
  z.object({ type: z.literal('push'), changes: z.array(changeSchema).min(1).max(PUSH_LIMIT) }),
]);
export type FromDevice = z.infer<typeof fromDevice>;

export const fromCloud = z.discriminatedUnion('type', [
  z.object({ type: z.literal('changes'), changes: z.array(loggedSchema) }),
  /** Caught up: the device can send what it has waiting. */
  z.object({ type: z.literal('ready') }),
]);
export type FromCloud = z.infer<typeof fromCloud>;

/** Sent now and then to notice a connection that died without closing. The cloud answers without waking the account's object. */
export const PING = 'ping';
export const PONG = 'pong';

/** Why the cloud hung up for good. Any other close is worth another try. */
export const CLOSED = { outdated: 4001, malformed: 4002, signedOut: 4003 } as const;

export const partIdOf = (change: Change) => (change.type === 'add' ? change.part.id : change.partId);

/** A part after one change; null when there is no such part. */
export function applyTo(part: SyncedPart | null, change: Change): SyncedPart | null {
  switch (change.type) {
    case 'add':
      return part ?? change.part;
    case 'adjust':
      return part && { ...part, quantity: Math.min(1_000_000, Math.max(0, part.quantity + change.by)) };
    case 'remove':
      return null;
    default:
      return change satisfies never;
  }
}
