import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';

import { SyncPanel } from '@/components/sync-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { useSync } from '@/sync/phone';

export default function SyncScreen() {
  const { account, snapshot, error } = useSync();
  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {error ? <ThemedText>Sync could not start: {error}</ThemedText> : account && snapshot ? <SyncPanel snapshot={snapshot} act={account.act} /> : <ActivityIndicator />}
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, body: { padding: Spacing.three } });
