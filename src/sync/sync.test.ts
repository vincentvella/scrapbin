// tidesync tests the syncing itself; this covers how Scrapbin's inventory follows it, on several devices at once.
import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate as migrateSynced } from 'drizzle-orm/bun-sqlite/migrator';
import { join } from 'node:path';
import type { SyncDb } from 'tidesync';

import { openDb } from '../../server/sqlite';
import { createScan, deleteIdea, deletePart, getGuide, listIdeas, listParts, migrate, partScans, rateIdea, saveGuide, saveIdeas, saveScan, setScanAnalyzed, updateIdea, updatePart, type Part, type ReviewItem, type SavedIdea } from '../lib/db';
import type { Idea } from '../lib/ideas';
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
    ideas: () => everything(main).ideas,
    account(user = 'vince') {
      let db = syncedDb();
      let seen = 0;
      let pending: Change[] = [];
      let who: string | null = user;
      let online = false;
      const listeners = new Set<() => void>();
      const changed = () => listeners.forEach((l) => l());
      const it = {
        state: () => ({ signedIn: !!who, user: who, email: null, status: online ? ('live' as const) : ('offline' as const), waiting: pending.length }),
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
        signIn() {
          who = user;
          it.go(true);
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
    /** Brainstormed and kept. */
    async keep(title: string, uses: Idea['uses'] = []) {
      await saveIdeas(db, 'for my desk', [{ title, summary: 'Glows', difficulty: 'easy', hours: 1.5, uses, missing: [{ name: 'Fuse', quantity: 1, why: 'Safety' }], steps: ['Solder it'] }]);
      const { id } = (await listIdeas(db)).find((i) => i.title === title && !i.saved)!;
      await rateIdea(db, id, true, null);
      await sync.settled();
    },
    idea: async (title: string) => (await listIdeas(db)).find((i) => i.title === title)!,
    async refine({ id, title, summary, difficulty, hours, uses, missing, steps }: SavedIdea, change: Partial<Idea>) {
      await updateIdea(db, id, { title, summary, difficulty, hours, uses, missing, steps, ...change });
      await sync.settled();
    },
    async guide(idea: SavedIdea, guide: object) {
      await saveGuide(db, idea, guide);
      await sync.settled();
    },
    /** Saved ideas as they read, with parts by name, so devices can be compared. */
    async projects() {
      const names = new Map((await listParts(db, '')).map((p) => [p.id, `${p.name} ${p.value}`]));
      const saved = (await listIdeas(db)).filter((i) => i.saved);
      const read = await Promise.all(saved.map(async ({ id, uses, ...i }) => ({ ...i, uses: uses.map((u) => ({ ...u, partId: names.get(u.partId) ?? null })), guide: await getGuide(db, id) })));
      return read.sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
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
  expect((await listIdeas(phone.db))[0].uses).toEqual([use(old.id, 'LED'), use(old.id, 'pull-up')]);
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

test('kept ideas and their guides follow the parts they use; drafts stay', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await phone.scan({ name: 'Fan', value: null }, { quantity: 4 }); // so its number ids differ
  await mac.scan({ quantity: 20 });
  const resistor = (await mac.find('Resistor')).id;
  await mac.keep('Lamp', [{ partId: resistor, quantity: 2, role: 'pull-up' }, { partId: 999, quantity: 1, role: 'deleted since' }]);
  await saveIdeas(mac.db, '', [{ title: 'Draft', summary: '', difficulty: 'easy', hours: 1, uses: [], missing: [], steps: [] }]);
  await mac.guide(await mac.idea('Lamp'), { title: 'Lamp board', steps: [{ text: 'One' }] });
  await mac.online();
  await phone.online();
  await phone.sync.join('add');
  await settle(mac, phone);
  expect(await phone.projects()).toEqual(await mac.projects());
  expect(await phone.projects()).toMatchObject([{ title: 'Lamp', request: 'for my desk', hasGuide: true, uses: [{ partId: 'Resistor 10k' }, { partId: null }] }]);
  expect(await listIdeas(phone.db)).toHaveLength(1);

  // Deleting a part the idea uses changes nothing about the idea, so its guide stays.
  const sent = c.log.length;
  await mac.remove(await mac.find('Resistor'));
  await settle(mac, phone);
  expect(c.log).toHaveLength(sent + 1);
  expect((await phone.idea('Lamp')).hasGuide).toBe(true);

  await phone.refine(await phone.idea('Lamp'), { title: 'Lantern' }); // which drops the guide
  await settle(mac, phone);
  expect(await mac.projects()).toMatchObject([{ title: 'Lantern', hasGuide: false }]);
  await mac.online(false);
  await deleteIdea(phone.db, (await phone.idea('Lantern')).id);
  await mac.refine(await mac.idea('Lantern'), { summary: 'Brighter' });
  await mac.online();
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.projects()).toEqual([]);
  expect(await mac.idea('Draft')).toBeDefined();
});

test('an idea never takes up a new part that got a deleted one\'s number', async () => {
  const mac = await device(cloud()); // not even signed in
  await mac.scan({ quantity: 1 });
  const old = await mac.find('Resistor');
  await mac.keep('Lamp', [{ partId: old.id, quantity: 1, role: 'pull-up' }]);
  await mac.remove(old);
  await mac.scan({ name: 'Fan', value: null });
  expect((await mac.find('Fan')).id).toBe(old.id);
  expect((await mac.idea('Lamp')).uses[0].partId).toBe(0);
});

test('a guide made for an idea that was reworked elsewhere never lands on the new version', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await mac.online();
  await phone.online();
  await mac.keep('Lamp');
  await settle(mac, phone);
  const before = await mac.idea('Lamp');
  await mac.online(false);
  await mac.guide(before, { title: 'Old', steps: [] });
  await phone.refine(await phone.idea('Lamp'), { steps: ['Glue it'] });
  await mac.online();
  await settle(mac, phone);
  for (const d of [mac, phone]) expect(await d.projects()).toMatchObject([{ steps: ['Glue it'], guide: null }]);
  await expect(saveGuide(mac.db, before, {})).rejects.toThrow('changed on another device'); // still being made when the rework arrived
  await mac.guide(await mac.idea('Lamp'), { title: 'New', steps: [] });
  await settle(mac, phone);
  expect((await phone.projects())[0].guide).toContain('New');
});

test('a guide too big to send stays here and holds nothing else up', async () => {
  const c = cloud();
  const [mac, phone] = [await device(c), await device(c)];
  await mac.online();
  await phone.online();
  await mac.keep('Lamp');
  await mac.guide(await mac.idea('Lamp'), { title: 'x'.repeat(MAX.guide) });
  await mac.scan({ quantity: 3 });
  await settle(mac, phone);
  expect((await mac.idea('Lamp')).hasGuide).toBe(true);
  expect((await phone.idea('Lamp')).hasGuide).toBe(false);
  expect(await phone.counts()).toEqual({ 'Resistor 10k': 3 });
});

test('signing out and back in finds the same ideas, and keeps both versions of one that changed', async () => {
  const c = cloud();
  const mac = await device(c);
  await mac.online();
  await mac.keep('Lamp');
  await mac.keep('Clock');
  await mac.guide(await mac.idea('Clock'), { title: 'Clock board' });
  const before = await mac.projects();
  mac.account.signOut();
  await mac.sync.settled();
  expect(await mac.projects()).toEqual(before);
  await mac.refine(await mac.idea('Lamp'), { title: 'Lantern' });
  mac.account.signIn();
  await settle(mac);
  expect(mac.sync.state().error).toBeNull();
  expect((await mac.projects()).map((p) => p.title).sort()).toEqual(['Clock', 'Lamp', 'Lantern']);
  expect((await mac.idea('Clock')).hasGuide).toBe(true);
  expect(c.ideas()).toHaveLength(3);
});

test('a copy of an inventory from before it synced finds its ideas in the account instead of adding them again', async () => {
  const c = cloud();
  const mac = await device(c);
  await mac.scan({ quantity: 5 });
  const uses = [{ partId: (await mac.find('Resistor')).id, quantity: 2, role: 'pull-up' }];
  for (const title of ['Lamp', 'Clock', 'Radio', 'Fan']) await mac.keep(title, uses);
  await mac.guide(await mac.idea('Clock'), { title: 'Clock board' });
  await mac.guide(await mac.idea('Radio'), { title: 'Radio board' });
  const copy = await device(c);
  await copy.scan({ quantity: 5 });
  for (const i of await mac.db.getAllAsync<Record<'request' | 'idea_json' | 'created_at' | 'guide_json', string | null>>('SELECT * FROM ideas ORDER BY id'))
    await copy.db.runAsync('INSERT INTO ideas (request, idea_json, created_at, saved, guide_json) VALUES (?, ?, ?, 1, ?)', i.request, i.idea_json, i.created_at, i.guide_json);
  await copy.guide(await copy.idea('Lamp'), { title: 'Lamp board' }); // only here
  await copy.guide(await copy.idea('Radio'), { title: 'Another radio board' }); // not the account's
  await copy.refine(await copy.idea('Fan'), { summary: 'Blows' });
  await mac.online();
  await copy.online();
  await copy.sync.join('same');
  await settle(mac, copy);
  expect(copy.sync.state()).toEqual({ inBoth: 0, error: null });
  const projects = await mac.projects();
  expect(await copy.projects()).toEqual(projects);
  expect(projects.map((p) => p.title).sort()).toEqual(['Clock', 'Fan', 'Fan', 'Lamp', 'Radio', 'Radio']);
  expect((await mac.idea('Lamp')).hasGuide).toBe(true);
  expect(await copy.counts()).toEqual({ 'Resistor 10k': 5 });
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
    const saved = (await listIdeas(d.db)).filter((x) => x.saved);
    const idea = saved[roll(saved.length || 1)];
    const did = roll(8);
    if (did === 0) await d.keep(`Idea ${i}`, p ? [{ partId: p.id, quantity: 1 + roll(3), role: 'part' }] : []);
    else if (did === 1 && idea) await d.refine(idea, { summary: `Take ${i}` });
    else if (did === 2 && idea) await d.guide(idea, { title: `Made from ${idea.summary}` });
    else if (did === 3 && idea && destructive) {
      await deleteIdea(d.db, idea.id);
      await d.sync.settled();
    }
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
  const [first, ...rest] = await Promise.all(devices.map((d) => d.projects()));
  for (const other of rest) expect(other).toEqual(first);
  for (const p of first) if (p.guide) expect(JSON.parse(p.guide).title).toBe(`Made from ${p.summary}`);
  if (!destructive) expect(first.flatMap((p) => p.uses.filter((u) => !u.partId))).toEqual([]); // no idea lost a part
  if (!destructive) expect(c.parts().reduce((n, p) => n + p.quantity, 0)).toBe(total); // every count once
});
