// Builds scrapbin.app into site/dist: `bun run site`. The pages are in site/, the pictures come from soldermate.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { checkGuide, checkWiring, type Guide } from 'soldermate';
import { itemSvg, partSvg, stepSvg } from 'soldermate/static';

const SITE = join(import.meta.dir, '../site');
const DIST = join(SITE, 'dist');

type Bin = { area: string; name: string; svg: string; count: number; columns: number; cell: [number, number]; tilt: number };
const BINS: Bin[] = [
  { area: 'resistor', name: '10kΩ resistor', svg: partSvg({ kind: 'resistor', value: '10k' }), count: 9, columns: 3, cell: [13, 6], tilt: 16 },
  { area: 'nano', name: 'Arduino Nano', svg: partSvg({ kind: 'module', name: 'Arduino Nano' }), count: 1, columns: 1, cell: [24, 52], tilt: 0 },
  { area: 'led', name: 'Red LED', svg: partSvg({ kind: 'led', color: 'red' }), count: 6, columns: 3, cell: [8, 11], tilt: 14 },
  { area: 'cap', name: '100µF capacitor', svg: partSvg({ kind: 'electrolytic', value: '100µF' }), count: 4, columns: 2, cell: [10, 11], tilt: 14 },
  { area: 'screw', name: 'M3×10mm screw', svg: itemSvg({ kind: 'screw', diameter: 3, length: 10 }), count: 6, columns: 2, cell: [15, 7.5], tilt: 14 },
  { area: 'chip', name: 'NE555 timer', svg: partSvg({ kind: 'chip', name: 'NE555', pins: 8 }), count: 2, columns: 2, cell: [12, 13], tilt: 8 },
  { area: 'ceramic', name: '100nF capacitor', svg: partSvg({ kind: 'ceramic', value: '100nF' }), count: 6, columns: 3, cell: [8, 9], tilt: 16 },
];

/** One compartment of the tray, with as many parts in it as its label says. */
function bin({ area, name, svg, count, columns, cell: [w, h], tilt }: Bin) {
  const [, x, y, width, height] = svg.match(/viewBox="(\S+) (\S+) (\S+) (\S+)"/)!.map(Number) as [number, number, number, number, number];
  const inner = svg.slice(svg.indexOf('>') + 1, svg.lastIndexOf('</svg>'));
  const parts = Array.from({ length: count }, (_, i) => {
    const wobble = Math.sin((i + 1) ** 2 * 12.9898 + name.length); // looks random, but the same in every build
    const cx = ((i % columns) + 0.5) * w;
    const cy = (Math.floor(i / columns) + 0.5) * h + wobble * 0.5;
    return `<g transform="translate(${cx.toFixed(2)} ${cy.toFixed(2)}) rotate(${(wobble * tilt).toFixed(1)}) translate(${-(x + width / 2)} ${-(y + height / 2)})">${inner}</g>`;
  });
  const view = `0 0 ${columns * w} ${Math.ceil(count / columns) * h}`;
  return `<li style="grid-area:${area}"><svg viewBox="${view}" aria-hidden="true">${parts.join('')}</svg><p><span>${name}</span><b>${count}</b></p></li>`;
}

const guide: Guide = {
  title: 'Light an LED',
  board: { kind: 'breadboard', size: 'mini' },
  steps: [
    { text: 'Push in the LED, long leg on the left', add: [{ id: 'D1', part: { kind: 'led', color: 'red' }, holes: ['e9', 'e10'] }] },
    { text: 'Add the 470Ω resistor beside it', add: [{ id: 'R1', part: { kind: 'resistor', value: '470Ω' }, holes: ['c5', 'c9'] }] },
    {
      text: 'Run 5V and ground from the Arduino',
      add: [
        { part: { kind: 'wire', color: 'red' }, holes: ['a5', '@Nano 5V'] },
        { part: { kind: 'wire', color: 'black' }, holes: ['a10', '@Nano GND'] },
      ],
    },
  ],
};
const wrong = [...checkGuide(guide), ...checkWiring(guide, [['@Nano 5V', 'R1.1'], ['R1.2', 'D1.A'], ['D1.K', '@Nano GND']])];
if (wrong.length) throw new Error(`The example guide can't be built: ${wrong.join(' ')}`);

const PIECES: Record<string, string> = {
  tray: BINS.map(bin).join('\n'),
  guide: guide.steps.map((s, i) => `<li><p>${s.text}</p>${stepSvg(guide, i)}</li>`).join('\n'),
};

const PAGES = [
  { path: '/', file: 'index.html', title: 'Scrapbin: an inventory of your electronics parts, from a photo', description: 'Scrapbin counts and identifies the electronics parts in a photo, then plans projects around what you already own.' },
  { path: '/privacy', file: 'privacy.html', title: 'Privacy · Scrapbin', description: 'What Scrapbin keeps on your device, what it sends and to whom, and how to delete it.' },
  { path: '/support', file: 'support.html', title: 'Support · Scrapbin', description: 'Help with scanning, syncing and the Mac app, and how to reach us.' },
];

rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });
cpSync(join(SITE, 'style.css'), join(DIST, 'style.css'));
cpSync(join(SITE, '../assets/images/icon.png'), join(DIST, 'icon.png'));

const layout = await Bun.file(join(SITE, 'layout.html')).text();
for (const { path, file, title, description } of PAGES) {
  const values: Record<string, string> = { ...PIECES, title, description, url: `https://scrapbin.app${path}`, content: await Bun.file(join(SITE, file)).text() };
  // Twice, because the content has pieces of its own.
  const fill = (html: string) => html.replace(/\{\{(\w+)\}\}/g, (_, key: string) => values[key] ?? (() => { throw new Error(`${file}: nothing called ${key}`); })());
  const html = fill(fill(layout)).replace(`<a href="${path}"`, `<a href="${path}" aria-current="page"`);
  for (const [, link] of html.matchAll(/href="(\/[a-z]*)["#]/g)) if (!PAGES.some((p) => p.path === link)) throw new Error(`${file} links to ${link}, which doesn't exist`);
  await Bun.write(join(DIST, path, 'index.html'), html);
}
console.log(`Built ${PAGES.length} pages in site/dist`);
