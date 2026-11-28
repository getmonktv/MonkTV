// LG webOS key map (DESIGN §5.14): Back 461, CH± 33/34, digits 48-57, Info 457, colors 403-406, media
// 415/19/417/412/413. webOS delivers these to web apps without registration.
import type { KeyMap } from '../contracts';
import { NAV_CODES, makeKeyMap, type KeyCodes } from './keys.common';

export const WEBOS_KEY_CODES: KeyCodes = {
  ...NAV_CODES,
  back: [461, 'GoBack'],
  chUp: [33, 'PageUp'], chDown: [34, 'PageDown'],
  info: [457], guide: [458],
  red: [403], green: [404], yellow: [405], blue: [406],
  play: [415], pause: [19], ff: [417], rw: [412], stop: [413],
};

export const webosKeys: KeyMap = makeKeyMap(WEBOS_KEY_CODES);
export function registerKeys(): string[] { return []; }
