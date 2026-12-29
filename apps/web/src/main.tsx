// Every DOM build (web, Tizen, webOS, VIDAA and the desktop's page): mount the app into #root, its sources syncing
// in a worker.
import { createRoot } from 'react-dom/client';
import { App, configure } from '@monktv/app';
import { setSyncWorker } from '@monktv/sources/thread';
import '@monktv/app/fonts/allo.css';
import SyncWorker from './sync-worker.ts?worker';

// Allo in every web build (docs/design.md › Type). The first screen waits for its four weights (no text drawn twice),
// never more than 1 s; a face that cannot load resolves at once with none.
const fonts = (document as { fonts?: { load(font: string, text?: string): Promise<unknown> } }).fonts;
const fontsReady = fonts
  ? Promise.race([
      Promise.all(['400', '500', '600', '700'].map((w) => fonts.load(`${w} 1em "Allo"`, 'Aa'))),
      new Promise((r) => setTimeout(r, 1000)),
    ]).catch(() => undefined)
  : undefined;
/** The MonkTV app for this device: iPhone and iPad (an iPad says it is a Mac, with touch), Android, else a computer. */
const appLink = (): string | undefined => {
  const ua = navigator.userAgent;
  const links = __MONKTV_APP_LINKS__;
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return links.ios;
  if (/Android/.test(ua)) return links.android;
  return /Macintosh|Windows/.test(ua) ? links.desktop : undefined;
};
configure({
  tmdbKey: __MONKTV_TMDB_KEY__,
  appLink,
  version: __MONKTV_VERSION__,
  // In a browser whoever serves the page updates it.
  updates: import.meta.env.MODE !== 'web',
  // Greek and Arabic names fall back to the system's sans-serif.
  font: (fontWeight) => ({ fontFamily: 'Allo, sans-serif', fontWeight }),
  fontsReady,
});
// Sources sync in a worker in every build; not under the dev server, whose worker would get the page's platform.
if (!import.meta.env.DEV) setSyncWorker(() => new SyncWorker());
// The browser build opens with no network too (service-worker.ts); every other build is on the device.
if (import.meta.env.PROD && import.meta.env.MODE === 'web') {
  void navigator.serviceWorker?.register('./sw.js').catch(() => undefined);
}
createRoot(document.getElementById('root')!).render(<App />);
