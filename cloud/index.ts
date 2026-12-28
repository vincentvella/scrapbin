// Scrapbin's cloud: one small database per account, and a live connection from each of its devices.
// eslint-disable-next-line import/no-unresolved -- built into Cloudflare's runtime
import { DurableObject } from 'cloudflare:workers';
import { asc, eq, gt } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/durable-sqlite';
import { migrate } from 'drizzle-orm/durable-sqlite/migrator';

import migrations from '../src/sync/migrations.gen';
import { CLOSED, fromDevice, PROTOCOL, type Change, type FromCloud, type Logged } from '../src/sync/protocol';
import { log } from '../src/sync/schema';
import { store } from '../src/sync/store';

type Env = {
  INVENTORY: DurableObjectNamespace<Inventory>;
  /** The sign-in service, e.g. https://clerk.example.com. */
  ISSUER?: string;
  /** Set only by tests and local runs: takes "dev:<name>" as proof of being <name>. Never put it in wrangler.jsonc. */
  DEV_AUTH?: string;
};

const PAGE = 500;

export class Inventory extends DurableObject<Env> {
  private db = drizzle(this.ctx.storage);

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => migrate(this.db, migrations));
  }

  override fetch() {
    const { 0: device, 1: mine } = new WebSocketPair();
    this.ctx.acceptWebSocket(mine); // lets this object sleep while devices stay connected
    return new Response(null, { status: 101, webSocket: device });
  }

  override webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    let message;
    try {
      message = fromDevice.parse(JSON.parse(String(data)));
    } catch {
      return ws.close(CLOSED.malformed, 'Malformed message');
    }
    switch (message.type) {
      case 'hello': {
        if (message.protocol !== PROTOCOL) return ws.close(CLOSED.outdated, 'Update Scrapbin to keep syncing');
        for (let since = message.since; ; ) {
          const page = this.db.select().from(log).where(gt(log.seq, since)).orderBy(asc(log.seq)).limit(PAGE).all();
          if (page.length) this.send(ws, { type: 'changes', changes: page });
          if (page.length < PAGE) break;
          since = page.at(-1)!.seq;
        }
        ws.serializeAttachment({ ready: true }); // from here on it hears about everything
        return this.send(ws, { type: 'ready' });
      }
      case 'push': {
        const { fresh, again } = this.record(message.changes);
        if (again.length) this.send(ws, { type: 'changes', changes: again });
        if (fresh.length) for (const other of this.ctx.getWebSockets()) if (other.deserializeAttachment()?.ready) this.send(other, { type: 'changes', changes: fresh });
        return;
      }
      default:
        return message satisfies never;
    }
  }

  /** Saves the changes not seen before. The rest are returned so the device knows they arrived. */
  private record(changes: Change[]) {
    const fresh: Logged[] = [];
    const again: Logged[] = [];
    this.db.transaction((tx) => {
      for (const change of changes) {
        const seen = tx.select().from(log).where(eq(log.id, change.id)).get();
        if (seen) {
          again.push({ seq: seen.seq, change: seen.change });
          continue;
        }
        const { seq } = tx.insert(log).values({ id: change.id, change }).returning({ seq: log.seq }).get();
        store(tx, change);
        fresh.push({ seq, change });
      }
    });
    return { fresh, again };
  }

  private send(ws: WebSocket, message: FromCloud) {
    try {
      ws.send(JSON.stringify(message));
    } catch {
      // it just went away; it asks for what it missed when it is back
    }
  }

  override webSocketClose(ws: WebSocket) {
    ws.close();
  }
}

/** Whose token this is, asked of the sign-in service; null when it isn't valid. */
async function whoIs(token: string, env: Env): Promise<string | null> {
  if (env.DEV_AUTH === '1' && token.startsWith('dev:')) return token;
  if (!env.ISSUER) return null;
  const res = await fetch(`${env.ISSUER}/oauth/userinfo`, { headers: { authorization: `Bearer ${token}` } });
  if (res.status >= 500) throw new Error(`Sign-in service answered ${res.status}`);
  if (!res.ok) return null;
  const { sub } = await res.json<{ sub?: unknown }>();
  return typeof sub === 'string' && sub ? `user:${sub}` : null;
}

export default {
  async fetch(req, env) {
    if (new URL(req.url).pathname !== '/sync') return new Response('Not found', { status: 404 });
    if (req.headers.get('upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const user = await whoIs(req.headers.get('authorization')?.replace(/^Bearer /, '') ?? '', env);
    if (!user) {
      // A refused upgrade reaches the app as a plain failure, so accept it and say why.
      const { 0: device, 1: mine } = new WebSocketPair();
      mine.accept();
      mine.close(CLOSED.signedOut, 'Sign in again');
      return new Response(null, { status: 101, webSocket: device });
    }
    return env.INVENTORY.getByName(user).fetch(req);
  },
} satisfies ExportedHandler<Env>;
