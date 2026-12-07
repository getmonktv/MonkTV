// Hisense VIDAA TVs: the app is a page the TV opens by its URL (no packaged apps). No public screensaver API for web
// apps: playing video keeps the screen on. `Hisense_Exit` is the TV's own global.
import type { Platform, PhoneInput } from './types';
import { chromeAtMost, domPlatform } from './dom';
import { VIDAA_KEYS } from './dom/keys-vidaa';
import { phonePage, phoneValues } from './phone-page';

const g = (typeof window !== 'undefined' ? window : {}) as unknown as { Hisense_Exit?: () => void };

// VIDAA's engine (Vewd, seen on a U06.12 TV) reports its device pixel ratio as the visual viewport's pinch-zoom scale
// (1.5 on a 1280×720 page), and react-native-web multiplies the window's size by it: the app laid itself out for
// 1920×1080 inside 1280×720. A TV has no pinch zoom, so the scale is 1; react-native-web reads it again on a resize.
const viewport = typeof window !== 'undefined' ? window.visualViewport : null;
if (viewport && viewport.scale !== 1) {
  Object.defineProperty(viewport, 'scale', { get: () => 1 });
  viewport.dispatchEvent(new Event('resize'));
}

/**
 * Typing a form on a phone: the computer that serves this build on the owner's network (apps/web's `serve:vidaa`)
 * carries the page to the phone and its answer back (`/phone` on the app's own address, apps/web/vite.config.ts). The
 * TV waits for the answer with one held request at a time; any failure closes the form (the phone's page then says so).
 */
let current: (() => void) | undefined;
const phoneInput: PhoneInput = {
  async open(form, onValues) {
    current?.();
    const ctl = new AbortController();
    let path: string | undefined;
    let open = true;
    const close = (): void => {
      if (!open) return;
      open = false;
      ctl.abort();
      if (current === close) current = undefined;
      if (path) fetch(path, { method: 'DELETE' }).catch(() => undefined);
    };
    current = close;
    try {
      const r = await fetch('/phone', { method: 'POST', body: phonePage(form), signal: ctl.signal });
      path = r.ok ? ((await r.json()) as { path?: string }).path : undefined;
    } catch (_e) {
      /* no relay: the form is typed on the TV */
    }
    if (!open || !path) {
      // Closed while it opened: the relay's form goes too.
      if (!open && path) fetch(path, { method: 'DELETE' }).catch(() => undefined);
      close();
      return undefined;
    }
    const wait = async (): Promise<void> => {
      while (open) {
        const r = await fetch(`${path}/answer`, { signal: ctl.signal, cache: 'no-store' });
        if (r.status === 204) continue;
        const body = r.status === 200 ? await r.text() : undefined;
        if (!open) return;
        open = false;
        if (current === close) current = undefined;
        if (body !== undefined) onValues(phoneValues(form, body) ?? {});
        return;
      }
    };
    wait().catch(close);
    return { url: `${location.origin}${path}`, close };
  },
};

/** VIDAA U6 and older run Chromium 88 or older (VIDAA 9 has 111). */
const low = chromeAtMost(88);
const dom = domPlatform({
  phoneInput,
  // VIDAA's keyboard is a window over the app: it puts the text in the field when it closes and sends the page no keys
  // (seen on a U06.12 TV), so a Backspace in a field is the remote's Back.
  keyboardOverlay: true,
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
export const { Root, animation } = dom;
export { Gradient, lru, Picture, Surface, Tabs } from './dom';
export type * from './types';
