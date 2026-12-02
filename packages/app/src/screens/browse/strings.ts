import type { Dict } from '../../i18n';

export const strings: Dict<{
  empty: string;
  failed: string;
  lists: string;
  searchMovies: string;
  searchSeries: string;
  noMovies: string;
  noSeries: string;
  everywhere: string;
  closeSearch: string;
}> = {
  en: {
    empty: 'This list is empty. Choose another one.',
    failed: 'This list did not load. Check the connection, then choose it again.',
    lists: 'Lists and genres',
    searchMovies: 'Search movies',
    searchSeries: 'Search series',
    noMovies: 'No movies match “{q}”.',
    noSeries: 'No series match “{q}”.',
    everywhere: 'Search “{q}” everywhere',
    closeSearch: 'Close search',
  },
  it: {
    empty: 'Questo elenco è vuoto. Scegline un altro.',
    failed: 'Questo elenco non si è caricato. Controlla la connessione, poi sceglilo di nuovo.',
    lists: 'Elenchi e generi',
    searchMovies: 'Cerca film',
    searchSeries: 'Cerca serie',
    noMovies: 'Nessun film corrisponde a «{q}».',
    noSeries: 'Nessuna serie corrisponde a «{q}».',
    everywhere: 'Cerca «{q}» ovunque',
    closeSearch: 'Chiudi la ricerca',
  },
};
