// The web player (gate + web engines + tab slot) on a bare page, driven by connections.spec.ts.
import { createPlayback, type PlatformEvents } from '../../src/gate';
import type { Format, OpenResult } from '../../src/types';
import { createWebEngine } from '../../src/web/engine';
import { createSlot, idbHolder, webChannel } from '../../src/web/slot';

const engine = createWebEngine();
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

Object.assign(window, {
  H: {
    playback,
    results,
    open(url: string, format: Format, live: boolean) {
      const i = results.push(null) - 1;
      return playback.open(async () => ({ url, format, live })).then((r) => (results[i] = r));
    },
  },
});
