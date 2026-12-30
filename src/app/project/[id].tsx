import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { PartDrawing } from '@/components/part-drawing';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { deleteIdea, listIdeas, listParts, rateIdea, watchData, type Part, type SavedIdea } from '@/lib/db';
import { DIFFICULTY_LABEL } from '@/lib/ideas';
import { analytics } from '@/lib/phone-analytics';

export default function ProjectScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const db = useSQLiteContext();
  const theme = useTheme();
  /** Undefined while loading, null when it was deleted. */
  const [idea, setIdea] = useState<SavedIdea | null>();
  const [parts, setParts] = useState(new Map<number, Part>());

  useEffect(() => {
    const load = async () => {
      const [ideas, all] = [await listIdeas(db), await listParts(db, '')];
      setParts(new Map(all.map((p) => [p.id, p])));
      setIdea(ideas.find((i) => i.id === id) ?? null);
    };
    void load();
    return watchData(load);
  }, [db, id]);

  const leave = (work: Promise<unknown>) =>
    work.then(
      () => router.back(),
      (e) => Alert.alert('That did not work', e instanceof Error ? e.message : String(e)),
    );
  const remove = (saved: SavedIdea) =>
    Alert.alert(`Delete ${saved.title}?`, saved.hasGuide ? 'Its build guide is deleted too.' : undefined, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => leave(deleteIdea(db, id)) },
    ]);

  const row = [styles.row, { backgroundColor: theme.backgroundElement }];
  return (
    <ThemedView style={styles.flex}>
      <Stack.Screen options={{ title: idea?.title ?? 'Project' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
        {idea === null && <ThemedText themeColor="textSecondary">This project was deleted</ThemedText>}
        {idea && (
          <>
            <ThemedText type="small" themeColor="textSecondary">
              {DIFFICULTY_LABEL[idea.difficulty]} · ~{idea.hours}h
            </ThemedText>
            <ThemedText>{idea.summary}</ThemedText>
            {!idea.saved && (
              <View style={styles.rate}>
                <View style={styles.flex}>
                  <Button title="Keep" onPress={() => leave(rateIdea(db, id, true, null).then(() => analytics?.capture('idea saved', {})))} />
                </View>
                <View style={styles.flex}>
                  <Button title="Pass" kind="secondary" onPress={() => leave(rateIdea(db, id, false, null))} />
                </View>
              </View>
            )}
            {idea.hasGuide && <Button title="Open build guide" onPress={() => router.push(`/guide/${id}`)} />}

            <View style={styles.gap}>
              <ThemedText type="smallBold">From your inventory</ThemedText>
              {idea.uses.map((u, i) => {
                const part = parts.get(u.partId);
                const lack = !part ? 'not in inventory' : part.quantity < u.quantity ? `have ${part.quantity}` : null;
                const name = part ? [part.name, part.value].filter(Boolean).join(' ') : 'A deleted part';
                return (
                  <Pressable
                    key={i}
                    accessibilityRole="button"
                    accessibilityLabel={`${u.quantity} ${name}, ${u.role}${lack ? `, ${lack}` : ''}`}
                    disabled={!part}
                    onPress={() => router.push(`/part/${u.partId}`)}
                    style={row}>
                    <ThemedText style={styles.qty}>{u.quantity}×</ThemedText>
                    <View style={styles.flex}>
                      <ThemedText themeColor={lack ? 'danger' : 'text'}>
                        {name}
                        {lack ? ` (${lack})` : ''}
                      </ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {u.role}
                      </ThemedText>
                    </View>
                    {part && <PartDrawing part={part} />}
                  </Pressable>
                );
              })}
            </View>

            {idea.missing.length > 0 && (
              <View style={styles.gap}>
                <ThemedText type="smallBold">To buy</ThemedText>
                {idea.missing.map((m, i) => (
                  <View key={i} style={row}>
                    <ThemedText style={styles.qty}>{m.quantity}×</ThemedText>
                    <View style={styles.flex}>
                      <ThemedText>{m.name}</ThemedText>
                      <ThemedText type="small" themeColor="textSecondary">
                        {m.why}
                      </ThemedText>
                    </View>
                  </View>
                ))}
              </View>
            )}

            <View style={styles.gap}>
              <ThemedText type="smallBold">Build steps</ThemedText>
              {idea.steps.map((step, i) => (
                <View key={i} style={styles.step}>
                  <ThemedText themeColor="textSecondary" style={styles.stepNo}>
                    {i + 1}
                  </ThemedText>
                  <ThemedText style={styles.flex}>{step}</ThemedText>
                </View>
              ))}
            </View>
            {idea.saved && <Button title="Delete project" kind="danger" onPress={() => remove(idea)} />}
          </>
        )}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  gap: { gap: Spacing.two },
  rate: { flexDirection: 'row', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: 12 },
  qty: { minWidth: 32, fontVariant: ['tabular-nums'], fontWeight: 500 },
  step: { flexDirection: 'row', gap: Spacing.two },
  stepNo: { minWidth: 24, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
