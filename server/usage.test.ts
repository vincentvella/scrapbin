import { afterAll, beforeEach, expect, mock, test } from 'bun:test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { usageChoice } from './usage';

// The Mac app's side of counting, which decides what a request to this server counts as.
const calls: string[] = [];
await mock.module('@react-native-async-storage/async-storage', () => ({ default: {} }));
await mock.module('posthog-react-native', () => ({
  PostHogPersistedProperty: { Queue: 'queue' },
  PostHog: class {
    capture = (event: string, extra: object) => void calls.push(`${event} ${JSON.stringify(extra)}`);
    screen() {}
  },
}));
process.env.EXPO_PUBLIC_POSTHOG_KEY = 'phc_test';
const { countRequest, countScans, openUsage } = await import('../desktop/src/usage');
openUsage(true);
beforeEach(() => void (calls.length = 0));
afterAll(() => void delete process.env.EXPO_PUBLIC_POSTHOG_KEY);

test('counts the requests we list, and nothing about what was in them', () => {
  countRequest('POST', '/scans/12/save', { items: [{ name: 'NE555' }] });
  countRequest('POST', '/ideas', { request: 'NE555 blinky' });
  countRequest('POST', '/ideas/3/guide', { board: 'half' });
  countRequest('POST', '/ideas/3/rate', { liked: true });
  countRequest('POST', '/ideas/3/rate', { liked: false });
  countRequest('GET', '/ideas/3/guide', undefined);
  countRequest('POST', '/scans', { path: '/Users/me/NE555.jpg' });
  expect(calls).toEqual(['scan saved {}', 'ideas requested {}', 'guide requested {}', 'idea saved {}']);
});

test('counts each scan once, when its analysis finishes', () => {
  const pending = [{ id: 1, status: 'pending' }, { id: 2, status: 'failed', analyzing: true }, { id: 3, status: 'analyzed' }];
  countScans([], pending);
  countScans(pending, pending);
  expect(calls).toEqual([]);
  const done = [{ id: 1, status: 'analyzed', analyzing: false }, { id: 2, status: 'failed', analyzing: false }, { id: 3, status: 'analyzed' }];
  countScans(pending, done);
  countScans(done, done);
  expect(calls).toEqual(['scan analyzed {"result":"ok"}', 'scan analyzed {"result":"failed"}']);
});

test('a choice made in an earlier version is kept', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scrapbin-usage-'));
  const choice = usageChoice(dir);
  expect(choice.get()).toBe(true);
  writeFileSync(join(dir, 'analytics'), '2b1c0e3a-0000-4000-8000-000000000000'); // the random ID it used to keep
  expect(choice.get()).toBe(true);
  writeFileSync(join(dir, 'analytics'), 'off');
  expect(choice.get()).toBe(false);
  choice.set(true);
  expect(usageChoice(dir).get()).toBe(true);
});
