// A stand-in for Clerk on this computer: the same three endpoints, with made-up people and no passwords.
// Run it with `bun run sign-in:fake` to try sync without a Clerk account. Tests use it too.
export function fakeSignIn(port = 0) {
  const codes = new Map<string, { user: string; challenge: string; returnTo: string }>();
  const access = new Map<string, string>();
  const refresh = new Map<string, string>();
  const issue = (user: string): { access_token: string; refresh_token: string; expires_in: number; token_type: string } => {
    const [a, r] = [crypto.randomUUID(), crypto.randomUUID()];
    access.set(a, user);
    refresh.set(r, user);
    return { access_token: a, refresh_token: r, expires_in: server.lifetime, token_type: 'bearer' };
  };
  const http = Bun.serve({
    hostname: '127.0.0.1',
    port,
    routes: {
      '/oauth/authorize': (req) => {
        const q = new URL(req.url).searchParams;
        const returnTo = q.get('redirect_uri') ?? '';
        const user = q.get('as');
        if (q.get('code_challenge_method') !== 'S256' || !/^(scrapbin:\/\/|http:\/\/127\.0\.0\.1:\d+\/)/.test(returnTo)) return new Response('Bad request', { status: 400 });
        if (!user) {
          const link = (name: string) => `<p><a href="?${new URLSearchParams([...q, ['as', name]]).toString().replaceAll('&', '&amp;')}">Continue as ${name}</a></p>`;
          return new Response(`<!doctype html><meta name="viewport" content="width=device-width"><title>Test sign-in</title><h1>Test sign-in</h1>${link('vera')}${link('sam')}`, { headers: { 'content-type': 'text/html' } });
        }
        const code = crypto.randomUUID();
        codes.set(code, { user, challenge: q.get('code_challenge') ?? '', returnTo });
        return new Response(null, { status: 302, headers: { location: `${returnTo}?${new URLSearchParams({ code, state: q.get('state') ?? '' })}` } });
      },
      '/oauth/token': async (req) => {
        const form = new URLSearchParams(await req.text());
        if (form.get('grant_type') === 'refresh_token') {
          const token = form.get('refresh_token') ?? '';
          const user = refresh.get(token);
          refresh.delete(token); // each works once, like Clerk's
          return user ? Response.json(issue(user)) : Response.json({ error: 'invalid_grant' }, { status: 400 });
        }
        const code = codes.get(form.get('code') ?? '');
        codes.delete(form.get('code') ?? '');
        const challenge = new Bun.CryptoHasher('sha256').update(form.get('code_verifier') ?? '').digest('base64url');
        return code && code.challenge === challenge && code.returnTo === form.get('redirect_uri') ? Response.json(issue(code.user)) : Response.json({ error: 'invalid_grant' }, { status: 400 });
      },
      '/oauth/userinfo': (req) => {
        const user = access.get(req.headers.get('authorization')?.replace('Bearer ', '') ?? '');
        return user ? Response.json({ sub: user }) : new Response(null, { status: 401 });
      },
    },
  });
  const server = { url: `http://127.0.0.1:${http.port}`, lifetime: 3600, tokenFor: (user: string) => issue(user).access_token, revoke: () => (access.clear(), refresh.clear()), stop: () => http.stop(true) };
  return server;
}

if (import.meta.main) console.log(`Test sign-in at ${fakeSignIn(8791).url}`);
