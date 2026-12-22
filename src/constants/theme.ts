import { Platform } from 'react-native';

/** Neutral graphite surfaces with one copper accent. `accent` and `danger` are readable as text on every surface of their scheme. */
export const Colors = {
  light: {
    text: '#171717',
    background: '#fafafa',
    backgroundElement: '#f0f0f1',
    backgroundSelected: '#e2e2e4',
    textSecondary: '#5a5a5f',
    accent: '#96491f',
    onAccent: '#ffffff',
    danger: '#b9252b',
  },
  dark: {
    text: '#ededed',
    background: '#141415',
    backgroundElement: '#1c1c1e',
    backgroundSelected: '#2b2b2e',
    textSecondary: '#a1a1a6',
    accent: '#dc9163',
    onAccent: '#1d110a',
    danger: '#f27a7d',
  },
} as const;

export type ThemeColor = keyof typeof Colors.light & keyof typeof Colors.dark;

export const Spacing = {
  half: 2,
  one: 4,
  two: 8,
  three: 16,
  four: 24,
  five: 32,
  six: 64,
} as const;

export const BottomTabInset = Platform.select({ ios: 50, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
