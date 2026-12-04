// Browsers and desktop. A tab cannot close itself: the browser's Back is the app's Back, and leaves only from the exit
// prompt.
import type { Platform } from './types';
import { domPlatform, lookFromQuery, wakeLock } from './dom';
import { WEB_KEYS } from './dom/keys-web';
import { speech } from './dom/speech';
import { domRoot } from './dom/ui';

/** Under the dev server only (the build defines it false): `?look=apple|apple-glass|material` draws a touch idiom, for
 *  screenshots. */
const devLook =
  typeof __MONKTV_DEV_LOOK__ !== 'undefined' && __MONKTV_DEV_LOOK__ && typeof location !== 'undefined'
    ? lookFromQuery(new URLSearchParams(location.search).get('look'))
    : undefined;

const dom = domPlatform({
  name: 'web',
  ...(devLook ? { look: devLook } : {}),
  isTV: false,
  lowEnd: false,
  keys: WEB_KEYS,
  keepAwake: wakeLock(),
  fullscreen: true,
  historyBack: true,
  speech,
});

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: false, start: dom.start });
export const animation = dom.animation;
export { Gradient, Picture, Surface } from './dom/ui';
export { SelectedTab as Tabs } from './common';
