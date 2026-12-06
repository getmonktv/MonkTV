import type { Dict } from '../../i18n';
import type { DiscoverRowKey } from '../browse/model';

export const strings: Dict<{
  title: string;
  placeholder: string;
  recent: string;
  clearRecent: string;
  rows: Record<DiscoverRowKey, string>;
  /** Result rows: {n} is how many. */
  top: string;
  movies: string;
  /** Under a result: what it is, then its year ("Movie · 2013"). */
  movie: string;
  show: string;
  series: string;
  channels: string;
  categories: string;
  onNow: string;
  later: string;
  until: string;
  nowLine: string;
  searchingGuide: string;
  channelCount: { one: string; other: string };
  noResults: string;
  catalogDown: string;
  retry: string;
  noTitles: string;
}> = {
  en: {
    title: 'Search',
    placeholder: 'Movies, series, people, channels, programmes',
    recent: 'Recent',
    clearRecent: 'Clear',
    rows: {
      trending: 'Trending',
      year: 'Popular this year',
      rated: 'Top rated',
      new: 'New releases',
      gems: 'Hidden gems',
    },
    top: 'Top results ({n})',
    movies: 'Movies ({n})',
    movie: 'Movie',
    show: 'Series',
    series: 'Series ({n})',
    channels: 'Channels',
    categories: 'Categories',
    onNow: 'On now',
    later: 'Later',
    until: 'until {time}',
    nowLine: 'Now: {title}',
    searchingGuide: 'Searching the guide…',
    channelCount: { one: '{n} channel', other: '{n} channels' },
    noResults: 'No results for “{q}”.',
    catalogDown: 'Movies and series did not load. Check the connection.',
    retry: 'Try again',
    noTitles: 'No titles match these filters.',
  },
  it: {
    title: 'Cerca',
    placeholder: 'Film, serie, persone, canali, programmi',
    recent: 'Recenti',
    clearRecent: 'Cancella',
    rows: {
      trending: 'Di tendenza',
      year: 'Popolari quest’anno',
      rated: 'I più votati',
      new: 'Nuove uscite',
      gems: 'Gemme nascoste',
    },
    top: 'Risultati principali ({n})',
    movies: 'Film ({n})',
    movie: 'Film',
    show: 'Serie',
    series: 'Serie ({n})',
    channels: 'Canali',
    categories: 'Categorie',
    onNow: 'In onda ora',
    later: 'Più tardi',
    until: 'fino alle {time}',
    nowLine: 'Ora: {title}',
    searchingGuide: 'Ricerca nella guida…',
    channelCount: { one: '{n} canale', other: '{n} canali' },
    noResults: 'Nessun risultato per «{q}».',
    catalogDown: 'Film e serie non caricati. Controlla la connessione.',
    retry: 'Riprova',
    noTitles: 'Nessun titolo con questi filtri.',
  },
};
