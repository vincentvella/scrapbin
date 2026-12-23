import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Part } from '@/lib/db';
import { CATEGORIES, CATEGORY_LABELS, formatCount, type Category } from '@/lib/parts';

type Props = { parts: Part[]; dragging: boolean; category: Category | null; onPickCategory: (c: Category | null) => void; onAddPhotos: () => void };

/** The home pane: what's in the inventory by category, and where photos go. */
export function Overview({ parts, dragging, category, onPickCategory, onAddPhotos }: Props) {
  const theme = useTheme();
  const total = parts.reduce((n, p) => n + p.quantity, 0);
  const tiles = CATEGORIES.map((c) => {
    const inCat = parts.filter((p) => p.category === c);
    return { category: c, kinds: inCat.length, units: inCat.reduce((n, p) => n + p.quantity, 0) };
  }).filter((t) => t.kinds)
    .sort((a, b) => b.units - a.units);
  const most = tiles[0]?.units ?? 0;

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <View>
        <ThemedText type="subtitle" style={styles.title}>
          {formatCount(total)} {total === 1 ? 'part' : 'parts'}
        </ThemedText>
        <ThemedText themeColor="textSecondary">
          {parts.length} {parts.length === 1 ? 'kind' : 'kinds'} in your inventory
        </ThemedText>
      </View>

      {tiles.length > 0 && (
        <View style={styles.list}>
          {tiles.map((t) => {
            const selected = category === t.category;
            const pick = () => onPickCategory(selected ? null : t.category);
            return (
              <Pressable
                key={t.category}
                accessibilityRole="button"
                accessibilityLabel={`${CATEGORY_LABELS[t.category]}, ${t.kinds} kinds, ${t.units} parts`}
                accessibilityState={{ selected }}
                onPress={pick}
                onAccessibilityTap={pick}
                style={({ pressed }) => [styles.row, selected && { backgroundColor: theme.backgroundElement }, { opacity: pressed ? 0.7 : 1 }]}>
                <ThemedText type="small" style={styles.label}>
                  {CATEGORY_LABELS[t.category]}
                </ThemedText>
                <View style={styles.track}>
                  <View style={[styles.bar, { width: `${(t.units / most) * 100}%`, backgroundColor: theme.accentFill, opacity: category && !selected ? 0.35 : 1 }]} />
                </View>
                <ThemedText type="small" style={styles.units}>
                  {formatCount(t.units)}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.kinds}>
                  {t.kinds} {t.kinds === 1 ? 'kind' : 'kinds'}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      )}

      <View style={[styles.drop, { borderColor: dragging ? theme.accent : theme.backgroundSelected }]}>
        <ThemedText type="smallBold">{dragging ? 'Drop to add these photos' : 'Add more parts'}</ThemedText>
        <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
          Drop photos anywhere in this window. Claude Code identifies and counts the parts, and you review them before anything is saved.
        </ThemedText>
        <Button title="Choose photos…" size="small" onPress={onAddPhotos} />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.four, gap: Spacing.four, maxWidth: 860 },
  title: { fontVariant: ['tabular-nums'] },
  list: { gap: Spacing.half, marginHorizontal: -Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, minHeight: 40, paddingHorizontal: Spacing.two, borderRadius: 8 },
  label: { width: 96 },
  track: { flex: 1 },
  bar: { height: 8, minWidth: 2, borderRadius: 2 },
  units: { width: 56, textAlign: 'right', fontWeight: 500, fontVariant: ['tabular-nums'] },
  kinds: { width: 64, textAlign: 'right', fontVariant: ['tabular-nums'] },
  drop: { borderWidth: 1, borderStyle: 'dashed', borderRadius: 12, padding: Spacing.four, alignItems: 'center', gap: Spacing.two },
  center: { textAlign: 'center', maxWidth: 460 },
});
