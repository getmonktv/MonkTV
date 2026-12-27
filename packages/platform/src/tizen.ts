// Samsung Tizen TVs. Needs $WEBAPIS/webapis/webapis.js for the screensaver control and the player (AVPlay), whose
// picture lies under the page: the page is see-through (clearPage) and the player's surface paints the ink.
import type { Platform } from './types';
import { domPlatform } from './dom';
import { TIZEN_KEYS, TIZEN_REGISTER } from './dom/keys-tizen';

interface TizenGlobal {
  tizen?: {
    tvinputdevice?: { registerKey(name: string): void };
    application?: { getCurrentApplication(): { exit(): void } };
    systeminfo?: { getCapability(key: string): unknown };
  };
  webapis?: {
    appcommon?: {
      setScreenSaver(state: number, ok?: () => void, err?: () => void): void;
      AppCommonScreenSaverState?: { SCREEN_SAVER_OFF: number; SCREEN_SAVER_ON: number };
    };
  };
}
// No globalThis on Chromium 68.
const g = (typeof window !== 'undefined' ? window : {}) as unknown as TizenGlobal;

/** Tizen before 6.5 (sets before 2022). Unknown counts as slow. */
function lowEnd(): boolean {
  let v = NaN;
  try {
    v = parseFloat(String(g.tizen?.systeminfo?.getCapability('http://tizen.org/feature/platform.version')));
  } catch (_e) {
    /* no API */
  }
  if (isNaN(v) && typeof navigator !== 'undefined')
    v = parseFloat((/Tizen (\d+\.\d+)/.exec(navigator.userAgent) ?? [])[1] ?? '');
  return !(v >= 6.5);
}

const low = lowEnd();
const dom = domPlatform({
  name: 'tizen',
  isTV: true,
  lowEnd: low,
  keys: TIZEN_KEYS,
  start() {
    const dev = g.tizen?.tvinputdevice;
    // A key this model lacks throws: skip it.
    if (dev)
      for (const k of TIZEN_REGISTER) {
        try {
          dev.registerKey(k);
        } catch (_e) {
          /* not on this model */
        }
      }
  },
  keepAwake(on) {
    const ac = g.webapis?.appcommon;
    const s = ac?.AppCommonScreenSaverState;
    try {
      ac?.setScreenSaver(on ? (s ? s.SCREEN_SAVER_OFF : 0) : s ? s.SCREEN_SAVER_ON : 1, undefined, () => undefined);
    } catch (_e) {
      /* not on this model */
    }
  },
  exit() {
    try {
      g.tizen?.application?.getCurrentApplication().exit();
    } catch (_e) {
      /* not on a TV */
    }
  },
  // Tizen's web runtime starts its engine with --allow-universal-access-from-files (docs/platforms.md, Skip times).
  cors: false,
  clearPage: true,
});

export const platform = dom.platform satisfies Platform;
export const { Root, animation } = dom;
export { Gradient, lru, Picture, Surface, Tabs } from './dom';
export type * from './types';
