// The web player (gate + web engines + tab slot) and the web trailer on a bare page, driven by connections.spec.ts.
import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createPlayback, type PlatformEvents } from '../../src/gate';
import type { Format, OpenResult } from '../../src/types';
import { createWebEngine } from '../../src/web/engine';
import { extra } from '../../src/web/mse';
import { extra as webos } from '../../src/web/webos';
import { createSlot, idbHolder, webChannel } from '../../src/web/slot';
import { createTrailer } from '../../src/web/trailer';

// `?native=1`: <video> alone, as the webOS build has it.
const engine = createWebEngine(new URLSearchParams(location.search).has('native') ? webos : extra);
const video = document.querySelector('video')!;
video.muted = true;
engine.attach(video);

const platform: PlatformEvents = {
  get online() {
    return navigator.onLine;
  },
  get visible() {
    return document.visibilityState !== 'hidden';
  },
  onVisibility(h) {
    const f = () => h(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  },
  onNetwork(h) {
    const on = () => h(true),
      off = () => h(false);
    addEventListener('online', on);
    addEventListener('offline', off);
    return () => {
      removeEventListener('online', on);
      removeEventListener('offline', off);
    };
  },
};
const playback = createPlayback(engine, platform, createSlot(webChannel, idbHolder(indexedDB)));
const results: Array<OpenResult | null> = [];
const Trailer = createTrailer(playback, () => true);
const box = document.createElement('div');
box.id = 'trailer';
document.body.appendChild(box);
const root = createRoot(box);
const trailerStates: string[] = [];
let trailerKey = 0;

Object.assign(window, {
  H: {
    playback,
    results,
    open(url: string, format: Format, live: boolean) {
      const i = results.push(null) - 1;
      return playback.open(async () => ({ url, format, live })).then((r) => (results[i] = r));
    },
    trailerStates,
    /** Mounts a trailer (a new one each call), as the title page does. */
    trailer(ids: string[], width: number, height: number, muted: boolean) {
      trailerStates.length = 0;
      root.render(
        createElement(Trailer, {
          key: ++trailerKey,
          ids,
          width,
          height,
          muted,
          language: 'en',
          onState: (s) => trailerStates.push(s),
        }),
      );
    },
    untrailer: () => root.render(null),
  },
});
