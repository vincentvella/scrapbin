import * as SecureStore from 'expo-secure-store';
import { Alert } from 'react-native';

const KEY = 'anthropic_api_key';
const MODEL = 'vision_model';
const ALLOWED = 'anthropic_allowed';

export const MODELS = [
  { id: 'claude-opus-5-5', label: 'Opus 5.5', hint: 'Most accurate, about 3–5¢ a scan' },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', hint: 'Much cheaper, weaker at reading markings' },
] as const;
export const DEFAULT_MODEL = MODELS[0].id;

export const getApiKey = () => SecureStore.getItemAsync(KEY);
/** Removing the key also takes back the permission to send things to Anthropic. */
export async function setApiKey(v: string) {
  if (v) return SecureStore.setItemAsync(KEY, v);
  await SecureStore.deleteItemAsync(ALLOWED);
  await SecureStore.deleteItemAsync(KEY);
}

/** Asks once before anything is sent to Anthropic. Call it before every request; false means don't send. */
export async function allowAnthropic(): Promise<boolean> {
  if (await SecureStore.getItemAsync(ALLOWED)) return true;
  const allowed = await new Promise<boolean>((resolve) =>
    Alert.alert(
      'Send to Anthropic?',
      'Anthropic’s AI identifies your parts and suggests projects. Scrapbin sends it the photos you scan, including anything in the background. When you ask for projects, it sends your parts list, your request and which ideas you kept or passed on.',
      [
        { text: 'Don’t send', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Allow', onPress: () => resolve(true) },
      ],
    ),
  );
  if (allowed) await SecureStore.setItemAsync(ALLOWED, 'yes');
  return allowed;
}

export async function getModel() {
  const m = await SecureStore.getItemAsync(MODEL);
  return MODELS.some((x) => x.id === m) ? m! : DEFAULT_MODEL;
}
export const setModel = (v: string) => SecureStore.setItemAsync(MODEL, v);
