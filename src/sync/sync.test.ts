// tidesync tests the syncing itself; this covers how Scrapbin's inventory follows it, on several devices at once.
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate as migrateSynced } from 'drizzle-orm/bun-sqlite/migrator';
import { join } from 'node:path';
import type { SyncDb } from 'tidesync';

import { openDb } from '../../server/sqlite';
import { createScan, deletePart, listIdeas, listParts, migrate, partScans, saveIdeas, saveScan, setScanAnalyzed, updatePart, type Part, type ReviewItem } from '../lib/db';
import { definition, everything, MAX, type Change } from './definition';
import { syncInventory } from './inventory';

const uuid = () => crypto.randomUUID();
const syncedDb = () => {
  const db = drizzle(new Database(':memory:'));
  migrateSynced(db, { migrationsFolder: join(import.meta.dir, 'migrations') });
  return db;
};

/** Stands in for tidesync: one ordered log, and devices that see it only while online. */
function cloud() {
  const log: Change[] = [];
  const devices: { catchUp: () => void }[] = [];
  const main = syncedDb();
  return {
    log,
    parts: () => everything(main).parts,
    account(user = 'vince') {
      let db = syncedDb();
      let seen = 0;
      let pending: Change[] = [];
      let who: string | null = user;
      let online = false;
      const listeners = new Set<() => void>();
      const changed = () => listeners.forEach((l) => l());
      const it = {
        state: () => ({ signedIn: !!who, user: who, status: online ? ('live' as const) : ('offline' as const), waiting: pending.length }),
        read<T>(query: (db: SyncDb) => T): T {
          let result!: T;
          try {
            db.transaction((tx) => {
              pending.forEach((c) => definition.apply(tx, c));
              result = query(tx);
              throw 'undo';
            });
          } catch (e) {
            if (e !== 'undo') throw e;
          }
          return result;
        },
        change(input: Change) {
          const c = definition.change.parse(input);
          if (!pending.some((p) => p.id === c.id)) pending.push(c);
          if (online) it.send();
          changed();
        },
        subscribe: (l: () => void) => (listeners.add(l), () => void listeners.delete(l)),
        send() {
          for (const c of pending) {
            if (log.some((l) => l.id === c.id)) continue;
            definition.apply(main, c);
            log.push(c);
          }
          pending = pending.filter((p) => !log.slice(0, seen).some((l) => l.id === p.id)); // sent twice: the cloud says it has it
          devices.forEach((d) => d.catchUp());
        },
        catchUp() {
          if (!online || seen === log.length) return;
          for (const c of log.slice(seen)) definition.apply(db, c);
          seen = log.length;
          pending = pending.filter((p) => !log.some((l) => l.id === p.id));
          changed();
        },
        go(next: boolean) {
          online = next;
          if (online) it.send();
          changed();
        },
        /** After an update that rebuilds the synced copy, the connection drops before any of it has arrived. */
        halfRebuilt() {
          online = false;
          db = syncedDb();
          seen = 0;
          changed();
        },
        signOut() {
          online = false;
          who = null;
          db = syncedDb();
          seen = 0;
          pending = [];
          changed();
        },
      };
      devices.push(it);
      return it;
    },
  };
}

async function device(c: ReturnType<typeof cloud>, user?: string) {
  const db = openDb(':memory:');
  await migrate(db);
  const account = c.account(user);
  let sync = syncInventory(db, account, uuid);
  const it = {
    db,
    account,
    get sync() {
      return sync;
    },
    async scan(...items: Partial<ReviewItem>[]) {
      const id = await createScan(db, 'scans/1.jpg', 'test');
      await setScanAnalyzed(db, id, 'test', '{"parts":[]}');
      await saveScan(db, id, items.map((i) => ({ name: 'Resistor', category: 'resistor', value: '10k', package: null, quantity: 1, ...i })));
      await sync.settled();
      return id;
    },
    parts: () => listParts(db, ''),
    find: async (name: string) => (await listParts(db, '')).find((p) => p.name === name)!,
    async edit(p: Part, change: Partial<Part>) {
      await updatePart(db, { ...p, ...change }, p);
      await sync.settled();
    },
    async remove(p: Part) {
      await deletePart(db, p.id);
      await sync.settled();
    },
    async online(on = true) {
      account.go(on);
      await sync.settled();
    },
    /** The app is closed and opened again. */
    async restart() {
      await sync.settled();
      sync.stop();
      sync = syncInventory(db, account, uuid);
      await sync.settled();
    },
    counts: async () => Object.fromEntries((await listParts(db, '')).map((p) => [`${p.name} ${p.value}`, p.quantity])),
  };
  return it;
}
const settle = async (...ds: Awaited<ReturnType<typeof device>>[]) => {
  for (let i = 0; i < 4; i++) for (const d of ds) await d.sync.settled();
};

