import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';

import { SyncPanel } from '@/components/sync-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { usePhoneSync } from '@/sync/phone';

export default function SyncScreen() {
  const { snapshot, error, act } = usePhoneSync();
  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
        {error ? <ThemedText>Sync could not start: {error}</ThemedText> : snapshot ? <SyncPanel snapshot={snapshot} act={act} /> : <ActivityIndicator />}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, body: { padding: Spacing.three } });
