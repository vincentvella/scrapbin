// Build guides: Claude lays the circuit out, soldermate checks and draws it, macOS turns the drawing into a PNG
// (the Mac app can't show SVG).
import { GUIDE_SCHEMA, guidePrompt, readGuide, themes, underside, type Guide } from 'soldermate';
import { stepSvg } from 'soldermate/static';

import type { SavedIdea } from '../src/lib/db';
import { BOARDS, type BoardName, type GuideView } from '../src/lib/guide';
import { boardLabel, guideNeeds } from '../src/lib/guide-text';
import { runClaude } from './claude';
import { svgToPng, type Scheme } from './drawing';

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
  return {
    version: Bun.hash(json).toString(36),
    title: guide.title,
    board: boardLabel(guide),
    needs: guideNeeds(guide),
    steps: guide.steps.map((step, i) => {
      const [, width, height] = stepSvg(guide, i).match(/width="([\d.]+)" height="([\d.]+)"/)!;
      return { text: step.text, joins: underside(guide, i).map((j) => j.text), width: Number(width), height: Number(height) };
    }),
  };
}

/** One step as a PNG. */
export const stepPng = (json: string, step: number, scheme: Scheme) => svgToPng(stepSvg(JSON.parse(json) as Guide, step, { theme: themes[scheme], scale: 20 }));
