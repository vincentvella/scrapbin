import { Platform } from 'react-native';

/**
 * Warm near-neutral surfaces with one copper accent, matching the app icon. `accent` and `danger` are readable as text on
 * every surface of their scheme; `accentFill` is for large areas (buttons, bars), with `onAccent` text on it.
 */
export const Colors = {
  light: {
    text: '#1c1815',
    background: '#faf8f5',
    backgroundElement: '#f2eeea',
    backgroundSelected: '#e5dfd9',
    textSecondary: '#5f5751',
    accent: '#96491f',
    accentFill: '#cf8252',
    onAccent: '#1d110a',
    danger: '#b9252b',
  },
  dark: {
    text: '#f0ebe6',
    background: '#181310',
    backgroundElement: '#221b17',
    backgroundSelected: '#332a24',
    textSecondary: '#ada299',
    accent: '#dc9163',
    accentFill: '#dc9163',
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

/** What the tab bar covers, with the space under it on an iPhone. */
export const BottomTabInset = Platform.select({ ios: 84, android: 80 }) ?? 0;
export const MaxContentWidth = 800;
