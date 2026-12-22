import { StyleSheet, View } from 'react-native';

import { useTheme } from '@/hooks/use-theme';
import { isMetalFilm, resistorBands, type BandColor } from '@/lib/resistor';

const PAINT: Record<BandColor, string> = {
  black: '#1b1b1b',
  brown: '#7a4320',
  red: '#c8322b',
  orange: '#e87a1d',
  yellow: '#ecc92c',
  green: '#2f8a4c',
  blue: '#2856a8',
  violet: '#7c4a9e',
  grey: '#77777a',
  white: '#fbfbfb',
  gold: '#a8842c',
  silver: '#c3c5c8',
};

/** The resistor as it looks on the bench, so a row can be matched to the part by eye. Nothing for other parts. */
export function ResistorBands({ part }: { part: Parameters<typeof resistorBands>[0] }) {
  const theme = useTheme();
  const bands = resistorBands(part);
  if (!bands) return null;
  return (
    <View style={styles.wrap}>
      <View style={[styles.lead, { backgroundColor: theme.textSecondary }]} />
      <View style={[styles.body, { backgroundColor: isMetalFilm(part.name) ? '#8fb8cf' : '#dcc39a' }]}>
        {bands.map((b, i) => (
          <View key={i} style={[styles.band, { backgroundColor: PAINT[b] }]} />
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { width: 48, height: 12, justifyContent: 'center' },
  lead: { position: 'absolute', left: 0, right: 0, top: 5.5, height: 1 },
  body: { marginHorizontal: 6, height: 12, borderRadius: 4, flexDirection: 'row', justifyContent: 'center', gap: 3, overflow: 'hidden' },
  band: { width: 4, height: 12 },
});
