// Code every target shares: the key dispatcher, listener sets and the value encoding of kv stores.
import type {
  AnimationKit,
  Curve,
  Key,
  KeyEvent,
  Kv,
  Look,
  MotionValues,
  Pan,
  PanOptions,
  SecretStore,
  Sweep,
  TabsComponent,
} from './types';

/** Slow device by its RAM: the 1 and 1.5 GB sticks (Fire TV Stick Lite and 3rd gen, Chromecast HD, Fire TV Stick 4K),
 *  as Android's low-RAM flag. The kernel reports a little less than the label. Unknown is not slow. */
export const lowRam = (bytes: number | null | undefined): boolean => !!bytes && bytes < 1.75 * 2 ** 30;

/** TVs, the web and Node: the app's own chrome. */
export const PLAIN: Look = { idiom: 'plain', material: 'solid', edgeSwipe: false, systemTabs: false };

/** A linear gradient's start and end (fractions of the box) by direction, for the native gradient views. */
export const LINEAR_ENDS = {
  down: [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ],
  up: [
    { x: 0, y: 1 },
    { x: 0, y: 0 },
  ],
  right: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  left: [
    { x: 1, y: 0 },
    { x: 0, y: 0 },
  ],
} as const;

/** No system tab bar: the selected tab's content only (the app draws its menu). */
export const SelectedTab: TabsComponent = (p) => p.render(p.selected);

/** `to` as a resting style. Transforms always list translateX, translateY and scale, so a transition interpolates them
 *  instead of a matrix. */
export function restStyle(to: MotionValues): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (to.opacity !== undefined) out.opacity = to.opacity;
  if (moves(to)) out.transform = transformOf(to);
  return out;
}

/** Whether `v` has a transform. */
export const moves = (v: MotionValues): boolean =>
  v.x !== undefined || v.y !== undefined || v.scale !== undefined || v.scaleY !== undefined || v.rotate !== undefined;

/** React Native's transform list for `v`, in one order: translate, rotate, scale. */
function transformOf(v: MotionValues): object[] {
  const t: object[] = [{ translateX: v.x ?? 0 }, { translateY: v.y ?? 0 }];
  if (v.rotate !== undefined) t.push({ rotate: `${v.rotate}deg` });
  t.push({ scale: v.scale ?? 1 });
  if (v.scaleY !== undefined) t.push({ scaleY: v.scaleY });
  return t;
}

/** The cubic-bezier points of each named curve (docs/motion.md › Curves); 'linear' has none. */
export const CURVES: Record<Exclude<Curve, 'linear'>, readonly [number, number, number, number]> = {
  move: [0.2, 0, 0, 1],
  enter: [0.05, 0.7, 0.1, 1],
  exit: [0.3, 0, 0.8, 0.15],
  wipeIn: [0.4, 0, 1, 1],
  wipeOut: [0.25, 0.5, 0.25, 1],
  stamp: [0.3, 1.6, 0.5, 1],
  lap: [0.45, 0.05, 0.35, 1],
};
/** The longest transition: the mark's stamp. */
export const MAX_MS = 320;
/** The wipe's halves (ms): a sweep of the whole ring. */
const WIPE = [270, 300] as const;
/** Any other sweep (a third drawn), whatever its angle (ms). */
const SWEEP_MS = 240;

/** A turn's part in one half of the sweep: that half's rotor from `from` to `to` (0–180°), after `delay`. */
interface SweepLeg {
  half: 0 | 1;
  from: number;
  to: number;
  ms: number;
  delay: number;
  curve: Curve;
}
/** An angle of the sweep, 0–360. */
export const sweepAngle = (deg: number): number => Math.min(360, Math.max(0, deg));
/** A half's own angle (0–180) when the sweep is at `deg`. */
const inHalf = (deg: number, half: 0 | 1): number => Math.min(180, Math.max(0, deg - 180 * half));
/** The turn from `from` to `to` (a larger angle), half 1 then half 2: the wipe's timing for the whole ring, else
 *  SWEEP_MS split by angle on 'wipeOut' (60° + 60°: 120 + 120 ms). Empty when nothing turns. */
