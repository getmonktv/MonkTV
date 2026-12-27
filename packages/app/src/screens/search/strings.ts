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
  /** "Also in": the other scopes that found something. */
  alsoIn: string;
  library: string;
  recent: string;
  clearRecent: string;
  rows: Record<DiscoverRowKey, string>;
  /** Result rows: {n} is how many. */
  top: string;
  movies: string;
  /** What add-ons' own searches found. */
  addons: string;
  /** Under a result: what it is, then its year ("Movie · 2013"). */
  movie: string;
  show: string;
  series: string;
  channels: string;
  categories: string;
  onNow: string;
  later: string;
  channelCount: { one: string; other: string };
  noResults: string;
  notInSources: string;
  catalogDown: string;
}> = {
  en: {
    title: 'Search',
    placeholder: 'Movies, series, people, channels',
    scopes: { all: 'Everything', movie: 'Movies', series: 'Series', channels: 'Channels', library: 'Library' },
    inCategory: 'Channels · {cat}',
    placeholders: {
      movie: 'Search movies',
      series: 'Search series',
      channels: 'Channels, numbers, programmes',
      library: 'Search the library',
    },
    removeScope: 'Search everything instead of {scope}',
    alsoIn: 'Also in',
    library: 'Library',
    recent: 'Recent',
    clearRecent: 'Clear',
    rows: {
      trending: 'Trending',
      year: 'Popular this year',
      rated: 'Top rated',
      new: 'New releases',
      gems: 'Hidden gems',
    },
    top: 'Top results',
    movies: 'Movies',
    addons: 'From add-ons',
    movie: 'Movie',
    show: 'Series',
    series: 'Series',
    channels: 'Channels',
    categories: 'Categories',
    onNow: 'On now',
    later: 'Later',
    channelCount: { one: '{n} channel', other: '{n} channels' },
    noResults: 'No results',
    notInSources: 'Not in your sources',
    catalogDown: 'Movies and series not loaded',
  },
  it: {
    title: 'Cerca',
    placeholder: 'Film, serie, persone, canali',
    scopes: { all: 'Tutto', movie: 'Film', series: 'Serie', channels: 'Canali', library: 'Libreria' },
    inCategory: 'Canali · {cat}',
    placeholders: {
      movie: 'Cerca film',
      series: 'Cerca serie',
      channels: 'Canali, numeri, programmi',
      library: 'Cerca nella libreria',
    },
    removeScope: 'Cerca ovunque invece che in {scope}',
    alsoIn: 'Anche in',
    library: 'Libreria',
    recent: 'Recenti',
    clearRecent: 'Cancella',
    rows: {
      trending: 'Di tendenza',
      year: 'Popolari quest’anno',
      rated: 'Più votati',
      new: 'Nuove uscite',
      gems: 'Gemme nascoste',
    },
    top: 'Risultati principali',
    movies: 'Film',
    addons: 'Dagli add-on',
    movie: 'Film',
    show: 'Serie',
    series: 'Serie',
    channels: 'Canali',
    categories: 'Categorie',
    onNow: 'In onda',
    later: 'Più tardi',
    channelCount: { one: '{n} canale', other: '{n} canali' },
    noResults: 'Nessun risultato',
    notInSources: 'Non nelle tue fonti',
    catalogDown: 'Film e serie non caricati',
  },
};
