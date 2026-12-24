import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Segmented } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useTheme } from '@/hooks/use-theme';
import type { SavedIdea } from '@/lib/db';
import { BOARDS, type BoardName, type GuideView } from '@/lib/guide';

import { complain, JobStatus, type BrainstormJob } from './jobs';
import type { Api } from './server';

const boardNames = Object.keys(BOARDS) as BoardName[];
const typeOptions = [...new Set(boardNames.map((b) => BOARDS[b].type))].map((value) => ({ value, label: value }));
const boardsOf = (type: string) => boardNames.filter((b) => BOARDS[b].type === type);

type SectionProps = { api: Api; idea: SavedIdea; /** This idea's jobs of every kind. */ jobs: BrainstormJob[]; onChanged: () => void; onOpen: () => void };

/** On an idea's page: make its build guide, or open the one it has. */
export function GuideSection({ api, idea, jobs, onChanged, onOpen }: SectionProps) {
  const [board, setBoard] = useState<BoardName>('perf5x7');
  const [starting, setStarting] = useState(false);
  const guideJobs = jobs.filter((j) => j.kind === 'guide');
  const running = guideJobs.find((j) => !j.error);

  function start() {
    setStarting(true);
    api(`/ideas/${idea.id}/guide`, { method: 'POST', body: { board } })
      .then(onChanged, complain('Could not start the build guide'))
      .finally(() => setStarting(false));
  }

  return (
    <View style={styles.gap}>
      <ThemedText type="smallBold">Build guide</ThemedText>
      {!running && (
        <>
          <ThemedText type="small" themeColor="textSecondary">
            {idea.hasGuide
              ? 'Every step is drawn, with each part in its holes. Making another one replaces it.'
              : 'Claude lays the circuit out on a board and draws it step by step, with each part in its holes. It takes a minute or two.'}
          </ThemedText>
          <Segmented label="Board" options={typeOptions} value={BOARDS[board].type} onChange={(type) => type !== BOARDS[board].type && setBoard(boardsOf(type)[0])} />
          <Segmented label="Size" options={boardsOf(BOARDS[board].type).map((value) => ({ value, label: BOARDS[value].size }))} value={board} onChange={setBoard} />
          <View style={styles.actions}>
            {idea.hasGuide && <Button title="Open build guide" onPress={onOpen} />}
            <Button
              title={idea.hasGuide ? 'Make a new one' : 'Build guide'}
              kind={idea.hasGuide ? 'secondary' : 'primary'}
              busy={starting}
              disabled={jobs.some((j) => !j.error)}
              onPress={start}
            />
          </View>
        </>
      )}
      {guideJobs.map((j) => <JobStatus key={j.id} api={api} job={j} label="Laying out the build guide" onChanged={onChanged} />)}
    </View>
  );
}

type PanelProps = { api: Api; idea: SavedIdea; photoUrl: (rel: string) => string; onClose: () => void };

/** The guide itself, one step at a time. */
export function GuidePanel({ api, idea, photoUrl, onClose }: PanelProps) {
  const theme = useTheme();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const [guide, setGuide] = useState<GuideView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    api<GuideView>(`/ideas/${idea.id}/guide`).then(setGuide, (e) => setError(e instanceof Error ? e.message : String(e)));
  }, [api, idea.id]);

  const step = guide?.steps[index];
  return (
    <ScrollView contentOffset={{ x: 0, y: 0 }} contentContainerStyle={styles.body}>
      <View style={styles.actions}>
        <Button title="Back to the idea" kind="secondary" size="small" onPress={onClose} />
      </View>
      {error && <ThemedText themeColor="danger">{error}</ThemedText>}
      {!guide && !error && <ActivityIndicator />}
      {guide && step && (
        <>
          <View>
            <ThemedText type="subtitle">{guide.title}</ThemedText>
            <ThemedText themeColor="textSecondary">{guide.board}</ThemedText>
          </View>
          {index === 0 && (
            <View style={styles.gap}>
              <ThemedText type="smallBold">You will need</ThemedText>
              <View style={styles.needs}>
                {guide.needs.map((need) => <ThemedText key={need} type="small" style={styles.need}>{need}</ThemedText>)}
              </View>
            </View>
          )}
          <View style={styles.actions}>
            <Button title="Back" kind="secondary" size="small" disabled={index === 0} onPress={() => setIndex(index - 1)} />
            <Button title="Next" size="small" disabled={index === guide.steps.length - 1} onPress={() => setIndex(index + 1)} />
            <ThemedText type="smallBold">Step {index + 1} of {guide.steps.length}</ThemedText>
          </View>
          <ThemedText accessibilityLiveRegion="polite">{step.text}</ThemedText>
          {step.joins.length > 0 && (
            <View style={styles.gap}>
              <ThemedText type="smallBold">Solder these, one at a time</ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                The board is turned over like a page, so column 1 is on the right. Solder at every ringed hole and nowhere else. Bare wire must not touch a track with another number unless they meet at a ringed hole.
              </ThemedText>
              <ThemedText type="small" themeColor="textSecondary">
                Bare wire is metal wire with no plastic on it, like the legs you cut off resistors. No bare wire? Use insulated wire, or a jumper with its ends cut off: strip both ends of each piece and solder one piece from each ringed hole to the next. Jumpers are thin, so use them for signals and small currents, not for motors, LED strips or their supply.
              </ThemedText>
              {step.joins.map((join, i) => <ThemedText key={i}>{i + 1}. {join[0]!.toUpperCase() + join.slice(1)}</ThemedText>)}
            </View>
          )}
          <Image
            key={index}
            accessibilityLabel={`Drawing of step ${index + 1}`}
            source={{ uri: `${photoUrl(`guides/${idea.id}/${index}-${scheme}.png`)}&v=${guide.version}` }}
            style={[styles.drawing, { aspectRatio: step.width / step.height, backgroundColor: theme.background }]}
            resizeMode="contain"
          />
          <ThemedText type="small" themeColor="textSecondary">
            The layout is checked against the circuit Claude planned, but nothing checks that the circuit itself works. Look it over before you power it. Parts off the board are not to scale, so go by the names printed on yours.
          </ThemedText>
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  body: { padding: Spacing.four, gap: Spacing.three, maxWidth: 860 },
  gap: { gap: Spacing.two },
  actions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  needs: { flexDirection: 'row', flexWrap: 'wrap', columnGap: Spacing.four, rowGap: Spacing.one },
  need: { minWidth: 240 },
  drawing: { width: '100%', maxHeight: 620 },
});