test('an inventory moves into an empty account once, then both devices follow each other', async () => {
  const c = cloud();
  const mac = await device(c);
  const many = Array.from({ length: MAX.batch + 30 }, (_, i) => ({ name: `Part ${i}`, quantity: i + 1, notes: i ? null : 'x'.repeat(MAX.notes + 9) }));
  await mac.scan(...many);
  await mac.online();
  await mac.restart();
  await mac.online();
  expect(c.log.map((l) => l.type)).toEqual(['add', 'add']);
  const phone = await device(c);
  await phone.online();
  expect(await phone.counts()).toEqual(await mac.counts());

  // The phone scans more and the Mac uses some, both offline.
  await phone.online(false);
  await mac.online(false);
  await phone.scan({ name: 'Part 9', quantity: 5 });
  await mac.edit(await mac.find('Part 9'), { quantity: 7 }); // was 10
  await mac.edit(await mac.find('Part 9'), { notes: 'Blue box' });
  await phone.edit(await phone.find('Part 3'), { name: 'Fan', category: 'other' });
  await mac.remove(await mac.find('Part 4'));
  await phone.online();
  await mac.online();
  await settle(mac, phone);
  expect(await phone.counts()).toEqual(await mac.counts());
  expect(await mac.find('Part 9')).toMatchObject({ quantity: 12, notes: 'Blue box' });
  expect(await mac.find('Fan')).toMatchObject({ quantity: 4 });
  expect(await phone.find('Part 4')).toBeUndefined();
});

test('an edit opened before another device changed the part keeps both changes', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await mac.online();
  await phone.online();
  await mac.scan({ quantity: 10 });
  await settle(mac, phone);
  const open = await phone.find('Resistor');
  await mac.edit(await mac.find('Resistor'), { quantity: 14, notes: 'Drawer 2' });
  await settle(mac, phone);
  await phone.edit(open, { quantity: 9 }); // used one of the 10 it was showing
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.find('Resistor')).toMatchObject({ quantity: 13, notes: 'Drawer 2' });
});

test('the same part scanned on two offline devices becomes one, and history and ideas follow it', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await mac.online();
  await phone.online();
  await phone.online(false);
  await mac.scan({ quantity: 20 });
  await phone.scan({ value: '1k', quantity: 1 }, { value: '10K ohm', quantity: 5 });
  const [mine] = (await phone.parts()).filter((p) => p.value === '10K ohm');
  await saveIdeas(phone.db, '', [{ title: 'Lamp', summary: '', difficulty: 'easy', hours: 1, uses: [{ partId: mine.id, quantity: 2, role: 'pull-up' }], missing: [], steps: [] }]);
  await phone.online();
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.counts()).toEqual({ 'Resistor 10k': 25, 'Resistor 1k': 1 });
  const [one] = (await phone.parts()).filter((p) => p.quantity === 25);
  expect(await partScans(phone.db, one.id)).toHaveLength(1);
  expect((await listIdeas(phone.db))[0].uses[0].partId).toBe(one.id);

  // Renaming one part into another that was just added elsewhere.
  await phone.online(false);
  await mac.scan({ value: '2k', quantity: 3 });
  await phone.edit((await phone.parts()).find((p) => p.value === '1k')!, { value: '2k' });
  await phone.online();
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.counts()).toEqual({ 'Resistor 10k': 25, 'Resistor 2k': 4 });
});

test('two parts a device already has can turn out to be one', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await mac.online();
  await phone.online();
  await mac.scan({ value: '1k', quantity: 20 });
  await settle(mac, phone);
  await phone.online(false);
  await phone.scan({ quantity: 5 });
  const [old, added] = [(await phone.parts()).find((p) => p.value === '1k')!, (await phone.parts()).find((p) => p.value === '10k')!];
  const use = (partId: number, role: string) => ({ partId, quantity: 2, role });
  await saveIdeas(phone.db, '', [{ title: 'Lamp', summary: '', difficulty: 'easy', hours: 1, uses: [use(old.id, 'LED'), use(added.id, 'pull-up')], missing: [], steps: [] }]);
  await mac.edit(await mac.find('Resistor'), { value: '10k' }); // it was misread
  await phone.online();
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.counts()).toEqual({ 'Resistor 10k': 25 });
  expect((await listIdeas(phone.db))[0].uses).toEqual([{ partId: old.id, quantity: 4, role: 'LED, pull-up' }]);
  expect(await partScans(phone.db, old.id)).toMatchObject([{ quantity: 5 }]);
});

test('a synced copy that is only partly there never deletes parts', async () => {
  const c = cloud();
  const mac = await device(c);
  await mac.online();
  await mac.scan({ quantity: 20 });
  mac.account.halfRebuilt();
  await mac.sync.settled();
  await mac.restart();
  expect(await mac.counts()).toEqual({ 'Resistor 10k': 20 });
  await mac.online();
  expect(await mac.counts()).toEqual({ 'Resistor 10k': 20 });
});

