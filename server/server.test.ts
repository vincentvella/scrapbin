import { afterAll, beforeAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Drives the real server process with a fake `claude` and a throwaway data folder.
const dir = mkdtempSync(join(tmpdir(), 'scrapbin-server-'));
const TOKEN = 'test-token';
let proc: ReturnType<typeof Bun.spawn>;
let base = '';
// Stands in for PostHog.
const counted: any[] = [];
const posthog = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: async (req) => (counted.push(...((await req.json()) as any).batch), Response.json({ results: {} })) });

beforeAll(async () => {
  const fake = join(dir, 'fake-claude');
  const out = { structured_output: { parts: [{ name: 'NE555 timer', category: 'IC', value: null, package: 'DIP-8', quantity: 2, quantityIsEstimate: false, confidence: 'high', notes: null }] } };
  const ideas = { structured_output: { ideas: [{ title: 'Blinky', summary: 'Blinks.', difficulty: 'easy', hours: 1, uses: [{ partId: 1, quantity: 1, role: 'timer' }, { partId: 42, quantity: 1, role: 'made up' }], missing: [], steps: ['Wire it'] }] } };
  const guide = { structured_output: { title: 'Blinky', devices: [{ id: 'Pump', kind: 'other', name: 'Water pump', pads: ['+'] }], nets: [['R1.1', '@Pump +']], steps: [{ text: 'Fit the resistor.', add: [{ id: 'R1', kind: 'resistor', value: '1k', size: null, color: null, holes: ['c2', 'c6'] }, { id: 'W1', kind: 'wire', value: null, size: null, color: 'red', holes: ['a2', '@Pump +'] }] }, { text: 'Join them.', add: [{ id: 'T1', kind: 'trace', value: null, size: null, color: null, holes: ['a2', 'c2'] }] }] } };
  // Answers brainstorms (their schema mentions "ideas") and photo scans differently; a scan takes 1s, longer than an upload,
  // so a batch's analyses overlap.
  writeFileSync(fake, `#!/bin/sh\ncase "$*" in *'Revise this'*) echo '{"structured_output":{"ideas":[{"title":"Blinky v2","summary":"Blinks faster.","difficulty":"easy","hours":1,"uses":[],"missing":[],"steps":["Swap the cap"]}]}}';; *'step-by-step guide'*) echo '${JSON.stringify(guide)}';; *'nothing usable'*) echo '{"structured_output":{"ideas":[]}}';; *'"ideas"'*) echo '${JSON.stringify(ideas)}';; *) sleep 1; echo '${JSON.stringify(out)}';; esac\n`);
  chmodSync(fake, 0o755);
  // A real image for sips to convert.
  Bun.spawnSync(['sips', '-s', 'format', 'png', '/System/Library/Desktop Pictures/Mac Blue.heic', '--out', join(dir, 'in.png')]);

  // shortcut: fixed random port + polling, because reading the child's stdout under `bun test` (1.3.1) ends early.
  const port = 40000 + Math.floor(Math.random() * 20000);
  proc = Bun.spawn(['bun', join(import.meta.dir, 'server.ts')], {
    env: { ...process.env, SCRAPBIN_TOKEN: TOKEN, SCRAPBIN_DATA: join(dir, 'data'), SCRAPBIN_CLAUDE: fake, SCRAPBIN_PORT: String(port), EXPO_PUBLIC_POSTHOG_KEY: 'phc_test', EXPO_PUBLIC_POSTHOG_HOST: `http://127.0.0.1:${posthog.port}` },
    stdout: 'ignore',
  });
  base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 50; i++) {
    const ok = await fetch(`${base}/ping`, { headers: { 'x-scrapbin-token': TOKEN } }).then((r) => r.ok, () => false);
    if (ok) return;
    await Bun.sleep(100);
  }
  throw new Error('server did not start');
});
afterAll(() => {
  proc.kill();
  void posthog.stop(true);
});

const call = (path: string, init: RequestInit = {}) =>
  fetch(base + path, { ...init, headers: { 'x-scrapbin-token': TOKEN, 'content-type': 'application/json', ...init.headers } });

const body = (r: Promise<Response>): Promise<any> => r.then((x) => x.json());

test('rejects requests without the token', async () => {
  expect((await fetch(`${base}/parts`)).status).toBe(401);
});

