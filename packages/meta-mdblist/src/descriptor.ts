// @monktv/meta-mdblist/descriptor: the registry entry. Pure and tiny: the client loads only through `load()`.
import type { ContentLists, ListSourceEntry } from '@monktv/meta-core';

export const MDBLIST_LISTS: ContentLists = {
  movie: ['trending', 'imdb', 'digital', 'watched', 'upcoming'], series: ['trending', 'anime', 'imdb', 'kdrama'],
};

export const mdblistEntry: ListSourceEntry = {
  id: 'mdblist',
  label: 'MDBList',
  lists: MDBLIST_LISTS,
  load: () => import('./index').then((m) => m.createMdblist()),
};
