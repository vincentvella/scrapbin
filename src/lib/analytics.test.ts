import { beforeEach, expect, mock, test } from 'bun:test';

const made: { options: any; calls: string[] }[] = [];
await mock.module('posthog-react-native', () => ({
  PostHogPersistedProperty: { Queue: 'queue' },
  PostHog: class {
    calls: string[] = [];
    constructor(_key: string, options: unknown) {
      made.push({ options, calls: this.calls });
    }
    capture = (event: string) => void this.calls.push(event);
    screen = (name: string) => void this.calls.push(`screen ${name}`);
    reset = () => void this.calls.push('reset');
    setPersistedProperty = (key: string, value: unknown) => void this.calls.push(`${key} = ${value}`);
    optIn = () => void this.calls.push('optIn');
    optOut = () => void this.calls.push('optOut');
  },
}));
const { clean, openAnalytics } = await import('./analytics');

const storage = { getItem: () => null, setItem() {} };
const open = (on = true, key = 'phc_test') => openAnalytics({ key, on, storage });
const error = (value: string) => ({ event: '$exception', properties: { $exception_list: [{ type: 'Error', value, stacktrace: { frames: [] } }] } });
const sent = (value: string) => JSON.stringify(clean(error(value) as never));

beforeEach(() => void (made.length = 0));

test('does nothing without a real key', () => {
  expect(open(true, '')).toBeNull();
  expect(open(true, 'none')).toBeNull();
  expect(made).toEqual([]);
});

test('turned off, the library is never started', () => {
  const analytics = open(false)!;
  analytics.capture('scan saved', {});
  analytics.screen('part/[id]');
  expect(analytics.isOn()).toBe(false);
  expect(made).toEqual([]);
});

test('turning it off forgets the id, and it can be turned back on', () => {
  const analytics = open()!;
  analytics.capture('scan saved', {});
  analytics.setOn(false);
  analytics.setOn(false);
  analytics.setOn(true);
  expect(made[0].calls).toEqual(['scan saved', 'reset', 'queue = null', 'optOut', 'optIn']);
  expect(made).toHaveLength(1);
  expect(made[0].options).toMatchObject({ personProfiles: 'never', disableGeoip: true });
});

test('the link that opened the app never leaves the device', () => {
  const out = clean({ event: 'Application Opened', properties: { url: 'scrapbin://part/12', from_background: false } } as never);
  expect(out?.properties).toEqual({ from_background: false, app: 'scrapbin' });
});

test('the path to the app does not name the person', () => {
  const at = (filename: string) => clean({ event: '$exception', properties: { $exception_list: [{ type: 'Error', value: '', stacktrace: { frames: [{ filename, lineno: 7 }] } }] } } as never);
  const frames = (filename: string) => (at(filename)?.properties as any).$exception_list[0].stacktrace.frames;
  expect(frames('/Users/sam/Applications/Scrapbin.app/Contents/Resources/main.jsbundle.js')).toEqual([{ filename: '~/Applications/Scrapbin.app/Contents/Resources/main.jsbundle.js', lineno: 7 }]);
  expect(frames('/var/containers/Bundle/Application/1/Scrapbin.app/main.jsbundle')[0].filename).toBe('/var/containers/Bundle/Application/1/Scrapbin.app/main.jsbundle');
});

test('error messages that could quote a part are removed, the rest of the report stays', () => {
  for (const m of ['JSON Parse error: Unexpected token: NE555', 'No file at /Users/me/NE555.jpg', "Cannot read property 'title' of undefined: NE555"]) expect(sent(m)).not.toMatch(/NE555/);
  expect(sent('anything')).toContain('stacktrace');
  expect(sent("Cannot read property 'title' of undefined")).toContain("'title' of undefined");
});
