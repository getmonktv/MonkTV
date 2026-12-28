import { platform } from '@monktv/platform';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import { createPlayback } from '../gate';
import { NO_LINES } from '../subtitles';
import {
  DEFAULT_SUBTITLE_STYLE,
  type Downloads,
  type Pip,
  type Playback,
  type Size,
  type TrailerProps,
  type VideoSurfaceProps,
  type YouTubeStream,
} from '../types';
import { Captions } from '../captions';
import { flat } from '../under';
import { extra } from '#web-extra';
import { createWebEngine } from './engine';
import { createSlot, fallbackHolder, idbHolder, storageHolder, webChannel } from './slot';

export * from '../types';

/** The build's add-on and what its device's own player is known to take (package.json's `imports`: webos.ts,
 *  vidaa.ts, else mse.ts). */
const engine = createWebEngine(extra);
export const { support, controls } = engine;
const idb = ((): IDBFactory | undefined => {
  try {
    return typeof indexedDB === 'undefined' ? undefined : indexedDB;
  } catch {
    return undefined;
  }
})();
const local = storageHolder(() => window.localStorage);
const slot = createSlot(
  webChannel,
  typeof window === 'undefined' ? undefined : idb ? fallbackHolder(idbHolder(idb), local) : local,
);
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => slot.release());

/** The other user of this tab's slot: browser.ts's downloads. */
export const tab: { slot: typeof slot; saving?: { readonly running: boolean; taken(): Promise<void> } } = { slot };
export const playback: Playback = createPlayback(engine, platform, {
  ...slot,
  release() {
    if (!tab.saving?.running) slot.release();
  },
  onTaken: (h) => slot.onTaken(async () => void (await Promise.all([tab.saving?.taken(), h()]))),
});

/** webOS shows no trailers: it runs from file://, which YouTube refuses, and its pages cannot reach YouTube's
 *  streams (CORS): no driver in its bundle. The web and VIDAA entry (browser.ts) has its own. */
export const Trailer = (_p: TrailerProps): null => null;
export const trailers: boolean = false;
/** The libraries this build's engine links in, with their licences (Settings › Licences): none of its own. */
export const licences: readonly string[] = [];
/** No YouTube streams here (docs/platforms.md › YouTube): add-ons' YouTube rows are not listed. */
export const youtube: YouTubeStream | undefined = undefined;
export const underPage: boolean = false;
/** Not on webOS (no API in its engines; a TV floats nothing). The web and VIDAA entry has its own. */
export const pip: Pip = false;

/** The style goes on a box and the video fills it: an absolutely placed <video> keeps its intrinsic size between
 *  `left` and `right` (CSS sizes replaced elements that way), a box stretches. The subtitle lines are drawn over it. */
export function VideoSurface({ style, fit }: VideoSurfaceProps) {
  const el = useRef<HTMLVideoElement | null>(null);
  const ref = useCallback((v: HTMLVideoElement | null) => {
    el.current = v;
    engine.attach(v);
  }, []);
  const [sub, setSub] = useState({ lines: NO_LINES, look: DEFAULT_SUBTITLE_STYLE });
  const [natural, setNatural] = useState<Size>();
  useEffect(() => {
    engine.subtitles((lines, look) => setSub({ lines, look }));
    const v = el.current;
    const size = () => v?.videoWidth && setNatural({ width: v.videoWidth, height: v.videoHeight });
    v?.addEventListener('resize', size);
    return () => {
      engine.subtitles(undefined);
      v?.removeEventListener('resize', size);
    };
  }, []);
  const video = createElement('video', {
    ref,
    playsInline: true,
    style: {
      display: 'block',
      width: '100%',
      height: '100%',
      backgroundColor: 'transparent',
      objectFit: fit ?? 'contain', // contain, cover and fill are CSS's own
    },
  });
  return createElement(
    'div',
    { style: { overflow: 'hidden', position: 'relative', ...flat(style) } },
    video,
    createElement(Captions, { lines: sub.lines, look: sub.look, fit: fit ?? 'contain', natural }),
  );
}
/** Not here: docs/platforms.md › Downloads. */
export const downloads: Downloads | undefined = undefined;
/** Not a page in a browser: see browser.ts. */
export const browser: boolean = false;
