import type { Dict } from '../../i18n';

/** `titles` and `lists` take {n}; `count` forms are plural. */
export const strings: Dict<{
  title: string;
  watchlist: string;
  lists: string;
  titles: { one: string; other: string };
  listCount: { one: string; other: string };
  newList: string;
  emptyWatch: string;
  emptyWatchBody: string;
  find: string;
  noLists: string;
  noListsBody: string;
  listEmpty: string;
  listFailed: string;
  retry: string;
  search: string;
  closeSearch: string;
  filters: string;
  all: string;
  movies: string;
  series: string;
  sorts: Record<'added' | 'title' | 'rating' | 'newest' | 'oldest', string>;
  reset: string;
  noMatch: string;
  noMatchBody: string;
  clear: string;
}> = {
  en: {
    title: 'Library',
    watchlist: 'Watchlist',
    lists: 'My lists',
    titles: { one: '{n} title', other: '{n} titles' },
    listCount: { one: '{n} list', other: '{n} lists' },
    newList: 'New list',
    emptyWatch: 'Your Watchlist is empty',
    emptyWatchBody: 'Save a title with the bookmark on its page and it shows here.',
    find: 'Find something',
    noLists: 'No lists yet',
    noListsBody: 'Make a list from TMDB or MDBList: it shows here and on Home.',
    listEmpty: 'This list is empty.',
    listFailed: 'This list did not load. Check the connection.',
    retry: 'Try again',
    search: 'Search the library',
    closeSearch: 'Close the search',
    filters: 'Filters',
    all: 'All',
    movies: 'Movies',
    series: 'Series',
    sorts: {
      added: 'Recently added',
      title: 'Title A–Z',
      rating: 'Highest rated',
      newest: 'Newest release',
      oldest: 'Oldest release',
    },
    reset: 'Reset',
    noMatch: 'Nothing matches',
    noMatchBody: 'Try other words or other filters.',
    clear: 'Clear search and filters',
  },
  it: {
    title: 'Libreria',
    watchlist: 'Da vedere',
    lists: 'Le mie liste',
    titles: { one: '{n} titolo', other: '{n} titoli' },
    listCount: { one: '{n} lista', other: '{n} liste' },
    newList: 'Nuova lista',
    emptyWatch: 'La lista Da vedere è vuota',
    emptyWatchBody: 'Salva un titolo con il segnalibro nella sua pagina e lo trovi qui.',
    find: 'Trova qualcosa',
    noLists: 'Ancora nessuna lista',
    noListsBody: 'Crea una lista da TMDB o MDBList: la trovi qui e nella Home.',
    listEmpty: 'Questa lista è vuota.',
    listFailed: 'Questa lista non si è caricata. Controlla la connessione.',
    retry: 'Riprova',
    search: 'Cerca nella libreria',
    closeSearch: 'Chiudi la ricerca',
    filters: 'Filtri',
    all: 'Tutti',
    movies: 'Film',
    series: 'Serie',
    sorts: {
      added: 'Aggiunti di recente',
      title: 'Titolo A–Z',
      rating: 'Voto più alto',
      newest: 'Uscita più recente',
      oldest: 'Uscita meno recente',
    },
    reset: 'Ripristina',
    noMatch: 'Nessun risultato',
    noMatchBody: 'Prova altre parole o altri filtri.',
    clear: 'Azzera ricerca e filtri',
  },
};
