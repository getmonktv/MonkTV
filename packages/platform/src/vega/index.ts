// Amazon Vega OS (Fire TV): React Native for Vega (apps/vega). The remote, Root and the animation kit are the native
// builds' (native/input.kepler.tsx is Vega's key source); storage, images and the rest are Vega's own.
import { AppState } from 'react-native';
import AsyncStorage from '@amazon-devices/react-native-async-storage__async-storage';
import { decode, encode, SelectedTab, signal } from '../common';
import { createAnimation } from '../native/motion';
import { keys, nativeRoot, setBackLeaves, startInput } from '../native/ui';
import type { Kv, Platform, SecretStore } from '../types';
import { prefetchImages } from './picture';

// AsyncStorage keeps text: bytes are stored as base64 behind a mark JSON text never starts with.
const BYTES = '\u0001';
function toText(v: unknown): string {
  const e = encode(v);
  if (typeof e === 'string') return e;
  let s = '';
  for (let i = 0; i < e.length; i += 0x8000) s += String.fromCharCode(...e.subarray(i, i + 0x8000));
  return BYTES + btoa(s);
}
function fromText(t: string | null): unknown {
  if (t === null || !t.startsWith(BYTES)) return t;
  const s = atob(t.slice(1));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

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
  AppState.addEventListener('change', onState);
}

function onState(s: string): void {
  if (s === 'background') visible.emit(false);
  else if (s === 'active') visible.emit(true);
}

const noop = (): void => undefined;

export const platform = {
  name: 'vega',
  isTV: true,
  lowEnd: false,
  look: { idiom: 'plain', material: 'solid', edgeSwipe: false, systemTabs: false },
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
  fetch: ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init)) as typeof fetch,
  kv,
  secrets,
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
  prefetchImages,
  setAppearance: noop,
  ready: noop,
} satisfies Platform;

export const animation = createAnimation(platform.lowEnd);
export const Root = nativeRoot(platform.lowEnd, noop);
export { Gradient, Picture, Surface } from './picture';
export { SelectedTab as Tabs };
