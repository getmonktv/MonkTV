// Android (phone, tablet, TV) and iOS/tvOS builds.
import { AppState, Dimensions, Platform as RN, StatusBar } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { getLocales } from 'expo-localization';
import * as NavigationBar from 'expo-navigation-bar';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network';
import * as ScreenOrientation from 'expo-screen-orientation';
import * as SecureStore from 'expo-secure-store';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import { decode, encode, signal } from '../common';
import type { Kv, Platform } from '../types';
import { chunkedSecrets } from './secrets';
import { keys, nativeRoot, prefetchImages, setBackLeaves, startInput } from './ui';

const noop = (): void => undefined;

let db: Promise<SQLiteDatabase> | undefined;
const open = (): Promise<SQLiteDatabase> =>
  (db =
    db ||
    (async () => {
      const d = await openDatabaseAsync('monktv.db');
      await d.execAsync('PRAGMA journal_mode = WAL; CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY NOT NULL, v)');
      return d;
    })());
// JSON text or a blob, as the web stores them.
const kv: Kv = {
  get: async <T>(k: string) =>
    decode<T>((await (await open()).getFirstAsync<{ v: string | Uint8Array }>('SELECT v FROM kv WHERE k = ?', k))?.v),
  set: async (k, v) => {
    await (await open()).runAsync('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)', k, encode(v));
  },
  del: async (k) => {
    await (await open()).runAsync('DELETE FROM kv WHERE k = ?', k);
  },
};

// Only the link counts: a LAN server (Jellyfin, an IPTV box) works without internet.
const isOnline = (s: NetworkState): boolean => s.isConnected !== false;
const online = signal(true);
const visible = signal(AppState.currentState !== 'background');
let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  addNetworkStateListener((s) => online.emit(isOnline(s)));
  getNetworkStateAsync().then((s) => online.emit(isOnline(s)), noop);
  // 'inactive' (a system dialog, the app switcher) is not hidden.
  AppState.addEventListener('change', (s) => {
    if (s === 'background') visible.emit(false);
    else if (s === 'active') visible.emit(true);
  });
}

const isPhone = (): boolean => {
  const { width, height } = Dimensions.get('screen');
  return !RN.isTV && Math.min(width, height) < 600;
};
const KEEP_AWAKE_TAG = 'monktv-playback';

export const platform = {
  name: RN.isTV ? `${RN.OS}-tv` : RN.OS,
  isTV: RN.isTV,
  lowEnd: false,
  locale: (() => {
    try {
      return getLocales()[0].languageTag || 'en';
    } catch (_e) {
      return 'en';
    }
  })(),
  webSecurity: false,
  listScroll: { keyboardShouldPersistTaps: 'handled', keyboardDismissMode: 'on-drag' },
  // Unlike React Native's own, expo's fetch streams the response body.
  fetch: expoFetch as unknown as typeof fetch,
  kv,
  secrets: chunkedSecrets(SecureStore),
  onKey: (h: Parameters<Platform['onKey']>[0]) => {
    startInput();
    return keys.onKey(h);
  },
  watchKeys: (w: Parameters<Platform['watchKeys']>[0]) => {
    startInput();
    return keys.watchKeys(w);
  },
  onVisibility: (h: (v: boolean) => void) => {
    watch();
    return visible.on(h);
  },
  onNetwork: (h: (v: boolean) => void) => {
    watch();
    return online.on(h);
  },
  get online() {
    watch();
    return online.value;
  },
  get visible() {
    watch();
    return visible.value;
  },
  keepAwake(on: boolean) {
    if (on) activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(noop);
    else deactivateKeepAwake(KEEP_AWAKE_TAG).catch(noop);
  },
  immersive(on: boolean) {
    if (RN.isTV) return;
    StatusBar.setHidden(on, 'fade');
    if (RN.OS === 'android') NavigationBar.setVisibilityAsync(on ? 'hidden' : 'visible').catch(noop);
    // Phones are portrait except over full-screen video; tablets turn freely.
    (on || !isPhone()
      ? ScreenOrientation.unlockAsync()
      : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
    ).catch(noop);
  },
  setBackLeaves,
  prefetchImages,
} satisfies Platform;

// Phones start in portrait with the system bars shown.
export const Root = nativeRoot(platform.lowEnd, () => platform.immersive(false));
export { Gradient, Picture } from './ui';
