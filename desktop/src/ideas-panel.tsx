import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { Part, SavedIdea, Taste } from '@/lib/db';

import type { Api } from './server';

export const DIFFICULTY_LABEL = { easy: 'Easy', medium: 'Medium', hard: 'Hard' } as const;

/** How many of an idea's parts you're short of right now. */
const shortCount = (idea: SavedIdea, inventory: Map<number, Part>) =>
  idea.uses.filter((u) => (inventory.get(u.partId)?.quantity ?? 0) < u.quantity).length;

/** "Medium · ~4h · uses 15 of your parts · 1 to buy · 2 short", inside a Text. */
function IdeaFacts({ idea, inventory }: { idea: SavedIdea; inventory: Map<number, Part> }) {
  const theme = useTheme();
  const short = shortCount(idea, inventory);
  return (
    <>
      {DIFFICULTY_LABEL[idea.difficulty]} · ~{idea.hours}h · uses {idea.uses.length} of your parts ·{' '}
      {idea.missing.length ? `${idea.missing.length} to buy` : 'nothing to buy'}
      {short > 0 && <Text style={{ color: theme.danger }}>{` · ${short} short`}</Text>}
    </>
  );
}

/** A brainstorm the server is running (or that failed; then `error` says why). With `ideaId` it's refining that idea and `request` is the feedback. */
export type BrainstormJob = { id: number; request: string; ideaId: number | null; started_at: string; error: string | null };

const startRefine = (api: Api, id: number, feedback: string) => api(`/ideas/${id}/refine`, { method: 'POST', body: { feedback } });
const deleteIdea = (api: Api, id: number) => api(`/ideas/${id}`, { method: 'DELETE' });
const complain = (title: string) => (e: unknown) => Alert.alert(title, e instanceof Error ? e.message : String(e));

/** Keep moves an idea to the sidebar, Pass drops it. Claude remembers both, and the why. */
function RateBar({ api, idea, onRated }: { api: Api; idea: SavedIdea; onRated: (liked: boolean) => void }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<boolean | null>(null);
  function rate(liked: boolean) {
    setBusy(liked);
    api(`/ideas/${idea.id}/rate`, { method: 'POST', body: { liked, note } }).then(
      () => onRated(liked),
      (e) => {
        setBusy(null);
        complain('Could not rate it')(e);
      },
    );
  }
  return (
    <View style={styles.ask}>
      <Field
        accessibilityLabel={`Why, for ${idea.title}`}
        placeholder="Why? Optional, but Claude remembers it for next time"
        value={note}
        onChangeText={setNote}
        style={[styles.flex, styles.compact]}
      />
      <Button title="Keep" kind="secondary" size="small" busy={busy === true} disabled={busy === false} onPress={() => rate(true)} />
      <Button title="Pass" kind="secondary" size="small" busy={busy === false} disabled={busy === true} onPress={() => rate(false)} />
    </View>
  );
}

/** Everything Claude has been told about your taste: ratings and your own notes. Each brainstorm and refine reads it. */
function TasteMemory({ api, reloadOn }: { api: Api; reloadOn: number }) {
  const theme = useTheme();
  const [taste, setTaste] = useState<Taste[]>([]);
  const [note, setNote] = useState('');
  const load = useCallback(() => api<Taste[]>('/taste').then(setTaste, () => {}), [api]);
  useEffect(() => void load(), [load, reloadOn]); // reloadOn: the draft count, which every rating changes

  function add() {
    if (!note.trim()) return;
    api('/taste', { method: 'POST', body: { note } }).then(() => {
      setNote('');
      load();
    }, complain('Could not add the note'));
  }

  return (
    <View style={styles.gap}>
      <ThemedText type="smallBold">What Claude knows about your taste</ThemedText>
      <ThemedText type="small" themeColor="textSecondary">
        Every idea you keep or pass on is listed here, and Claude reads the list before it brainstorms or refines. You can add your own notes.
      </ThemedText>
      <View style={styles.ask}>
        <Field
          accessibilityLabel="Add a taste note"
          placeholder="Add a note, e.g. I don't own a soldering iron"
          value={note}
          onChangeText={setNote}
          onSubmitEditing={add}
          style={styles.flex}
        />
        <Button title="Add" kind="secondary" disabled={!note.trim()} onPress={add} />
      </View>
      {taste.map((t) => (
        <View key={t.id} style={[styles.tasteRow, { borderColor: theme.backgroundSelected }]}>
          <ThemedText type="small" themeColor="textSecondary" style={styles.tasteKind}>
            {t.liked === null ? 'Note' : t.liked ? 'Kept' : 'Passed'}
          </ThemedText>
          <ThemedText type="small" style={styles.flex}>
            {t.liked === null ? t.note : t.idea?.split(':')[0]}
            {t.liked !== null && t.note ? <ThemedText type="small" themeColor="textSecondary">{`: ${t.note}`}</ThemedText> : null}
          </ThemedText>
          <Button title="Forget" kind="secondary" size="small" onPress={() => api(`/taste/${t.id}`, { method: 'DELETE' }).then(load, complain('Could not forget it'))} />
        </View>
      ))}
    </View>
  );
}

