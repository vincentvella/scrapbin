import Constants from 'expo-constants';
import { randomUUID } from 'expo-crypto';
import Storage from 'expo-sqlite/kv-store';
import { Platform } from 'react-native';

import { openAnalytics } from './analytics';

export const analytics = openAnalytics({
  key: process.env.EXPO_PUBLIC_POSTHOG_KEY,
  host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
  version: Constants.expoConfig?.version ?? '0',
  properties: { platform: Platform.OS, $os: Platform.OS === 'ios' ? 'iOS' : 'Android', $os_version: String(Platform.Version) },
  store: { get: () => Storage.getItemSync('analytics'), set: (v) => Storage.setItemSync('analytics', v) },
  randomUUID,
});
