// Key map of the native builds: the event names of react-native-tvos (ReactAndroidHWInputDeviceHelper), without `long`
// (remote.ts), plus `back` from BackHandler. Digits arrive as '0'..'9'.
import type { KeyMap } from '../contracts';
import { makeKeyMap, type KeyCodes } from './keys.common';

export const NATIVE_KEY_CODES: KeyCodes = {
  up: ['up'], down: ['down'], left: ['left'], right: ['right'], ok: ['select'],
  back: ['back'], chUp: ['channelUp'], chDown: ['channelDown'], info: ['info'], guide: ['guide'],
  red: ['red'], green: ['green'], yellow: ['yellow'], blue: ['blue'],
  playPause: ['playPause'], play: ['play'], pause: ['pause'], stop: ['stop'], ff: ['fastForward'], rw: ['rewind'],
};
const keys: KeyMap = makeKeyMap(NATIVE_KEY_CODES);
export const keyMapFor = (_target?: unknown): KeyMap => keys;
export const registerTargetKeys = (_target?: unknown): string[] => [];
