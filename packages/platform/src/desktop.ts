// The desktop app (apps/desktop: Windows, macOS, Linux): the page in Qt WebEngine, mpv's picture under it. Mouse,
// keyboard and media keys as in a browser; a gamepad's buttons are keys too. The window closes from the exit prompt.
import type { Platform } from './types';
import { domPlatform, wakeLock } from './dom';
import { gamepadKeys } from './dom/gamepad';
import { WEB_KEYS } from './dom/keys-web';
import { pickPhoto } from './dom/photo';
import { domRoot } from './dom/ui';

const dom = domPlatform({
  name: 'desktop',
  isTV: false,
  lowEnd: false,
  keys: WEB_KEYS,
  start: gamepadKeys,
  keepAwake: wakeLock(),
  exit() {
    window.close(); // the shell quits on the page's close request
  },
  fullscreen: true,
  clearPage: true,
  pickPhoto,
});

export const platform = dom.platform satisfies Platform;
export const Root = domRoot({ lowEnd: false, start: dom.start });
export const animation = dom.animation;
export { Gradient, Picture, Surface } from './dom/ui';
export { SelectedTab as Tabs } from './common';
export { lru } from './lru';
export type * from './types';
