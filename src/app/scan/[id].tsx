import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MatchPicker } from '@/components/match-picker';
import { useDefaultMatches } from '@/hooks/use-default-matches';
import { PartFields } from '@/components/part-fields';
import { PartDrawing } from '@/components/part-drawing';
import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Chip, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import { getScan, listParts, saveScan, setScanAnalyzed, setScanFailed, type Part, type ReviewItem, type Scan } from '@/lib/db';
import { CONFIDENCE_NOTE, parseDetectedParts, saveSummary, type Confidence } from '@/lib/parts';
import { analytics } from '@/lib/phone-analytics';
import { photoBase64, photoUri } from '@/lib/photos';
import { allowAnthropic, getApiKey, getModel } from '@/lib/settings';
import { analyzePhoto, describeError } from '@/lib/vision';

type Row = ReviewItem & { rowId: number; expanded: boolean };

const CONFIDENCE_ORDER: Record<Confidence, number> = { low: 0, medium: 1, high: 2 };

let nextRowId = 1;
const toRows = (raw: string): Row[] =>
  parseDetectedParts(raw)
    .sort((a, b) => CONFIDENCE_ORDER[a.confidence] - CONFIDENCE_ORDER[b.confidence])
    .map((p) => ({ ...p, rowId: nextRowId++, expanded: false }));

export default function ReviewScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const scanId = Number(id);
  const db = useSQLiteContext();
  const insets = useSafeAreaInsets();
  const theme = useTheme();
  const [scan, setScan] = useState<Scan | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [inventory, setInventory] = useState<Part[] | null>(null);
  const abort = useRef<AbortController | null>(null);

  const analyze = useCallback(
    async (s: Scan) => {
      const ctrl = new AbortController();
      abort.current = ctrl;
      setAnalyzing(true);
      let refused = false;
      try {
        const key = await getApiKey();
        if (!key) throw new Error('No API key. Add one in Settings.');
        refused = !(await allowAnthropic());
        if (refused) throw new Error('Not sent. Scrapbin needs your permission to send this photo to Anthropic.');
        const model = await getModel();
        const { raw } = await analyzePhoto(key, model, await photoBase64(s.photo_path), ctrl.signal);
        await setScanAnalyzed(db, s.id, model, raw);
        setRows(toRows(raw));
        analytics?.capture('scan analyzed', { result: 'ok' });
      } catch (e) {
        analytics?.capture('scan analyzed', { result: refused || ctrl.signal.aborted ? 'cancelled' : 'failed' });
        await setScanFailed(db, s.id, ctrl.signal.aborted ? 'Cancelled' : describeError(e));
      } finally {
        abort.current = null;
        setAnalyzing(false);
        setScan(await getScan(db, s.id));
      }
    },
    [db],
  );

  useEffect(() => {
    listParts(db, '').then(setInventory);
  }, [db]);
  useDefaultMatches(inventory, rows, setRows);

  useEffect(() => {
    let live = true;
    getScan(db, scanId).then((s) => {
      if (!live || !s) return;
      setScan(s);
      if (s.status === 'pending') analyze(s);
      else if (s.status === 'analyzed' && s.raw_json) setRows(toRows(s.raw_json));
    });
    return () => {
      live = false;
      abort.current?.abort();
    };
  }, [db, scanId, analyze]);

  const update = (rowId: number, patch: Partial<Row>) =>
    setRows((rs) => rs.map((r) => (r.rowId === rowId ? { ...r, ...patch } : r)));

  function addRow() {
    setRows((rs) => [
      ...rs,
      { rowId: nextRowId++, expanded: true, name: '', category: 'other', value: null, package: null, quantity: 1 },
    ]);
  }

  async function save() {
    const { items } = saveSummary(rows);
    if (!items.length) {
      Alert.alert('Nothing to save', 'Every row is empty or set to zero.');
      return;
    }
    setSaving(true);
    try {
      await saveScan(db, scanId, items);
      analytics?.capture('scan saved', {});
      router.navigate('/');
    } catch (e) {
      Alert.alert('Could not save', describeError(e));
      setSaving(false);
    }
  }

  const summary = saveSummary(rows);

  if (!scan) return <ThemedView style={styles.flex} />;

  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" automaticallyAdjustKeyboardInsets>
        <Image source={{ uri: photoUri(scan.photo_path) }} style={styles.photo} contentFit="contain" />

        {analyzing ? (
          <View style={styles.center}>
            <ActivityIndicator size="large" />
            <ThemedText themeColor="textSecondary">Identifying parts… This can take 10–30 seconds.</ThemedText>
            <Button title="Cancel" kind="secondary" onPress={() => abort.current?.abort()} />
          </View>
        ) : scan.status === 'failed' || scan.status === 'pending' ? (
          <View style={styles.center}>
            <ThemedText themeColor="danger">{scan.error ?? 'Not analyzed yet'}</ThemedText>
            <Button title="Retry" onPress={() => analyze(scan)} />
          </View>
        ) : scan.status === 'saved' ? (
          <ThemedText themeColor="textSecondary">This scan is already in your inventory</ThemedText>
        ) : (
          <>
            <ThemedText themeColor="textSecondary">
              {rows.length ? 'Check each part, starting with the least certain at the top. Tap a part to edit it.' : 'No parts found. Add them by hand or retake the photo.'}
            </ThemedText>
            {rows.map((r) => (
              <ReviewRow key={r.rowId} row={r} inventory={inventory ?? []} onChange={(p) => update(r.rowId, p)} onRemove={() => setRows((rs) => rs.filter((x) => x.rowId !== r.rowId))} />
            ))}
            <Button title="Add part" kind="secondary" onPress={addRow} />
          </>
        )}
      </ScrollView>
      {scan.status === 'analyzed' && !analyzing && (
        <View style={[styles.footer, { backgroundColor: theme.background, borderColor: theme.backgroundSelected, paddingBottom: insets.bottom + Spacing.two }]}>
          <Button title={summary.label} busy={saving} disabled={!summary.items.length} onPress={save} />
        </View>
      )}
    </ThemedView>
  );
}

