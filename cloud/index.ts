import { syncObject, syncRequest } from 'tidesync/cloudflare';

import { definition } from '../src/sync/definition';
import migrations from '../src/sync/migrations.gen';

export class Inventory extends syncObject(definition, migrations) {}

export default {
  fetch: (req, env) => (new URL(req.url).pathname === '/sync' ? syncRequest(req, { issuer: env.ISSUER, accounts: env.INVENTORY }) : new Response('Not found', { status: 404 })),
} satisfies ExportedHandler<{ INVENTORY: DurableObjectNamespace<Inventory>; ISSUER: string }>;
