// Web, Tizen and webOS: mount the app into #root.
import { createRoot } from 'react-dom/client';
import { App, configure } from '@monktv/app';
import { fontFamily } from '#font';

// The first screen waits for the font (no text drawn twice), never more than 1 s; a font that cannot load resolves at
// once with no face.
const fonts = (document as { fonts?: { load(font: string, text?: string): Promise<unknown> } }).fonts;
const fontsReady = fonts
  ? Promise.race([fonts.load(`400 1em "${fontFamily}"`, 'Aa'), new Promise((r) => setTimeout(r, 1000))]).catch(
      () => undefined,
    )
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
  trakt: { clientId: __MONKTV_TRAKT_CLIENT_ID__, clientSecret: __MONKTV_TRAKT_CLIENT_SECRET__ },
  simklClientId: __MONKTV_SIMKL_CLIENT_ID__,
  version: __MONKTV_VERSION__,
  fontFamily,
  fontsReady,
});
createRoot(document.getElementById('root')!).render(<App />);
