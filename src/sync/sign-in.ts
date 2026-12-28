// Signing in through the browser: OAuth with PKCE, which Clerk offers to apps that can't keep a secret.
import { z } from 'zod';

import type { SyncConfig } from './config';

const tokensSchema = z.object({ access_token: z.string().min(1), refresh_token: z.string().min(1), expires_in: z.number().positive() });
export const sessionSchema = z.object({ user: z.string().min(1), access: z.string(), refresh: z.string(), expires: z.number() });
export type Session = z.infer<typeof sessionSchema>;

/** The parts of signing in that differ between the phone and the Mac. */
export type Device = {
  uuid: () => string;
  /** SHA-256 as base64. */
  sha256: (text: string) => Promise<string>;
  /** Opens the page built for this device's return address; gives back the address it returned to, or null if the person closed it. */
  browse: (page: (returnTo: string) => string) => Promise<{ returnTo: string; url: string } | null>;
  /** The system keychain. */
  load: () => Promise<string | null>;
  save: (value: string | null) => Promise<void>;
};

/** The sign-in service no longer accepts this session, as opposed to being unreachable. */
export class SignedOut extends Error {}

async function requestTokens({ issuer, clientId }: SyncConfig, fields: Record<string, string>) {
  const res = await fetch(`${issuer}/oauth/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, ...fields }).toString(),
  });
  if (res.status === 400 || res.status === 401) throw new SignedOut('That sign-in is no longer valid. Sign in again.');
  if (!res.ok) throw new Error(`The sign-in service answered ${res.status}. Try again.`);
  const t = tokensSchema.parse(await res.json());
  return { access: t.access_token, refresh: t.refresh_token, expires: Date.now() + t.expires_in * 1000 };
}

/** Null when the person closed the browser. */
export async function signIn(config: SyncConfig, device: Device): Promise<Session | null> {
  const verifier = device.uuid() + device.uuid();
  const state = device.uuid();
  const challenge = (await device.sha256(verifier)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '');
  const back = await device.browse((returnTo) => {
    const query = { response_type: 'code', client_id: config.clientId, redirect_uri: returnTo, scope: 'openid profile offline_access', state, code_challenge: challenge, code_challenge_method: 'S256' };
    return `${config.issuer}/oauth/authorize?${new URLSearchParams(query)}`;
  });
  if (!back) return null;
  const answer = new URL(back.url).searchParams;
  if (answer.get('state') !== state) throw new Error('The browser came back from a different sign-in. Try again.');
  const code = answer.get('code');
  if (!code) throw new Error(answer.get('error_description') ?? 'Sign-in was refused.');
  const tokens = await requestTokens(config, { grant_type: 'authorization_code', code, redirect_uri: back.returnTo, code_verifier: verifier });
  const res = await fetch(`${config.issuer}/oauth/userinfo`, { headers: { authorization: `Bearer ${tokens.access}` } });
  if (!res.ok) throw new Error(`The sign-in service answered ${res.status}. Try again.`);
  return { ...tokens, user: z.object({ sub: z.string().min(1) }).parse(await res.json()).sub };
}

export const refreshed = async (config: SyncConfig, session: Session): Promise<Session> => ({
  ...session,
  ...(await requestTokens(config, { grant_type: 'refresh_token', refresh_token: session.refresh })),
});
