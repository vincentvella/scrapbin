// Scrapbin's local server for the Mac app: owns the SQLite inventory (the phone app's exact SQL)
// and identifies parts through `claude -p`. The desktop app starts it, passes SCRAPBIN_TOKEN,
// and reads the port from the `SCRAPBIN_PORT <n>` line on stdout. Binds 127.0.0.1 only.
import { existsSync, mkdirSync, unlinkSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, normalize } from 'node:path';

import * as db from '../src/lib/db';
import { BOARDS, type BoardName } from '../src/lib/guide';
import { inventoryText, parseIdeas, tasteText } from '../src/lib/ideas';
import { CATEGORIES, parseDetectedParts, type Category } from '../src/lib/parts';
import { actionSchema } from '../src/sync/actions';
import { macAnalytics } from './analytics';
import { brainstormIdeas, identifyParts, refineIdea } from './claude';
import { partPng, type Scheme } from './drawing';
import { stepPng, viewGuide, writeGuide } from './guide';
import { openDb } from './sqlite';
import { macSync } from './sync';

const TOKEN = process.env.SCRAPBIN_TOKEN;
if (!TOKEN) {
  console.error('SCRAPBIN_TOKEN is required');
  process.exit(1);
}
const DATA = process.env.SCRAPBIN_DATA ?? join(homedir(), 'Library/Application Support/Scrapbin');
const IDLE_EXIT_MS = Number(process.env.SCRAPBIN_IDLE_MS ?? 60_000); // the app pings; exit once it's gone
const MODEL = 'claude-code';
const SCREENS = ['overview', 'account', 'brainstorm', 'idea', 'scan', 'part'];

mkdirSync(join(DATA, 'scans'), { recursive: true });
const sql = openDb(join(DATA, 'scrapbin.db'));
await db.migrate(sql);
const sync = await macSync(DATA, sql);
const analytics = macAnalytics(DATA);

const abs = (rel: string) => join(DATA, rel);
const json = (data: unknown, status = 200) => Response.json(data, { status });
const fail = (error: string, status = 400) => json({ error }, status);

/** Copy any image macOS can read (jpg, png, heic…) into the data folder as a ≤1568px JPEG. */
function storePhoto(src: string) {
  if (!existsSync(src)) throw new Error(`No file at ${src}`);
  const rel = `scans/${Date.now()}.jpg`;
  const r = Bun.spawnSync(['sips', '-s', 'format', 'jpeg', '-Z', '1568', src, '--out', abs(rel)]);
  if (r.exitCode !== 0 || !existsSync(abs(rel))) throw new Error('That file is not an image macOS can read.');
  return rel;
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);
const category = (v: unknown): Category => (CATEGORIES.includes(v as Category) ? (v as Category) : 'other');
const qty = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));

function reviewItems(body: unknown): db.ReviewItem[] {
  const items = (body as { items?: unknown })?.items;
  if (!Array.isArray(items)) throw new Error('items must be a list');
  return items.map((it) => ({
    name: str(it?.name) ?? '',
    category: category(it?.category),
    value: str(it?.value),
    package: str(it?.package),
    quantity: qty(it?.quantity),
    confidence: ['high', 'medium', 'low'].includes(it?.confidence) ? it.confidence : undefined,
    quantityIsEstimate: it?.quantityIsEstimate === true,
    notes: str(it?.notes),
    drawing: str(it?.drawing),
    target:
      Number.isInteger(it?.target?.partId) && ['add', 'set'].includes(it?.target?.mode)
        ? { partId: it.target.partId, mode: it.target.mode }
        : undefined,
  }));
}

/** Identify one scan's parts; a scan already being analyzed is joined, not run twice. */
const inflight = new Map<number, Promise<db.Scan | null>>();
function analyze(id: number) {
  let job = inflight.get(id);
  if (!job) {
    job = runAnalysis(id).finally(() => inflight.delete(id));
    inflight.set(id, job);
  }
  return job;
}

async function runAnalysis(id: number) {
  const scan = await db.getScan(sql, id);
  if (!scan) return null;
  if (scan.status === 'saved') throw new Error('This scan is already in your inventory.'); // re-analyzing would let it be saved twice
  try {
    const raw = await identifyParts(abs(scan.photo_path));
    parseDetectedParts(raw); // reject malformed output before storing it
    await db.setScanAnalyzed(sql, id, MODEL, raw);
    analytics?.capture('scan analyzed', { result: 'ok' });
  } catch (e) {
    analytics?.capture('scan analyzed', { result: 'failed' });
    await db.setScanFailed(sql, id, e instanceof Error ? e.message : String(e));
  }
  return db.getScan(sql, id);
}

