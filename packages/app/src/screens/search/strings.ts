import type { Dict } from '../../i18n';

export const strings: Dict<{
  title: string;
  placeholder: string;
  recent: string;
  clearRecent: string;
  hint: string;
  channels: string;
  categories: string;
  onNow: string;
  later: string;
  until: string;
  also: string;
  showAll: string;
  nowLine: string;
  searchingGuide: string;
  titles: string;
  movie: string;
  series: string;
  channelCount: { one: string; other: string };
  noResults: string;
  catalogDown: string;
  retry: string;
  trending: string;
}> = {
  en: {
    title: 'Search everything',
    placeholder: 'Movies, series, channels, programmes',
    recent: 'Recent searches',
    clearRecent: 'Clear recent searches',
    hint: 'Find movies, series, channels and programmes.',
    channels: 'Channels',
    categories: 'Categories',
    onNow: 'On now',
    later: 'Later',
    until: 'until {time}',
    also: '+{n}',
    showAll: 'Show all ({n})',
    nowLine: 'Now: {title}',
    searchingGuide: 'Searching the guide…',
    titles: 'Movies and series',
    movie: 'Movie',
    series: 'Series',
    channelCount: { one: '{n} channel', other: '{n} channels' },
    noResults: 'No results for “{q}”.',
    catalogDown: 'Movies and series are not available now.',
    retry: 'Try again',
    trending: 'Trending now',
  },
  it: {
    title: 'Cerca ovunque',
    placeholder: 'Film, serie, canali, programmi',
    recent: 'Ricerche recenti',
    clearRecent: 'Cancella le ricerche recenti',
    hint: 'Trova film, serie, canali e programmi.',
    channels: 'Canali',
    categories: 'Categorie',
    onNow: 'In onda ora',
    later: 'Più tardi',
    until: 'fino alle {time}',
    also: '+{n}',
    showAll: 'Mostra tutti ({n})',
    nowLine: 'Ora: {title}',
    searchingGuide: 'Ricerca nella guida…',
    titles: 'Film e serie',
    movie: 'Film',
    series: 'Serie',
    channelCount: { one: '{n} canale', other: '{n} canali' },
    noResults: 'Nessun risultato per «{q}».',
    catalogDown: 'Film e serie non disponibili ora.',
    retry: 'Riprova',
    trending: 'Di tendenza',
  },
};
