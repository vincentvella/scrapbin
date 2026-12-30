import { expect, test } from 'bun:test';

import { brainstormPrompt, inventoryText, parseIdeas, tasteText } from './ideas';

test('parseIdeas keeps only real parts and coerces fields', () => {
  const raw = JSON.stringify({
    ideas: [
      {
        title: 'Blinky',
        summary: 'Two LEDs alternate.',
        difficulty: 'easy',
        hours: 1,
        uses: [{ partId: 1, quantity: 2, role: 'LEDs' }, { partId: 999, quantity: 1, role: 'invented part' }, { partId: 2, quantity: 0, role: 'timer' }],
        missing: [{ name: '9V battery', quantity: 1, why: 'power' }, { name: '', quantity: 1, why: '' }],
        steps: ['Place the 555', ' ', 'Wire pin 3'],
      },
      { title: '', summary: 'no title', difficulty: 'easy', hours: 1, uses: [], missing: [], steps: [] },
      { title: 'Odd', summary: '', difficulty: 'impossible', hours: -3, uses: 'nope', missing: null, steps: null },
    ],
  });
  const ideas = parseIdeas(raw, new Set([1, 2]));
  expect(ideas).toHaveLength(2);
  expect(ideas[0].uses).toEqual([{ partId: 1, quantity: 2, role: 'LEDs' }, { partId: 2, quantity: 1, role: 'timer' }]);
  expect(ideas[0].missing).toHaveLength(1);
  expect(ideas[0].steps).toEqual(['Place the 555', 'Wire pin 3']);
  expect(ideas[1]).toMatchObject({ difficulty: 'medium', hours: 0.5, uses: [], missing: [], steps: [] });
  expect(() => parseIdeas('{}', new Set())).toThrow();
});

test('inventoryText is one line per part', () => {
  expect(inventoryText([{ id: 7, name: 'NE555 timer', category: 'IC', value: null, package: 'DIP-8', quantity: 3 }])).toBe(
    '#7 | NE555 timer | IC | - | DIP-8 | 3',
  );
});

test('tasteText lists ratings and notes', () => {
  expect(
    tasteText([
      { liked: true, idea: 'Clock: tells time', note: 'useful' },
      { liked: false, idea: 'Blinky: blinks', note: null },
      { liked: null, idea: null, note: 'no soldering' },
    ]),
  ).toBe('- Liked: Clock: tells time (why: useful)\n- Did not like: Blinky: blinks\n- Note: no soldering');
});

test('brainstormPrompt has the parts, the taste when there is any, and the request', () => {
  const plain = brainstormPrompt('#1 | Resistor', '  ', '');
  expect(plain).toContain('#1 | Resistor');
  expect(plain).not.toContain('my taste');
  expect(plain).toEndWith('Suggest a varied set of projects.');
  const asked = brainstormPrompt('#1 | Resistor', ' a lamp ', '- Liked: Blinky');
  expect(asked).toContain('- Liked: Blinky');
  expect(asked).toEndWith("What I'd like to build: a lamp");
});
