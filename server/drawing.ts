// soldermate drawings as PNGs, for the Mac app (it can't show SVG).
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { themes } from 'soldermate';

import { Drawing } from '../src/components/drawing';

export type Scheme = 'light' | 'dark';

/** macOS turns the SVG into a PNG. */
export async function svgToPng(markup: string): Promise<ArrayBuffer> {
  const dir = mkdtempSync(join(tmpdir(), 'scrapbin-drawing-'));
  try {
    const [svg, png] = [join(dir, 'drawing.svg'), join(dir, 'drawing.png')];
    await Bun.write(svg, markup);
    if (await Bun.spawn(['sips', '-s', 'format', 'png', svg, '--out', png], { stdout: 'ignore', stderr: 'ignore' }).exited) throw new Error('macOS could not make this drawing.');
    return await Bun.file(png).arrayBuffer();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const made = new Map<string, Promise<ArrayBuffer>>();

/** One inventory part's drawing; `json` is a `Drawing` from src/lib/drawing.ts. Kept, because every row asks for one. */
export function partPng(json: string, scheme: Scheme): Promise<ArrayBuffer> {
  const key = scheme + json;
  let png = made.get(key);
  if (!png) {
    png = svgToPng(renderToStaticMarkup(createElement(Drawing, { drawing: JSON.parse(json), fit: [640, 640], theme: themes[scheme] })));
    made.set(key, png);
    png.catch(() => made.delete(key));
  }
  return png;
}
