import type { Dict } from '../../i18n';
import type { Sort } from './model';

export const strings: Dict<{
  trending: string;
  popular: string;
  newReleases: string;
  airing: string;
  rated: string;
  viewAll: string;
  filters: string;
  sortBy: string;
  sorts: Record<Sort, string>;
  genre: string;
  year: string;
  rating: string;
  any: string;
  /** A decade: {n} is its first year. */
  decade: string;
  /** Before a year. */
  before: string;
  /** A minimum score. */
  atLeast: string;
  reset: string;
  catalogFailed: string;
  empty: string;
  noMatch: string;
  failed: string;
  searchMovies: string;
  searchSeries: string;
  noMovies: string;
  noSeries: string;
  everywhere: string;
}> = {
  en: {
    trending: 'Trending',
    popular: 'Popular',
    newReleases: 'New releases',
    airing: 'Airing now',
    rated: 'Top rated',
    viewAll: 'View all',
    filters: 'Filters',
    sortBy: 'Sort by',
    sorts: { popular: 'Popular', rated: 'Top rated', newest: 'Newest', oldest: 'Oldest' },
    genre: 'Genre',
    year: 'Year',
    rating: 'Rating',
    any: 'Any',
    decade: '{n}s',
    before: 'Before {n}',
    atLeast: '{n}+',
    reset: 'Reset',
    catalogFailed: 'The catalog did not answer. Check the connection, then open this page again.',
    empty: 'This list is empty.',
    noMatch: 'Nothing matches these filters. Change them or reset them.',
    failed: 'This list did not load. Check the connection, then open it again.',
    searchMovies: 'Search movies',
    searchSeries: 'Search series',
    noMovies: 'No movies match “{q}”.',
    noSeries: 'No series match “{q}”.',
    everywhere: 'Search “{q}” everywhere',
  },
  it: {
    trending: 'Di tendenza',
    popular: 'Popolari',
    newReleases: 'Nuove uscite',
    airing: 'In onda ora',
    rated: 'I più votati',
    viewAll: 'Vedi tutti',
    filters: 'Filtri',
    sortBy: 'Ordina per',
    sorts: { popular: 'Popolari', rated: 'Più votati', newest: 'Più recenti', oldest: 'Meno recenti' },
    genre: 'Genere',
    year: 'Anno',
    rating: 'Voto',
    any: 'Tutti',
    decade: 'Anni {n}',
    before: 'Prima del {n}',
    atLeast: '{n}+',
    reset: 'Ripristina',
    catalogFailed: 'Il catalogo non ha risposto. Controlla la connessione, poi riapri questa pagina.',
    empty: 'Questo elenco è vuoto.',
    noMatch: 'Nessun titolo con questi filtri. Cambiali o ripristinali.',
    failed: 'Questo elenco non si è caricato. Controlla la connessione, poi riaprilo.',
    searchMovies: 'Cerca film',
    searchSeries: 'Cerca serie',
    noMovies: 'Nessun film corrisponde a «{q}».',
    noSeries: 'Nessuna serie corrisponde a «{q}».',
    everywhere: 'Cerca «{q}» ovunque',
  },
};
