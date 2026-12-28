import { dict } from '../../i18n/dict';

export const strings = dict<{
  title: string;
  watchlist: string;
  favourites: string;
  newList: string;
  empty: string;
  emptyBody: string;
  find: string;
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
  watchlist: 'Watchlist',
  favourites: 'Favourites',
  newList: 'New list',
  empty: 'No titles yet',
  emptyBody: 'Use Save on a title’s page.',
  find: 'Find something',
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
  space: '{used} used · {free} free',
  used: '{used} used',
  manage: 'Manage',
  removeWatched: 'Delete watched',
  removeAll: 'Delete all',
  removeAsk: { one: 'Delete {n} download?', other: 'Delete {n} downloads?' },
  removeFrees: 'It frees {size}.',
  remove: 'Delete',
});