// Brainstorms run in the background, like scans: POST /ideas starts one and
// answers at once; GET /ideas/jobs lists those still running and those that
// failed (kept until dismissed, so the error can be read). A finished one saves
// its ideas as drafts and leaves the list. Refining an idea (POST /ideas/:id/refine)
// is the same kind of job, with `ideaId` set and `request` holding the feedback. So is laying out
// its build guide (POST /ideas/:id/guide), with `request` naming the board.
type Brainstorm = { id: number; kind: 'ideas' | 'refine' | 'guide'; request: string; ideaId: number | null; started_at: string; error: string | null };
let brainstorms: Brainstorm[] = [];
let nextBrainstorm = 1;

function startJob(kind: Brainstorm['kind'], request: string, ideaId: number | null, work: () => Promise<void>) {
  const job: Brainstorm = { id: nextBrainstorm++, kind, request, ideaId, started_at: new Date().toISOString(), error: null };
  brainstorms.push(job);
  void work().then(
    () => (brainstorms = brainstorms.filter((j) => j.id !== job.id)),
    (e) => (job.error = e instanceof Error ? e.message : String(e)),
  );
  return job;
}

const startBrainstorm = (request: string) =>
  startJob('ideas', request, null, async () => {
    const parts = await db.listParts(sql, '');
    const ideas = parseIdeas(await brainstormIdeas(inventoryText(parts), request, tasteText(await db.listTaste(sql))), new Set(parts.map((p) => p.id)));
    if (!ideas.length) throw new Error('Claude came back without any usable ideas. Try again or reword the request.');
    await db.saveIdeas(sql, request, ideas);
  });

const startRefine = (id: number, feedback: string) =>
  startJob('refine', feedback, id, async () => {
    const current = (await db.listIdeas(sql)).find((i) => i.id === id);
    if (!current) throw new Error('That idea was deleted.');
    const { id: _, request: _r, created_at: _c, saved: _s, hasGuide: _g, ...idea } = current;
    const parts = await db.listParts(sql, '');
    const [revised] = parseIdeas(await refineIdea(inventoryText(parts), idea, feedback, tasteText(await db.listTaste(sql))), new Set(parts.map((p) => p.id)));
    if (!revised) throw new Error('Claude came back without a revised idea. Try again or reword the feedback.');
    await db.updateIdea(sql, id, revised);
  });

const running = (id: number) => brainstorms.find((j) => j.ideaId === id && !j.error);

const startGuide = (idea: db.SavedIdea, board: BoardName) =>
  startJob('guide', board, idea.id, async () => {
    const parts = new Map((await db.listParts(sql, '')).map((p) => [p.id, p]));
    const lines = [
      ...idea.uses.flatMap((u) => {
        const p = parts.get(u.partId);
        return p ? [`${p.name} | ${p.value ?? '-'} | ${p.package ?? '-'} | ${u.quantity} | ${u.role}`] : [];
      }),
      ...idea.missing.map((m) => `${m.name} (to buy) | - | - | ${m.quantity} | ${m.why}`),
    ];
    await db.saveGuide(sql, idea, await writeGuide(idea, lines.join('\n'), board));
  });

// Background queue: analyze pending scans oldest first, two at a time (Claude Code handles that fine,
// and it halves a batch's wait). A scan you open jumps the queue anyway.
const CONCURRENCY = 2;
let workers = 0;
function drainQueue() {
  while (workers < CONCURRENCY) {
    workers++;
    void queueWorker().finally(() => workers--);
  }
}

async function queueWorker() {
  for (;;) {
    // No await between this filter and analyze(), which marks the scan in flight, so two workers never pick the same scan.
    const next = (await db.unsavedScans(sql)).filter((s) => s.status === 'pending' && !inflight.has(s.id)).at(-1); // list is newest first
    if (!next) return;
    await analyze(next.id).catch(() => {}); // failures are recorded on the scan
  }
}

// The Basalt app ignores SIGTERM (so it can refuse to quit) and we inherit that; handle it so the app's kill() works.
for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, () => process.exit(0));

