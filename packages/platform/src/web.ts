// Browsers and desktop. A tab cannot close itself: the browser's Back is the app's Back, and leaves only from the exit
// prompt.
import { phonePage, phoneValues } from './phone-page';
import type { PhoneInput, Platform } from './types';
import { domPlatform, lookFromQuery, pageWindow, wakeLock } from './dom';
import { WEB_KEYS } from './dom/keys-web';
import { speech } from './dom/speech';
import { copy } from './dom/copy';
import { pickPhoto } from './dom/photo';
import { useDragX, useDragY, useGestures, usePullDown } from './gestures';

/** Under the dev server and in the e2e build only (a shipped build defines it false). */
const devQuery =
  typeof __MONKTV_DEV_LOOK__ !== 'undefined' && __MONKTV_DEV_LOOK__ && typeof location !== 'undefined'
    ? new URLSearchParams(location.search)
    : undefined;

/** `?look=apple|apple-glass|material` draws a touch idiom, for screenshots. */
const devLook = devQuery && lookFromQuery(devQuery.get('look'));

/** The same: `?phone=1` stands in for Android TV's phone input, for the browser tests. The page is the
 *  real one (`window.__monktvPhone.page`); `answer(body)` is the phone's POST (false: no code is open). */
function devPhone(): PhoneInput {
  const w = window as unknown as { __monktvPhone?: unknown };
  return {
    open(form, onValues) {
      const url = 'http://192.168.1.20:41234/dev-one-time-token';
      let open = true;
      w.__monktvPhone = {
        url,
        page: phonePage(form),
        answer(body: string): boolean {
          if (!open) return false;
          open = false;
          onValues(phoneValues(form, body));
          return true;
        },
      };
      return Promise.resolve({ url, close: () => void (open = false) });
    },
  };
}
const phone = devQuery?.get('phone') === '1';

const touch =
  typeof window !== 'undefined' && (navigator.maxTouchPoints > 0 || window.matchMedia?.('(pointer: coarse)').matches);

const dom = domPlatform({
  ...(phone ? { phoneInput: devPhone() } : {}),
  name: 'web',
  ...(devLook ? { look: devLook } : {}),
  isTV: false,
  lowEnd: false,
  keys: WEB_KEYS,
  keepAwake: wakeLock(),
  // A touch screen's video fills the screen by itself; with a mouse the page is a window the user sizes.
  ...(touch ? { fullscreen: true } : { window: pageWindow() }),
  historyBack: true,
  speech,
  copy,
  pickPhoto,
  // Touch screens only: with a mouse, a click shows or hides the HUD at once and nothing else.
  ...(touch ? { useGestures, useDragX, useDragY, usePullDown } : {}),
});

export const platform = dom.platform satisfies Platform;
export const { Root, animation } = dom;
export { Gradient, lru, Picture, Surface, Tabs } from './dom';
export type * from './types';
