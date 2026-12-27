// LG webOS TVs. No public screensaver API for web apps: playing video keeps the screen on.
import type { Platform } from './types';
import { chromeAtMost, domPlatform } from './dom';
import { WEBOS_KEYS } from './dom/keys-webos';

// webOS 3 and 4 (Chromium 38 and 53) lack what react-native-web and Legend List rely on to follow the focus:
// - Element.scrollTo / scrollBy / scroll with options (Chromium 61): Legend List scrolls only through them, so its
//   lists (grids, TV's channels and guide) never moved; instant here (these TVs are lowEnd: nothing glides);
// - Node.getRootNode (54): a list that recycles its cells looks for the focus with it, and threw;
// - Node.isConnected (webOS 3): measure and measureLayout answer only for connected nodes, so no page scrolled.
if (typeof Element !== 'undefined' && typeof Element.prototype.scrollTo !== 'function') {
  type At = ScrollToOptions | number | undefined;
  const move = (el: Element, a: At, b: number | undefined, by: boolean): void => {
    const o = typeof a === 'object' && a ? a : { left: a, top: b };
    if (typeof o.left === 'number') el.scrollLeft = (by ? el.scrollLeft : 0) + o.left;
    if (typeof o.top === 'number') el.scrollTop = (by ? el.scrollTop : 0) + o.top;
  };
  const define = (name: string, by: boolean): void => {
    Object.defineProperty(Element.prototype, name, {
      configurable: true,
      writable: true,
      value(this: Element, a?: At, b?: number) {
        move(this, a, b, by);
      },
    });
  };
  define('scroll', false);
  define('scrollTo', false);
  define('scrollBy', true);
}
const rootOf = (n: Node): Node => (n.parentNode ? rootOf(n.parentNode) : n);
if (typeof Node !== 'undefined') {
  const node = Node.prototype as Node & { getRootNode?: unknown };
  if (!('isConnected' in node))
    Object.defineProperty(node, 'isConnected', {
      configurable: true,
      get(this: Node) {
        const doc = this.ownerDocument;
        return !doc || !(doc.compareDocumentPosition(this) & Node.DOCUMENT_POSITION_DISCONNECTED);
      },
    });
  if (!node.getRootNode)
    Object.defineProperty(node, 'getRootNode', {
      configurable: true,
      writable: true,
      value(this: Node): Node {
        return rootOf(this);
      },
    });
}

/** webOS 6 and older run Chromium 79 or older (webOS 22 has 87). The version API needs webOSTV.js and a Luna service,
 *  neither shipped, so the browser version decides. */
const low = chromeAtMost(79);
/** webOS 23 and later (Chromium 94; webOS 22 has 87): LG's self-checklist wants Back on the entry page to show Home,
 *  not a dialog of the app's. Older webOS ask in the app's own dialog, as LG's Back guide allows. */
const backShowsHome = !chromeAtMost(93);

/** The web runtime's object (`PalmSystem` before `webOSSystem`), in every app's page: webOSTV.js's
 *  `webOS.platformBack()` only calls its `platformBack`, the system's own Back from the entry page. */
type WebOSSystem = { platformBack?(): void };

const dom = domPlatform({
  name: 'webos',
  isTV: true,
  lowEnd: low,
  keys: WEBOS_KEYS,
  keepAwake: () => undefined,
  rootBack: backShowsHome ? 'leave' : 'ask',
  exit() {
    try {
      const w = window as { webOSSystem?: WebOSSystem; PalmSystem?: WebOSSystem };
      const sys = w.webOSSystem ?? w.PalmSystem;
      // The system's Back leaves to Home; window.close() is LG's way out after an app's own dialog.
      if (backShowsHome && sys?.platformBack) sys.platformBack();
      else window.close();
    } catch (_e) {
      /* not on a TV */
    }
  },
  relaunchEvent: 'webOSRelaunch',
  // LG's web app manager gives every file: page universal access (docs/platforms.md, Skip times).
  cors: false,
});

export const platform = dom.platform satisfies Platform;
export const { Root, animation } = dom;
export { Gradient, lru, Picture, Surface, Tabs } from './dom';
export type * from './types';
