import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { release } from 'node:os';
import { join } from 'node:path';

import { version } from '../desktop/package.json';
import { openAnalytics } from '../src/lib/analytics';

export function macAnalytics(data: string) {
  const file = join(data, 'analytics');
  return openAnalytics({
    key: process.env.EXPO_PUBLIC_POSTHOG_KEY,
    host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
    version,
    properties: { platform: 'macos', $os: 'macOS', darwin_version: release() },
    store: { get: () => (existsSync(file) ? readFileSync(file, 'utf8') : null), set: (v) => writeFileSync(file, v) },
    randomUUID: () => crypto.randomUUID(),
  });
}
