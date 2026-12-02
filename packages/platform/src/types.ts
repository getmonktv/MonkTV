// Public contract of @monktv/platform. Each target implements it in its own entry, selected by package export
// conditions, so a build contains only its own target. Every entry exports:
//   export const platform: Platform      (ends with `satisfies Platform`)
//   export function Root(props: { children: ReactNode }): ReactNode
//     wraps the app: safe area, Android key delivery (a focused catcher view), focus engine setup.
//   export function Gradient(props: { colors: string[]; direction: 'up' | 'down' | 'left' | 'right'; style?: unknown }): ReactNode

export type Key =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'ok'
  | 'back'
  | 'play'
  | 'pause'
  | 'playpause'
  | 'stop'
  | 'ff'
  | 'rw'
  | 'chup'
  | 'chdown'
  | 'info'
  | 'menu'
  | 'guide'
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9';

export interface KeyEvent {
  key: Key;
  type: 'down' | 'up';
  /** True for repeats while the key is held. */
  repeat: boolean;
}

/** Values are JSON or a Uint8Array (compact indexes). */
export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/** Strings only, no listing (the Keychain and Keystore cannot list). Values may be larger than 2 KB. */
export interface SecretStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

export interface Platform {
  /** For display and diagnostics only. Never branch on it. */
  readonly name: string;
  /** TV-style device: remote control, 10-foot UI, no touch. */
  readonly isTV: boolean;
  /** Slow device: smaller images, no animations, key throttling. */
  readonly lowEnd: boolean;
  /** BCP 47 of the device, e.g. 'it-IT'. */
  readonly locale: string;
  /** Browser rules apply: CORS, mixed content, no User-Agent/Cookie/Referer headers. */
  readonly webSecurity: boolean;
  /** Bound and abortable, with a streaming body (`response.body.getReader()`). */
  readonly fetch: typeof fetch;
  readonly kv: Kv;
  readonly secrets: SecretStore;
  /**
   * Newest handler first, before the focus system. true consumes the key; 'focus' gives it to the focus system at once
   * (no older handler sees it: an overlay holds the remote). Returns an unsubscribe.
   */
  onKey(handler: (e: KeyEvent) => boolean | 'focus' | void): () => void;
  /** Every key event, held repeats included, whoever takes it; a watcher cannot consume one. Returns an unsubscribe. */
  watchKeys(watcher: (e: KeyEvent) => void): () => void;
  /** Whether the app is shown now. */
  readonly visible: boolean;
  /** false when the app is hidden or backgrounded, true when shown again. */
  onVisibility(handler: (visible: boolean) => void): () => void;
  /** true when the device comes back online, false when it goes offline. */
  onNetwork(handler: (online: boolean) => void): () => void;
  readonly online: boolean;
  keepAwake(on: boolean): void;
  /** Full-screen video: hides system bars and allows landscape on phones; fullscreen on web; no-op on TVs. */
  immersive(on: boolean): void;
  /** On the root screen an unconsumed Back leaves the app the platform's way (no-op where apps cannot quit). */
  setBackLeaves(on: boolean): void;
}
