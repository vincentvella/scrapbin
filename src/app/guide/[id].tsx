import { useLocalSearchParams } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, useWindowDimensions, View } from 'react-native';
import { GuideStep, themes, underside, type Guide } from 'soldermate';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { getGuide, watchData } from '@/lib/db';
import { GUIDE_NOTES } from '@/lib/guide';
import { boardLabel, guideNeeds } from '@/lib/guide-text';

/** Shown when a guide can't be drawn: it came from a newer Scrapbin, with parts this one doesn't know. */
export function ErrorBoundary() {
  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
        <ThemedText>This build guide can&apos;t be drawn here. Update Scrapbin and open it again.</ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

export default function GuideScreen() {
  const id = Number(useLocalSearchParams<{ id: string }>().id);
  const db = useSQLiteContext();
  const scheme = useColorScheme() === 'dark' ? 'dark' : 'light';
  const room = useWindowDimensions().width - 2 * Spacing.three;
  /** Undefined while loading, null when there is none any more. */
  const [json, setJson] = useState<string | null>();
  const [chosen, setIndex] = useState(0);
  /** How wide the drawing is in mm, known once it has been laid out. */
  const [width, setWidth] = useState<number | null>(null);
  const guide = useMemo(() => (json ? (JSON.parse(json) as Guide) : null), [json]);

  useEffect(() => {
    const load = () => void getGuide(db, id).then(setJson);
    load();
    return watchData(load);
  }, [db, id]);

  if (!guide)
    return (
      <ThemedView style={styles.flex}>
        <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
          {json === null && <ThemedText themeColor="textSecondary">This project has no build guide any more. Make a new one in the Mac app</ThemedText>}
        </ScrollView>
      </ThemedView>
    );

  const index = Math.min(chosen, guide.steps.length - 1); // a new guide may be shorter
  const step = guide.steps[index];
  const joins = underside(guide, index);
  const scale = width ? room / width : 1;
  const go = (to: number) => {
    setIndex(to);
    setWidth(null);
  };

  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body}>
        <View>
          <ThemedText type="smallBold">{guide.title}</ThemedText>
          <ThemedText type="small" themeColor="textSecondary">
            {boardLabel(guide)}
          </ThemedText>
        </View>
        <View style={styles.steps}>
          <Button title="Back" kind="secondary" size="small" disabled={index === 0} onPress={() => go(index - 1)} />
          <ThemedText type="smallBold">
            Step {index + 1} of {guide.steps.length}
          </ThemedText>
          <Button title="Next" size="small" disabled={index === guide.steps.length - 1} onPress={() => go(index + 1)} />
        </View>
        <ThemedText accessibilityLiveRegion="polite">{step.text}</ThemedText>
        <View
          key={`${index} ${scheme}`}
          accessible
          accessibilityRole="image"
          accessibilityLabel={`Drawing of step ${index + 1}`}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width / scale)}
          style={[styles.drawing, { opacity: width ? 1 : 0 }]}>
          <GuideStep guide={guide} step={index} theme={themes[scheme]} scale={scale} />
        </View>
        {joins.length > 0 && (
          <View style={styles.gap}>
            <ThemedText type="smallBold">Solder these, one at a time</ThemedText>
            {joins.map((join, i) => (
              <ThemedText key={i}>
                {i + 1}. {join.text[0]!.toUpperCase() + join.text.slice(1)}
              </ThemedText>
            ))}
            <ThemedText type="small" themeColor="textSecondary">
              {GUIDE_NOTES.turnedOver}
            </ThemedText>
            <ThemedText type="small" themeColor="textSecondary">
              {GUIDE_NOTES.bareWire}
            </ThemedText>
          </View>
        )}
        {index === 0 && (
          <View style={styles.gap}>
            <ThemedText type="smallBold">You will need</ThemedText>
            {guideNeeds(guide).map((need) => (
              <ThemedText key={need}>{need}</ThemedText>
            ))}
          </View>
        )}
        <ThemedText type="small" themeColor="textSecondary">
          {GUIDE_NOTES.checked}
        </ThemedText>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  body: { padding: Spacing.three, gap: Spacing.three, paddingBottom: Spacing.six },
  gap: { gap: Spacing.two },
  steps: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  drawing: { alignSelf: 'flex-start' },
});
