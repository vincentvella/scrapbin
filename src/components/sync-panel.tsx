import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, Field, Stepper } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Action, Snapshot } from '@/sync/account';

const STATUS: Record<Snapshot['status'], string> = {
  live: 'Live',
  connecting: 'Connecting…',
  offline: 'Offline',
  outdated: 'Update Scrapbin to keep syncing',
  'signed-out': 'Your sign-in ended. Sign in again to keep syncing',
  failed: 'Sync stopped because of an unexpected message. Reopen Scrapbin to try again',
};

type Props = { snapshot: Snapshot; act: (action: Action) => Promise<void> };

/** The live sync trial: a test list of parts, separate from the real inventory. */
export function SyncPanel({ snapshot, act }: Props) {
  const { signedIn, status, waiting, parts } = snapshot;
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const run = (action: Action) => act(action).catch((e) => Alert.alert('That did not work', e instanceof Error ? e.message : String(e)));

  async function signIn() {
    setBusy(true);
    await run({ type: 'sign-in' });
    setBusy(false);
  }

  function signOut() {
    if (!waiting) return void run({ type: 'sign-out' });
    Alert.alert('Sign out and lose unsent changes?', `${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not been sent yet`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void run({ type: 'sign-out' }) },
    ]);
  }

  return (
    <View style={styles.gap}>
      <ThemedText type="small" themeColor="textSecondary">
        A test list for trying live sync. Your real inventory is not part of it
      </ThemedText>
      {signedIn && (
        <ThemedText accessibilityLabel={`Sync status ${status}`} type="smallBold">
          {STATUS[status]}
          {waiting > 0 && ` · ${waiting} waiting to send`}
        </ThemedText>
      )}
      {(!signedIn || status === 'signed-out') && <Button title="Sign in with your browser" busy={busy} onPress={signIn} />}
      {signedIn && (
        <>
          {parts.map((p) => (
            <View key={p.id} style={styles.row}>
              <ThemedText style={styles.flex}>{p.name}</ThemedText>
              <Stepper label={p.name} value={p.quantity} onChange={(n) => n !== p.quantity && run({ type: 'adjust', partId: p.id, by: n - p.quantity })} />
              <Button title="Remove" size="small" kind="danger" onPress={() => run({ type: 'remove', partId: p.id })} />
            </View>
          ))}
          <View style={styles.row}>
            <Field accessibilityLabel="Test part name" placeholder="Part name" value={name} onChangeText={setName} style={styles.flex} />
            <Button
              title="Add"
              disabled={!name.trim()}
              onPress={() => {
                void run({ type: 'add', name, quantity: 1 });
                setName('');
              }}
            />
          </View>
          <Button title="Sign out" kind="secondary" onPress={signOut} />
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: Spacing.three },
  flex: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
});
