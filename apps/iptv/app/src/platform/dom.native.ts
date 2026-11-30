// Native side of the dom seam (dom.ts): the remote (remote.ts), the device locale and the browser.
import { Linking } from 'react-native';
import { getLocales } from 'expo-localization';
import { remote, startRemote } from './remote-source.native';

export function perfMark(name: string): void {
  try { (globalThis as { performance?: { mark?(n: string): void } }).performance?.mark?.(name); } catch (_e) { /* ignore */ }
}

/** The shell: after the screens and norigin. Back is always the app's, so there is nothing to prevent. */
export function onKeyDown(cb: (e: { keyCode: number; key: string; preventDefault(): void }) => void): () => void {
  startRemote();
  return remote.onRest({ down: ({ key }) => cb({ keyCode: 0, key, preventDefault: () => undefined }) });
}

export function exposeDebug(name: string, v: unknown): void { (globalThis as Record<string, unknown>)[name] = v; }

export function deviceLocale(): string {
  try { return getLocales()[0]?.languageTag ?? 'en'; } catch (_e) { return 'en'; }
}

/** Registered by Expo's root component instead. */
export function rootTag(): unknown { return undefined; }

/** Opens a web page in the browser. Only from a press. */
export function openExternal(url: string): void {
  if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => undefined);
}

export function loadClassicScript(src: string): Promise<void> { return Promise.reject(new Error(`no scripts here: ${src}`)); }
