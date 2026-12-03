// LG webOS TVs. No public screensaver API for web apps: playing video keeps the screen on.
import type { Platform } from './types';
import { domPlatform } from './dom';
import { WEBOS_KEYS } from './dom/keys-webos';
import { domRoot } from './dom/ui';

/** webOS 6 and older run Chromium 79 or older (webOS 22 has 87). The version API needs webOSTV.js, which is not
 *  shipped, so the browser version decides; unknown counts as slow. */
function lowEnd(): boolean {
  const m = typeof navigator !== 'undefined' ? /Chrome\/(\d+)/.exec(navigator.userAgent) : null;
  return !m || Number(m[1]) <= 79;
}

const low = lowEnd();
const dom = domPlatform({
  name: 'webos',
  isTV: true,
  lowEnd: low,
  keys: WEBOS_KEYS,
  keepAwake: () => undefined,
  exit() {
    try {
      window.close();
    } catch (_e) {
      /* not on a TV */
    }
  },
  fullscreen: false,
  relaunchEvent: 'webOSRelaunch',
});

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: low, start: dom.start });
export const animation = dom.animation;
export { Gradient, Picture, Surface } from './dom/ui';
export { SelectedTab as Tabs } from './common';
