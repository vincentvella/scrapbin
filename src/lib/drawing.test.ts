import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, describeItem } from 'soldermate';

import { Drawing } from '../components/drawing';
import { drawingAfterEdit, drawingOf } from './drawing';
import { parseDetectedParts } from './parts';
import { settleDrawings } from './vision';

const of = (category: string, name: string, value: string | null = null, pkg: string | null = null) => drawingOf({ category, name, value, package: pkg });
const words = (...args: Parameters<typeof of>) => {
  const d = of(...args);
  if (d && 'item' in d) return describeItem(d.item);
  return d && 'part' in d ? describe(d.part) : d;
};

test('parts are drawn with their own value, color and size', () => {
  expect(words('resistor', 'Resistor', '4k7')).toBe('4k7 resistor (yellow, violet, red)');
  expect(words('resistor', 'Metal film resistor', '10kΩ', 'Axial 1/4W')).toBe('10kΩ resistor (brown, black, black, red)');
  expect(of('capacitor', 'Electrolytic capacitor', '1000µF 16V', 'Radial 10×16mm')).toEqual({ part: { kind: 'electrolytic', value: '1000µF', diameter: 10, height: 16 } });
  expect(words('LED', 'White LED (clear lens)', null, '3mm')).toBe('white LED');
  expect(words('IC', 'NE555 timer', null, 'DIP-8')).toBe('NE555 chip (8 pins)');
  expect(words('connector', 'JST XH-style pin header, 5–6 pin', '2.54mm pitch')).toBe('6-pin JST XH socket');
  expect(words('connector', 'Male pin header strip', '1×12, 2.54mm')).toBe('12-pin pin header');
});

test('similar names are told apart', () => {
  expect(words('module', 'Elite-C microcontroller board', null, 'Pro Micro footprint, USB-C')).toBe('Elite-C');
  expect(of('module', 'RGB LED ring, 24 LEDs')).toEqual({ device: 'led-ring' });
  expect(of('switch', 'Metal pushbutton switch (LED ring illuminated)')).toEqual({ device: 'lit-button' });
  expect(words('resistor', 'Potentiometer', '10kΩ linear (B10K)')).toBe('RV09 potentiometer');
});

test('hardware, cables and supplies are drawn at their own size', () => {
  expect(words('hardware', 'Socket cap screw', 'M2×8mm')).toBe('M2×8 screw');
  expect(words('hardware', 'Hex nut', 'M2')).toBe('M2 nut');
  expect(words('hardware', 'Heat shrink tubing', '2.5mm')).toBe('2.5mm heat shrink');
  expect(words('connector', 'JST XH-style female housing, 2–3 pin', '2.54mm pitch')).toBe('3-pin JST XH housing');
  expect(words('connector', 'Male-to-male jumper wire', '~20cm', 'Dupont 2.54mm')).toBe('male-to-male jumper wires');
  expect(words('connector', 'Dupont jumper wire', '~20cm', '2.54mm Dupont, mostly female-female')).toBe('female-to-female jumper wires');
  expect(words('connector', 'Dupont jumper wire, male-to-female', '~20cm')).toBe('male-to-female jumper wires');
  expect(words('module', 'Switching power supply (wall adapter)', '12V 2.5A DC out, 100-240V AC in')).toBe('12V wall adapter');
  expect(words('transistor', '2N7002 N-channel MOSFET', '60V 115mA', 'SOT-23')).toBe('2N7002 (SOT-23)');
});

test('nothing is drawn for what soldermate has no likeness of', () => {
  expect(of('resistor', 'Resistor', '10kΩ', '0805')).toBeNull();
  expect(of('hardware', 'Hex nut')).toBeNull();
  expect(of('hardware', 'Wood screw', 'M4×20mm')).toBeNull();
  expect(of('other', 'Solderable mini protoboard (large, two-column strips)')).toBeNull();
  expect(of('other', '')).toBeNull();
});

test('every kind of drawing fills the box it is given and stays inside it', () => {
  const all = [
    of('resistor', 'Resistor', '4k7'), of('module', 'Arduino Uno R3'), of('module', 'Pro Micro'),
    of('other', 'Solderless breadboard', '830 tie points'), of('other', 'Solderless breadboard (half-size)', '400 tie points'), of('other', 'Mini solderless breadboard'),
    ...['5×7cm', '4×6cm', '3×7cm', '9x9 holes'].map((size) => of('other', 'Prototype PCB (perfboard)', size)),
    of('other', 'Breadboard-layout prototype PCB'), of('other', 'Solderable mini protoboard (small, ~4x4 holes)'),
    of('other', 'Solderable mini protoboard (medium, ~2x5 strip rows)'), of('other', 'Perfboard', null, 'brown phenolic'),
    of('hardware', 'Socket cap screw', 'M2×30mm'), of('hardware', 'Washer', 'M2'),
  ];
  for (const drawing of all) {
    const [, w, h] = renderToStaticMarkup(createElement(Drawing, { drawing: drawing!, fit: [480, 320] })).match(/width="([\d.]+)" height="([\d.]+)"/)!.map(Number);
    expect(Math.max(w! / 480, h! / 320)).toBeWithin(0.98, 1.001);
  }
});

test('the drawing a scan chose wins over the wording, unless it is not in the catalogue', () => {
  const none = { value: null, size: null, color: null, pins: null };
  const reply = (drawing: unknown) => parseDetectedParts(settleDrawings(JSON.stringify({ parts: [{ name: 'Resistor', category: 'resistor', value: '10kΩ', quantity: 1, drawing }] })))[0]!;
  expect(drawingOf(reply({ ...none, kind: 'knob' }))).toEqual({ item: { kind: 'knob' } });
  expect(drawingOf(reply({ ...none, kind: 'none' }))).toBeNull(); // a surface-mount one, say
  for (const bad of [{ ...none, kind: 'chip', pins: 7 }, { kind: 'nonsense' }, undefined]) expect(drawingOf(reply(bad))).toEqual({ part: { kind: 'resistor', value: '10kΩ' } });
});

test('a chosen drawing survives rewording but not a change to what it shows', () => {
  const chip = { category: 'IC', name: 'NE555 timer', value: null, package: 'DIP-8', drawing: '{"part":{"kind":"chip","name":"NE555","pins":8}}' };
  const after = (change: object, part: Parameters<typeof drawingAfterEdit>[0] = chip) => drawingAfterEdit(part, { ...part, ...change }) !== null;
  expect(after({ name: 'NE555 precision timer' })).toBe(true);
  expect(after({ name: 'LM358 op-amp' })).toBe(false);
  expect(after({ package: 'DIP-14' })).toBe(false);
  expect(after({ category: 'module' })).toBe(false);
  const resistor = { category: 'resistor', name: 'Resistor', value: '10kΩ', drawing: '{"part":{"kind":"resistor","value":"10kΩ"}}' };
  expect(after({ value: '10K ohm' }, resistor)).toBe(true);
  expect(after({ value: '1kΩ' }, resistor)).toBe(false);
  const led = { category: 'LED', name: 'Red LED', drawing: '{"part":{"kind":"led","color":"red"}}' };
  expect(after({ name: 'Red LED, diffused' }, led)).toBe(true);
  expect(after({ name: 'Blue LED' }, led)).toBe(false);
  expect(after({ name: 'Micro servo' }, { category: 'module', name: 'Servo', drawing: '{"device":"servo"}' })).toBe(true);
});
