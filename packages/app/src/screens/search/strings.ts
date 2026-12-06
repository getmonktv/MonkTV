import type { Dict } from '../../i18n';
import type { DiscoverRowKey } from '../browse/model';
import type { ScopeKind } from '../../shell/scope';

export const strings: Dict<{
  title: string;
  placeholder: string;
  /** The scope chip's names ("Channels · {cat}" in a TV category), the field's placeholder in each. */
  scopes: Record<ScopeKind, string>;
  inCategory: string;
  placeholders: Record<Exclude<ScopeKind, 'all'>, string>;
  /** The chip's × (assistive technology): the scope goes, Search looks everywhere. */
  removeScope: string;
  /** "Also in": the other scopes that found something, `{name} {n}`. */
  alsoIn: string;
  library: string;
  /** Nothing in the scope (`{q}`), maybe elsewhere. */
  noneIn: string;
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
    scopes: { all: 'Everything', movie: 'Movies', series: 'Series', channels: 'Channels', library: 'My library' },
    inCategory: 'Channels · {cat}',
    placeholders: {
      movie: 'Search movies',
      series: 'Search series',
      channels: 'Channels, numbers, programmes',
      library: 'Search your library',
    },
    removeScope: 'Search everything instead of {scope}',
    alsoIn: 'Also in',
    library: 'My library ({n})',
    noneIn: 'Nothing in {scope} for “{q}”.',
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
    scopes: { all: 'Tutto', movie: 'Film', series: 'Serie', channels: 'Canali', library: 'La mia libreria' },
    inCategory: 'Canali · {cat}',
    placeholders: {
      movie: 'Cerca film',
      series: 'Cerca serie',
      channels: 'Canali, numeri, programmi',
      library: 'Cerca nella tua libreria',
    },
    removeScope: 'Cerca ovunque invece che in {scope}',
    alsoIn: 'Anche in',
    library: 'La mia libreria ({n})',
    noneIn: 'Niente in {scope} per «{q}».',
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
