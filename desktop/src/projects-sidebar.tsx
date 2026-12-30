import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Spacing } from '@/constants/theme';
import { useTheme } from '@/hooks/use-theme';
import type { SavedIdea } from '@/lib/db';
import { DIFFICULTY_LABEL } from '@/lib/ideas';

import type { Selection } from './inventory-drawer';

type Props = { ideas: SavedIdea[]; running: number; newIds: Set<number>; /** Accounts are set up. */ account: boolean; selection: Selection; onSelect: (s: Selection) => void };

/** The left side: where you are (overview, brainstorm) and the projects you've saved. */
export function ProjectsSidebar({ ideas, running, newIds, account, selection, onSelect }: Props) {
  const theme = useTheme();
  return (
    <View style={[styles.sidebar, { backgroundColor: theme.backgroundElement, borderColor: theme.backgroundSelected }]}>
      <ThemedText type="smallBold" style={styles.brand}>
        Scrapbin
      </ThemedText>
      <View style={styles.nav}>
        <NavItem title="Overview" selected={selection === null} onPress={() => onSelect(null)} />
        <NavItem
          title="Brainstorm ideas"
          detail={running ? 'running…' : undefined}
          busy={running > 0}
          selected={selection?.kind === 'brainstorm'}
          onPress={() => onSelect({ kind: 'brainstorm' })}
        />
        {account && <NavItem title="Account" selected={selection?.kind === 'account'} onPress={() => onSelect({ kind: 'account' })} />}
      </View>
      <View style={styles.heading}>
        <ThemedText type="small" themeColor="textSecondary" style={styles.headingText}>
          Saved ideas
        </ThemedText>
        <ThemedText type="small" themeColor="textSecondary">
          {ideas.length}
        </ThemedText>
      </View>
      <ScrollView contentContainerStyle={styles.list}>
        {ideas.map((idea) => {
          const selected = selection?.kind === 'idea' && selection.id === idea.id;
          const open = () => onSelect({ kind: 'idea', id: idea.id });
          return (
            <Pressable
              key={idea.id}
              accessibilityRole="button"
              accessibilityLabel={`Idea ${idea.title}`}
              accessibilityState={{ selected }}
              onPress={open}
              onAccessibilityTap={open}
              style={[styles.idea, selected && { backgroundColor: theme.backgroundSelected }]}>
              <View style={styles.titleRow}>
                {newIds.has(idea.id) && <View accessibilityLabel="new" style={[styles.newDot, { backgroundColor: theme.accent }]} />}
                <ThemedText type="small" numberOfLines={2} style={[styles.ideaTitle, styles.flex]}>
                  {idea.title}
                </ThemedText>
              </View>
              <ThemedText type="small" themeColor="textSecondary" style={styles.metaText}>
                  {DIFFICULTY_LABEL[idea.difficulty]} · ~{idea.hours}h · {idea.missing.length ? `${idea.missing.length} to buy` : 'nothing to buy'}
              </ThemedText>
            </Pressable>
          );
        })}
        {!ideas.length && (
          <ThemedText type="small" themeColor="textSecondary" style={styles.empty}>
            No saved ideas yet. Brainstorm some from your parts.
          </ThemedText>
        )}
      </ScrollView>
    </View>
  );
}

type NavProps = { title: string; detail?: string; busy?: boolean; selected: boolean; onPress: () => void };

function NavItem({ title, detail, busy, selected, onPress }: NavProps) {
  const theme = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected }}
      onPress={onPress}
      onAccessibilityTap={onPress}
      style={[styles.navItem, selected && { backgroundColor: theme.backgroundSelected }]}>
      <ThemedText type="small" style={styles.flex}>
        {title}
      </ThemedText>
      {busy && <ActivityIndicator size="small" />}
      {!!detail && (
        <ThemedText type="small" themeColor="textSecondary">
          {detail}
        </ThemedText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  sidebar: { width: 250, borderRightWidth: 1 },
  brand: { fontSize: 17, paddingHorizontal: Spacing.three, paddingTop: Spacing.three, paddingBottom: Spacing.two },
  nav: { paddingHorizontal: Spacing.two, gap: 2 },
  navItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two, paddingHorizontal: Spacing.two, minHeight: 32, borderRadius: 8 },
  heading: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: Spacing.three, paddingTop: Spacing.four, paddingBottom: Spacing.two },
  headingText: { fontSize: 12, fontWeight: 500 },
  list: { paddingHorizontal: Spacing.two, paddingBottom: Spacing.four, gap: 2 },
  idea: { paddingHorizontal: Spacing.two, paddingVertical: Spacing.two, borderRadius: 8, gap: 4 },
  flex: { flex: 1 },
  ideaTitle: { fontWeight: 500 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.one },
  newDot: { width: 8, height: 8, borderRadius: 4 },
  metaText: { fontSize: 12, lineHeight: 16 },
  empty: { padding: Spacing.two },
});
