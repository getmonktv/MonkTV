// Web, Tizen and webOS: mount the app into #root.
import '@fontsource-variable/onest';
import { createRoot } from 'react-dom/client';
import { App, configure } from '@monktv/app';

configure({ tmdbKey: __MONKTV_TMDB_KEY__, fontFamily: 'Onest Variable', cssTransitions: true });
createRoot(document.getElementById('root')!).render(<App />);
