// The platform of the DOM targets (web, Tizen, webOS, VIDAA, desktop). They differ only in what `DomTarget` holds.
import { PLAIN, imageFailed, keyHub, noteImageFailed, signal } from '../common';
import type { AppWindow, Appearance, Look, PhoneInput, Platform, Speech, SystemScheme } from '../types';
import { toKey, type KeyMap } from './keys';
import { createAnimation } from './motion';
import { browserStorage } from './storage';
import { domRoot, imageCached, prefetchImages } from './ui';

export { Gradient, Picture, Surface } from './ui';
export { SelectedTab as Tabs } from '../common';
export { lru } from '../lru';

interface DomTarget {
  name: string;
  isTV: boolean;
  lowEnd: boolean;
  keys: KeyMap;
  /** Called once, before the first key (Tizen registers its remote keys). */
  start?(): void;
  keepAwake(on: boolean): void;
  /** Leaves the app; absent where a page cannot. */
  exit?(): void;
  /** Back on the root screen. Default: a TV asks (store rules), a page or window stays. */
  rootBack?: Platform['rootBack'];
  /** Video fills the screen by itself (the document's full screen): a touch screen's browser. TVs are always full. */
  fullscreen?: boolean;
  /** The app is a window the user sizes, whose full screen is the user's (desktop.ts, a page with a mouse). */
  window?: AppWindow;
  /** A document event that also means "shown again" (webOS relaunching a running app). */
  relaunchEvent?: string;
  /** The browser's Back (a phone's gesture or button) is the remote's Back: one history entry is kept in front, and
   *  Back leaves the page only while the app would leave (the exit prompt shows). */
  historyBack?: boolean;
  /** False: the engine reads any server's answer, for a page that is the app's own (desktop, Samsung, LG). Default: true,
   *  a page served by a site. */
  cors?: boolean;
  /** Default: the app's own chrome. */
  look?: Look;
  /** Speech to text (the web's `dom/speech`); TVs have none. */
  speech?: Speech | undefined;
  /** The system's file dialog (`dom/photo`): browsers and the desktop; TVs have none. */
  pickPhoto?: Platform['pickPhoto'];
  /** The clipboard (`dom/copy`): browsers and the desktop; a TV has nowhere to paste. */
  copy?: Platform['copy'];
  /** Add-on install links the system opened the app with: the desktop app's. */
  onAddonLink?: Platform['onAddonLink'];
  /** Typing a form on a phone: VIDAA's relay (vidaa.ts), and the dev server's stand-in for the browser tests (web.ts). */
  phoneInput?: PhoneInput;
  /** The system keyboard is a window of its own that fills a field without key events (VIDAA): every key the page
   *  gets is the remote's, even in a field (VIDAA's Back is Backspace). */
  keyboardOverlay?: boolean;
  /** Browsers only: TVs carry no gesture code. */
  useGestures?: Platform['useGestures'];
  useDragX?: Platform['useDragX'];
  useDragY?: Platform['useDragY'];
  usePullDown?: Platform['usePullDown'];
  /** The page is see-through (desktop: the video is drawn under it, and the player's VideoSurface paints the app's ink
   *  around the picture): the page itself has no background. */
  clearPage?: boolean;
}

const hasDom = typeof window !== 'undefined' && typeof document !== 'undefined';

function typing(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return (
    el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable === true
  );
}

/** visibilitychange, pagehide/pageshow (bfcache) and the target's relaunch, as one deduped signal. */
function watchVisibility(set: (visible: boolean) => void, relaunchEvent?: string): void {
  const shownNow = (): boolean => document.visibilityState !== 'hidden' && !document.hidden;
  document.addEventListener('visibilitychange', () => set(shownNow()));
  if (relaunchEvent) document.addEventListener(relaunchEvent, () => set(shownNow()));
  window.addEventListener('pagehide', () => set(false));
  window.addEventListener('pageshow', () => set(shownNow()));
}

