import { ActivityIndicator, Pressable, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';

type ButtonProps = {
  title: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  disabled?: boolean;
  busy?: boolean;
  size?: 'regular' | 'small';
};

export function Button({ title, onPress, kind = 'primary', disabled, busy, size = 'regular' }: ButtonProps) {
  const theme = useTheme();
  const bg = kind === 'primary' ? theme.accentFill : theme.backgroundSelected;
  const fg = kind === 'primary' ? theme.onAccent : kind === 'danger' ? theme.danger : theme.text;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: disabled || busy }}
      disabled={disabled || busy}
      onPress={onPress}
      onAccessibilityTap={disabled || busy ? undefined : onPress} // Basalt: lets VoiceOver/AXPress activate it
      style={({ pressed }) => [styles.button, size === 'small' && styles.buttonSmall, { backgroundColor: bg, opacity: disabled ? 0.4 : pressed ? 0.7 : 1 }]}>
      {busy ? <ActivityIndicator color={fg} /> : <ThemedText type={size === 'small' ? 'small' : 'default'} style={{ color: fg, fontWeight: 500 }}>{title}</ThemedText>}
    </Pressable>
  );
}

export function Field(props: TextInputProps) {
  const theme = useTheme();
  return (
    <TextInput
      placeholderTextColor={theme.textSecondary}
      {...props}
      style={[styles.field, { color: theme.text, backgroundColor: theme.background, borderColor: theme.backgroundSelected }, props.style]}
    />
  );
}

type ChipProps = { label: string; selected?: boolean; onPress?: () => void; accessibilityLabel?: string };

export function Chip({ label, selected, onPress, accessibilityLabel }: ChipProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ selected }}
      onPress={onPress}
      onAccessibilityTap={onPress}
      style={[styles.chip, { backgroundColor: selected ? theme.accentFill : theme.backgroundSelected }]}>
      <ThemedText type="small" style={selected && { color: theme.onAccent }}>
        {label}
      </ThemedText>
    </Pressable>
  );
}

export function Stepper({ value, onChange, label }: { value: number; onChange: (n: number) => void; label: string }) {
  return (
    <View style={styles.stepper}>
      <Chip label="−" accessibilityLabel={`Decrease ${label}`} onPress={() => onChange(Math.max(0, value - 1))} />
      <ThemedText accessibilityLabel={`${label} quantity ${value}`} style={styles.qty}>
        {value}
      </ThemedText>
      <Chip label="+" accessibilityLabel={`Increase ${label}`} onPress={() => onChange(value + 1)} />
    </View>
  );
}

type SegmentedProps<T extends string | number> = {
  label: string;
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Stack options (for long labels); default is side by side, equal widths. */
  vertical?: boolean;
};

/** One choice out of a few, as a single control: exactly one option is selected (a radio group). */
export function Segmented<T extends string | number>({ label, options, value, onChange, vertical }: SegmentedProps<T>) {
  const theme = useTheme();
  return (
    <View
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={[styles.segmented, vertical && styles.segmentedVertical, { borderColor: theme.backgroundSelected, backgroundColor: theme.background }]}>
      {options.map((o) => {
        const selected = o.value === value;
        const press = () => onChange(o.value);
        return (
          <Pressable
            key={String(o.value)}
            accessibilityRole="radio"
            accessibilityLabel={o.label}
            accessibilityState={{ checked: selected }}
            onPress={press}
            onAccessibilityTap={press}
            style={[styles.segment, !vertical && styles.segmentFlex, selected && { backgroundColor: theme.accentFill }]}>
            <ThemedText type="small" numberOfLines={2} style={[styles.segmentText, !vertical && styles.centered, selected && { color: theme.onAccent, fontWeight: 500 }]}>
              {o.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segmented: { flexDirection: 'row', borderWidth: 1, borderRadius: 10, padding: 2, gap: 2 },
  segmentedVertical: { flexDirection: 'column' },
  segment: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8, justifyContent: 'center' },
  segmentFlex: { flex: 1 },
  segmentText: { lineHeight: 20 },
  centered: { textAlign: 'center' },
  button: { borderRadius: 10, minHeight: 44, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: Spacing.three, alignItems: 'center' },
  buttonSmall: { borderRadius: 8, minHeight: 32, paddingVertical: 4, paddingHorizontal: 12 },
  field: { borderRadius: 10, borderWidth: 1, minHeight: 44, paddingHorizontal: 12, paddingVertical: 8, fontSize: 16 },
  chip: { borderRadius: 8, minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, paddingVertical: 4, minWidth: 36, alignItems: 'center' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  qty: { minWidth: 32, textAlign: 'center', fontVariant: ['tabular-nums'], fontWeight: 500 },
});
