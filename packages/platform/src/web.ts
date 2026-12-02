// Browsers and desktop. A tab cannot close itself: the browser's Back is the app's Back, and leaves only from the exit
// prompt.
import type { Platform } from './types';
import { domPlatform, wakeLock } from './dom';
import { WEB_KEYS } from './dom/keys-web';
import { domRoot } from './dom/ui';

const dom = domPlatform({
  name: 'web',
  isTV: false,
  lowEnd: false,
  keys: WEB_KEYS,
  keepAwake: wakeLock(),
  fullscreen: true,
  historyBack: true,
});

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: false, start: dom.start });
export { Gradient, Picture } from './dom/ui';