type FsDoc = Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?(): void };
const fullNow = (): boolean => {
  const d = document as FsDoc;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
};

function setFullscreen(on: boolean): void {
  type FsEl = HTMLElement & { webkitRequestFullscreen?(): void };
  const d = document as FsDoc,
    el = document.documentElement as FsEl;
  try {
    const current = fullNow();
    // Older Chromium returns no promise: the result is ignored either way, a refusal is not an error here.
    if (on && !current)
      void Promise.resolve(el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen?.()).catch(
        () => undefined,
      );
    if (!on && current)
      void Promise.resolve(d.exitFullscreen ? d.exitFullscreen() : d.webkitExitFullscreen?.()).catch(() => undefined);
  } catch (_e) {
    /* not allowed here */
  }
}

/** A page's full screen as the app's window (a browser with a mouse). */
export function pageWindow(): AppWindow {
  return {
    get full() {
      return hasDom && fullNow();
    },
    setFull: (on) => hasDom && setFullscreen(on),
    onFull(h) {
      if (!hasDom) return () => undefined;
      const tell = (): void => h(fullNow());
      document.addEventListener('fullscreenchange', tell);
      document.addEventListener('webkitfullscreenchange', tell);
      return () => {
        document.removeEventListener('fullscreenchange', tell);
        document.removeEventListener('webkitfullscreenchange', tell);
      };
    },
  };
}

/** The page's Chromium is `major` or older; unknown counts as old (TVs' slow sets). */
export function chromeAtMost(major: number): boolean {
  const m = typeof navigator !== 'undefined' ? /Chrome\/(\d+)/.exec(navigator.userAgent) : null;
  return !m || Number(m[1]) <= major;
}

/** A look for screenshots of the touch idioms in a desktop browser (`?look=` under the dev server only). */
export function lookFromQuery(v: string | null): Look {
  if (v === 'apple' || v === 'apple-glass')
    return { idiom: 'apple', material: v === 'apple-glass' ? 'glass' : 'solid', edgeSwipe: true, systemTabs: false };
  if (v === 'material') return { idiom: 'material', material: 'solid', edgeSwipe: false, systemTabs: false };
  return PLAIN;
}

/** The browser's theme colour and the page behind the app follow the theme (a see-through page keeps none). */
function setAppearance(a: Appearance, clear?: boolean): void {
  if (!hasDom) return;
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', a.background);
  const html = document.documentElement.style;
  html.background = clear ? 'transparent' : a.background;
  html.colorScheme = a.dark ? 'dark' : 'light';
}

/** The browser's prefers-color-scheme (not on TVs, whose browsers report none the user set). */
function systemScheme(): SystemScheme | undefined {
  if (!hasDom || typeof matchMedia !== 'function') return undefined;
  const q = matchMedia('(prefers-color-scheme: dark)');
  return {
    dark: () => q.matches,
    onChange(h) {
      q.addEventListener('change', h);
      return () => q.removeEventListener('change', h);
    },
  };
}

/** The launch screen's sequence and fade (apps/web/index.html, docs/motion.md › Launch), and the fade alone (a cut). */
const SPLASH_MS = 620;
const SPLASH_CUT_MS = 200;