const TICK_MS = 5_000;
let lastSeen = Date.now();
let lastTick = Date.now();
setInterval(() => {
  const now = Date.now();
  // A tick far later than scheduled means the Mac slept: neither we nor the app ran, so don't count it as idle.
  if (now - lastTick > TICK_MS * 4) lastSeen = now;
  lastTick = now;
  if (now - lastSeen > IDLE_EXIT_MS) process.exit(0);
}, TICK_MS);

const server = Bun.serve({
  hostname: '127.0.0.1',
  port: Number(process.env.SCRAPBIN_PORT ?? 0),
  idleTimeout: 255, // seconds; an analyze request waits on Claude
  async fetch(req) {
    const url = new URL(req.url);
    // Photos are loaded by <Image>, which can't send headers, so they take the token as a query param.
    const token = req.headers.get('x-scrapbin-token') ?? (url.pathname.startsWith('/photos/') ? url.searchParams.get('token') : null);
    if (token !== TOKEN) return fail('unauthorized', 401);
    lastSeen = Date.now();

    if (url.pathname === '/ideas/jobs' && req.method === 'GET') return json(brainstorms);
    const dismiss = url.pathname.match(/^\/ideas\/jobs\/(\d+)$/);
    if (dismiss && req.method === 'DELETE') {
      brainstorms = brainstorms.filter((j) => j.id !== Number(dismiss[1]));
      return json({ ok: true });
    }

    const parts = url.pathname.split('/').filter(Boolean);
    const id = Number(parts[1]);
    const route = `${req.method} /${parts[0] ?? ''}${parts.length > 1 ? '/:id' : ''}${parts[2] ? `/${parts[2]}` : ''}`;
    try {
      switch (route) {
        case 'GET /ping':
          return json({ ok: true });
        case 'GET /usage': // whether anonymous usage is shared; null when it isn't set up
          return json(analytics && { on: analytics.isOn() });
        case 'PUT /usage': {
          const { on } = (await req.json()) as { on?: unknown };
          if (typeof on !== 'boolean') return fail('on must be true or false');
          analytics?.setOn(on);
          return json({ ok: true });
        }
        case 'POST /usage': {
          const screen = ((await req.json()) as { screen?: unknown }).screen;
          if (typeof screen !== 'string' || !SCREENS.includes(screen)) return fail('Unknown screen.');
          analytics?.capture('$screen', { $screen_name: screen });
          return json({ ok: true });
        }
        case 'GET /sync': // ?seen=<version> waits for something newer; null when sync isn't set up
          return json(sync && (url.searchParams.has('seen') ? await sync.next(Number(url.searchParams.get('seen'))) : sync.view()));
        case 'POST /sync': {
          if (!sync) return fail('Sync is not set up.', 404);
          const action = actionSchema.safeParse(await req.json());
          if (!action.success) return fail('Unknown sync action.');
          await sync.act(action.data);
          return json(sync.view());
        }
        case 'GET /parts':
          return json(await db.listParts(sql, url.searchParams.get('search') ?? ''));
        case 'GET /parts/:id':
          return json(await db.getPart(sql, id));
        case 'GET /parts/:id/scans':
          return json(await db.partScans(sql, id));
        case 'PUT /parts/:id': {
          const b = (await req.json()) as Record<string, unknown>;
          const name = str(b.name);
          if (!name) return fail('A part needs a name.');
          const edit = (p: Record<string, unknown>, called: string) => ({ id, name: called, category: category(p.category), value: str(p.value), package: str(p.package), quantity: qty(p.quantity), notes: str(p.notes), drawing: str(p.drawing) });
          const was = b.was as Record<string, unknown> | undefined;
          if (!was) return fail('Send the part as it was before the edit.');
          try {
            await db.updatePart(sql, edit(b, name), edit(was, str(was.name) ?? ''));
          } catch (e) {
            return fail(e instanceof Error ? e.message : String(e), 409);
          }
          return json(await db.getPart(sql, id));
        }
        case 'DELETE /parts/:id':
          await db.deletePart(sql, id);
          return json({ ok: true });
        case 'GET /scans':
          return json((await db.unsavedScans(sql)).map((s) => ({ ...s, analyzing: inflight.has(s.id) })));
        case 'POST /scans': {
          const path = str(((await req.json()) as { path?: unknown }).path);
          if (!path) return fail('path is required');
          const scanId = await db.createScan(sql, storePhoto(path), MODEL);
          drainQueue();
          return json(await db.getScan(sql, scanId));
        }
        case 'GET /scans/:id':
          return json(await db.getScan(sql, id));
        case 'POST /scans/:id/analyze':
          return json(await analyze(id));
        case 'POST /scans/:id/save':
          await db.saveScan(sql, id, reviewItems(await req.json()));
          analytics?.capture('scan saved', {});
          return json(await db.getScan(sql, id));
        case 'GET /ideas':
          return json(await db.listIdeas(sql));
        case 'POST /ideas': {
          const request = str(((await req.json()) as { request?: unknown }).request) ?? '';
          if (!(await db.listParts(sql, '')).length) return fail('Your inventory is empty. Scan some parts first.');
          analytics?.capture('ideas requested', {});
          return json(startBrainstorm(request), 202);
        }
        case 'POST /ideas/:id/rate': {
          const b = (await req.json()) as { liked?: unknown; note?: unknown };
          if (typeof b.liked !== 'boolean') return fail('liked must be true or false');
          await db.rateIdea(sql, id, b.liked, str(b.note));
          if (b.liked) analytics?.capture('idea saved', {});
          return json({ ok: true });
        }
        case 'GET /taste':
          return json(await db.listTaste(sql));
        case 'POST /taste': {
          const note = str(((await req.json()) as { note?: unknown }).note);
          if (!note) return fail('Write the note first.');
          await db.addTasteNote(sql, note);
          return json({ ok: true });
        }
        case 'DELETE /taste/:id':
          await db.deleteTaste(sql, id);
          return json({ ok: true });
        case 'POST /ideas/:id/refine': {
          const feedback = str(((await req.json()) as { feedback?: unknown }).feedback);
          if (!feedback) return fail('Say what should change.');
          if (running(id)) return fail('Claude is already working on this idea. Wait for it to finish.', 409); // a guide must match the idea it was made from
          return json(startRefine(id, feedback), 202);
        }
        case 'POST /ideas/:id/guide': {
          const { board } = (await req.json()) as { board?: unknown };
          if (typeof board !== 'string' || !Object.hasOwn(BOARDS, board)) return fail('Choose a board.');
          const idea = (await db.listIdeas(sql)).find((i) => i.id === id);
          if (!idea) return fail('That idea was deleted.', 404);
          if (running(id)) return fail('Claude is already working on this idea. Wait for it to finish.', 409);
          analytics?.capture('guide requested', {});
          return json(startGuide(idea, board as BoardName), 202);
        }
        case 'GET /ideas/:id/guide': {
          const guide = await db.getGuide(sql, id);
          return guide ? json(viewGuide(guide)) : fail('This idea has no build guide yet.', 404);
        }
        case 'DELETE /ideas/:id':
          await db.deleteIdea(sql, id);
          return json({ ok: true });
        case 'DELETE /scans/:id': {
          const scan = await db.getScan(sql, id);
          await db.deleteScan(sql, id);
          if (scan && existsSync(abs(scan.photo_path))) unlinkSync(abs(scan.photo_path));
          return json({ ok: true });
        }
      }
      // /photos/guides/<idea>/<step>-<light|dark>.png, under /photos so <Image> may load it.
      const picture = url.pathname.match(/^\/photos\/guides\/(\d+)\/(\d+)-(light|dark)\.png$/);
      if (req.method === 'GET' && picture) {
        const guide = await db.getGuide(sql, Number(picture[1]));
        if (!guide) return fail('not found', 404);
        return new Response(await stepPng(guide, Number(picture[2]), picture[3] as Scheme), { headers: { 'content-type': 'image/png' } });
      }
      // /photos/drawings/<light|dark>.png?drawing=<a Drawing as JSON>
      const scheme = url.pathname.match(/^\/photos\/drawings\/(light|dark)\.png$/)?.[1];
      if (req.method === 'GET' && scheme) {
        return new Response(await partPng(url.searchParams.get('drawing') ?? '', scheme as Scheme), { headers: { 'content-type': 'image/png' } });
      }
      if (req.method === 'GET' && parts[0] === 'photos') {
        const rel = normalize(parts.slice(1).join('/'));
        if (!rel.startsWith('scans/')) return fail('not found', 404); // also blocks ../ escapes
        return new Response(Bun.file(abs(rel)));
      }
      return fail('not found', 404);
    } catch (e) {
      return fail(e instanceof Error ? e.message : String(e), 500);
    }
  },
});

console.log(`SCRAPBIN_PORT ${server.port}`);
analytics?.capture('Application Opened', {}); // the app starts one server per launch
drainQueue(); // pick up anything left pending last time
