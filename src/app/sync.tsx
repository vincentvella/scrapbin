import { randomUUID } from 'expo-crypto';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet } from 'react-native';
import { useSync, type SyncAccount } from 'tidesync/expo';

import { SyncPanel } from '@/components/sync-panel';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Spacing } from '@/constants/theme';
import { act } from '@/sync/actions';
import { syncConfig } from '@/sync/config';
import { allParts, type Change } from '@/sync/definition';
import { phoneSync } from '@/sync/phone';

export default function SyncScreen() {
  const [account, setAccount] = useState<SyncAccount<Change> | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (syncConfig) phoneSync(syncConfig).then(setAccount, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, []);
  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {error ? <ThemedText>Sync could not start: {error}</ThemedText> : account ? <Panel account={account} /> : <ActivityIndicator />}
      </ScrollView>
    </ThemedView>
  );
}

function Panel({ account }: { account: SyncAccount<Change> }) {
  const { data, ...state } = useSync(account, allParts);
  return <SyncPanel snapshot={{ ...state, parts: data }} act={(action) => act(account, action, randomUUID)} />;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, body: { padding: Spacing.three } });
