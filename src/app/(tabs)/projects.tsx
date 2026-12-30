import { router, useFocusEffect } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { BottomTabInset, Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { listIdeas, watchData, type SavedIdea } from '@/lib/db';
import { DIFFICULTY_LABEL } from '@/lib/ideas';

/** Ideas saved on the Mac, which is where they're made. */
export default function ProjectsScreen() {
  const db = useSQLiteContext();
  const theme = useTheme();
  const [ideas, setIdeas] = useState<SavedIdea[] | null>(null);

  useFocusEffect(
    useCallback(() => {
      const load = () => void listIdeas(db).then(setIdeas);
      load();
      return watchData(load);
    }, [db]),
  );

  return (
    <ThemedView style={styles.flex}>
      <SafeAreaView edges={['top']} style={styles.flex}>
        <ThemedText type="subtitle" style={styles.header}>
          Projects
        </ThemedText>
        <FlatList
          data={ideas ?? []}
          keyExtractor={(i) => String(i.id)}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={item.title}
              onPress={() => router.push(`/project/${item.id}`)}
              style={({ pressed }) => [styles.row, { backgroundColor: theme.backgroundElement, opacity: pressed ? 0.7 : 1 }]}>
              <ThemedText>{item.title}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                {DIFFICULTY_LABEL[item.difficulty]} · ~{item.hours}h{item.hasGuide ? ' · Build guide' : ''}
              </ThemedText>
            </Pressable>
          )}
          ListEmptyComponent={
            ideas ? (
              <View style={styles.empty}>
                <ThemedText themeColor="textSecondary">No projects yet. Ideas you keep in the Mac app show up here once you sign in on both.</ThemedText>
                <Button title="Open Settings to sign in" kind="secondary" onPress={() => router.navigate('/settings')} />
              </View>
            ) : undefined
          }
        />
      </SafeAreaView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { paddingHorizontal: Spacing.three, paddingBottom: Spacing.two },
  list: { paddingHorizontal: Spacing.three, gap: Spacing.two, paddingBottom: BottomTabInset + Spacing.four },
  row: { padding: Spacing.three, borderRadius: 12, gap: Spacing.one },
  empty: { gap: Spacing.three, paddingTop: Spacing.five },
});
