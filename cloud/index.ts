import { clerkEmail, deleteClerkUser, syncObject, syncRequest } from 'tidesync/cloudflare';

import { definition } from '../src/sync/definition';
import migrations from '../src/sync/migrations.gen';

export class Inventory extends syncObject(definition, migrations) {}

type Env = {
  INVENTORY: DurableObjectNamespace<Inventory>;
  ISSUER: string;
  /** Worker secrets. */
  CLERK_SECRET_KEY: string;
  LOGIN_SECRET: string;
  /** Only for local runs with a stand-in for Clerk. */
  CLERK_API?: string;
};

export default {
  fetch: (req, env) =>
    new URL(req.url).pathname === '/sync'
      ? syncRequest(req, {
          issuer: env.ISSUER,
          accounts: env.INVENTORY,
          loginSecret: env.LOGIN_SECRET,
          deleteUser: (user) => deleteClerkUser(user, env.CLERK_SECRET_KEY, env.CLERK_API),
          emailOf: (user) => clerkEmail(user, env.CLERK_SECRET_KEY, env.CLERK_API),
        })
      : new Response('Not found', { status: 404 }),
} satisfies ExportedHandler<Env>;
