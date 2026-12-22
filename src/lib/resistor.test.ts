import { expect, test } from 'bun:test';

import { resistorBands } from './resistor';

const bands = (value: string, name = 'Resistor', pkg: string | null = 'Axial') =>
  resistorBands({ category: 'resistor', name, value, package: pkg })?.join(' ') ?? null;

test('two-digit code, however the value is written', () => {
  for (const v of ['10kΩ', '10K ohm', '10k', '10kΩ 5%']) expect(bands(v)).toBe('brown black orange');
  expect(bands('4k7')).toBe('yellow violet red');
  expect(bands('220R')).toBe('red red brown');
  expect(bands('4.7Ω')).toBe('yellow violet gold');
  expect(bands('4.99k')).toBe('yellow white white brown'); // needs a third digit
});

test('metal film uses three digits', () => {
  expect(bands('10kΩ', 'Metal film resistor')).toBe('brown black black red');
  expect(bands('5.6MΩ', 'Metal film resistor')).toBe('green blue black yellow');
  expect(bands('1Ω', 'Metal film resistor')).toBe('brown black black silver');
  expect(bands('0Ω', 'Metal film resistor')).toBe('black');
});

test('no bands on parts that have none, or values it cannot read', () => {
  expect(bands('10kΩ', 'Potentiometer')).toBeNull();
  expect(bands('10kΩ', 'Resistor', '0805')).toBeNull();
  expect(bands('10kΩ linear (B10K)')).toBeNull();
  expect(bands('10mΩ')).toBeNull();
  expect(bands('')).toBeNull();
  expect(resistorBands({ category: 'capacitor', name: 'Capacitor', value: '10', package: null })).toBeNull();
});
