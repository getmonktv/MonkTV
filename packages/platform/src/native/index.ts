// Android (phone, tablet, TV), iPhone/iPad and Apple TV builds.
import { Appearance as RNAppearance, Platform as RN, StatusBar } from 'react-native';
import { fetch as expoFetch } from 'expo/fetch';
import { totalMemory } from 'expo-device';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { getLocales } from 'expo-localization';
import * as NavigationBar from 'expo-navigation-bar';
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState, NetworkStateType } from 'expo-network';
import * as SecureStore from 'expo-secure-store';
import * as SplashScreen from 'expo-splash-screen';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import * as SystemUI from 'expo-system-ui';
import { decode, encode, imageFailed, lowRam, noteImageFailed, signal } from '../common';
import type { Appearance, Kv, Look, PhoneInput, Platform, SystemScheme } from '../types';
import { appShown, createAnimation } from './motion';
import { chunkedSecrets } from './secrets';
import { systemTabs } from './tabs';
import { glass, imageCached, prefetchImages } from './picture';
import { onAddonLink } from './links';
import { isPhone, nativeRoot, onKey, setBackLeaves, watchKeys } from './ui';

// The launch screen stays until the first screen is ready (platform.ready()), then goes at once: the app's copy of it
// is already drawn over the first screen, and that copy wakes and fades (`splashCopy`). At module load, as Expo
// advises: before anything renders.
SplashScreen.preventAutoHideAsync().catch(() => undefined);
SplashScreen.setOptions({ duration: 0, fade: false });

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
const linkOf = (s: NetworkState): 'none' | 'mobile' | 'other' =>
  s.isConnected === false ? 'none' : s.type === NetworkStateType.CELLULAR ? 'mobile' : 'other';
const link = signal<ReturnType<typeof linkOf>>('other');
let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  addNetworkStateListener((s) => link.emit(linkOf(s)));
  getNetworkStateAsync().then((s) => link.emit(linkOf(s)), noop);
}

const KEEP_AWAKE_TAG = 'monktv-playback';

const look: Look = {
  idiom: RN.isTV ? 'plain' : RN.OS === 'ios' ? 'apple' : 'material',
  material: glass ? 'glass' : 'solid',
  edgeSwipe: !RN.isTV && RN.OS === 'ios',
  systemTabs,
  // Apple TV (docs/platforms.md › tvOS): focus is a lift, and no text under 23 pt (body 26).
  ...(RN.isTV && RN.OS === 'ios'
    ? { cardFocus: 'shadow' as const, minText: { label: 23, caption: 23, body: 26 } }
    : {}),
};

/** The theme last set: immersive(false) shows the bars again in it. Night until the app sets its theme. */
let appearance: Appearance = { dark: true, background: '#0F0D0B' };
function applyAppearance(a: Appearance): void {
  // The window behind the app (rotation, the keyboard's edge): no flash of another colour.
  SystemUI.setBackgroundColorAsync(a.background).catch(noop);
  if (RN.isTV) return;
  StatusBar.setBarStyle(a.dark ? 'light-content' : 'dark-content', true);
  // Keyboards, alerts, glass and the system tab bar follow the app's theme; in Auto, the device's (no override).
  if (RN.OS === 'ios') {
    forced = !a.auto;
    RNAppearance.setColorScheme(a.auto ? 'unspecified' : a.dark ? 'dark' : 'light');
  }
  // expo-navigation-bar 58: 'light' draws light buttons (for a dark page), 'dark' dark ones.
  if (RN.OS === 'android') NavigationBar.NavigationBar.setStyle(a.dark ? 'light' : 'dark');
}

/** iOS reports the forced scheme while the app forces one. */
let forced = false;
/** Phones and tablets: the device's appearance (in Auto the app forces none, so iOS reports the device's). */
const systemScheme: SystemScheme | undefined = RN.isTV
  ? undefined
  : {
      dark() {
        if (forced) {
          forced = false;
          RNAppearance.setColorScheme('unspecified');
        }
        return RNAppearance.getColorScheme() !== 'light';
      },
      onChange(h) {
        const sub = RNAppearance.addChangeListener(() => h());
        return () => sub.remove();
      },
    };

let launched = false;

/** Inlined by Metro (apps/native/metro.config.ts): '1' in TV builds (EXPO_TV=1), '0' in the others. */
declare const process: { env: { EXPO_PUBLIC_TV?: string } };
declare const require: (id: string) => unknown;
/** The player's gestures, brightness and the phone's portrait lock: not in TV builds, whose production bundle drops
 *  the requires below (the Android TV build installs on phones too, where `isTV` is false). */
