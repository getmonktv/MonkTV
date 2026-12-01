// DOM key maps. `keyCode` wins over `key` (TV remotes send codes, keyboards send both); digits are read apart because
// key code 8 is Backspace while key '8' is a digit.
import type { Key } from '../types';

export interface KeyMap { codes: Readonly<Record<number, Key>>; names: Readonly<Record<string, Key>> }

const NAV_CODES: Record<number, Key> = { 37: 'left', 38: 'up', 39: 'right', 40: 'down', 13: 'ok' };
const NAV_NAMES: Record<string, Key> = { ArrowLeft: 'left', ArrowUp: 'up', ArrowRight: 'right', ArrowDown: 'down', Enter: 'ok' };
const MEDIA_NAMES: Record<string, Key> = {
  MediaPlayPause: 'playpause', MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
  MediaFastForward: 'ff', MediaRewind: 'rw', ChannelUp: 'chup', ChannelDown: 'chdown', PageUp: 'chup', PageDown: 'chdown',
};
// The codes TV browsers use for media and guide keys.
const TV_CODES: Record<number, Key> = { 415: 'play', 19: 'pause', 413: 'stop', 417: 'ff', 412: 'rw', 457: 'info', 458: 'guide' };

export const WEB_KEYS: KeyMap = {
  codes: { ...NAV_CODES, 27: 'back', 8: 'back', 33: 'chup', 34: 'chdown', 32: 'playpause', 179: 'playpause', 73: 'info', 71: 'guide', 77: 'menu' },
  names: { ...NAV_NAMES, ...MEDIA_NAMES, Escape: 'back', Backspace: 'back', ' ': 'playpause', i: 'info', g: 'guide', m: 'menu', ContextMenu: 'menu' },
};

export const TIZEN_KEYS: KeyMap = {
  codes: { ...NAV_CODES, ...TV_CODES, 10009: 'back', 427: 'chup', 428: 'chdown', 10252: 'playpause' },
  names: { ...NAV_NAMES, ...MEDIA_NAMES, XF86Back: 'back', Info: 'info', Guide: 'guide' },
};
/** tizen.tvinputdevice names to register; arrows, OK and Back need none. */
export const TIZEN_REGISTER = [
  'ChannelUp', 'ChannelDown', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Info', 'Guide',
  'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaFastForward', 'MediaRewind', 'MediaStop',
];

// webOS delivers these without registration.
export const WEBOS_KEYS: KeyMap = {
  codes: { ...NAV_CODES, ...TV_CODES, 461: 'back', 33: 'chup', 34: 'chdown' },
  names: { ...NAV_NAMES, ...MEDIA_NAMES, GoBack: 'back' },
};

const DIGITS: Key[] = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** `typing`: the event goes to a text field, where characters and Backspace are text, not remote keys. */
export function toKey(map: KeyMap, e: { keyCode?: number; key?: string }, typing = false): Key | undefined {
  const name = e.key ?? '';
  if (typing && (name.length === 1 || name === 'Backspace' || name === 'Delete')) return undefined;
  const c = e.keyCode ?? 0;
  if (c >= 48 && c <= 57) return DIGITS[c - 48];
  if (c >= 96 && c <= 105) return DIGITS[c - 96];
  if (name.length === 1 && name >= '0' && name <= '9') return DIGITS[name.charCodeAt(0) - 48];
  return (c && map.codes[c]) || map.names[name];
}
