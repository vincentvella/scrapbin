// Anonymous usage counts and error reports, sent to PostHog under a random ID. The phone and the Mac app share this.
// Only send what's listed in `Events`: never part names, notes, photos, ids or anything typed.
import { PostHog, PostHogPersistedProperty, type PostHogOptions } from 'posthog-react-native';

/** What the apps count themselves. PostHog's library adds installs, updates, opens and leaving the app. */
export type Events = {
  'scan analyzed': { result: 'ok' | 'failed' | 'cancelled' };
  'scan saved': Record<string, never>;
  'ideas requested': Record<string, never>;
  'idea saved': Record<string, never>;
  'guide requested': Record<string, never>;
};

type BeforeSend = Extract<NonNullable<PostHogOptions['before_send']>, (...args: never[]) => unknown>;

// Messages React Native itself writes, which name code and never what someone typed. Any other message
// (Anthropic's, SQLite's, JSON.parse's) could quote a part, a note or a file's name.
const SAFE_MESSAGE =
  /^(Cannot (read|set) propert(y|ies) '[\w$]+' of (undefined|null)|Cannot read property of (undefined|null)|Property '[\w$]+' doesn't exist|(undefined|null|Object) is not a function|Cannot convert (undefined|null) value to object|iterator method is not callable|Maximum call stack size exceeded.*|Network request failed|Aborted)$/;

type Trace = { frames?: { filename?: string }[] };
// On a Mac, the path to the app can hold the person's user name.
const withoutHome = (trace?: Trace) => trace && { ...trace, frames: trace.frames?.map((f) => ({ ...f, filename: f.filename?.replace(/\/Users\/[^/]+/, '~') })) };

/** The last stop before anything leaves the device: adds which app it is, and takes out links, error messages and user names. */
export const clean: BeforeSend = (event) => {
  const { url, $exception_list, $exception_message, $exception_steps, ...properties } = event.properties ?? {};
  if (Array.isArray($exception_list)) {
    properties.$exception_list = ($exception_list as { value?: string; stacktrace?: Trace }[]).map((e) => ({
      ...e,
      stacktrace: withoutHome(e.stacktrace),
      value: SAFE_MESSAGE.test(e.value ?? '') ? e.value : 'Message removed',
    })) as never;
  }
  return { ...event, properties: { ...properties, app: 'scrapbin' } };
};

type Options = {
  /** Public. Without one that starts `phc_` nothing is sent, and the setting is hidden. */
  key: string | undefined;
  on: boolean;
  /** Where the library keeps its random ID and what it hasn't sent yet. */
  storage: PostHogOptions['customStorage'];
  /** For the Mac, where the library can't look these up. */
  app?: PostHogOptions['customAppProperties'];
};

/** Whoever calls this keeps the choice; it only acts on it. */
export function openAnalytics({ key, on, storage, app }: Options) {
  if (!key?.startsWith('phc_')) return null;
  let client: PostHog | undefined;

  // Made only while sharing is on: even opted out, the library fetches its settings from PostHog.
  function start() {
    client ??= new PostHog(key!, {
      host: process.env.EXPO_PUBLIC_POSTHOG_HOST || 'https://us.i.posthog.com',
      customStorage: storage,
      customAppProperties: app,
      personProfiles: 'never',
      disableGeoip: true,
      disableSurveys: true,
      disableRemoteFeatureFlags: true,
      before_send: clean,
      errorTracking: { autocapture: { uncaughtExceptions: true, unhandledRejections: true, console: [] } },
    });
  }
  if (on) start();

  return {
    capture: <E extends keyof Events>(event: E, extra: Events[E]) => void client?.capture(event, extra),
    screen: (name: string) => void client?.screen(name),
    isOn: () => on,
    /** Turning it off forgets the ID, so turning it back on starts as someone new. */
    setOn(next: boolean) {
      if (next === on) return;
      on = next;
      if (on) {
        start();
        client?.optIn();
      } else {
        client?.reset();
        client?.setPersistedProperty(PostHogPersistedProperty.Queue, null); // reset keeps what hasn't been sent yet
        client?.optOut();
      }
    },
  };
}
