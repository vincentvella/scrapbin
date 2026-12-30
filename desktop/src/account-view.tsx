import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, StyleSheet, View } from 'react-native';

import { AccountPanel } from '@/components/account-panel';
import { ThemedText } from '@/components/themed-text';
import { UsagePanel } from '@/components/usage-panel';
import { Spacing } from '@/constants/theme';
import type { SyncView } from '@/sync/actions';

import type { Api } from './server';

/** What the server's sync holds, kept current; null when sync isn't set up. */
export function useSync(api: Api) {
  const [view, setView] = useState<SyncView | null>(null);
  useEffect(() => {
    let gone = false;
    (async () => {
      let next = await api<SyncView | null>('/sync').catch(() => null);
      while (next && !gone) {
        setView(next);
        const seen: number = next.version;
        next = await api<SyncView>(`/sync?seen=${seen}`).catch(() => new Promise<SyncView>((r) => setTimeout(r, 1000, next)));
      }
    })();
    return () => void (gone = true);
  }, [api]);
  return view;
}

export function AccountScreen({ api, view }: { api: Api; view: SyncView | null }) {
  const [usage, setUsage] = useState<{ on: boolean } | null>(null);
  useEffect(() => {
    api<{ on: boolean } | null>('/usage').then(setUsage, () => {});
  }, [api]);
  const share = (on: boolean) =>
    api('/usage', { method: 'PUT', body: { on } }).then(
      () => setUsage({ on }),
      (e) => Alert.alert('That did not work', e instanceof Error ? e.message : String(e)),
    );
  return (
    <ScrollView contentContainerStyle={styles.body}>
      <ThemedText type="subtitle">Account</ThemedText>
      <View style={styles.panel}>{view ? <AccountPanel snapshot={view} act={async (body) => void (await api('/sync', { method: 'POST', body }))} /> : <ActivityIndicator />}</View>
      {usage && (
        <View style={styles.panel}>
          <UsagePanel on={usage.on} onChange={share} />
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({ body: { padding: Spacing.four, gap: Spacing.three }, panel: { maxWidth: 560 } });
