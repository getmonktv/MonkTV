// Browsers and desktop. A tab cannot close itself, so Back never leaves.
import type { Platform } from './types';
import { domPlatform, wakeLock } from './dom';
import { WEB_KEYS } from './dom/keys-web';
import { domRoot } from './dom/ui';

const dom = domPlatform({ name: 'web', isTV: false, lowEnd: false, keys: WEB_KEYS, keepAwake: wakeLock(), fullscreen: true });

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: false, start: dom.start });
export { Gradient } from './dom/ui';