type BrainstormProps = {
  api: Api;
  ideas: SavedIdea[];
  jobs: BrainstormJob[];
  newIds: Set<number>;
  inventory: Map<number, Part>;
  onChanged: () => void;
  onOpenIdea: (id: number) => void;
};

const since = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
};

/** Ask Claude Code for project ideas built from the inventory. Runs in the background; leave whenever you like. */
export function BrainstormPanel({ api, ideas, jobs, newIds, inventory, onChanged, onOpenIdea }: BrainstormProps) {
  const theme = useTheme();
  const [request, setRequest] = useState('');
  const [starting, setStarting] = useState(false);

  async function start(text: string) {
    setStarting(true);
    try {
      await api('/ideas', { method: 'POST', body: { request: text } });
      setRequest('');
      onChanged();
    } catch (e) {
      Alert.alert('Could not start the brainstorm', e instanceof Error ? e.message : String(e));
    } finally {
      setStarting(false);
    }
  }

  async function dismiss(id: number) {
    await api(`/ideas/jobs/${id}`, { method: 'DELETE' }).catch(() => {});
    onChanged();
  }

  async function retry(j: BrainstormJob) {
    await dismiss(j.id);
    if (j.ideaId === null) return start(j.request);
    await startRefine(api, j.ideaId, j.request).catch(complain('Could not start refining'));
    onChanged();
  }

  const act = (p: Promise<unknown>, title: string) => p.then(onChanged, complain(title));
  const discardAll = () =>
    Alert.alert(`Discard ${drafts.length} unsaved ${drafts.length === 1 ? 'idea' : 'ideas'}?`, 'Saved ideas are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => act(Promise.all(drafts.map((d) => deleteIdea(api, d.id))), 'Could not discard') },
    ]);

  const label = (j: BrainstormJob) => {
    if (j.ideaId === null) return `Brainstorm${j.request ? ` “${j.request}”` : ''}`;
    return `Refining “${ideas.find((i) => i.id === j.ideaId)?.title ?? 'an idea'}” (${j.request})`;
  };
  const running = jobs.filter((j) => !j.error);
  const failed = jobs.filter((j) => j.error);
  const drafts = ideas.filter((i) => !i.saved);

  return (
    <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
      <ThemedText type="subtitle">
        Brainstorm
      </ThemedText>
      <ThemedText themeColor="textSecondary">
        Claude Code reads your whole inventory and suggests projects to build from it, with build steps and up to three cheap
        parts to buy. It runs in the background, so you can leave this page. Keep saves an idea and Pass drops it. Claude
        remembers both.
      </ThemedText>
      <View style={styles.ask}>
        <Field
          accessibilityLabel="What do you want to build"
          placeholder="What do you want to build? Optional, e.g. something for my desk"
          value={request}
          onChangeText={setRequest}
          onSubmitEditing={() => start(request)}
          style={styles.flex}
        />
        <Button title="Brainstorm" busy={starting} onPress={() => start(request)} />
      </View>

      {running.map((j) => (
        <View key={j.id} style={[styles.job, { backgroundColor: theme.backgroundElement }]}>
          <ActivityIndicator />
          <ThemedText type="small" style={styles.flex}>
            {j.ideaId === null ? label(j).replace('Brainstorm', 'Brainstorming') : label(j)}… {since(j.started_at)} so far (usually a minute or two)
          </ThemedText>
        </View>
      ))}
      {failed.map((j) => (
        <View key={j.id} style={[styles.job, { backgroundColor: theme.backgroundElement }]}>
          <View style={styles.flex}>
            <ThemedText type="small" themeColor="danger">
              {label(j)} failed: {j.error}
            </ThemedText>
          </View>
          <Button
            title="Retry"
            kind="secondary"
            size="small"
            onPress={() => retry(j)}
          />
          <Button title="Dismiss" kind="secondary" size="small" onPress={() => dismiss(j.id)} />
        </View>
      ))}

      {drafts.length > 0 && (
        <View style={styles.gap}>
          <View style={styles.inline}>
            <ThemedText type="smallBold" style={styles.flex}>
              To review ({drafts.length})
            </ThemedText>
            <Button title="Discard all" kind="secondary" size="small" onPress={discardAll} />
          </View>
          {drafts.map((idea) => (
            <View key={idea.id} style={[styles.card, { backgroundColor: theme.backgroundElement }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open idea ${idea.title}`}
                onPress={() => onOpenIdea(idea.id)}
                onAccessibilityTap={() => onOpenIdea(idea.id)}
                style={({ pressed }) => [styles.gapSmall, { opacity: pressed ? 0.7 : 1 }]}>
                <View style={styles.titleLine}>
                  {newIds.has(idea.id) && <View accessibilityLabel="new" style={[styles.newDot, { backgroundColor: theme.accent }]} />}
                  <ThemedText type="smallBold" style={styles.cardTitle}>
                    {idea.title}
                  </ThemedText>
                </View>
                <ThemedText type="small" themeColor="textSecondary">
                  <IdeaFacts idea={idea} inventory={inventory} />
                </ThemedText>
                <ThemedText>{idea.summary}</ThemedText>
              </Pressable>
              <View style={styles.cardActions}>
                <View style={styles.flex}>
                  <RateBar api={api} idea={idea} onRated={onChanged} />
                </View>
                <Button title="Refine…" kind="secondary" size="small" onPress={() => onOpenIdea(idea.id)} />
              </View>
            </View>
          ))}
        </View>
      )}

      <TasteMemory api={api} reloadOn={drafts.length} />
    </ScrollView>
  );
}

type DetailProps = {
  api: Api;
  idea: SavedIdea;
  /** Refine jobs for this idea. */
  jobs: BrainstormJob[];
  inventory: Map<number, Part>;
  onOpenPart: (id: number) => void;
  onChanged: () => void;
  onDeleted: () => void;
  /** After Keep or Pass on a draft. */
  onRated: (liked: boolean) => void;
};

/** One idea, in full: what it uses from the inventory, what to buy, how to build it. Save it if it's a draft, or ask Claude to rework it. */
export function IdeaDetail({ api, idea, jobs, inventory, onOpenPart, onChanged, onDeleted, onRated }: DetailProps) {
  const theme = useTheme();
  const [feedback, setFeedback] = useState('');
  const refining = jobs.find((j) => !j.error);
  const failed = jobs.filter((j) => j.error);

  function remove() {
    if (!idea.saved) return deleteIdea(api, idea.id).then(onDeleted, complain('Could not discard'));
    Alert.alert(`Delete “${idea.title}”?`, 'The idea is removed. Your parts are not touched.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteIdea(api, idea.id).then(onDeleted, complain('Could not delete')) },
    ]);
  }

  function refine() {
    if (!feedback.trim()) return;
    startRefine(api, idea.id, feedback).then(() => {
      setFeedback('');
      onChanged();
    }, complain('Could not start refining'));
  }

  async function dismiss(id: number) {
    await api(`/ideas/jobs/${id}`, { method: 'DELETE' }).catch(() => {});
    onChanged();
  }

  return (
    <ScrollView contentContainerStyle={styles.body}>
      <View>
        <View style={styles.titleLine}>
          <ThemedText type="subtitle">
            {idea.title}
          </ThemedText>
        </View>
        <ThemedText themeColor="textSecondary">
          <IdeaFacts idea={idea} inventory={inventory} />
          {idea.request ? ` · for “${idea.request}”` : ''}
        </ThemedText>
      </View>
      <ThemedText>{idea.summary}</ThemedText>
      {!idea.saved && (
        <View style={styles.gap}>
          <ThemedText type="small" themeColor="textSecondary">
            Not saved yet. Keep saves it, Pass drops it, and Claude remembers which and why.
          </ThemedText>
          <RateBar api={api} idea={idea} onRated={onRated} />
        </View>
      )}

      <View style={styles.gap}>
        <ThemedText type="smallBold">Refine</ThemedText>
        {refining ? (
          <View style={[styles.job, { backgroundColor: theme.backgroundElement }]}>
            <ActivityIndicator />
            <ThemedText type="small" style={styles.flex}>
              Reworking it for “{refining.request}”… {since(refining.started_at)} so far
            </ThemedText>
          </View>
        ) : (
          <View style={styles.ask}>
            <Field
              accessibilityLabel="What should change"
              placeholder="What should change? e.g. use the OLED instead"
              value={feedback}
              onChangeText={setFeedback}
              onSubmitEditing={refine}
              style={styles.flex}
            />
            <Button title="Refine" disabled={!feedback.trim()} onPress={refine} />
          </View>
        )}
        {failed.map((j) => (
          <View key={j.id} style={[styles.job, { backgroundColor: theme.backgroundElement }]}>
            <ThemedText type="small" themeColor="danger" style={styles.flex}>
              Refining for “{j.request}” failed: {j.error}
            </ThemedText>
            <Button title="Dismiss" kind="secondary" size="small" onPress={() => dismiss(j.id)} />
          </View>
        ))}
      </View>

      <View style={styles.gap}>
        <ThemedText type="smallBold">From your inventory</ThemedText>
        <View style={[styles.table, { borderColor: theme.backgroundSelected }]}>
          {idea.uses.map((u, i) => {
            const p = inventory.get(u.partId);
            const lack = !p ? 'not in inventory' : p.quantity < u.quantity ? `have ${p.quantity}` : null;
            const open = () => p && onOpenPart(p.id);
            return (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={`${u.quantity} ${p?.name ?? 'missing part'}, ${u.role}`}
                onPress={open}
                onAccessibilityTap={open}
                style={[styles.tr, i > 0 && { borderTopWidth: 1, borderColor: theme.backgroundSelected }]}>
                <ThemedText type="small" style={styles.qty}>
                  {u.quantity}×
                </ThemedText>
                <ThemedText type="small" themeColor={lack ? 'danger' : 'text'} style={styles.part}>
                  {p ? [p.name, p.value].filter(Boolean).join(' ') : `part #${u.partId}`}
                  {lack ? ` (${lack})` : ''}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.role}>
                  {u.role}
                </ThemedText>
              </Pressable>
            );
          })}
        </View>
      </View>

      {idea.missing.length > 0 && (
        <View style={styles.gap}>
          <ThemedText type="smallBold">To buy</ThemedText>
          <View style={[styles.table, { borderColor: theme.backgroundSelected }]}>
            {idea.missing.map((m, i) => (
              <View key={i} style={[styles.tr, i > 0 && { borderTopWidth: 1, borderColor: theme.backgroundSelected }]}>
                <ThemedText type="small" style={styles.qty}>
                  {m.quantity}×
                </ThemedText>
                <ThemedText type="small" style={styles.part}>
                  {m.name}
                </ThemedText>
                <ThemedText type="small" themeColor="textSecondary" style={styles.role}>
                  {m.why}
                </ThemedText>
              </View>
            ))}
          </View>
        </View>
      )}

      <View style={styles.gap}>
        <ThemedText type="smallBold">Build steps</ThemedText>
        {idea.steps.map((step, i) => (
          <View key={i} style={styles.step}>
            <ThemedText type="small" themeColor="textSecondary" style={styles.stepNo}>
              {i + 1}
            </ThemedText>
            <ThemedText type="small" style={styles.flex}>
              {step}
            </ThemedText>
          </View>
        ))}
      </View>

      <Pressable accessibilityRole="button" accessibilityLabel={`Delete idea ${idea.title}`} onPress={remove} onAccessibilityTap={remove} style={styles.deleteLink}>
        <ThemedText type="small" themeColor="danger">
          {idea.saved ? 'Delete this idea…' : 'Discard this idea'}
        </ThemedText>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.four, gap: Spacing.three, maxWidth: 860 },
  ask: { flexDirection: 'row', gap: Spacing.two, alignItems: 'center' },
  inline: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  compact: { minHeight: 32, paddingVertical: 4, fontSize: 14 },
  gap: { gap: Spacing.two },
  gapSmall: { gap: Spacing.one },
  cardActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingTop: Spacing.one },
  tasteRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingVertical: 4, borderTopWidth: 1 },
  tasteKind: { width: 48 },
  newDot: { width: 8, height: 8, borderRadius: 4 },
  job: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three, padding: Spacing.three, borderRadius: 12 },
  card: { borderRadius: 12, padding: Spacing.three, gap: Spacing.one },
  titleLine: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, flexWrap: 'wrap' },
  cardTitle: { fontSize: 17, lineHeight: 24 },
  table: { borderWidth: 1, borderRadius: 8 },
  tr: { flexDirection: 'row', gap: Spacing.three, paddingHorizontal: Spacing.three, paddingVertical: 8 },
  qty: { width: 36, fontVariant: ['tabular-nums'], fontWeight: 500 },
  part: { flex: 3 },
  role: { flex: 2 },
  step: { flexDirection: 'row', gap: Spacing.two },
  stepNo: { width: 18, textAlign: 'right', fontWeight: 500 },
  deleteLink: { alignSelf: 'flex-start', paddingTop: Spacing.one },
});
