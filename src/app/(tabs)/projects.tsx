import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, SectionList, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listIdeas, listParts, listTaste, saveIdeas, watchData, type SavedIdea } from '@/lib/db';
import { brainstormPrompt, DIFFICULTY_LABEL, inventoryText, parseIdeas, tasteText } from '@/lib/ideas';
import { analytics } from '@/lib/phone-analytics';
import { allowAnthropic, getApiKey, getModel } from '@/lib/settings';
import { brainstorm, describeError } from '@/lib/vision';

export default function ProjectsScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [ideas, setIdeas] = useState<SavedIdea[] | null>(null);
  const [hasParts, setHasParts] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  const [request, setRequest] = useState('');
  const [thinking, setThinking] = useState(false);
  const abort = useRef<AbortController | null>(null);

  const load = useCallback(() => {
    void listIdeas(db).then(setIdeas);
    void listParts(db, '').then((p) => setHasParts(p.length > 0));
  }, [db]);
  useFocusEffect(
    useCallback(() => {
      load();
      void getApiKey().then((k) => setHasKey(!!k));
      return watchData(load);
    }, [load]),
  );

  async function suggest() {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setThinking(true);
    try {
      const key = await getApiKey();
      if (!key) throw new Error('No API key. Add one in Settings.');
      if (!(await allowAnthropic())) return;
      analytics?.capture('ideas requested', {});
      const parts = await listParts(db, '');
      const prompt = brainstormPrompt(inventoryText(parts), request, tasteText(await listTaste(db)));
      const found = parseIdeas(await brainstorm(key, await getModel(), prompt, ctrl.signal), new Set(parts.map((p) => p.id)));
      if (!found.length) throw new Error('No usable ideas came back. Try again or reword the request.');
      await saveIdeas(db, request, found);
      setRequest('');
      load();
    } catch (e) {
      if (!ctrl.signal.aborted) Alert.alert('Could not get ideas', describeError(e));
    } finally {
      abort.current = null;
      setThinking(false);
    }
  }

  const sections = [
    { title: 'New ideas', data: ideas?.filter((i) => !i.saved) ?? [] },
    { title: 'Saved', data: ideas?.filter((i) => i.saved) ?? [] },
  ].filter((s) => s.data.length);

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView edges={['top']} style={styles.flex}>
        <SectionList
          sections={sections}
          keyExtractor={(i) => String(i.id)}
          stickySectionHeadersEnabled={false}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.list}
          ListHeaderComponent={
            <View style={styles.gap}>
              <ThemedText type="subtitle">Projects</ThemedText>
              {thinking ? (
                <View style={styles.center}>
                  <ActivityIndicator size="large" />
                  <ThemedText themeColor="textSecondary">Planning projects from your parts… This can take a minute or two.</ThemedText>
                  <Button title="Cancel" kind="secondary" onPress={() => abort.current?.abort()} />
                </View>
              ) : !hasParts ? (
                <>
                  <ThemedText themeColor="textSecondary">Add some parts first, then ask for projects you can build with them.</ThemedText>
                  <Button title="Add a part" kind="secondary" onPress={() => router.push('/part/new')} />
                </>
              ) : !hasKey ? (
                <>
                  <ThemedText themeColor="textSecondary">Add your Anthropic API key to get project ideas from the parts you have.</ThemedText>
                  <Button title="Open Settings" kind="secondary" onPress={() => router.navigate('/settings')} />
                </>
              ) : (
                <>
                  <Field accessibilityLabel="What you'd like to build" placeholder="Something for the garden (optional)" value={request} onChangeText={setRequest} />
                  <Button title="Suggest projects" onPress={suggest} />
                </>
              )}
            </View>
          }
          renderSectionHeader={({ section }) => (
            <ThemedText type="smallBold" style={styles.section}>
              {section.title}
            </ThemedText>
          )}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title}
              onPress={() => router.push(`/project/${item.id}`)}
              style={({ pressed }) => [styles.row, { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 }]}>
              <ThemedText>{item.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {DIFFICULTY_LABEL[item.difficulty]} · ~{item.hours}h · {item.missing.length ? `${item.missing.length} to buy` : 'nothing to buy'}
                {item.hasGuide ? ' · Build guide' : ''}
              </ThemedText>
            </Pressable>
          )}
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: Spacing.three },
  center: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.four },
  list: { paddingHorizontal: Spacing.three, gap: Spacing.two, paddingBottom: BottomTabInset + Spacing.four },
  section: { paddingTop: Spacing.three },
  row: { padding: Spacing.three, borderRadius: 12, gap: Spacing.one },
});
