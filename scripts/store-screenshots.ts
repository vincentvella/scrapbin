// Makes the App Store screenshots. The parts are made up, and soldermate draws them.
//   bun scripts/store-screenshots.ts seed <the app's Documents folder on a spare simulator>   replaces its inventory
//   bun scripts/store-screenshots.ts frame <captures-folder> <output-folder>                  adds the captions to 1.png, 2.png…
// App Review turned down plain screenshots for another of our apps, so these are captioned.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { PartData } from 'soldermate';
import { partSvg } from 'soldermate/static';

import { openDb } from '../server/sqlite';
import { addPart, createScan, listParts, migrate, rateIdea, saveIdeas, setScanAnalyzed } from '../src/lib/db';
import type { Idea } from '../src/lib/ideas';
import type { Category, DetectedPart } from '../src/lib/parts';

const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

/** Draws a page as a JPEG, because App Store Connect refuses transparency. */
function draw(html: string, [w, h]: [number, number], jpg: string) {
  const [page, png] = [`${jpg}.html`, `${jpg}.png`];
  writeFileSync(page, `<!doctype html><meta charset="utf-8">${html}`);
  execFileSync(CHROME, ['--headless', '--hide-scrollbars', '--force-device-scale-factor=1', '--allow-file-access-from-files', `--window-size=${w},${h}`, `--screenshot=${png}`, `file://${encodeURI(page)}`], { stdio: 'ignore' });
  execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '95', png, '--out', jpg], { stdio: 'ignore' });
  rmSync(page);
  rmSync(png);
}

type Row = [name: string, category: Category, value: string | null, pack: string | null, quantity: number, notes?: string];
const PARTS: Row[] = [
  ['Resistor', 'resistor', '220Ω', 'Axial 1/4W', 48],
  ['Resistor', 'resistor', '1kΩ', 'Axial 1/4W', 62],
  ['Resistor', 'resistor', '10kΩ', 'Axial 1/4W', 85],
  ['Ceramic capacitor', 'capacitor', '100nF', null, 40],
  ['Electrolytic capacitor', 'capacitor', '100µF 25V', 'Radial 5×11mm', 18],
  ['NE555 timer', 'IC', null, 'DIP-8', 6, 'Blue drawer, second row'],
  ['Red LED', 'LED', null, '5mm', 25],
  ['Green LED', 'LED', null, '5mm', 22],
  ['2N3904 NPN transistor', 'transistor', null, 'TO-92', 14],
  ['1N4148 diode', 'diode', null, 'DO-35', 30],
  ['Arduino Nano', 'module', null, null, 2],
  ['Tactile switch', 'switch', null, '6×6mm', 16],
];

const PILE: { part: PartData; count: number; size: number; found: Partial<DetectedPart> & Pick<DetectedPart, 'name' | 'category'> }[] = [
  { part: { kind: 'resistor', value: '10k' }, count: 7, size: 210, found: { name: 'Resistor', category: 'resistor', value: '10kΩ', package: 'Axial 1/4W' } },
  { part: { kind: 'led', color: 'red' }, count: 5, size: 120, found: { name: 'Red LED', category: 'LED', package: '5mm' } },
  { part: { kind: 'chip', name: 'NE555', pins: 8 }, count: 2, size: 190, found: { name: 'NE555 timer', category: 'IC', package: 'DIP-8' } },
  { part: { kind: 'electrolytic', value: '100µF' }, count: 3, size: 150, found: { name: 'Electrolytic capacitor', category: 'capacitor', value: '100µF 25V', package: 'Radial 5×11mm', confidence: 'medium' } },
];

const IDEAS: { idea: (id: (name: string, value?: string) => number) => Idea; saved?: boolean }[] = [
  {
    saved: true,
    idea: (id) => ({
      title: 'Plant thirst alarm',
      summary: 'Two probes in the soil and a light that blinks when the pot dries out.',
      difficulty: 'easy',
      hours: 2,
      uses: [
        { partId: id('NE555 timer'), quantity: 1, role: 'Blinks the light' },
        { partId: id('Red LED'), quantity: 1, role: 'Warning light' },
        { partId: id('2N3904 NPN transistor'), quantity: 1, role: 'Senses the soil' },
        { partId: id('Electrolytic capacitor'), quantity: 1, role: 'Sets the blink rate' },
        { partId: id('Resistor', '1kΩ'), quantity: 3, role: 'Timing, and protects the LED' },
      ],
      missing: [{ name: '9V battery and clip', quantity: 1, why: 'Powers it' }],
      steps: ['Place the NE555 across the gap in the breadboard.', 'Wire pins 2 and 6 together, then to the 100µF capacitor.', 'Connect the LED and a 1kΩ resistor from pin 3 to ground.', 'Push both probes into dry soil and check that the LED blinks.'],
    }),
  },
  ...(
    [
      ['Reaction timer', 'Wait for the green light, then hit the button first.', 'medium', 4, 0],
      ['Two-tone doorbell', 'One button and two notes, from a pair of timers.', 'medium', 3, 1],
      ['Night light that fades', 'Comes on when the room goes dark.', 'easy', 2, 1],
    ] as const
  ).map(([title, summary, difficulty, hours, buy]) => ({
    idea: (id: (name: string, value?: string) => number): Idea => ({
      title,
      summary,
      difficulty,
      hours,
      uses: [{ partId: id('NE555 timer'), quantity: 1, role: 'Timing' }],
      missing: buy ? [{ name: 'Part to buy', quantity: 1, why: 'Not in the bin' }] : [],
      steps: ['Build it on a breadboard first.'],
    }),
  })),
];

