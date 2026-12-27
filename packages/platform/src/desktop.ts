// The desktop app (apps/desktop: Windows, macOS, Linux): the page in Qt WebEngine, mpv's picture under it. Mouse,
// keyboard and media keys as in a browser; a gamepad's buttons are keys too. The window closes from the exit prompt.
import type { AppWindow, Platform } from './types';
import { domPlatform, wakeLock } from './dom';
import { gamepadKeys } from './dom/gamepad';
import { WEB_KEYS } from './dom/keys-web';
import { copy } from './dom/copy';
import { pickPhoto } from './dom/photo';

interface Shell {
  /** The shell's window (apps/desktop/src/Frame.h): full screen is the window's, which needs no user gesture. */
  frame: {
    readonly full: boolean;
    setFull(on: boolean): void;
    fullChanged: { connect(f: () => void): void; disconnect(f: () => void): void };
  };
  /** Add-on install links the system opened the app with (apps/desktop/src/Links.h). */
  links: {
    take(answer: (links: string[]) => void): void;
    added: { connect(f: () => void): void; disconnect(f: () => void): void };
  };
}

/** The shell's objects, over Qt WebChannel. */
const shell = typeof window === 'undefined' ? undefined : (window as { __monktvShell?: Promise<Shell> }).__monktvShell;

/** The window as the page knows it: not full until the channel is up (WebChannel keeps its properties current). */
let frame: Shell['frame'] | undefined;
void shell?.then((o) => (frame = o.frame));
const appWindow: AppWindow = {
  get full() {
    return !!frame?.full;
  },
  setFull: (on) => void shell?.then((o) => o.frame.setFull(on)),
  onFull(h) {
    let on = true;
    let off = (): void => undefined;
    void shell?.then((o) => {
      if (!on) return;
      const tell = (): void => h(o.frame.full);
      o.frame.fullChanged.connect(tell);
      off = () => o.frame.fullChanged.disconnect(tell);
    });
    return () => {
      on = false;
      off();
    };
  },
};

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
  window: appWindow,
  // apps/desktop/src/main.cpp: Chromium's web security is off (navigation never leaves the app's page).
  cors: false,
  clearPage: true,
  copy,
  pickPhoto,
  onAddonLink(handler) {
    let on = true;
    let off = (): void => undefined;
    void shell?.then(({ links }) => {
      if (!on) return;
      // The links that came before the page (the one that started the app), then each one as it comes.
      const take = (): void => links.take((list) => on && list.forEach(handler));
      links.added.connect(take);
      off = () => links.added.disconnect(take);
      take();
    });
    return () => {
      on = false;
      off();
    };
  },
});

export const platform = dom.platform satisfies Platform;
export const { Root, animation } = dom;
export { Gradient, lru, Picture, Surface, Tabs } from './dom';
export type * from './types';
