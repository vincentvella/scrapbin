import { router, Stack } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useState } from 'react';
import { Alert, ScrollView, StyleSheet, View } from 'react-native';

import { PartDrawing } from '@/components/part-drawing';
import { PartFields, type PartFieldValues } from '@/components/part-fields';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { addPart, listParts, type Part } from '@/lib/db';
import { exactMatch } from '@/lib/parts';

export default function NewPartScreen() {
  const db = useSQLiteContext();
  const [part, setPart] = useState<PartFieldValues>({ name: '', category: 'other', value: null, package: null });
  const [quantity, setQuantity] = useState(1);
  const [notes, setNotes] = useState('');
  const [inventory, setInventory] = useState<Part[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    listParts(db, '').then(setInventory);
  }, [db]);

  const named = !!part.name.trim();
  const same = named ? exactMatch(part, inventory) : null;

  async function save() {
    setSaving(true);
    try {
      await addPart(db, { ...part, quantity, notes });
      router.back();
    } catch (e) {
      Alert.alert('Could not add it', e instanceof Error ? e.message : String(e));
      setSaving(false);
    }
  }

  return (
    <ThemedView style={styles.flex}>
      <Stack.Screen options={{ title: 'Add part' }} />
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        {named && (
          <View style={styles.drawing}>
            <PartDrawing part={part} width={240} height={140} />
          </View>
        )}
        <PartFields part={part} onChange={setPart} />
        <View style={styles.qtyRow}>
          <ThemedText>Quantity</ThemedText>
          <Stepper label={part.name || 'New part'} value={quantity} onChange={(n) => setQuantity(Math.max(1, n))} />
        </View>
        <Field
          accessibilityLabel="Notes"
          placeholder="Notes (where it's stored, datasheet…)"
          multiline
          value={notes}
          onChangeText={setNotes}
          style={styles.notes}
        />
        {same && <ThemedText themeColor="textSecondary">You already have {same.quantity} of these. This adds to that count.</ThemedText>}
        <Button title="Add part" busy={saving} disabled={!named} onPress={save} />
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  drawing: { alignItems: 'center' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  notes: { minHeight: 80, textAlignVertical: 'top' },
});
