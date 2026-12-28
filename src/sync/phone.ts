import { openSync } from 'tidesync/expo';

import type { SyncConfig } from 'tidesync';

import { definition } from './definition';
import migrations from './migrations.gen';

let opened: ReturnType<typeof open> | undefined;
const open = (config: SyncConfig) => openSync({ definition, migrations, config, scheme: 'scrapbin' });

/** The one account for the app's life. */
export const phoneSync = (config: SyncConfig) => (opened ??= open(config));
