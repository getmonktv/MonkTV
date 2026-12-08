// Amazon Vega OS (Fire TV): React Native for Vega (apps/vega). The remote, Root and the animation kit are the native
// builds' (native/input.kepler.tsx is Vega's key source); storage, images and the rest are Vega's own.
import { AppState } from 'react-native';
import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import {
  decode,
  encode,
  fromBase64,
  imageFailed,
  noteImageFailed,
  PLAIN,
  SelectedTab,
  signal,
  toBase64,
} from '../common';
import { createAnimation } from '../native/motion';
import { nativeRoot, onKey, setBackLeaves, watchKeys } from '../native/ui';
import type { Kv, Platform, SecretStore } from '../types';
import { imageCached, prefetchImages } from './picture';

// AsyncStorage keeps text: bytes are stored as base64 behind a mark JSON text never starts with.
const BYTES = '\u0001';
function toText(v: unknown): string {
  const e = encode(v);
  return typeof e === 'string' ? e : BYTES + toBase64(e);
}
const fromText = (t: string | null): unknown => (t === null || !t.startsWith(BYTES) ? t : fromBase64(t.slice(1)));

const KV = 'kv:';
const kv: Kv = {
  get: async <T>(k: string) => decode<T>(fromText(await AsyncStorage.getItem(KV + k))),
  set: (k, v) => AsyncStorage.setItem(KV + k, toText(v)),
  del: (k) => AsyncStorage.removeItem(KV + k),
};
/** In the app's private storage, like everything else of the app: Vega has no secret store for apps. */
const SECRET = 'secret:';
const secrets: SecretStore = {
  get: async (k) => (await AsyncStorage.getItem(SECRET + k)) ?? undefined,
  set: (k, v) => AsyncStorage.setItem(SECRET + k, v),
  del: (k) => AsyncStorage.removeItem(SECRET + k),
};

// No network state API without Expo: the device counts as online. A dropped live stream ends as 'network'.
const online = signal(true);
const visible = signal(AppState.currentState !== 'background');
let watching = false;
function watch(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (s) => {
    if (s === 'background') visible.emit(false);
    else if (s === 'active') visible.emit(true);
  });
}

const noop = (): void => undefined;

export const platform = {
  name: 'vega',
  isTV: true,
  lowEnd: false,
  look: PLAIN,
  locale: (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().locale || 'en';
    } catch (_e) {
      return 'en';
    }
  })(),
  webSecurity: false,
  listScroll: {},
  keyboardOverlay: true,
  fieldsOneLine: true,
  fetch: ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)) as typeof fetch,
  kv,
  secrets,
  onKey,
  watchKeys,
  onVisibility: (h: (v: boolean) => void) => {
    watch();
    return visible.on(h);
  },
  onNetwork: (h: (v: boolean) => void) => online.on(h),
  online: true,
  get visible() {
    watch();
    return visible.value;
  },
  // A TV keeps its screen on while video plays.
  keepAwake: noop,
  immersive: noop,
  setBackLeaves,
  rootBack: 'leave',
  prefetchImages,
  imageCached,
  imageFailed,
  noteImageFailed,
  setAppearance: noop,
  ready: noop,
} satisfies Platform;

// Motion counts as lowEnd on Vega until the verbs are measured on a Fire TV Stick 4K Select, and its clipping of rotated
// children is not yet seen on a device (docs/motion.md).
export const animation = createAnimation(true, false);
export const Root = nativeRoot(platform.lowEnd, noop);
export { Gradient, Picture, Surface } from './picture';
export { SelectedTab as Tabs };
export { lru } from '../lru';
export type * from '../types';