export function sweepLegs(from: number, to: number): SweepLeg[] {
  const a = sweepAngle(from);
  const b = sweepAngle(to);
  if (b <= a) return [];
  const wipe = a === 0 && b === 360;
  const legs: SweepLeg[] = [];
  let delay = 0;
  for (const half of [0, 1] as const) {
    const x = inHalf(a, half);
    const y = inHalf(b, half);
    if (y <= x) continue;
    const ms = wipe ? WIPE[half] : half === 1 && delay ? SWEEP_MS - delay : Math.round((SWEEP_MS * (y - x)) / (b - a));
    legs.push({ half, from: x, to: y, ms, delay, curve: wipe && half === 0 ? 'wipeIn' : 'wipeOut' });
    delay += ms;
  }
  return legs;
}
/** The rotors held at `deg`: static styles, as still frames. */
export function heldSweep(deg: number): Sweep {
  const turn = (half: 0 | 1, sign: number) => ({ transform: [{ rotate: `${sign * inHalf(deg, half)}deg` }] });
  return { clipped: true, rotor1: turn(0, 1), inner1: turn(0, -1), rotor2: turn(1, 1), inner2: turn(1, -1) };
}
const NO_SWEEP: Sweep = { clipped: false, rotor1: undefined, inner1: undefined, rotor2: undefined, inner2: undefined };
/** The ensō whole: the plain layer. */
export const noSweep = (): Sweep => NO_SWEEP;

/** No finger drags anything here: a slide ends at once. */
export function inertPan(o: PanOptions): Pan {
  return { handlers: {}, style: undefined, below: undefined, shade: undefined, busy: false, slide: () => o.done() };
}

/** Nothing animates (Node and tests). */
export const stillKit: AnimationKit = {
  on: false,
  reduced: false,
  setOff: () => undefined,
  animatable: (c) => c,
  useTo: (to) => restStyle(to),
  clips: true,
  useFrom: () => undefined,
  usePulse: () => undefined,
  useSpin: () => undefined,
  useSweep: (deg) => (sweepAngle(deg) >= 360 ? NO_SWEEP : heldSweep(sweepAngle(deg))),
  usePan: inertPan,
};

type KeyHandler = (e: KeyEvent) => boolean | 'focus' | void;

/** onKey handlers, newest first. `rest` gets what no handler consumed (the focus system, Back leaving the app). A
 *  handler answering 'focus' sends the press to `rest` at once: older handlers never see it (a modal overlay).
 *  Handlers added with `layer` (an open overlay's) always come before the others, each group newest first.
 *  Whoever took a key's down gets its repeats and its up, and no one else: a handler added during a press never sees
 *  half of it, and the focus system always sees the release of what it saw pressed. Watchers see every event first,
 *  repeats included, and never take one. */
export function keyHub(rest: (e: KeyEvent) => void) {
  type Entry = { h: KeyHandler; layer: boolean };
  const handlers: Entry[] = [];
  const watchers = new Set<(e: KeyEvent) => void>();
  /** The handler that took each held key's down, or null for `rest`. */
  const owner = new Map<Key, Entry | null>();
  return {
    onKey(h: KeyHandler, opts?: { readonly layer?: boolean }): () => void {
      const entry = { h, layer: !!opts?.layer };
      // Dispatch walks from the end: a layer handler goes last, any other just before the first layer handler.
      let at = handlers.length;
      if (!entry.layer) while (at > 0 && handlers[at - 1]!.layer) at--;
      handlers.splice(at, 0, entry);
      return () => {
        const i = handlers.indexOf(entry);
        if (i >= 0) handlers.splice(i, 1);
      };
    },
    watchKeys(w: (e: KeyEvent) => void): () => void {
      // A wrapper per call: the same function may watch twice.
      const entry = (e: KeyEvent): void => w(e);
      watchers.add(entry);
      return () => {
        watchers.delete(entry);
      };
    },
    /** True when a handler consumed the key. */
    dispatch(e: KeyEvent): boolean {
      watchers.forEach((w) => w(e));
      let to = owner.get(e.key);
      // A new press, or a repeat whose down was never seen.
      if (e.type === 'down' && (!e.repeat || to === undefined)) {
        to = null;
        // A copy: what a handler adds is not for this key.
        const list = handlers.slice();
        for (let i = list.length - 1; i >= 0; i--) {
          const r = list[i]!.h(e);
          if (r === true) to = list[i]!;
          if (r === true || r === 'focus') break;
        }
        owner.set(e.key, to);
        if (!to) rest(e);
        return !!to;
      }
      if (e.type === 'up') owner.delete(e.key);
      // An up whose down was never seen goes to the focus system, which ignores a release it did not see pressed.
      if (!to) {
        rest(e);
        return false;
      }
      // The owner may be gone (its screen closed on the down): the rest of its press is still not anyone else's.
      if (handlers.indexOf(to) >= 0) to.h(e);
      return true;
    },
  };
}