async function seed(documents: string) {
  mkdirSync(join(documents, 'SQLite'), { recursive: true });
  mkdirSync(join(documents, 'scans'), { recursive: true });
  const file = join(documents, 'SQLite/scrapbin.db');
  for (const end of ['', '-wal', '-shm']) rmSync(file + end, { force: true });
  const db = openDb(file);
  await migrate(db);
  for (const [name, category, value, pack, quantity, notes] of PARTS) await addPart(db, { name, category, value, package: pack, quantity, notes });

  const parts = await listParts(db, '');
  const id = (name: string, value?: string) => parts.find((p) => p.name === name && (!value || p.value === value))!.id;
  for (const { idea, saved } of IDEAS) {
    await saveIdeas(db, '', [idea(id)]);
    if (saved) await rateIdea(db, (await db.getFirstAsync<{ id: number }>('SELECT max(id) AS id FROM ideas'))!.id, true, null);
  }

  // The pile on the bench: a grid, shaken so it looks dropped.
  const all = PILE.flatMap(({ part, count, size }) => Array.from({ length: count }, () => ({ svg: partSvg(part), size })));
  const mixed = all.map((p, i) => ({ ...p, at: (i * 7) % all.length })).sort((a, b) => a.at - b.at);
  const pieces = mixed.map(({ svg, size }, i) => {
    const shake = Math.sin((i + 1) ** 2 * 12.9898);
    return `<div style="position:absolute;left:${110 + (i % 6) * 196 + shake * 15}px;top:${160 + Math.floor(i / 6) * 290 + shake * 40}px;width:${size}px;transform:translate(-50%,-50%) rotate(${shake * 60}deg);filter:drop-shadow(6px 9px 6px #0006)">${svg.replace('<svg', '<svg style="width:100%;height:auto;display:block"')}</div>`;
  });
  draw(`<body style="margin:0;width:1200px;height:900px;overflow:hidden;position:relative;background:#d9c7b0">${pieces.join('')}`, [1200, 900], join(documents, 'scans/pile.jpg'));
  const found = PILE.map((p) => ({ value: null, package: null, notes: null, drawing: null, quantity: p.count, quantityIsEstimate: false, confidence: 'high', ...p.found }));
  await setScanAnalyzed(db, await createScan(db, 'scans/pile.jpg', 'claude-opus-5-5'), 'claude-opus-5-5', JSON.stringify({ parts: found }));
}

const PANELS = [
  { title: 'Know what’s in your parts bin', text: 'Every part you own, with its value, package and count.' },
  { title: 'Count a pile from a photo', text: 'Check the list, fix anything it got wrong, then add it.' },
  { title: 'Find it without digging', text: 'Note which drawer it’s in, and search when you need it.' },
  { title: 'Build with what you have', text: 'Ask for projects and get ideas made from your own parts.' },
  { title: 'See what you need first', text: 'What you have, what to buy, and the steps to build it.' },
];
const SIZE: [number, number] = [1206, 2622]; // iPhone 17 Pro
const BANDS = ['#7a4a2b', '#1d1814', '#d9812f', '#c9a24a', '#b3392f'];

function frame(captures: string, output: string) {
  mkdirSync(output, { recursive: true });
  const [w, h] = SIZE;
  PANELS.forEach(({ title, text }, i) => {
    const shot = readFileSync(join(captures, `${i + 1}.png`)).toString('base64');
    draw(
      `<style>
        * { box-sizing: border-box; margin: 0 }
        body { width: ${w}px; height: ${h}px; overflow: hidden; position: relative; background: #ecd9c8; color: #1c1815; font-family: system-ui }
        header { position: absolute; top: 122px; left: 80px; right: 80px; text-align: center }
        h1 { font-size: 108px; line-height: 1.06; letter-spacing: -0.02em; font-weight: 700; text-wrap: balance }
        p { margin-top: 30px; font-size: 48px; line-height: 1.35; color: #5b4335; text-wrap: balance }
        .lead { position: absolute; top: 1500px; left: 0; right: 0; height: 26px; background: #a9a39c }
        .body { position: absolute; top: 1330px; left: 40px; right: 40px; height: 366px; border-radius: 120px; background: #cf8252; overflow: hidden }
        .body i { position: absolute; top: 0; bottom: 0; width: 34px }
        img { position: absolute; top: 610px; left: 139px; width: 928px; border: 18px solid #181310; border-radius: 142px; box-shadow: 0 20px 70px #1813104d }
      </style>
      <header><h1>${title}</h1><p>${text}</p></header>
      <div class="lead"></div><div class="body">${[0, 1].map((side) => `<i style="${side ? 'right' : 'left'}:44px;background:${BANDS[(i + side) % BANDS.length]}"></i>`).join('')}</div>
      <img src="data:image/png;base64,${shot}">`,
      SIZE,
      join(output, `${i + 1}.jpg`),
    );
  });
}

const [command, from, to] = process.argv.slice(2);
if (command === 'seed' && from) await seed(resolve(from));
else if (command === 'frame' && from && to) frame(resolve(from), resolve(to));
else throw new Error('usage: store-screenshots.ts seed <Documents folder> | frame <captures-folder> <output-folder>');