type RowProps = { row: Row; inventory: Part[]; onChange: (p: Partial<Row>) => void; onRemove: () => void };

function ReviewRow({ row, inventory, onChange, onRemove }: RowProps) {
  const theme = useTheme();
  const detail = [row.category, row.value, row.package].filter(Boolean).join(' · ');
  const note = [row.confidence && CONFIDENCE_NOTE[row.confidence], row.quantityIsEstimate && 'Count is an estimate'].filter(Boolean).join(' · ');
  return (
    <View style={[styles.row, { backgroundColor: theme.backgroundElement }]}>
      <View style={styles.rowTop}>
        <Pressable accessibilityRole="button" accessibilityLabel={`Edit ${row.name || 'new part'}`} style={[styles.flex, styles.about]} onPress={() => onChange({ expanded: !row.expanded })}>
          <ThemedText numberOfLines={1}>{row.name || 'New part'}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary" numberOfLines={1}>
            {detail}
          </ThemedText>
          {!!note && (
            <ThemedText type="small" themeColor={row.confidence === 'low' ? 'danger' : 'textSecondary'}>
              {note}
            </ThemedText>
          )}
        </Pressable>
        <PartDrawing part={row} />
        <Stepper label={row.name} value={row.quantity} onChange={(quantity) => onChange({ quantity })} />
      </View>
      <MatchPicker item={row} inventory={inventory} onChange={(target) => onChange({ target })} />
      {row.expanded && (
        <>
          <PartFields part={row} onChange={(p) => onChange(p)} />
          <View style={styles.rowActions}>
            <Chip label="Remove" onPress={onRemove} />
            <Chip label="Done" selected onPress={() => onChange({ expanded: false })} />
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.three, gap: Spacing.three, paddingBottom: 120 },
  photo: { width: '100%', aspectRatio: 4 / 3, borderRadius: 12 },
  center: { alignItems: 'center', gap: Spacing.three, paddingVertical: Spacing.four },
  row: { borderRadius: 12, padding: Spacing.three, gap: Spacing.three },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  about: { gap: Spacing.one },
  rowActions: { flexDirection: 'row', justifyContent: 'space-between' },
  footer: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.three, paddingTop: Spacing.two, borderTopWidth: 1 },
});
