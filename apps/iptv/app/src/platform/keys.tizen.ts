// Samsung Tizen key map (DESIGN §5.14): Back 10009, CH± 427/428, digits 48-57, Info 457, Guide 458, colors 403-406,
// media 415/19/417/412/413 and MediaPlayPause 10252. Every non-arrow key is registered with
// tizen.tvinputdevice.registerKey (the documented TV Input Device API; Jellyfin registers media keys the same way).
// Codes are confirmed with tizen.tvinputdevice.getKey() at the device gate (§7.5).
import type { KeyMap } from '../contracts';
import { NAV_CODES, makeKeyMap, type KeyCodes } from './keys.common';

export const TIZEN_KEY_CODES: KeyCodes = {
  ...NAV_CODES,
  back: [10009, 'XF86Back'],
  chUp: [427, 'ChannelUp'], chDown: [428, 'ChannelDown'],
  info: [457, 'Info'], guide: [458, 'Guide'],
  red: [403, 'ColorF0Red'], green: [404, 'ColorF1Green'], yellow: [405, 'ColorF2Yellow'], blue: [406, 'ColorF3Blue'],
  playPause: [10252, 'MediaPlayPause'], play: [415, 'MediaPlay'], pause: [19, 'MediaPause'], ff: [417, 'MediaFastForward'],
  rw: [412, 'MediaRewind'], stop: [413, 'MediaStop'],
};

/** tizen.tvinputdevice key names to register (Back and arrows need no registration). */
export const TIZEN_REGISTER = [
  'ChannelUp', 'ChannelDown', '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'Info', 'Guide',
  'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
  'MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaFastForward', 'MediaRewind', 'MediaStop',
] as const;

interface TizenGlobal { tvinputdevice?: { registerKey(name: string): void } }

export const tizenKeys: KeyMap = makeKeyMap(TIZEN_KEY_CODES);

/** Registers the keys; a name the set does not support throws and is skipped. Returns the registered names. */
export function registerKeys(g: { tizen?: TizenGlobal } = globalThis as unknown as { tizen?: TizenGlobal }): string[] {
  const dev = g.tizen && g.tizen.tvinputdevice;
  if (!dev) return [];
  const ok: string[] = [];
  for (const k of TIZEN_REGISTER) { try { dev.registerKey(k); ok.push(k); } catch (_e) { /* unsupported on this model */ } }
  return ok;
}
