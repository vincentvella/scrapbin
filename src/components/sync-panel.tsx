import { useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import type { Action, Snapshot } from '@/sync/actions';

const STATUS: Record<Snapshot['status'], string> = {
  live: 'Up to date',
  connecting: 'Connecting…',
  offline: 'Offline. Changes are kept here and sent later',
  outdated: 'Update Scrapbin to keep syncing',
  'signed-out': 'Your sign-in ended. Sign in again to keep syncing',
  failed: 'Sync stopped because of an unexpected message. Reopen Scrapbin to try again',
};

type Props = { snapshot: Snapshot; act: (action: Action) => Promise<void> };

/** Sync for parts and projects: sign in, see how it's going, sign out. */
export function SyncPanel({ snapshot, act }: Props) {
  const { signedIn, status, waiting, inBoth, error } = snapshot;
  const [busy, setBusy] = useState(false);
  const run = (action: Action) => act(action).catch((e) => Alert.alert('That did not work', e instanceof Error ? e.message : String(e)));

  async function signIn() {
    setBusy(true);
    await run({ type: 'sign-in' });
    setBusy(false);
  }

  const signOut = () =>
    Alert.alert('Sign out?', `Your parts and projects stay on this device${waiting ? `, but ${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not reached your other devices yet` : ' and stop syncing'}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void run({ type: 'sign-out' }) },
    ]);

  return (
    <View style={styles.gap}>
      <ThemedText themeColor="textSecondary">
        Keeps your parts, counts, saved projects and build guides the same on every device you sign in on. Photos and unfinished scans stay on this device
      </ThemedText>
      {signedIn && (
        <ThemedText accessibilityLabel={`Sync status ${inBoth ? 'waiting for you' : status}`} type="smallBold">
          {inBoth ? 'Waiting for your answer' : STATUS[status]}
          {!inBoth && waiting > 0 && ` · ${waiting} waiting to send`}
        </ThemedText>
      )}
      {error && <ThemedText>Sync could not update this device: {error}</ThemedText>}
      {(!signedIn || status === 'signed-out') && <Button title="Sign in with your browser" busy={busy} onPress={signIn} />}
      {signedIn && inBoth > 0 && (
        <View style={styles.gap}>
          <ThemedText>
            {inBoth === 1 ? '1 kind of part is' : `${inBoth} kinds of parts are`} both on this device and in your account. Did you count the same parts twice, or do you have both?
          </ThemedText>
          <Button title="Same parts: keep the larger count" onPress={() => run({ type: 'join', how: 'same' })} />
          <Button title="I have both: add them up" kind="secondary" onPress={() => run({ type: 'join', how: 'add' })} />
        </View>
      )}
      {signedIn && <Button title="Sign out" kind="secondary" onPress={signOut} />}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: Spacing.three } });