const touch = process.env.EXPO_PUBLIC_TV !== '1';
/** What a TV build adds: tv.android.ts (launcher row, phone input, voice search) or tv.ios.ts (none of them). */
const tv = process.env.EXPO_PUBLIC_TV === '1' ? (require('./tv') as typeof import('./tv')) : undefined;
const speech =
  process.env.EXPO_PUBLIC_TV === '1' ? tv?.speech : (require('./speech') as typeof import('./speech')).speech;
const ScreenOrientation = touch
  ? (require('expo-screen-orientation') as typeof import('expo-screen-orientation'))
  : undefined;
const gestures = touch ? (require('../gestures') as typeof import('../gestures')) : undefined;
const phoneInput: PhoneInput | undefined = tv?.phoneInput;

export const platform = {
  launcher: tv?.launcher,
  onAddonLink,
  name: RN.isTV ? `${RN.OS}-tv` : RN.OS,
  isTV: RN.isTV,
  lowEnd: lowRam(totalMemory),
  look,
  locale: (() => {
    try {
      return getLocales()[0].languageTag || 'en';
    } catch (_e) {
      return 'en';
    }
  })(),
  webSecurity: false,
  cors: false,
  ...(RN.isTV && RN.OS === 'ios' ? { fieldsOneLine: true } : {}),
  ...(phoneInput ? { phoneInput } : {}),
  listScroll: { keyboardShouldPersistTaps: 'handled', keyboardDismissMode: 'on-drag' },
  // Unlike React Native's own, expo's fetch streams the response body.
  fetch: expoFetch as unknown as typeof fetch,
  kv,
  secrets: chunkedSecrets(SecureStore),
  onKey,
  watchKeys,
  onVisibility: (h: (v: boolean) => void) => appShown.on(h),
  onNetwork: (h: (v: boolean) => void) => {
    watch();
    return link.on((l) => h(l !== 'none'));
  },
  get online() {
    watch();
    return link.value !== 'none';
  },
  ...(RN.isTV
    ? {}
    : {
        mobileData() {
          watch();
          return link.value === 'mobile';
        },
      }),
  get visible() {
    return appShown.value;
  },
  keepAwake(on: boolean) {
    if (on) activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(noop);
    else deactivateKeepAwake(KEEP_AWAKE_TAG).catch(noop);
  },
  immersive(on: boolean) {
    if (RN.isTV) return;
    StatusBar.setHidden(on, 'fade');
    if (RN.OS === 'android') NavigationBar.setVisibilityAsync(on ? 'hidden' : 'visible').catch(noop);
    if (!on) applyAppearance(appearance);
    // Phones are portrait except over full-screen video; tablets turn freely.
    if (ScreenOrientation)
      (on || !isPhone()
        ? ScreenOrientation.unlockAsync()
        : ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP)
      ).catch(noop);
  },
  setBackLeaves,
  rootBack: 'leave',
  prefetchImages,
  imageCached,
  imageFailed,
  noteImageFailed,
  useGestures: gestures?.useGestures,
  useDragX: gestures?.useDragX,
  useDragY: gestures?.useDragY,
  usePullDown: gestures?.usePullDown,
  haptic: touch ? (require('./haptic') as typeof import('./haptic')).haptic : undefined,
  copy: touch ? (require('./copy') as typeof import('./copy')).copy : undefined,
  brightness: touch ? (require('./brightness') as typeof import('./brightness')).brightness : undefined,
  // Phones and tablets crop in the system's editor; Android TV (tv.android.ts) takes the centre; Apple TV has none.
  pickPhoto: touch ? (require('./photo') as typeof import('./photo')).photoPicker(true) : tv?.pickPhoto,
  setAppearance(a: Appearance) {
    appearance = a;
    applyAppearance(a);
  },
  ...(systemScheme ? { systemScheme } : {}),
  ...(speech ? { speech } : {}),
  splashCopy: true,
  ready() {
    if (launched) return;
    launched = true;
    SplashScreen.hide();
  },
} satisfies Platform;

export const animation = createAnimation(platform.lowEnd);

// Phones start in portrait with the system bars shown.
export const Root = nativeRoot(platform.lowEnd, () => platform.immersive(false));
export { Gradient, Picture, Surface } from './picture';
export { Tabs } from './tabs';
export { lru } from '../lru';
export type * from '../types';
