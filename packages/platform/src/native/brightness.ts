// Phones and tablets: the screen's brightness for the player (expo-brightness). TV builds never import it and do not link
// the module (apps/native/app.config.ts).
import { Platform as RN } from 'react-native';
import * as B from 'expo-brightness';
import type { Brightness } from '../types';

/** iOS: the level before the first set, put back by restore (iOS keeps a set level until the device locks). */
let before: Promise<number> | undefined;

export const brightness: Brightness = {
  get: () => B.getBrightnessAsync(),
  set(level) {
    if (RN.OS === 'ios' && !before) before = B.getBrightnessAsync().catch(() => -1);
    const v = Math.min(1, Math.max(0, level));
    void (before ?? Promise.resolve()).then(() => B.setBrightnessAsync(v)).catch(() => undefined);
  },
  restore() {
    if (RN.OS === 'android') {
      B.restoreSystemBrightnessAsync().catch(() => undefined);
      return;
    }
    const was = before;
    before = undefined;
    if (was) void was.then((v) => (v >= 0 ? B.setBrightnessAsync(v) : undefined)).catch(() => undefined);
  },
};
