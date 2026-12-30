// The Mac app's anonymous usage counts (`@/lib/analytics`). Its server keeps the choice, in the data folder.
import AsyncStorage from '@react-native-async-storage/async-storage';

import { openAnalytics } from '@/lib/analytics';

import { version } from '../package.json';

export let usage: ReturnType<typeof openAnalytics> = null;

/** Starts counting once the server has said whether this person shares. Errors before that aren't reported. */
export function openUsage(on: boolean) {
  usage ??= openAnalytics({
    key: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    on,
    storage: AsyncStorage,
    // The library doesn't count opens without a build number, and the Mac app has none besides its version.
    app: { $app_name: 'Scrapbin', $app_version: version, $app_build: version, $app_namespace: 'com.vellapps.scrapbin', $os_name: 'macOS', $device_type: 'Desktop' },
  });
}

/** Counts a request the server accepted, if it's one of the things we count. */
export function countRequest(method: string, path: string, body: unknown) {
  const route = `${method} ${path.replace(/\/\d+/, '/:id')}`;
  if (route === 'POST /scans/:id/save') usage?.capture('scan saved', {});
  else if (route === 'POST /ideas') usage?.capture('ideas requested', {});
  else if (route === 'POST /ideas/:id/guide') usage?.capture('guide requested', {});
  else if (route === 'POST /ideas/:id/rate' && (body as { liked?: boolean }).liked) usage?.capture('idea saved', {});
}

type Scan = { id: number; status: string; analyzing?: boolean };
const waiting = (s: Scan) => s.status === 'pending' || !!s.analyzing;

/**
 * Counts scans that finished between two looks at the list; the server analyzes them on its own.
 * shortcut: analyzing a scan again is missed if it finishes between looks; count it on the server if that ever matters.
 */
export function countScans(before: Scan[], now: Scan[]) {
  const were = new Set(before.filter(waiting).map((s) => s.id));
  for (const s of now) if (were.has(s.id) && !waiting(s)) usage?.capture('scan analyzed', { result: s.status === 'failed' ? 'failed' : 'ok' });
}
