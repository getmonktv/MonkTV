// Remote keys of the native builds as down/up pairs. No react-native import: tested in Node.
// react-native-tvos on Android sends one event per press, when the key is released. A key held for 300 ms sends `long*`
// once (action 0) and again when it is released (action 1). With key-down events on, a press sends both actions under
// its plain name. A held arrow must repeat for lists to scroll; a held OK is one press.
import type { Key, KeyEvent } from '../types';

export const REPEAT_MS = 90;
/** The release can be lost (the app goes to the background, a dialog opens): no key repeats longer than this. */
export const HELD_MAX_MS = 15_000;

const NAMES: Readonly<Record<string, Key>> = {
  up: 'up',
  down: 'down',
  left: 'left',
  right: 'right',
  select: 'ok',
  back: 'back',
  playPause: 'playpause',
  play: 'play',
  pause: 'pause',
  stop: 'stop',
  fastForward: 'ff',
  rewind: 'rw',
  next: 'next',
  previous: 'prev',
  channelUp: 'chup',
  channelDown: 'chdown',
  info: 'info',
  guide: 'guide',
  menu: 'menu',
  0: '0',
  1: '1',
  2: '2',
  3: '3',
  4: '4',
  5: '5',
  6: '6',
  7: '7',
  8: '8',
  9: '9',
};
const ARROW = /^(up|down|left|right)$/;

export interface RawRemoteEvent {
  eventType: string;
  eventKeyAction?: number | undefined;
}

export function createRemote(send: (e: KeyEvent) => void) {
  let held: { key: Key; timer?: ReturnType<typeof setInterval>; end?: ReturnType<typeof setTimeout> } | undefined;
  const down = (key: Key, repeat: boolean): void => send({ key, type: 'down', repeat });
  const release = (): void => {
    if (!held) return;
    const h = held;
    held = undefined;
    if (h.timer) clearInterval(h.timer);
    if (h.end) clearTimeout(h.end);
    send({ key: h.key, type: 'up', repeat: false });
  };
  const press = (key: Key): void => {
    release();
    down(key, false);
    send({ key, type: 'up', repeat: false });
  };
  return {
    /** Nothing is held any more. */
    release,
    /** A key without a release of its own (Back). */
    press,
    event({ eventType, eventKeyAction }: RawRemoteEvent): void {
      const isLong = /^long[A-Z]/.test(eventType);
      // Other events (focus, blur, pan, swipe) are not keys.
      const key = NAMES[isLong ? eventType.charAt(4).toLowerCase() + eventType.slice(5) : eventType];
      if (!key) return;
      if (eventKeyAction === 0) {
        if (held?.key !== key) {
          release();
          held = { key };
          down(key, false);
        }
        // The press above can have ended the hold.
        if (isLong && held?.key === key && !held.timer && ARROW.test(key)) {
          held.timer = setInterval(() => down(key, true), REPEAT_MS);
          held.end = setTimeout(release, HELD_MAX_MS);
        }
      } else if (held?.key === key) release();
      // The end of a hold that was already over is not a new press.
      else if (!isLong) press(key);
    },
  };
}
