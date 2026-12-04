// Hisense VIDAA TVs: the app is a page the TV opens by its URL (no packaged apps). No public screensaver API for web
// apps: playing video keeps the screen on. `Hisense_Exit` is the TV's own global.
import type { Platform } from './types';
import { domPlatform } from './dom';
import { VIDAA_KEYS } from './dom/keys-vidaa';
import { domRoot } from './dom/ui';

const g = (typeof window !== 'undefined' ? window : {}) as unknown as { Hisense_Exit?: () => void };

/** VIDAA U6 and older run Chromium 88 or older (VIDAA 9 has 111). Unknown counts as slow. */
function lowEnd(): boolean {
  const m = typeof navigator !== 'undefined' ? /Chrome\/(\d+)/.exec(navigator.userAgent) : null;
  return !m || Number(m[1]) <= 88;
}

const low = lowEnd();
const dom = domPlatform({
  name: 'vidaa',
  isTV: true,
  lowEnd: low,
  keys: VIDAA_KEYS,
  keepAwake: () => undefined,
  exit() {
    try {
      if (g.Hisense_Exit) g.Hisense_Exit();
      else window.close();
    } catch (_e) {
      /* not on a TV */
    }
  },
  fullscreen: false,
});

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: low, start: dom.start });
export const animation = dom.animation;
export { Gradient, Picture, Surface } from './dom/ui';
export { SelectedTab as Tabs } from './common';
