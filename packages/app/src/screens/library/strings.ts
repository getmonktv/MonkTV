import { dict } from '../../i18n/dict';

/** `titles` and `lists` take {n}; `count` forms are plural. */
export const strings = dict<{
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
}>('library', {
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
});
