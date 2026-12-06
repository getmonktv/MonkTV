// LG webOS TVs. No public screensaver API for web apps: playing video keeps the screen on.
import type { Platform } from './types';
import { chromeAtMost, domPlatform } from './dom';
import { WEBOS_KEYS } from './dom/keys-webos';
import { domRoot } from './dom/ui';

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

/** webOS 6 and older run Chromium 79 or older (webOS 22 has 87). The version API needs webOSTV.js, which is not
 *  shipped, so the browser version decides. */
const low = chromeAtMost(79);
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
export { lru } from './lru';
export type * from './types';
