import { ActivityIndicator, Alert, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

import type { Api } from './server';

/**
 * Something Claude is doing in the background (or that failed; then `error` says why). `request` is what was asked for:
 * the brainstorm's request, the feedback on the idea being refined, or the board its guide is for.
 */
export type BrainstormJob = { id: number; kind: 'ideas' | 'refine' | 'guide'; request: string; ideaId: number | null; started_at: string; error: string | null };

export const complain = (title: string) => (e: unknown) => Alert.alert(title, e instanceof Error ? e.message : String(e));

export const since = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** One job on its idea's page: how long it has run, or why it failed. */
export function JobStatus({ api, job, label, onChanged }: { api: Api; job: BrainstormJob; label: string; onChanged: () => void }) {
  const theme = useTheme();
  const dismiss = () => api(`/ideas/jobs/${job.id}`, { method: 'DELETE' }).catch(() => {}).then(onChanged);
  return (
    <View style={[styles.job, { backgroundColor: theme.backgroundElement }]}>
      {!job.error && <ActivityIndicator />}
      <ThemedText type="small" themeColor={job.error ? 'danger' : 'text'} style={styles.flex}>
        {job.error ? `${label} failed: ${job.error}` : `${label}… ${since(job.started_at)} so far`}
      </ThemedText>
      {job.error && <Button title="Dismiss" kind="secondary" size="small" onPress={dismiss} />}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  job: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: 12 },
});