test('photo in, analyze, save, inventory out', async () => {
  const scan = await body(call('/scans', { method: 'POST', body: JSON.stringify({ path: join(dir, 'in.png') }) }));
  expect(scan.status).toBe('pending');
  expect((await fetch(`${base}/photos/${scan.photo_path}?token=${TOKEN}`)).headers.get('content-type')).toContain('image/jpeg');
  for (const escape of ['/photos/../scrapbin.db', '/photos/scans/..%2Fscrapbin.db', '/photos/scans/%2e%2e/scrapbin.db']) {
    expect((await fetch(`${base}${escape}?token=${TOKEN}`)).status).not.toBe(200);
  }

  const analyzed = await body(call(`/scans/${scan.id}/analyze`, { method: 'POST' }));
  expect(analyzed.status).toBe('analyzed');
  const items = JSON.parse(analyzed.raw_json).parts;
  await call(`/scans/${scan.id}/save`, { method: 'POST', body: JSON.stringify({ items }) });

  const parts = await body(call('/parts'));
  expect(parts).toMatchObject([{ name: 'NE555 timer', quantity: 2 }]);
  const edited = await body(call(`/parts/${parts[0].id}`, { method: 'PUT', body: JSON.stringify({ ...parts[0], quantity: 5, was: parts[0] }) }));
  expect(edited.quantity).toBe(5);
  expect(await body(call('/scans'))).toHaveLength(0);
  const again = await call(`/scans/${scan.id}/analyze`, { method: 'POST' });
  expect(again.status).toBe(500); // a saved scan can't be re-analyzed (and so re-saved)
});

test('a part drawing is a PNG, and nonsense is refused', async () => {
  const get = (drawing: string) => fetch(`${base}/photos/drawings/dark.png?token=${TOKEN}&drawing=${encodeURIComponent(drawing)}`);
  const png = await get(JSON.stringify({ part: { kind: 'led', color: 'red' } }));
  expect(png.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await png.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]));
  expect((await get('{"part":{"kind":"nope"}}')).status).toBe(500);
  expect((await get('')).status).toBe(500);
});

test('a bad path fails cleanly', async () => {
  const r = await call('/scans', { method: 'POST', body: JSON.stringify({ path: join(dir, 'missing.jpg') }) });
  expect(r.status).toBe(500);
  expect(((await r.json()) as any).error).toContain('No file');
});

test('a brainstorm runs in the background, saves its ideas as drafts, and they can be refined, rated and deleted', async () => {
  const job = await body(call('/ideas', { method: 'POST', body: JSON.stringify({ request: 'something blinky' }) }));
  expect(job).toMatchObject({ request: 'something blinky', error: null });
  // Answered before Claude finished: the job is listed as running.
  expect((await body(call('/ideas/jobs'))).map((j: { id: number }) => j.id)).toContain(job.id);

  let list: any[] = [];
  for (let i = 0; i < 100 && !list.length; i++) {
    list = await body(call('/ideas'));
    if (!list.length) await Bun.sleep(50);
  }
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ title: 'Blinky', request: 'something blinky', saved: false });
  expect(list[0].uses).toEqual([{ partId: 1, quantity: 1, role: 'timer' }]); // the invented part #42 is dropped
  expect(await body(call('/ideas/jobs'))).toEqual([]); // done, so gone

  expect((await call(`/ideas/${list[0].id}/refine`, { method: 'POST', body: JSON.stringify({ feedback: ' ' }) })).status).toBe(400);
  const refine = await body(call(`/ideas/${list[0].id}/refine`, { method: 'POST', body: JSON.stringify({ feedback: 'faster' }) }));
  expect(refine).toMatchObject({ ideaId: list[0].id, request: 'faster', error: null });
  for (let i = 0; i < 100 && (await body(call('/ideas/jobs'))).length; i++) await Bun.sleep(50);
  const [revised] = await body(call('/ideas'));
  expect(revised).toMatchObject({ id: list[0].id, title: 'Blinky v2', request: 'something blinky', saved: false }); // same idea, new content

  // A build guide: checked, stored, drawn as PNGs, and dropped when the idea changes.
  const [{ id }] = list;
  const jobsDone = async () => { for (let i = 0; i < 100 && (await body(call('/ideas/jobs'))).some((j: { error: string | null }) => !j.error); i++) await Bun.sleep(50); };
  const make = (board: string) => call(`/ideas/${id}/guide`, { method: 'POST', body: JSON.stringify({ board }) });
  expect((await call(`/ideas/${id}/guide`)).status).toBe(404);
  expect((await make('toString')).status).toBe(400);
  expect(await body(make('perf4x6'))).toMatchObject({ kind: 'guide', ideaId: id, error: null });
  expect((await make('perf4x6')).status).toBe(409); // one at a time
  expect((await call(`/ideas/${id}/refine`, { method: 'POST', body: JSON.stringify({ feedback: 'x' }) })).status).toBe(409);
  await jobsDone();
  expect(await body(call('/ideas/jobs'))).toEqual([]);
  expect((await body(call('/ideas')))[0].hasGuide).toBe(true);
  const guide = await body(call(`/ideas/${id}/guide`));
  expect(guide).toMatchObject({ title: 'Blinky', board: '4×6 cm perfboard', steps: [{ text: 'Fit the resistor.' }, { text: 'Join them.' }] });
  expect(guide.needs).toContain('1× Water pump');
  const png = await fetch(`${base}/photos/guides/${id}/1-dark.png?token=${TOKEN}`);
  expect(png.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await png.arrayBuffer()).slice(1, 4)).toEqual(new Uint8Array([80, 78, 71]));
  expect((await fetch(`${base}/photos/guides/${id}/1-dark.png`)).status).toBe(401);
  await call(`/ideas/${id}/refine`, { method: 'POST', body: JSON.stringify({ feedback: 'again' }) });
  await jobsDone();
  expect((await body(call('/ideas')))[0].hasGuide).toBe(false);

  await call(`/ideas/${list[0].id}/rate`, { method: 'POST', body: JSON.stringify({ liked: true, note: 'love blinkies' }) });
  expect((await body(call('/ideas')))[0].saved).toBe(true);
  expect(await body(call('/taste'))).toMatchObject([{ liked: true, idea: 'Blinky v2: Blinks faster.', note: 'love blinkies' }]);
  await call(`/ideas/${list[0].id}`, { method: 'DELETE' });
  expect(await body(call('/ideas'))).toHaveLength(0);
});

