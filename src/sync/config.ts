import type { SyncConfig } from 'tidesync';

// Where live sync and sign-in are. None of these are secret. Without them, sync stays hidden in both apps.
const cloud = process.env.EXPO_PUBLIC_SYNC_URL;
const issuer = process.env.EXPO_PUBLIC_SIGN_IN_URL;
const clientId = process.env.EXPO_PUBLIC_SIGN_IN_CLIENT;

export const syncConfig: SyncConfig | null = cloud && issuer && clientId ? { cloud, issuer, clientId } : null;

/** For signing in on the phone's own screen. Without it, the phone uses the browser, like the Mac. */
export const clerkKey = process.env.EXPO_PUBLIC_CLERK_PUBLISHABLE_KEY;
