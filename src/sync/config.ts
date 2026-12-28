// Where live sync and sign-in are. None of these are secret. Without them, sync stays hidden in both apps.
const cloud = process.env.EXPO_PUBLIC_SYNC_URL;
const issuer = process.env.EXPO_PUBLIC_SIGN_IN_URL;
const clientId = process.env.EXPO_PUBLIC_SIGN_IN_CLIENT;

export type SyncConfig = { cloud: string; issuer: string; clientId: string };
export const syncConfig: SyncConfig | null = cloud && issuer && clientId ? { cloud, issuer, clientId } : null;
