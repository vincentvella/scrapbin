// Real devices (their own databases) against the real cloud code, run locally by wrangler.
import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import { syncClient } from './client';
import { CLOSED, type Change } from './protocol';

const root = join(import.meta.dir, '../..');
const port = 40000 + Math.floor(Math.random() * 20000);
const url = `ws://127.0.0.1:${port}/sync`;
const state = mkdtempSync(join(tmpdir(), 'scrapbin-cloud-'));
let cloud: ReturnType<typeof Bun.spawn>;
const startCloud = async () => {
  cloud = Bun.spawn([join(root, 'node_modules/.bin/wrangler'), 'dev', '-c', join(root, 'cloud/wrangler.jsonc'), '--port', String(port), '--persist-to', state, '--var', 'DEV_AUTH:1'], { stdout: 'ignore', stderr: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } });
  await until(() => fetch(`http://127.0.0.1:${port}/`).then((r) => r.status === 404, () => false), 20_000);
};
const stopCloud = async () => {
  cloud.kill();
  await cloud.exited;
};

async function until(ok: () => boolean | Promise<boolean>, ms = 5000) {
  for (const end = Date.now() + ms; Date.now() < end; await Bun.sleep(20)) if (await ok()) return;
  throw new Error('waited too long');
}
const connect = (token: string) => new WebSocket(url, { headers: { authorization: `Bearer ${token}` } } as unknown as string[]);
function device(user: string) {
  const db = drizzle(new Database(':memory:'));
  migrate(db, { migrationsFolder: join(import.meta.dir, 'migrations') });
  return syncClient({ db, open: async () => connect(user), retryMs: 50 });
}
const id = () => crypto.randomUUID();
const add = (name: string, quantity: number): Change & { type: 'add' } => ({ id: id(), type: 'add', part: { id: id(), name, quantity } });
const counts = (d: ReturnType<typeof device>) => Object.fromEntries(d.parts().map((p) => [p.name, p.quantity]));

setDefaultTimeout(40_000);
beforeAll(startCloud);
afterAll(async () => {
  await stopCloud();
  rmSync(state, { recursive: true, force: true });
});

test('a count changed on one device shows on the other, and on no other account', async () => {
  const [phone, mac, stranger] = [device('dev:vera'), device('dev:vera'), device('dev:sam')];
  for (const d of [phone, mac, stranger]) d.start();
  await until(() => [phone, mac, stranger].every((d) => d.status() === 'live'));
  const resistor = add('Resistor', 20);
  phone.change(resistor);
  await until(() => counts(mac).Resistor === 20);
  mac.change({ id: id(), type: 'adjust', partId: resistor.part.id, by: 5 });
  await until(() => counts(phone).Resistor === 25);
  await until(() => phone.waiting() + mac.waiting() === 0);
  expect(stranger.parts()).toEqual([]);
  for (const d of [phone, mac, stranger]) d.stop();
});

test('edits made offline on both devices all count, and a removed part stays removed', async () => {
  const [phone, mac] = [device('dev:olga'), device('dev:olga')];
  const [led, fuse] = [add('LED', 100), add('Fuse', 3)];
  phone.change(led);
  phone.change(fuse);
  phone.start();
  mac.start();
  await until(() => counts(mac).Fuse === 3);
  phone.stop();
  mac.stop();
  phone.change({ id: id(), type: 'adjust', partId: led.part.id, by: -2 });
  mac.change({ id: id(), type: 'adjust', partId: led.part.id, by: 10 });
  mac.change({ id: id(), type: 'remove', partId: fuse.part.id });
  phone.change({ id: id(), type: 'adjust', partId: fuse.part.id, by: 1 });
  expect(counts(phone)).toEqual({ LED: 98, Fuse: 4 }); // its own edits show straight away
  mac.start();
  await until(() => mac.status() === 'live' && mac.waiting() === 0);
  phone.start();
  await until(() => counts(phone).LED === 108 && counts(mac).LED === 108);
  await until(() => phone.waiting() === 0);
  expect(counts(phone)).toEqual({ LED: 108 });
  expect(counts(mac)).toEqual({ LED: 108 });
  phone.stop();
  mac.stop();
});

test('a change sent twice counts once, and more than one page arrives whole', async () => {
  const phone = device('dev:tim');
  const part = add('Screw', 0);
  phone.change(part);
  for (let i = 0; i < 1100; i++) phone.change({ id: id(), type: 'adjust', partId: part.part.id, by: 1 });
  const twice: Change = { id: id(), type: 'adjust', partId: part.part.id, by: 1 };
  const raw = connect('dev:tim');
  await until(() => raw.readyState === 1);
  raw.send(JSON.stringify({ type: 'push', changes: [part] }));
  for (let i = 0; i < 2; i++) raw.send(JSON.stringify({ type: 'push', changes: [twice] }));
  phone.start();
  await until(() => phone.status() === 'live' && phone.waiting() === 0);
  const mac = device('dev:tim');
  mac.start();
  await until(() => mac.status() === 'live');
  expect(counts(mac)).toEqual({ Screw: 1101 });
  expect(counts(phone)).toEqual({ Screw: 1101 });
  phone.stop();
  mac.stop();
  raw.close();
});

test('strangers, old builds and nonsense are turned away for good', async () => {
  const code = async (token: string, message?: string) => {
    const ws = connect(token);
    const closed = new Promise<number | undefined>((r) => (ws.onclose = (e) => r(e.code)));
    ws.onopen = () => {
      if (message) ws.send(message);
    };
    return closed;
  };
  expect(await code('nobody')).toBe(CLOSED.signedOut);
  expect(await code('dev:x', '{"type":"hello","protocol":0,"since":0}')).toBe(CLOSED.outdated);
  expect(await code('dev:x', '{"type":"push","changes":[{"type":"adjust","by":"lots"}]}')).toBe(CLOSED.malformed);
  const d = device('nobody');
  d.start();
  await until(() => d.status() === 'signed-out');
});

test('devices reconnect by themselves when the cloud comes back, with nothing lost', async () => {
  const [phone, mac] = [device('dev:ruth'), device('dev:ruth')];
  phone.start();
  mac.start();
  phone.change(add('Fan', 1));
  await until(() => counts(mac).Fan === 1);
  await stopCloud();
  await until(() => phone.status() !== 'live');
  phone.change(add('Servo', 2));
  await startCloud();
  await until(() => counts(mac).Servo === 2, 10_000);
  expect(counts(mac)).toEqual({ Fan: 1, Servo: 2 });
  phone.stop();
  mac.stop();
});
