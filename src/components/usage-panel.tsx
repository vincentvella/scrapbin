import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Segmented } from '@/components/ui';
import { Spacing } from '@/constants/theme';

/** The switch for anonymous usage counts (`lib/analytics.ts`). */
export function UsagePanel({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={styles.gap}>
      <ThemedText type="smallBold">Anonymous usage</ThemedText>
      <Segmented
        label="Share anonymous usage"
        options={[
          { value: 'on', label: 'Share' },
          { value: 'off', label: 'Don’t share' },
        ]}
        value={on ? 'on' : 'off'}
        onChange={(v) => onChange(v === 'on')}
      />
      <ThemedText type="small" themeColor="textSecondary">
        Counts which screens and features get used, under a random ID. It never includes your photos, parts, projects or
        email address.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: Spacing.two } });
