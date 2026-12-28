// A device's side of live sync. It works on its own database first and talks to the cloud when it can.
import { asc, inArray } from 'drizzle-orm';

import { applyTo, CLOSED, fromCloud, partIdOf, PING, PONG, PROTOCOL, PUSH_LIMIT, type Change, type FromCloud, type FromDevice, type SyncedPart } from './protocol';
import { cursor, parts, pending } from './schema';
import { SignedOut } from './sign-in';
import { store, type SyncDb } from './store';

export type SyncStatus = 'offline' | 'connecting' | 'live' | 'outdated' | 'signed-out' | 'failed';
const GAVE_UP: Partial<Record<number, SyncStatus>> = { [CLOSED.outdated]: 'outdated', [CLOSED.signedOut]: 'signed-out', [CLOSED.malformed]: 'failed' };

type Options = {
  db: SyncDb;
  /** Opens a connection that says who this is. Throws SignedOut when that's over, anything else when offline. */
  open: () => Promise<WebSocket>;
  onUpdate?: () => void;
  /** Before the first new try, then twice as long each time up to 30 s. */
  retryMs?: number;
};

export function syncClient({ db, open, onUpdate = () => {}, retryMs = 1000 }: Options) {
  let status: SyncStatus = 'offline';
  let socket: WebSocket | null = null;
  let running = false;
  let failures = 0;
  let connecting = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let beat: ReturnType<typeof setInterval> | undefined;

  const set = (next: SyncStatus) => {
    status = next;
    onUpdate();
  };
  const send = (message: FromDevice) => socket?.send(JSON.stringify(message));
  const since = () => db.select().from(cursor).get()?.seq ?? 0;
  const waiting = () => db.select().from(pending).orderBy(asc(pending.order)).all().map((p) => p.change);

  function receive(message: FromCloud) {
    switch (message.type) {
      case 'changes':
        db.transaction((tx) => {
          let last = since();
          for (const { seq, change } of message.changes) {
            if (seq <= last) continue; // sent again because we pushed it again
            store(tx, change);
            last = seq;
          }
          tx.insert(cursor).values({ id: 1, seq: last }).onConflictDoUpdate({ target: cursor.id, set: { seq: last } }).run();
          tx.delete(pending).where(inArray(pending.id, message.changes.map((c) => c.change.id))).run();
        });
        return onUpdate();
      case 'ready': {
        failures = 0;
        set('live');
        const changes = waiting();
        for (let i = 0; i < changes.length; i += PUSH_LIMIT) send({ type: 'push', changes: changes.slice(i, i + PUSH_LIMIT) });
        return;
      }
      default:
        return message satisfies never;
    }
  }

  async function connect() {
    if (!running) return;
    connecting = true;
    if (!failures) set('connecting'); // later tries stay "offline", so the screen doesn't flicker
    let ws: WebSocket;
    try {
      ws = await open();
    } catch (e) {
      connecting = false;
      return e instanceof SignedOut ? end('signed-out') : retry();
    }
    connecting = false;
    if (!running) return ws.close();
    socket = ws;
    const hello = () => send({ type: 'hello', protocol: PROTOCOL, since: since() });
    let heard = true;
    clearInterval(beat);
    beat = setInterval(() => {
      if (!heard) return reconnect();
      heard = false;
      if (ws.readyState === 1) ws.send(PING);
    }, 20_000);
    ws.onmessage = ({ data }) => {
      if (socket !== ws) return;
      heard = true;
      if (data === PONG) return;
      try {
        receive(fromCloud.parse(JSON.parse(String(data))));
      } catch (e) {
        console.warn('Sync stopped on a message it could not use', e);
        end('failed'); // trying again would only get the same message
      }
    };
    ws.onclose = ({ code }) => {
      if (socket !== ws) return;
      socket = null;
      const final = GAVE_UP[code ?? 0];
      if (final) end(final);
      else retry();
    };
    ws.onerror = () => {}; // a close follows
    if (ws.readyState === 1) hello();
    else ws.onopen = hello;
  }

  function drop() {
    clearTimeout(timer);
    clearInterval(beat);
    const ws = socket;
    socket = null;
    ws?.close();
  }

  /** Try again now: the connection looks dead, or the device just woke up. */
  function reconnect() {
    if (!running || connecting) return; // already asking for one
    drop();
    void connect();
  }

  function retry() {
    if (!running) return;
    clearInterval(beat);
    set('offline');
    timer = setTimeout(connect, Math.min(30_000, retryMs * 2 ** failures++));
  }

  function end(as: SyncStatus) {
    running = false;
    drop();
    set(as);
  }

  return {
    status: () => status,
    /** The inventory with this device's own unconfirmed edits on top. */
    parts(): SyncedPart[] {
      const all = new Map(db.select().from(parts).all().map((p) => [p.id, p] as const));
      for (const change of waiting()) {
        const id = partIdOf(change);
        const after = applyTo(all.get(id) ?? null, change);
        if (after) all.set(id, after);
        else all.delete(id);
      }
      return [...all.values()].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
    },
    waiting: () => waiting().length,
    /** Kept here first, so it survives being offline or closed. */
    change(change: Change) {
      db.insert(pending).values({ id: change.id, change }).run();
      if (status === 'live') send({ type: 'push', changes: [change] });
      onUpdate();
    },
    start() {
      if (running) return;
      running = true;
      failures = 0;
      void connect();
    },
    reconnect,
    stop: () => end('offline'),
  };
}
export type SyncClient = ReturnType<typeof syncClient>;
