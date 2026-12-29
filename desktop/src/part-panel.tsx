import { useEffect, useState } from 'react';
import { Alert, Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { PartFields } from '@/components/part-fields';
import { ThemedText } from '@/components/themed-text';
import { Button, Field, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Part, SavedIdea } from '@/lib/db';
import { CATEGORY_LABELS, formatCount } from '@/lib/parts';

import { PartDrawing } from './part-drawing';
import type { Api } from './server';

type ScanRef = { scan_id: number; quantity: number; created_at: string; photo_path: string };
type Props = {
  api: Api;
  id: number;
  /** Changes when another device may have changed the part. */
  version: number;
  photoUrl: (rel: string) => string;
  onOpenScan: (id: number) => void;
  onOpenIdea: (id: number) => void;
  onChanged: () => void;
  onDone: () => void;
};

const editable = (p: Part) => JSON.stringify([p.name, p.category, p.value, p.package, p.quantity, p.notes]);

/** One inventory part: edit it, see which scans it came from and which ideas need it. */
export function PartPanel({ api, id, version, photoUrl, onOpenScan, onOpenIdea, onChanged, onDone }: Props) {
  const theme = useTheme();
  const [saved, setSaved] = useState<Part | null>(null);
  // An edit remembers the part it started from, because another device may change it meanwhile.
  const [edit, setEdit] = useState<{ was: Part; now: Part } | null>(null);
  const part = edit?.now ?? saved;
  const setPart = (now: Part) => setEdit({ was: edit?.was ?? saved!, now });
  const [scans, setScans] = useState<ScanRef[]>([]);
  const [ideas, setIdeas] = useState<{ id: number; title: string; quantity: number }[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api<Part | null>(`/parts/${id}`).then((p) => (p ? setSaved(p) : onDone()), () => {}); // null once another device deleted it
    api<ScanRef[]>(`/parts/${id}/scans`).then(setScans, () => {});
    api<SavedIdea[]>('/ideas').then(
      (list) => setIdeas(list.filter((i) => i.saved).flatMap((i) => i.uses.filter((u) => u.partId === id).map((u) => ({ id: i.id, title: i.title, quantity: u.quantity })))),
      () => {},
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- onDone is new on every render
  }, [api, id, version]);

  if (!part || !saved) return null;
  const dirty = !!edit && editable(edit.now) !== editable(edit.was);
  const detail = [CATEGORY_LABELS[part.category], part.value, part.package].filter(Boolean).join(' · ');

  async function save() {
    setSaving(true);
    try {
      const p = await api<Part>(`/parts/${id}`, { method: 'PUT', body: { ...part, was: edit?.was ?? saved } });
      setSaved(p);
      setEdit(null);
      onChanged();
    } catch (e) {
      Alert.alert('Could not save', e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  function remove() {
    Alert.alert(`Delete ${saved!.name}?`, 'It is removed from your inventory. Scan photos are kept.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => api(`/parts/${id}`, { method: 'DELETE' }).then(onDone, (e) => Alert.alert('Could not delete', String(e?.message ?? e))) },
    ]);
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <View style={styles.header}>
        <PartDrawing part={part} photoUrl={photoUrl} width={160} height={104} />
        <View style={[styles.flex, styles.heading]}>
          <ThemedText type="subtitle" numberOfLines={2}>
            {part.name || 'Untitled part'}
          </ThemedText>
          <ThemedText themeColor="textSecondary">{detail}</ThemedText>
        </View>
        <View style={styles.qtyBox}>
          <ThemedText type="small" themeColor="textSecondary">
            On hand
          </ThemedText>
          <Stepper label={part.name} value={part.quantity} onChange={(quantity) => setPart({ ...part, quantity })} />
        </View>
      </View>

      <Section title="Details">
        <PartFields labeled part={part} onChange={(p) => setPart({ ...part, ...p })} />
        <View style={styles.labeled}>
          <ThemedText type="small" themeColor="textSecondary">
            Notes
          </ThemedText>
          <Field
            accessibilityLabel="Notes"
            placeholder="Where it's stored, a datasheet link"
            multiline
            value={part.notes ?? ''}
            onChangeText={(notes) => setPart({ ...part, notes: notes || null })}
            style={styles.notes}
          />
        </View>
        <View style={styles.actions}>
          {dirty && <Button title="Discard" kind="secondary" size="small" onPress={() => setEdit(null)} />}
          <Button title={dirty ? 'Save changes' : 'Saved'} size="small" busy={saving} disabled={!dirty} onPress={save} />
        </View>
      </Section>

      {ideas.length > 0 && (
        <Section title={`Used in ${ideas.length} saved ${ideas.length === 1 ? 'idea' : 'ideas'}`}>
          {ideas.map((i, n) => (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={`Idea ${i.title}, needs ${i.quantity}`}
              onPress={() => onOpenIdea(i.id)}
              onAccessibilityTap={() => onOpenIdea(i.id)}
              style={[styles.line, { backgroundColor: theme.backgroundElement }]}>
              <ThemedText type="small" style={styles.flex}>
                {i.title}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                needs {formatCount(i.quantity)}
              </ThemedText>
            </Pressable>
          ))}
        </Section>
      )}

      {scans.length > 0 && (
        <Section title="Added by scans">
          {scans.map((s) => (
            <Pressable
              key={s.scan_id}
              accessibilityRole="button"
              accessibilityLabel={`Scan from ${new Date(s.created_at).toLocaleDateString()}, added ${s.quantity}`}
              onPress={() => onOpenScan(s.scan_id)}
              onAccessibilityTap={() => onOpenScan(s.scan_id)}
              style={[styles.line, { backgroundColor: theme.backgroundElement }]}>
              <Image source={{ uri: photoUrl(s.photo_path) }} style={styles.thumb} />
              <ThemedText type="small" style={styles.flex}>
                {new Date(s.created_at).toLocaleString()}
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                +{formatCount(s.quantity)}
              </ThemedText>
            </Pressable>
          ))}
        </Section>
      )}

      <Pressable accessibilityRole="button" accessibilityLabel="Delete part" onPress={remove} onAccessibilityTap={remove} style={styles.delete}>
        <ThemedText type="small" themeColor="danger">
          Delete this part…
        </ThemedText>
      </Pressable>
    </ScrollView>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText type="smallBold">{title}</ThemedText>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.four, gap: Spacing.four, maxWidth: 760 },
  header: { flexDirection: 'row', alignItems: 'flex-end', gap: Spacing.four },
  qtyBox: { alignItems: 'flex-end', gap: Spacing.one },
  heading: { gap: Spacing.one },
  section: { gap: Spacing.two },
  labeled: { gap: Spacing.one },
  notes: { minHeight: 72, textAlignVertical: 'top' },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.two },
  line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: Spacing.two, borderRadius: 10 },
  thumb: { width: 36, height: 36, borderRadius: 4 },
  delete: { alignSelf: 'flex-start', paddingVertical: Spacing.one },
});
