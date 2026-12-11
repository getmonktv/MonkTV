// A picture drawn under the page (desktop: mpv under the web view; Samsung: AVPlay's video plane under the web app):
// the page is see-through, the VideoSurface's box lets the picture show and the app's ink covers everything else.
import { createElement } from 'react';

/** React Native styles (objects, nested arrays, falsy entries) as one DOM style. */
export const flat = (s: unknown, out: Record<string, unknown> = {}): Record<string, unknown> => {
  if (Array.isArray(s)) s.forEach((x) => flat(x, out));
  else if (s && typeof s === 'object') Object.assign(out, s);
  return out;
};
/** The box's own style, see-through: the picture under the page shows there. */
export const clear = (s: unknown): Record<string, unknown> => {
  const { backgroundColor: _b, opacity: _o, ...rest } = flat(s);
  return rest;
};
/** The app hides the surface (1×1, opacity 0): the picture under the page must go too, CSS cannot hide it. */
export const hidden = (s: Record<string, unknown>): boolean => s.opacity === 0 || (s.width === 1 && s.height === 1);

/** Under everything: the ink everywhere but the box (`style`, flattened), all ink when the surface is hidden. */
export function InkLayer({ style, ink }: { style: Record<string, unknown>; ink: string }) {
  const shown = !hidden(style);
  const layer = {
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
    overflow: 'hidden',
    pointerEvents: 'none',
    ...(shown ? {} : { backgroundColor: ink }),
  };
  return createElement(
    'div',
    { style: layer },
    shown ? createElement('div', { style: { ...clear(style), boxShadow: `0 0 0 100000px ${ink}` } }) : null,
  );
}
