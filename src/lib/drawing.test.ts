import { expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe } from 'soldermate';

import { Drawing } from '../components/drawing';
import { drawingOf } from './drawing';

const of = (category: string, name: string, value: string | null = null, pkg: string | null = null) => drawingOf({ category, name, value, package: pkg });
const words = (...args: Parameters<typeof of>) => {
  const d = of(...args);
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

test('nothing is drawn for what soldermate has no likeness of', () => {
  expect(of('resistor', 'Resistor', '10kΩ', '0805')).toBeNull();
  expect(of('transistor', '2N7002 N-channel MOSFET', '60V 115mA', 'SOT-23')).toBeNull();
  expect(of('connector', 'JST XH-style female housing, 2–3 pin')).toBeNull();
  expect(of('hardware', 'Hex nut', 'M2')).toBeNull();
  expect(of('other', '')).toBeNull();
});

test('every kind of drawing fills the box it is given and stays inside it', () => {
  const all = [
    of('resistor', 'Resistor', '4k7'), of('module', 'Arduino Uno R3'), of('module', 'Pro Micro'),
    of('other', 'Solderless breadboard', '830 tie points'), of('other', 'Solderless breadboard (half-size)', '400 tie points'), of('other', 'Mini solderless breadboard'),
    ...['5×7cm', '4×6cm', '3×7cm', '9x9 holes'].map((size) => of('other', 'Prototype PCB (perfboard)', size)),
    of('other', 'Breadboard-layout prototype PCB'), of('other', 'Solderable mini protoboard (small, ~4x4 holes)'),
  ];
  for (const drawing of all) {
    const [, w, h] = renderToStaticMarkup(createElement(Drawing, { drawing: drawing!, fit: [480, 320] })).match(/width="([\d.]+)" height="([\d.]+)"/)!.map(Number);
    expect(Math.max(w! / 480, h! / 320)).toBeWithin(0.98, 1.001);
  }
});
