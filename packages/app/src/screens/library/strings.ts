import type { Dict } from '../../i18n';

/** `titles` and `lists` take {n}; `count` forms are plural. */
export const strings: Dict<{
  title: string;
  continueWatching: string;
  emptyCont: string;
  emptyContBody: string;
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
    continueWatching: 'Continue watching',
    emptyCont: 'Nothing to continue',
    emptyContBody: 'What you start watching shows here, from where you stopped.',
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
    noMatchBody: 'Try other filters.',
    clear: 'Clear the filters',
  },
  it: {
    title: 'Libreria',
    continueWatching: 'Continua a guardare',
    emptyCont: 'Niente da continuare',
    emptyContBody: 'Quello che inizi a guardare compare qui, dal punto in cui l’hai lasciato.',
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
    noMatchBody: 'Prova altri filtri.',
    clear: 'Azzera i filtri',
  },
};
