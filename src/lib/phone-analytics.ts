import Storage from 'expo-sqlite/kv-store';

import { openAnalytics } from './analytics';

// "off" when someone has turned it off. Earlier builds kept their random ID here, which counts as on.
const SETTING = 'analytics';

const opened = openAnalytics({
  key: process.env.EXPO_PUBLIC_POSTHOG_KEY,
  on: Storage.getItemSync(SETTING) !== 'off',
  storage: { getItem: (k) => Storage.getItemSync(k), setItem: (k, v) => Storage.setItemSync(k, v) },
});

export const analytics = opened && {
  ...opened,
  setOn(on: boolean) {
    Storage.setItemSync(SETTING, on ? 'on' : 'off');
    opened.setOn(on);
  },
};
