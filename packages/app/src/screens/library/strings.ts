import type { Dict } from '../../i18n';

/** `titles` and `lists` take {n}; `count` forms are plural. */
export const strings: Dict<{
  title: string;
  continueWatching: string;
  emptyCont: string;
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
    watchlist: 'Watchlist',
    favourites: 'Favourites',
    lists: 'My lists',
    titles: { one: '{n} title', other: '{n} titles' },
    listCount: { one: '{n} list', other: '{n} lists' },
    newList: 'New list',
    emptyWatch: 'Your Watchlist is empty',
    emptyWatchBody: 'Use the bookmark on a title’s page.',
    find: 'Find something',
    emptyFav: 'No favourites yet',
    emptyFavBody: 'Use Add to list on a title’s page, or hold its card.',
    noLists: 'No lists yet',
    listEmpty: 'This list is empty',
    listEmptyBody: 'Use Add to list on a title’s page, or hold its card.',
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
    watchlist: 'Da guardare',
    favourites: 'Preferiti',
    lists: 'Le mie liste',
    titles: { one: '{n} titolo', other: '{n} titoli' },
    listCount: { one: '{n} lista', other: '{n} liste' },
    newList: 'Nuova lista',
    emptyWatch: 'La lista Da guardare è vuota',
    emptyWatchBody: 'Usa il segnalibro nella pagina di un titolo.',
    find: 'Trova qualcosa',
    emptyFav: 'Ancora nessun preferito',
    emptyFavBody: 'Usa Aggiungi a una lista nella pagina di un titolo, o tieni premuta la sua card.',
    noLists: 'Ancora nessuna lista',
    listEmpty: 'Questa lista è vuota',
    listEmptyBody: 'Usa Aggiungi a una lista nella pagina di un titolo, o tieni premuta la sua card.',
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
