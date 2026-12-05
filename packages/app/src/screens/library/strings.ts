import type { Dict } from '../../i18n';

/** `titles` and `lists` take {n}; `count` forms are plural. */
export const strings: Dict<{
  title: string;
  watchlist: string;
  favourites: string;
  lists: string;
  titles: { one: string; other: string };
  listCount: { one: string; other: string };
  newList: string;
  emptyWatch: string;
  emptyWatchBody: string;
  find: string;
  emptyFav: string;
  emptyFavBody: string;
  noLists: string;
  noListsBody: string;
  listEmpty: string;
  listEmptyBody: string;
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
    favourites: 'Favourites',
    lists: 'My lists',
    titles: { one: '{n} title', other: '{n} titles' },
    listCount: { one: '{n} list', other: '{n} lists' },
    newList: 'New list',
    emptyWatch: 'Your Watchlist is empty',
    emptyWatchBody: 'Save a title with the bookmark on its page and it shows here.',
    find: 'Find something',
    emptyFav: 'No favourites yet',
    emptyFavBody: 'Add a title with Add to list on its page, or hold its card.',
    noLists: 'No lists yet',
    noListsBody: 'Make your own lists to keep titles in order. Only you see them, here.',
    listEmpty: 'This list is empty',
    listEmptyBody: 'Add a title with Add to list on its page, or hold its card.',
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
    watchlist: 'Da guardare',
    favourites: 'Preferiti',
    lists: 'Le mie liste',
    titles: { one: '{n} titolo', other: '{n} titoli' },
    listCount: { one: '{n} lista', other: '{n} liste' },
    newList: 'Nuova lista',
    emptyWatch: 'La lista Da guardare è vuota',
    emptyWatchBody: 'Salva un titolo con il segnalibro nella sua pagina e lo trovi qui.',
    find: 'Trova qualcosa',
    emptyFav: 'Ancora nessun preferito',
    emptyFavBody: 'Aggiungi un titolo con Aggiungi a una lista nella sua pagina, o tenendo premuta la sua card.',
    noLists: 'Ancora nessuna lista',
    noListsBody: 'Crea le tue liste per tenere in ordine i titoli. Le vedi solo tu, qui.',
    listEmpty: 'Questa lista è vuota',
    listEmptyBody: 'Aggiungi un titolo con Aggiungi a una lista nella sua pagina, o tenendo premuta la sua card.',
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
