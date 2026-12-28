// The web and VIDAA builds' entry: the DOM entry (index.ts, which webOS uses alone; Tizen has its own player) plus
// trailers in YouTube's player, which only pages served over http(s) can have (YouTube refuses file://), so the Tizen and
// webOS bundles never carry their driver. These exports shadow index.ts's stubs.
import { animation, platform } from '@monktv/platform';
import { webDownloads } from '#web-downloads';
import type { Downloads, NowPlaying, Pip, Playback } from '../types';
import { pipSupported } from './engine';
import { playback as base, tab } from './index';
import { createTrailer } from './trailer';

export * from './index';
export const Trailer = createTrailer(base, () => animation.on);
export const trailers: boolean = !platform.lowEnd;
/** hls.js and mpegts.js, which this build loads for HLS and MPEG-TS (mse.ts). */
export const licences: readonly string[] = ['hls.js, mpegts.js: Apache License 2.0'];
/** A page in a browser: what it cannot play (a format, CORS, http in https, headers) the MonkTV apps can. */
export const browser: boolean = true;
/** The browser's own small window; never on a TV (VIDAA's browser). */
export const pip: Pip = !platform.isTV && pipSupported() ? 'system' : false;

/** Kept in the browser's own storage. */
export const downloads: Downloads | undefined = (tab.saving = webDownloads(tab.slot));

/** The browser's media controls (its picture-in-picture window, media keys, the lock screen) show what plays and go
 *  through the player: play and pause, 10 s back and forward over a title (a live channel only plays and pauses), and
 *  the app's next and previous episode. */
let shown: NowPlaying = {};
const session = ((p: Playback) => {
  const ms = typeof navigator === 'undefined' ? undefined : navigator.mediaSession;
  if (!ms) return () => undefined;
  const handle = (action: MediaSessionAction, h: (() => void) | null) => {
    try {
      ms.setActionHandler(action, h);
    } catch {
      // An action this browser does not know.
    }
  };
  const by = (d: number) => () => p.seek(Math.max(0, p.state().position + d));
  let was = '';
  const refresh = () => {
    const s = p.state();
    const open = s.status !== 'idle';
    const seeks = open && !s.live && s.duration > 0;
    const { next, previous, title, subtitle, artwork } = shown;
    const now = `${open}${seeks}${!!next}${!!previous}${title}${subtitle}${artwork}`;
    if (now === was) return;
    was = now;
    try {
      ms.metadata =
        open && title && typeof MediaMetadata !== 'undefined'
          ? new MediaMetadata({ title, artist: subtitle ?? '', artwork: artwork ? [{ src: artwork }] : [] })
          : null;
    } catch {
      // No MediaMetadata here.
    }
    handle('play', open ? () => p.resume() : null);
    handle('pause', open ? () => p.pause() : null);
    handle('seekbackward', seeks ? by(-10) : null);
    handle('seekforward', seeks ? by(10) : null);
    handle('nexttrack', open && next ? next : null);
    handle('previoustrack', open && previous ? previous : null);
  };
  p.subscribe(refresh);
  return refresh;
})(base);

export const playback: Playback = {
  ...base,
  setNowPlaying(n) {
    shown = n;
    session();
  },
};