export function domPlatform(t: DomTarget) {
  let backLeaves = false;
  const animation = createAnimation(t.lowEnd);
  /** The launch screen (#splash in index.html) goes: `awake` lights him up, stamps the Play and wakes him, then it
   *  fades over the first screen (its CSS); motion off, a cut to Awake, then the fade. It keeps its id (its styles)
   *  while it fades. */
  let splashGone = false;
  const ready = (): void => {
    const s = hasDom && !splashGone ? document.getElementById('splash') : null;
    if (!s) return;
    splashGone = true;
    const html = document.documentElement;
    if (!animation.on) html.className = html.className.replace(/(^|\s)go(?=\s|$)/g, '');
    const done = (): void => s.remove();
    const end = (e: Event): void => {
      if (e.target === s) done();
    };
    s.addEventListener('animationend', end);
    s.addEventListener('webkitAnimationEnd', end);
    s.className = 'awake';
    // A hidden tab runs no animation: the splash still goes.
    setTimeout(done, (/(^|\s)go(\s|$)/.test(html.className) ? SPLASH_MS : SPLASH_CUT_MS) + 100);
  };
  const keys = keyHub((e) => {
    if (e.key === 'back' && e.type === 'down' && !e.repeat && backLeaves && t.exit) t.exit();
  });
  // Read at start().
  const visible = signal(true);
  const online = signal(true);
  let started = false;
  /** Listeners go on at the first use, not at import. */
  const start = (): void => {
    if (started || !hasDom) return;
    started = true;
    visible.value = document.visibilityState !== 'hidden';
    online.value = navigator.onLine !== false;
    t.start?.();
    if (t.clearPage) document.documentElement.style.background = document.body.style.background = 'transparent';
    // Capture phase on window: before the focus system's listeners, which stop at a consumed key.
    const onKeyEvent =
      (type: 'down' | 'up') =>
      (ev: KeyboardEvent): void => {
        const key = toKey(t.keys, ev, !t.keyboardOverlay && typing(ev.target));
        if (!key) return;
        if (keys.dispatch({ key, type, repeat: type === 'down' && ev.repeat })) {
          ev.preventDefault();
          ev.stopPropagation();
        }
      };
    window.addEventListener('keydown', onKeyEvent('down'), true);
    window.addEventListener('keyup', onKeyEvent('up'), true);
    watchVisibility(visible.emit, t.relaunchEvent);
    window.addEventListener('online', () => online.emit(true));
    window.addEventListener('offline', () => online.emit(false));
    if (t.historyBack && window.history && typeof window.history.pushState === 'function') {
      const arm = (): void => {
        try {
          window.history.pushState({ monktv: 'back' }, '');
        } catch (_e) {
          /* not allowed here */
        }
      };
      arm();
      window.addEventListener('popstate', () => {
        // The entry in front is gone: Back was pressed. Leaving goes one entry further; anything else is the app's Back.
        if (backLeaves) {
          window.history.back();
          return;
        }
        keys.dispatch({ key: 'back', type: 'down', repeat: false });
        keys.dispatch({ key: 'back', type: 'up', repeat: false });
        arm();
      });
    }
  };
  const platform = {
    name: t.name,
    isTV: t.isTV,
    lowEnd: t.lowEnd,
    look: t.look ?? PLAIN,
    locale: (hasDom && navigator.language) || 'en',
    webSecurity: true,
    cors: t.cors ?? true,
    ...(t.phoneInput ? { phoneInput: t.phoneInput } : {}),
    ...(t.keyboardOverlay ? { keyboardOverlay: true } : {}),
    listScroll: {},
    fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
    ...browserStorage(),
    onKey: (h: Parameters<Platform['onKey']>[0], opts?: Parameters<Platform['onKey']>[1]) => {
      start();
      return keys.onKey(h, opts);
    },
    watchKeys: (w: Parameters<Platform['watchKeys']>[0]) => {
      start();
      return keys.watchKeys(w);
    },
    onVisibility: (h: (v: boolean) => void) => {
      start();
      return visible.on(h);
    },
    onNetwork: (h: (v: boolean) => void) => {
      start();
      return online.on(h);
    },
    get online() {
      start();
      return online.value;
    },
    get visible() {
      start();
      return visible.value;
    },
    keepAwake: t.keepAwake,
    immersive: (on: boolean) => {
      if (t.fullscreen && hasDom) setFullscreen(on);
    },
    ...(t.window ? { window: t.window } : {}),
    setBackLeaves: (on: boolean) => {
      start();
      backLeaves = on;
    },
    rootBack: t.rootBack ?? (t.isTV ? 'ask' : 'stay'),
    ...(t.isTV && hasDom
      ? {
          watchPointer(h: (visible: boolean) => void): () => void {
            // Every real move says so, even when the pointer was already shown: a key hides it in the app without
            // telling the platform (a Tizen or VIDAA mouse sends no cursorStateChange), and the next move brings it
            // back. Chromium also sends a mousemove when the page scrolls under a still pointer (a key's scroll): the
            // position has not changed, so that is no move.
            let x = NaN;
            let y = NaN;
            const move = (e: MouseEvent): void => {
              if (e.clientX === x && e.clientY === y) return;
              x = e.clientX;
              y = e.clientY;
              h(true);
            };
            // webOS: the Magic Remote's pointer shows on a shake or a move, hides on an arrow key or after a rest.
            const cursor = (e: Event): void => h(!!(e as CustomEvent<{ visibility?: boolean }>).detail?.visibility);
            document.addEventListener('mousemove', move, { passive: true });
            document.addEventListener('cursorStateChange', cursor);
            return () => {
              document.removeEventListener('mousemove', move);
              document.removeEventListener('cursorStateChange', cursor);
            };
          },
        }
      : {}),
    ...(!t.isTV &&
    hasDom &&
    typeof matchMedia === 'function' &&
    matchMedia('(hover: hover) and (pointer: fine)').matches
      ? { mouse: true }
      : {}),
    ...(!t.isTV && hasDom
      ? {
          watchPointerPress(h: () => void): () => void {
            const press = (): void => h();
            document.addEventListener('pointerdown', press, { capture: true, passive: true });
            return () => document.removeEventListener('pointerdown', press, { capture: true });
          },
        }
      : {}),
    ...(t.exit ? { exit: t.exit } : {}),
    prefetchImages,
    imageCached,
    imageFailed,
    noteImageFailed,
    setAppearance: (a: Appearance) => setAppearance(a, t.clearPage),
    setLanguage: (tag: string) => {
      if (hasDom) document.documentElement.lang = tag;
    },
    ...(t.isTV ? {} : { systemScheme: systemScheme() }),
    ...(t.speech ? { speech: t.speech } : {}),
    ...(t.copy ? { copy: t.copy } : {}),
    ...(t.pickPhoto ? { pickPhoto: t.pickPhoto } : {}),
    ...(t.onAddonLink ? { onAddonLink: t.onAddonLink } : {}),
    ready,
    useGestures: t.useGestures,
    useDragX: t.useDragX,
    useDragY: t.useDragY,
    usePullDown: t.usePullDown,
  } satisfies Platform;
  return { platform, animation, Root: domRoot({ lowEnd: t.lowEnd, start }) };
}

/** Screen Wake Lock where the browser has it (secure contexts only); the browser drops it when the page is hidden. */
export function wakeLock(): (on: boolean) => void {
  type Sentinel = { release(): Promise<void> };
  const nav = (hasDom ? navigator : {}) as { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };
  let want = false;
  let lock: Promise<Sentinel | undefined> | undefined;
  const take = (): void => {
    if (!want || lock || !nav.wakeLock || document.visibilityState === 'hidden') return;
    const p: Promise<Sentinel | undefined> = nav.wakeLock.request('screen').catch(() => undefined);
    lock = p;
    void p.then((s) => {
      if (!s) {
        if (lock === p) lock = undefined;
        return;
      }
      (s as unknown as EventTarget).addEventListener?.('release', () => {
        if (lock === p) lock = undefined;
        take();
      });
    });
  };
  if (hasDom) document.addEventListener('visibilitychange', take);
  return (on) => {
    want = on;
    if (on) {
      take();
      return;
    }
    const l = lock;
    lock = undefined;
    if (l) void l.then((s) => s?.release()).catch(() => undefined);
  };
}
