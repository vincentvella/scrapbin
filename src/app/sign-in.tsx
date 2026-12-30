import { ClerkProvider, isClerkAPIResponseError, useClerk, useSignIn, useSignUp } from '@clerk/expo';
import { router } from 'expo-router';
import { openBrowserAsync } from 'expo-web-browser';
import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { ThemedView } from '@/components/themed-view';
import { Button, Field } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { clerkKey } from '@/sync/config';
import { usePhoneSync } from '@/sync/phone';

const UNREACHABLE = 'Couldn’t reach the sign-in service. Check your connection, then try again';
const codeOf = (error: unknown) => (isClerkAPIResponseError(error) ? error.errors[0]?.code : undefined);

function explain(error: unknown): string {
  switch (codeOf(error)) {
    case 'form_code_incorrect':
      return 'That code isn’t right. Check the email and try again';
    case 'verification_expired':
      return 'That code has expired. Send a new one';
    case 'verification_failed':
      return 'Too many wrong codes. Send a new one';
    case 'form_param_format_invalid':
    case 'form_param_nil':
    case 'form_identifier_invalid':
      return 'Enter a full email address, like name@example.com';
    case 'too_many_requests':
    case 'user_locked':
      return 'Too many tries. Wait a while, then try again';
    case undefined:
      return UNREACHABLE;
    default:
      console.warn('[sign-in]', codeOf(error));
      return 'Something went wrong. Try again';
  }
}
const check = ({ error }: { error: unknown }) => {
  if (error) throw error;
};

type Start = { round: number; email: string; problem: string };

function Form({ start, restart }: { start: Start; restart: (email: string) => void }) {
  const clerk = useClerk();
  const { signIn } = useSignIn();
  const { signUp } = useSignUp();
  const { signInWith } = usePhoneSync();
  const [email, setEmail] = useState(start.email);
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState<'next' | 'resend' | null>(null);
  const [problem, setProblem] = useState(start.problem);

  async function attempt(what: 'next' | 'resend', work: () => Promise<void>) {
    if (busy) return;
    setBusy(what);
    setProblem('');
    for (let i = 0; i < 40 && !clerk.loaded; i++) await new Promise((r) => setTimeout(r, 250));
    if (!clerk.loaded) return restart(email); // Clerk starts only once, and until it has, every call waits for good
    await work().catch((e) => setProblem(explain(e)));
    setBusy(null);
  }

  async function sendCode() {
    if (clerk.session) await clerk.signOut(); // left from a try that stopped halfway
    // Clerk only says whether there is an account after the code, so nobody can test whose address has one
    check(await signIn.create({ identifier: email.trim(), signUpIfMissing: true }));
    check(await signIn.emailCode.sendCode());
    setCode('');
    setStep('code');
  }

  async function finish(typed: string) {
    if (!clerk.session) {
      const { error } = await signIn.emailCode.verifyCode({ code: typed.trim() });
      if (error && codeOf(error) !== 'sign_up_if_missing_transfer') {
        if (codeOf(error)) setCode(''); // ready for the next try, unless it was only the connection
        throw error;
      }
      if (error) check(await signUp.create({ transfer: true }));
      check(await (error ? signUp : signIn).finalize());
    }
    const token = await clerk.session?.getToken();
    if (!token) throw new Error('No session after signing in');
    await signInWith(token);
    clerk.signOut().catch(() => {}); // the device has its own login now
    router.back();
  }

  const trouble = !!problem && (
    <ThemedText accessibilityRole="alert" themeColor="danger">
      {problem}
    </ThemedText>
  );

  return step === 'email' ? (
    <>
      <ThemedText themeColor="textSecondary">We’ll email you a code, so there’s no password to remember. If you’re new, this makes your account.</ThemedText>
      <View style={styles.field}>
        <ThemedText type="smallBold">Email address</ThemedText>
        <Field
          key="email"
          accessibilityLabel="Email address"
          placeholder="name@example.com"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          returnKeyType="next"
          onSubmitEditing={() => attempt('next', sendCode)}
        />
      </View>
      {trouble}
      <Button title="Email me a code" disabled={!email.trim()} busy={busy === 'next'} onPress={() => attempt('next', sendCode)} />
      <Button title="How your data is used" kind="secondary" onPress={() => openBrowserAsync('https://scrapbin.app/privacy')} />
    </>
  ) : (
    <>
      <ThemedText themeColor="textSecondary">We sent a code to {email.trim()}. It can take a minute, and may land in your spam folder.</ThemedText>
      <View style={styles.field}>
        <ThemedText type="smallBold">6-digit code</ThemedText>
        <Field
          key="code"
          accessibilityLabel="6-digit code"
          value={code}
          maxLength={6}
          onChangeText={(typed) => {
            setCode(typed);
            if (typed.length === 6) void attempt('next', () => finish(typed));
          }}
          autoFocus
          keyboardType="number-pad"
          textContentType="oneTimeCode"
          autoComplete="one-time-code"
        />
      </View>
      {trouble}
      <Button title="Sign in" disabled={code.length < 6} busy={busy === 'next'} onPress={() => attempt('next', () => finish(code))} />
      <Button title="Send a new code" kind="secondary" busy={busy === 'resend'} onPress={() => attempt('resend', sendCode)} />
      <Button
        title="Use a different email"
        kind="secondary"
        onPress={() => {
          setProblem('');
          setStep('email');
        }}
      />
    </>
  );
}

export default function SignInScreen() {
  const [start, setStart] = useState<Start>({ round: 0, email: '', problem: '' });
  if (!clerkKey) return null;
  return (
    <ThemedView style={styles.flex}>
      <ScrollView contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
        {/* Kept in memory only: Clerk says who this is once, then the device has its own login. */}
        <ClerkProvider key={start.round} publishableKey={clerkKey}>
          <Form start={start} restart={(email) => setStart({ round: start.round + 1, email, problem: UNREACHABLE })} />
        </ClerkProvider>
      </ScrollView>
    </ThemedView>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 }, body: { padding: Spacing.three, gap: Spacing.three }, field: { gap: Spacing.two } });
