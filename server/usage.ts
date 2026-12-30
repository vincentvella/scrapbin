import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Whether this person shares anonymous usage. The app does the counting; earlier versions kept a random ID in this file, which counts as on. */
export function usageChoice(data: string) {
  const file = join(data, 'analytics');
  return {
    get: () => !existsSync(file) || readFileSync(file, 'utf8') !== 'off',
    set: (on: boolean) => writeFileSync(file, on ? 'on' : 'off'),
  };
}
