// Phones and tablets (index.ts loads this file only in touch builds): the system's clipboard. What the app copies is a
// source's link or sign-in, so Android is told not to show it in its preview.
import { setStringAsync } from 'expo-clipboard';

export async function copy(text: string): Promise<void> {
  await setStringAsync(text, { android: { isSensitive: true } });
}
