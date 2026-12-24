// Build guides: Claude lays the circuit out, soldermate checks and draws it, macOS turns the drawing into a PNG
// (the Mac app can't show SVG).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GUIDE_SCHEMA, describe, guidePrompt, partsList, readGuide, themes, underside, type Guide } from 'soldermate';
import { stepSvg } from 'soldermate/static';

import type { SavedIdea } from '../src/lib/db';
import { BOARDS, type BoardName, type GuideView } from '../src/lib/guide';
import { runClaude } from './claude';

const TRIES = 4;

/** A checked guide for the idea's electronics. `parts` lists what the idea uses, one per line. */
export async function writeGuide(idea: SavedIdea, parts: string, boardName: BoardName): Promise<Guide> {
  const { board, label, ...rest } = BOARDS[boardName];
  const note = 'note' in rest ? ` ${rest.note}` : '';
  const task = `Project:\n${JSON.stringify({ title: idea.title, summary: idea.summary, steps: idea.steps })}\n\nParts to use (name | value | package | quantity | role):\n${parts}\n\nMake the guide for its electronics on one ${label}. If the project has several boards, make the main one and say so in the first step.${note}`;
  let prompt = task;
  let problems: string[] = [];
  for (let i = 0; i < TRIES; i++) {
    const reply = await runClaude({ prompt, system: guidePrompt(board), schema: GUIDE_SCHEMA });
    const read = readGuide(JSON.parse(reply), board);
    problems = read.problems;
    if (!problems.length) return read.guide;
    prompt = `${task}\n\nYour last attempt:\n${reply}\n\nA checker found these problems. Fix them and return the whole guide:\n- ${problems.join('\n- ')}`;
  }
  throw new Error(`No layout passed the checks in ${TRIES} tries. Try a bigger board. The last problem: ${problems[0]}`);
}

export function viewGuide(json: string): GuideView {
  const guide = JSON.parse(json) as Guide;
  const board = Object.values(BOARDS).find((b) => JSON.stringify(b.board) === JSON.stringify(guide.board));
  return {
    version: Bun.hash(json).toString(36),
    title: guide.title,
    board: board?.label ?? 'Board',
    needs: [
      ...partsList(guide).map(({ part, quantity }) => `${quantity}× ${describe(part)}`),
      ...(guide.steps.some((s) => s.add?.some((p) => p.part.kind === 'trace')) ? ['Bare wire: legs cut off resistors, or stripped wire'] : []),
      ...(guide.devices ?? []).map((d) => (d.kind === 'other' ? `1× ${d.name}` : `1× ${d.kind.replace(/-/g, ' ')} (“${d.id}”)`)),
    ],
    steps: guide.steps.map((step, i) => {
      const [, width, height] = stepSvg(guide, i).match(/width="([\d.]+)" height="([\d.]+)"/)!;
      return { text: step.text, joins: underside(guide, i).map((j) => j.text), width: Number(width), height: Number(height) };
    }),
  };
}

/** One step as a PNG. */
export async function stepPng(json: string, step: number, scheme: 'light' | 'dark'): Promise<ArrayBuffer> {
  const dir = mkdtempSync(join(tmpdir(), 'scrapbin-guide-'));
  try {
    const [svg, png] = [join(dir, 'step.svg'), join(dir, 'step.png')];
    await Bun.write(svg, stepSvg(JSON.parse(json) as Guide, step, { theme: themes[scheme], scale: 20 }));
    const { exitCode } = Bun.spawnSync(['sips', '-s', 'format', 'png', svg, '--out', png]);
    if (exitCode !== 0) throw new Error('macOS could not draw this step.');
    return await Bun.file(png).arrayBuffer();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
