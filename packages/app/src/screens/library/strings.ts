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
  newList: string;
  emptyWatch: string;
  emptyWatchBody: string;
  find: string;
  emptyFav: string;
  emptyFavBody: string;
  noLists: string;
  listEmpty: string;
  type: string;
  sort: string;
  edit: string;
  all: string;
  movies: string;
  series: string;
  sorts: Record<'added' | 'title' | 'rating' | 'newest' | 'oldest', string>;
  noMatch: string;
  clear: string;
  downloads: string;
  noDownloads: string;
  noDownloadsBody: string;
  /** {used}, {free} */
  space: string;
  used: string;
  manage: string;
  removeWatched: string;
  removeAll: string;
  removeAsk: { one: string; other: string };
  /** {size} */
  removeFrees: string;
  remove: string;
}> = {
  en: {
    title: 'Library',
    continueWatching: 'Watching',
    emptyCont: 'Nothing to continue',
    watchlist: 'Watchlist',
    favourites: 'Favourites',
    lists: 'Lists',
    titles: { one: '{n} title', other: '{n} titles' },
    newList: 'New list',
    emptyWatch: 'No titles yet',
    emptyWatchBody: 'Use the bookmark on a title’s page.',
    find: 'Find something',
    emptyFav: 'No favourites yet',
    emptyFavBody: 'Use Lists on a title’s page.',
    noLists: 'No lists yet',
    listEmpty: 'No titles yet',
    type: 'Type',
    sort: 'Sort',
    edit: 'Edit list',
    all: 'All',
    movies: 'Movies',
    series: 'Series',
    sorts: {
      added: 'Recently added',
      title: 'Title A–Z',
      rating: 'Top rated',
      newest: 'Newest release',
      oldest: 'Oldest release',
    },
    noMatch: 'No titles',
    clear: 'Clear filters',
    downloads: 'Downloads',
    noDownloads: 'No downloads yet',
    noDownloadsBody: 'Use Download on a title’s page.',
    space: '{used} used · {free} free',
    used: '{used} used',
    manage: 'Manage',
    removeWatched: 'Delete watched',
    removeAll: 'Delete all',
    removeAsk: { one: 'Delete {n} download?', other: 'Delete {n} downloads?' },
    removeFrees: 'It frees {size}.',
    remove: 'Delete',
  },
  it: {
    title: 'Libreria',
    continueWatching: 'In corso',
    emptyCont: 'Niente da continuare',
    watchlist: 'Da guardare',
    favourites: 'Preferiti',
    lists: 'Liste',
    titles: { one: '{n} titolo', other: '{n} titoli' },
    newList: 'Nuova lista',
    emptyWatch: 'Ancora nessun titolo',
    emptyWatchBody: 'Usa il segnalibro nella pagina di un titolo.',
    find: 'Trova qualcosa',
    emptyFav: 'Ancora nessun preferito',
    emptyFavBody: 'Usa «Liste» nella pagina di un titolo.',
    noLists: 'Ancora nessuna lista',
    listEmpty: 'Ancora nessun titolo',
    type: 'Tipo',
    sort: 'Ordina',
    edit: 'Modifica lista',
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
    noMatch: 'Nessun titolo',
    clear: 'Azzera filtri',
    downloads: 'Scaricati',
    noDownloads: 'Ancora nessun download',
    noDownloadsBody: 'Usa «Scarica» nella pagina di un titolo.',
    space: '{used} usati · {free} liberi',
    used: '{used} usati',
    manage: 'Gestisci',
    removeWatched: 'Elimina i visti',
    removeAll: 'Elimina tutto',
    removeAsk: { one: 'Eliminare {n} download?', other: 'Eliminare {n} download?' },
    removeFrees: 'Libera {size}.',
    remove: 'Elimina',
  },
};