test('two inventories that overlap ask first, and nothing moves until then', async () => {
  for (const how of ['same', 'add'] as const) {
    const c = cloud();
    const mac = await device(c);
    await mac.scan({ quantity: 20, notes: 'Drawer 2' }, { name: 'LED', category: 'LED', value: null, quantity: 9 });
    await mac.online();
    const phone = await device(c);
    await phone.scan({ quantity: 25 }, { name: 'LED', category: 'LED', value: null, quantity: 4 }, { name: 'Fan', value: null, quantity: 1 });
    const before = await phone.counts();
    await phone.online();
    expect(phone.sync.state().inBoth).toBe(2);
    expect(await phone.counts()).toEqual(before);
    expect(c.log).toHaveLength(1);
    await phone.restart(); // still waiting for the answer
    expect(phone.sync.state().inBoth).toBe(2);
    await phone.sync.join(how);
    await settle(mac, phone);
    expect(phone.sync.state()).toEqual({ inBoth: 0, error: null });
    for (const d of [mac, phone]) {
      expect(await d.counts()).toEqual(how === 'same' ? { 'Resistor 10k': 25, 'LED null': 9, 'Fan null': 1 } : { 'Resistor 10k': 45, 'LED null': 13, 'Fan null': 1 });
      expect((await d.find('Resistor')).notes).toBe('Drawer 2');
    }
  }
});

test('signing out keeps the parts here and leaves the account alone', async () => {
  const c = cloud();
  const mac = await device(c);
  await mac.scan({ quantity: 20 });
  await mac.online();
  mac.account.signOut();
  await mac.sync.settled();
  await mac.edit(await mac.find('Resistor'), { quantity: 1 });
  expect(await mac.counts()).toEqual({ 'Resistor 10k': 1 });
  expect(c.parts()).toMatchObject([{ quantity: 20 }]);
  expect(c.log).toHaveLength(1);
});

test('a change written down but not handed over before a crash is sent once', async () => {
  const c = cloud();
  const mac = await device(c);
  await mac.online();
  await mac.scan({ quantity: 20 });
  const { change } = mac.account;
  mac.account.change = (x) => {
    change(x);
    throw new Error('crash');
  };
  await mac.edit(await mac.find('Resistor'), { quantity: 15 });
  expect(mac.sync.state().error).toBe('crash');
  mac.account.change = change;
  await mac.restart();
  await settle(mac);
  expect(mac.sync.state().error).toBeNull();
  expect(await mac.counts()).toEqual({ 'Resistor 10k': 15 });
  expect(c.parts()).toMatchObject([{ quantity: 15 }]);
});

const seeds = process.env.SEED ? [Number(process.env.SEED)] : Array.from({ length: 16 }, (_, i) => i + 1);
test.each(seeds)('random edits, restarts and lost connections end the same everywhere (seed %i)', async (seed) => {
  let s = seed * 7919;
  const roll = (n: number) => ((s = (s * 48271) % 2147483647), s % n);
  const c = cloud();
  const devices = [await device(c), await device(c), await device(c)];
  for (const d of devices) await d.online();
  const destructive = seed % 2 === 0;
  let total = 0;
  for (let i = 0; i < 80; i++) {
    const d = devices[roll(3)];
    const all = await d.parts();
    const p = all[roll(all.length || 1)];
    const what = roll(destructive ? 9 : 6);
    if (what < 2 || !p) {
      const quantity = 1 + roll(9);
      total += quantity;
      await d.scan({ value: `${roll(6)}k`, quantity });
    } else if (what === 2) {
      total += 3;
      await d.edit(p, { quantity: p.quantity + 3, notes: `Box ${roll(9)}` });
    } else if (what === 3) await d.restart();
    else if (what < 6) await d.online(roll(2) === 0);
    else if (what === 6) await d.remove(p);
    else if (what === 7) await d.edit(p, { value: `${roll(6)}k` }).catch((e) => expect(String(e)).toContain('Another part'));
    else await d.edit(p, { quantity: Math.max(0, p.quantity - roll(9)) });
  }
  for (const d of devices) await d.online();
  await settle(...devices);
  const cloudSide = Object.fromEntries(c.parts().map((p) => [p.key, [p.quantity, p.notes]]));
  for (const d of devices) {
    expect(d.sync.state().error).toBeNull();
    const rows = await d.db.getAllAsync<{ key: string; quantity: number; notes: string | null }>('SELECT key, quantity, notes FROM parts');
    expect(Object.fromEntries(rows.map((p) => [p.key, [p.quantity, p.notes]]))).toEqual(cloudSide);
    expect(await d.db.getAllAsync('SELECT * FROM sync_outbox')).toEqual([]);
    expect(await d.db.getAllAsync('SELECT id FROM scan_items WHERE part_id NOT IN (SELECT id FROM parts)')).toEqual([]);
  }
  if (!destructive) expect(c.parts().reduce((n, p) => n + p.quantity, 0)).toBe(total); // every count once
});
