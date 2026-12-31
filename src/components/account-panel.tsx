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
  outdated: 'Update Scrapbin to keep your devices the same',
  'signed-out': 'You’ve been signed out. Sign in again to keep your devices the same',
  failed: 'Something went wrong. Your parts are safe on this device. Reopen Scrapbin to try again',
};

type Props = {
  snapshot: Snapshot;
  act: (action: Action) => Promise<void>;
  /** Opens the app's own sign-in screen. Without it, signing in happens in the browser. */
  openSignIn?: () => void;
};

/** The account: sign in, see how it's going, sign out, delete it. */
export function AccountPanel({ snapshot, act, openSignIn }: Props) {
  const { signedIn, email, status, waiting, inBoth, error } = snapshot;
  const [busy, setBusy] = useState<Action['type'] | null>(null);
  const run = async (action: Action, title = 'That did not work', advice?: string, done?: string) => {
    setBusy(action.type);
    await act(action).then(
      () => done && Alert.alert(done),
      (e) => Alert.alert(title, advice ?? (e instanceof Error ? e.message : String(e))),
    );
    setBusy(null);
  };

  const signOut = () =>
    Alert.alert('Sign out?', `Your parts and projects stay on this device${waiting ? `, but ${waiting} ${waiting === 1 ? 'change has' : 'changes have'} not reached your other devices yet` : ' and stop updating your others'}`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void run({ type: 'sign-out' }) },
    ]);

  // Macs sign in through the browser, and those logins can't be ended from here.
  const signOutOthers = () =>
    Alert.alert('Sign out other devices?', 'This signs out every other iPhone that uses your account. Macs stay signed in, so choose Sign out on each Mac yourself. What’s on each device stays there.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out others', onPress: () => void run({ type: 'sign-out-others' }, 'Your other devices may still be signed in', 'Check your connection and try again.', 'Your other iPhones are signed out') },
    ]);

  const deleteAccount = () =>
    Alert.alert('Delete your account?', `${email ? `You’re signed in as ${email}.` : 'Scrapbin could not check which email address this account uses.'} This erases your account and the copy of your parts and projects saved to it, and signs out your other devices. What’s on each device stays there. It cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete account',
        style: 'destructive',
        // An answer lost on the way back looks like a failure, so don't claim nothing happened.
        onPress: () => void run({ type: 'delete-account' }, 'Your account may not be deleted', 'Check your connection and try again. If Scrapbin says you’ve been signed out, it was deleted.'),
      },
    ]);

  return (
    <View style={styles.gap}>
      <ThemedText themeColor="textSecondary">
        {signedIn
          ? 'Your parts, counts, saved projects and build guides are the same on every device you sign in on. Photos and unfinished scans stay on this device.'
          : 'Sign in to keep your parts, counts, saved projects and build guides the same on your iPhone and Mac. Scrapbin works without an account too.'}
      </ThemedText>
      {signedIn && email && <ThemedText>Signed in as {email}</ThemedText>}
      {signedIn && (
        <ThemedText accessibilityLabel={`Account status ${inBoth ? 'waiting for you' : status}`} accessibilityLiveRegion="polite" type="smallBold">
          {inBoth ? 'Waiting for your answer' : STATUS[status]}
          {!inBoth && waiting > 0 && ` · ${waiting} waiting to send`}
        </ThemedText>
      )}
      {error && <ThemedText>This device could not be updated: {error}</ThemedText>}
      {(!signedIn || status === 'signed-out') && (
        <Button title={openSignIn ? 'Sign in' : 'Sign in with your browser'} busy={busy === 'sign-in'} onPress={openSignIn ?? (() => run({ type: 'sign-in' }))} />
      )}
      {signedIn && inBoth > 0 && (
        <View style={styles.gap}>
          <ThemedText>
            {inBoth === 1 ? '1 kind of part is' : `${inBoth} kinds of parts are`} both on this device and in your account. Did you count the same parts twice, or do you have both?
          </ThemedText>
          <Button title="Same parts: keep the larger count" onPress={() => run({ type: 'join', how: 'same' })} />
          <Button title="I have both: add them up" kind="secondary" onPress={() => run({ type: 'join', how: 'add' })} />
        </View>
      )}
      {signedIn && <Button title="Sign out" kind="secondary" disabled={busy === 'delete-account'} onPress={signOut} />}
      {signedIn && status !== 'signed-out' && <Button title="Sign out other devices" kind="secondary" busy={busy === 'sign-out-others'} onPress={signOutOthers} />}
      {signedIn && status !== 'signed-out' && <Button title="Delete account" kind="danger" busy={busy === 'delete-account'} onPress={deleteAccount} />}
    </View>
  );
}

const styles = StyleSheet.create({ gap: { gap: Spacing.three } });
