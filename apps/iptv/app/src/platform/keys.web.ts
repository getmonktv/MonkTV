// Web key map (DESIGN §5.14): Escape/Backspace = Back, PageUp/PageDown = CH±, i/g = Info/Guide, F1-F4 = color keys,
// Space = play/pause.
import type { KeyMap } from '../contracts';
import { NAV_CODES, makeKeyMap, type KeyCodes } from './keys.common';

export const WEB_KEY_CODES: KeyCodes = {
  ...NAV_CODES,
  back: [27, 8, 'Escape', 'Backspace'],
  chUp: [33, 'PageUp'], chDown: [34, 'PageDown'],
  info: [73, 'i'], guide: [71, 'g'],
  red: [112, 'F1'], green: [113, 'F2'], yellow: [114, 'F3'], blue: [115, 'F4'],
  playPause: [32, ' ', 'MediaPlayPause'], play: ['MediaPlay'], pause: ['MediaPause'], stop: ['MediaStop'],
  ff: ['MediaFastForward'], rw: ['MediaRewind'],
};

export const webKeys: KeyMap = makeKeyMap(WEB_KEY_CODES);
/** Nothing to register on the web. */
export function registerKeys(): string[] { return []; }