/** A set of callbacks with an unsubscribe, and `emit` only when the value changes. */
export function signal<T>(initial: T) {
  const subs = new Set<(v: T) => void>();
  const s = {
    value: initial,
    on(cb: (v: T) => void): () => void {
      // A wrapper per call: the same function may subscribe twice.
      const w = (v: T): void => cb(v);
      subs.add(w);
      return () => {
        subs.delete(w);
      };
    },
    emit(v: T): void {
      if (v === s.value) return;
      s.value = v;
      subs.forEach((cb) => cb(v));
    },
  };
  return s;
}

/** Stored form of a kv value: bytes as an exact copy (never the whole buffer of a view), the rest as JSON text. */
export function encode(v: unknown): string | Uint8Array {
  if (v instanceof Uint8Array) return new Uint8Array(v);
  const text = JSON.stringify(v);
  if (text === undefined) throw new TypeError('kv values must be JSON or a Uint8Array');
  return text;
}
export function decode<T>(v: unknown): T | undefined {
  if (v === undefined || v === null) return undefined;
  return (typeof v === 'string' ? JSON.parse(v) : v) as T;
}

// Every engine has them (browsers, Hermes, Vega); the native typecheck has no DOM library.
declare const btoa: (s: string) => string, atob: (s: string) => string;
/** Bytes as base64 text and back, for stores that keep only text (localStorage, Vega's AsyncStorage). */
export function toBase64(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000)
    s += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000) as unknown as number[]);
  return btoa(s);
}
export function fromBase64(t: string): Uint8Array {
  const s = atob(t);
  const b = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return b;
}

/** In memory only: tests, and browsers that block every storage. */
export function memoryKv(): Kv {
  const m = new Map<string, string | Uint8Array>();
  return {
    get: async <T>(k: string) => {
      const v = m.get(k);
      return decode<T>(v instanceof Uint8Array ? new Uint8Array(v) : v);
    },
    set: async (k, v) => {
      m.set(k, encode(v));
    },
    del: async (k) => {
      m.delete(k);
    },
  };
}

export function memorySecrets(): SecretStore {
  const m = new Map<string, string>();
  return {
    get: async (k) => m.get(k),
    set: async (k, v) => {
      m.set(k, v);
    },
    del: async (k) => {
      m.delete(k);
    },
  };
}

/** The centre square of a `width` × `height` image (`x`, `y`, `size`) and the side it is drawn at: `side`, or the
 *  square's own when smaller (never enlarged). */
export function squareCrop(
  width: number,
  height: number,
  side: number,
): { x: number; y: number; size: number; out: number } {
  const size = Math.max(1, Math.floor(Math.min(width, height)));
  return {
    x: Math.max(0, Math.floor((width - size) / 2)),
    y: Math.max(0, Math.floor((height - size) / 2)),
    size,
    out: Math.max(1, Math.min(Math.round(side), size)),
  };
}

const FAILED_MS = 10 * 60_000;
const failedImages = new Map<string, number>();
/** A prefetch or a Picture of this image failed: neither asks for it again for 10 minutes. */
export function noteImageFailed(u: string): void {
  if (failedImages.size > 500) failedImages.clear();
  failedImages.set(u, Date.now());
}
/** A prefetch or a Picture of this image failed in the last 10 minutes. */
export function imageFailed(u: string): boolean {
  const at = failedImages.get(u);
  if (at === undefined) return false;
  if (Date.now() - at < FAILED_MS) return true;
  failedImages.delete(u);
  return false;
}

/** The image memory of the builds whose image library keeps its own cache (native, Vega): what a Picture loaded or a
 *  prefetch put there this session (`see`, `imageCached`), and a prefetch that asks for each URL once through
 *  `prefetch`, skipping one that failed lately. */
export function imageMemory(prefetch: (u: string) => Promise<boolean>) {
  const asked = new Set<string>();
  const seen = new Set<string | number>();
  const see = (u: string | number): void => {
    if (seen.size > 2000) seen.clear();
    seen.add(u);
  };
  return {
    see,
    imageCached: (u: string): boolean => seen.has(u),
    prefetchImages(urls: readonly string[]): void {
      const fresh = urls.filter((u) => !!u && !asked.has(u) && !imageFailed(u));
      if (!fresh.length) return;
      if (asked.size > 1000) asked.clear();
      // One by one: a URL that fails (a logo that 404s) is known, and not asked again by a Picture.
      for (const u of fresh) {
        asked.add(u);
        prefetch(u).then(
          (ok) => (ok ? see(u) : noteImageFailed(u)),
          () => noteImageFailed(u),
        );
      }
    },
  };
}