test('thumbs down drops the idea and remembers why; notes can be added and removed', async () => {
  await call('/ideas', { method: 'POST', body: JSON.stringify({ request: '' }) });
  let list: any[] = [];
  for (let i = 0; i < 100 && !list.length; i++) {
    list = await body(call('/ideas'));
    if (!list.length) await Bun.sleep(50);
  }
  await call(`/ideas/${list[0].id}/rate`, { method: 'POST', body: JSON.stringify({ liked: false, note: 'too simple' }) });
  expect(await body(call('/ideas'))).toHaveLength(0);
  expect((await call('/taste', { method: 'POST', body: JSON.stringify({ note: ' ' }) })).status).toBe(400);
  await call('/taste', { method: 'POST', body: JSON.stringify({ note: 'no soldering iron' }) });
  const taste = await body(call('/taste'));
  expect(taste.slice(0, 2)).toMatchObject([{ liked: null, note: 'no soldering iron' }, { liked: false, note: 'too simple' }]);
  await call(`/taste/${taste[0].id}`, { method: 'DELETE' });
  expect(await body(call('/taste'))).toHaveLength(taste.length - 1);
});


test('a batch of photos is analyzed in the background, two at a time', async () => {
  const ids: number[] = [];
  for (let i = 0; i < 5; i++) ids.push((await body(call('/scans', { method: 'POST', body: JSON.stringify({ path: join(dir, 'in.png') }) }))).id);
  let scans: { id: number; status: string; analyzing: boolean }[] = [];
  let mostAtOnce = 0;
  for (let i = 0; i < 200; i++) {
    scans = (await body(call('/scans'))).filter((s: { id: number }) => ids.includes(s.id));
    mostAtOnce = Math.max(mostAtOnce, scans.filter((s) => s.analyzing).length);
    if (scans.every((s) => s.status === 'analyzed')) break;
    await Bun.sleep(50);
  }
  expect(scans.map((s) => s.status)).toEqual(Array(5).fill('analyzed')); // nobody called /analyze
  expect(mostAtOnce).toBe(2);
});

test('a brainstorm that finds nothing stays listed with its error until dismissed', async () => {
  const job = await body(call('/ideas', { method: 'POST', body: JSON.stringify({ request: 'nothing usable' }) }));
  let jobs: any[] = [];
  for (let i = 0; i < 100; i++) {
    jobs = await body(call('/ideas/jobs'));
    if (jobs.find((j) => j.id === job.id)?.error) break;
    await Bun.sleep(50);
  }
  expect(jobs.find((j) => j.id === job.id)?.error).toContain('without any usable ideas');
  await call(`/ideas/jobs/${job.id}`, { method: 'DELETE' });
  expect((await body(call('/ideas/jobs'))).find((j: { id: number }) => j.id === job.id)).toBeUndefined();
});

test('counts usage without saying what was used, until it is turned off', async () => {
  const screen = (name: string) => call('/usage', { method: 'POST', body: JSON.stringify({ screen: name }) });
  expect((await screen('part 12')).status).toBe(400);
  expect((await screen('part')).status).toBe(200);
  await Bun.sleep(200);
  expect(counted.map((e) => e.event)).toEqual(expect.arrayContaining(['Application Opened', 'scan analyzed', 'scan saved', 'ideas requested', '$screen']));
  expect(new Set(counted.map((e) => e.distinct_id)).size).toBe(1);
  expect(JSON.stringify(counted)).not.toMatch(/NE555|Blinky|scans\//);

  await call('/usage', { method: 'PUT', body: JSON.stringify({ on: false }) });
  expect(await body(call('/usage'))).toEqual({ on: false });
  const before = counted.length;
  await screen('idea');
  await Bun.sleep(200);
  expect(counted.length).toBe(before);
});
