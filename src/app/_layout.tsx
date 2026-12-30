import { DarkTheme, DefaultTheme, Stack, ThemeProvider, useSegments } from 'expo-router';
import { SQLiteProvider } from 'expo-sqlite';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';
import { migrate } from '@/lib/db';
import { analytics } from '@/lib/phone-analytics';
import { SyncInBackground } from '@/sync/phone';

const navTheme = (base: typeof DefaultTheme, c: (typeof Colors)['light' | 'dark']) => ({
  ...base,
  colors: { ...base.colors, primary: c.accent, background: c.background, card: c.background, text: c.text, border: c.backgroundSelected },
});
const LIGHT = navTheme(DefaultTheme, Colors.light);
const DARK = navTheme(DarkTheme, Colors.dark);

/** Counts screens. Segments name the route ("part/[id]"), never which part. */
function CountScreens() {
  const screen = useSegments().filter((s) => !s.startsWith('(')).join('/') || 'inventory';
  useEffect(() => analytics?.screen(screen), [screen]);
  return null;
}

export default function RootLayout() {
  const colorScheme = useColorScheme();
  return (
    <ThemeProvider value={colorScheme === 'dark' ? DARK : LIGHT}>
      <SQLiteProvider databaseName="scrapbin.db" onInit={migrate}>
        <SyncInBackground />
        <CountScreens />
        <Stack screenOptions={{ headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Inventory' }} />
          <Stack.Screen name="scan/[id]" options={{ title: 'Review scan' }} />
          <Stack.Screen name="part/[id]" options={{ title: 'Part' }} />
          <Stack.Screen name="project/[id]" options={{ title: 'Project' }} />
          <Stack.Screen name="guide/[id]" options={{ title: 'Build guide' }} />
          <Stack.Screen name="sign-in" options={{ title: 'Sign in' }} />
        </Stack>
      </SQLiteProvider>
    </ThemeProvider>
  );
}
