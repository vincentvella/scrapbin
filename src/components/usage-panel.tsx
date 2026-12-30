import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Segmented } from '@/components/ui';
import { Spacing } from '@/constants/theme';

/** The switch for anonymous usage counts (`lib/analytics.ts`). */
export function UsagePanel({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <View style={styles.gap}>
      <ThemedText type="smallBold">Anonymous usage and errors</ThemedText>
      <Segmented
        label="Share anonymous usage and errors"
        options={[
          { value: 'on', label: 'Share' },
          { value: 'off', label: 'Don’t share' },
        ]}
        value={on ? 'on' : 'off'}
        onChange={(v) => onChange(v === 'on')}
      />
      <ThemedText type="small" themeColor="textSecondary">
        Which screens and features get used and what goes wrong, under a random ID. It never includes your photos, parts,
        projects or email address.
      </ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: Spacing.two } });
