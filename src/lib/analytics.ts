// Anonymous usage counts, sent to PostHog under a random ID. The phone calls this directly; on the Mac the server does.
// Only send what's listed in `Events`: never part names, notes, photos, ids or anything typed.

export type Events = {
  'Application Opened': Record<string, never>;
  $screen: { $screen_name: string };
  'scan analyzed': { result: 'ok' | 'failed' | 'cancelled' };
  'scan saved': Record<string, never>;
  'ideas requested': Record<string, never>;
  'idea saved': Record<string, never>;
  'guide requested': Record<string, never>;
};

type Options = {
  /** Public. Without it nothing is sent, and the setting is hidden. */
  key: string | undefined;
  host?: string;
  version: string;
  properties: Record<string, string>;
  /** One value kept on the device: the random ID, or "off". */
  store: { get(): string | null; set(value: string): void };
  randomUUID: () => string;
};

const OFF = 'off';
const IDLE_MS = 30 * 60_000;
const DAY_MS = 24 * 60 * 60_000; // PostHog rejects longer sessions

/** PostHog needs session ids to start with the time (UUIDv7). */
export function uuidv7(v4: string, at = Date.now()) {
  const time = at.toString(16).padStart(12, '0');
  return `${time.slice(0, 8)}-${time.slice(8)}-7${v4.slice(15)}`;
}

export function openAnalytics({ key, host = 'https://us.i.posthog.com', version, properties, store, randomUUID }: Options) {
  if (!key) return null;
  let session = { id: '', started: 0, last: 0 };

  function capture<E extends keyof Events>(event: E, extra: Events[E]) {
    try {
      let id = store.get();
      if (id === OFF) return;
      if (!id) store.set((id = randomUUID()));
      const now = Date.now();
      if (now - session.last > IDLE_MS || now - session.started > DAY_MS) session = { id: uuidv7(randomUUID(), now), started: now, last: now };
      session.last = now;
      const at = new Date(now).toISOString();
      // shortcut: sent once, so events made offline are lost; queue them if the counts ever need to be exact.
      void fetch(`${host}/i/v1/analytics/events`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${key}`,
          'Content-Type': 'application/json',
          'User-Agent': `scrapbin/${version}`,
          'PostHog-Sdk-Info': `scrapbin/${version}`,
          'PostHog-Request-Id': randomUUID(),
          'PostHog-Attempt': '1',
          'PostHog-Request-Timestamp': at,
        },
        body: JSON.stringify({
          created_at: at,
          batch: [
            {
              event,
              uuid: uuidv7(randomUUID(), now),
              distinct_id: id,
              timestamp: at,
              session_id: session.id,
              options: { process_person_profile: false },
              properties: { ...extra, ...properties, app: 'scrapbin', $app_version: version, $geoip_disable: true },
            },
          ],
        }),
      }).catch(() => {});
    } catch {
      // Counting must never break the app.
    }
  }

  return {
    capture,
    isOn: () => store.get() !== OFF,
    /** Turning it off forgets the ID, so turning it back on starts as someone new. */
    setOn(on: boolean) {
      if (on === (store.get() !== OFF)) return;
      session = { id: '', started: 0, last: 0 };
      store.set(on ? randomUUID() : OFF);
    },
  };
}
