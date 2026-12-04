// Web, Tizen and webOS: mount the app into #root.
import '@fontsource-variable/onest';
import { createRoot } from 'react-dom/client';
import { App, configure } from '@monktv/app';

// The first screen waits for the font (no text drawn twice), never more than 1 s. A font that cannot load (an old TV
// without variable fonts) resolves at once with no face.
const fonts = (document as { fonts?: { load(font: string, text?: string): Promise<unknown> } }).fonts;
const fontsReady = fonts
  ? Promise.race([fonts.load('400 1em "Onest Variable"', 'Aa'), new Promise((r) => setTimeout(r, 1000))]).catch(
      () => undefined,
    )
  : undefined;
configure({
  tmdbKey: __MONKTV_TMDB_KEY__,
  trakt: { clientId: __MONKTV_TRAKT_CLIENT_ID__, clientSecret: __MONKTV_TRAKT_CLIENT_SECRET__ },
  simklClientId: __MONKTV_SIMKL_CLIENT_ID__,
  version: __MONKTV_VERSION__,
  fontFamily: 'Onest Variable',
  fontsReady,
});
createRoot(document.getElementById('root')!).render(<App />);
