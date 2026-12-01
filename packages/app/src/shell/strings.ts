import type { Dict } from '../i18n';
import type { SectionId } from './sections';

/** `tabs`: the short names under a phone's bottom tabs. */
export const shellStrings: Dict<{
  sections: Record<SectionId, string>;
  tabs: Record<SectionId, string>;
  exit: string;
  loading: string;
}> = {
  en: {
    sections: {
      home: 'Home',
      movies: 'Movies',
      series: 'Series',
      live: 'Live TV',
      guide: 'Guide',
      search: 'Search',
      settings: 'Settings',
    },
    tabs: {
      home: 'Home',
      movies: 'Movies',
      series: 'Series',
      live: 'Live',
      guide: 'Guide',
      search: 'Search',
      settings: 'Settings',
    },
    exit: 'Press Back again to leave',
    loading: 'Loading',
  },
  it: {
    sections: {
      home: 'Home',
      movies: 'Film',
      series: 'Serie',
      live: 'TV in diretta',
      guide: 'Guida',
      search: 'Cerca',
      settings: 'Impostazioni',
    },
    tabs: {
      home: 'Home',
      movies: 'Film',
      series: 'Serie',
      live: 'Diretta',
      guide: 'Guida',
      search: 'Cerca',
      settings: 'Opzioni',
    },
    exit: 'Premi di nuovo Indietro per uscire',
    loading: 'Caricamento',
  },
};
