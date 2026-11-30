// Remote keys of the native builds, in the web's order: the screens first (all of them, as listeners of one document),
// and only a key that none of them used goes on to norigin and then to the shell. No react-native import: tested in Node.
// react-native-tvos on Android sends one event per press, when the key is released. A key held for 300 ms sends `long*`
// once (action 0) and again when it is released (action 1). With its key-down events on, a press sends both actions
// under its plain name.

/** `key` is the plain event name ('up', 'select', 'channelUp', '5', 'back', …: keys.native.ts). */
export interface RemoteKeyEvent { key: string; repeat: boolean }
export interface KeyListener { /** True = used: norigin and the shell do not get it. */ down(e: RemoteKeyEvent): boolean | void; up?(key: string): void }
export interface RawRemoteEvent { eventType: string; eventKeyAction?: number | undefined }

/** A held arrow repeats this often. */
export const REPEAT_MS = 90;
/** The release can be lost (the app goes to the background, a dialog opens): a held key never repeats longer than this. */
export const HELD_MAX_MS = 15_000;
const REPEATS = /^(up|down|left|right)$/;

export interface RemoteBus {
  event(e: RawRemoteEvent): void;
  /** A key without a release of its own (Back). */
  press(key: string): void;
  /** Nothing is held any more. */
  release(): void;
  /** A screen: before norigin and the shell. */
  onScreen(l: KeyListener): () => void;
  /** norigin, then the shell (in the order they were added). */
  onRest(l: KeyListener): () => void;
}

export function createRemoteBus(): RemoteBus {
  const screens = new Set<KeyListener>(), rest = new Set<KeyListener>();
  let held: { key: string; timer?: ReturnType<typeof setInterval>; end?: ReturnType<typeof setTimeout> } | undefined;
  const down = (key: string, repeat: boolean): void => {
    let used = false;
    // Copies: a listener can unmount the screen of the next one, and what it mounts is not for this press.
    for (const l of Array.from(screens)) if (l.down({ key, repeat })) used = true;
    if (!used) for (const l of Array.from(rest)) l.down({ key, repeat });
  };
  const up = (key: string): void => { for (const l of Array.from(screens).concat(Array.from(rest))) l.up?.(key); };
  const release = (): void => {
    if (!held) return;
    const h = held;
    held = undefined;
    if (h.timer) clearInterval(h.timer);
    if (h.end) clearTimeout(h.end);
    up(h.key);
  };
  const press = (key: string): void => { release(); down(key, false); up(key); };
  const add = (set: Set<KeyListener>) => (l: KeyListener) => { set.add(l); return () => { set.delete(l); }; };
  return {
    release, press, onScreen: add(screens), onRest: add(rest),
    event({ eventType, eventKeyAction }) {
      const isLong = /^long[A-Z]/.test(eventType);
      const key = isLong ? eventType.charAt(4).toLowerCase() + eventType.slice(5) : eventType;
      if (eventKeyAction === 0) {
        if (held?.key !== key) { release(); held = { key }; down(key, false); }
        // Only arrows repeat: a held OK is one press. The press above can have ended the hold.
        if (isLong && held?.key === key && !held.timer && REPEATS.test(key)) {
          held.timer = setInterval(() => down(key, true), REPEAT_MS);
          held.end = setTimeout(release, HELD_MAX_MS);
        }
      } else if (held?.key === key) release();
      // The end of a hold that was already over is not a new press.
      else if (!isLong) press(key);
    },
  };
}
