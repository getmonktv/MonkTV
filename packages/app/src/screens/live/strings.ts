import type { Dict } from '../../i18n';

export interface LiveStrings {
  title: string;
  favourites: string;
  recent: string;
  allChannels: string;
  channels: { one: string; other: string };
  emptyTitle: string;
  emptyBody: string;
  addSource: string;
  loading: string;
  emptyGroup: string;
  noGuide: string;
  upNext: string;
  minLeft: string;
  watch: string;
  fullScreen: string;
  addFavourite: string;
  removeFavourite: string;
  opening: string;
  noNumber: string;
  group: string;
  groups: string;
  live: string;
  guide: string;
}

export const strings: Dict<LiveStrings> = {
  en: {
    title: 'Live TV',
    favourites: 'Favourites',
    recent: 'Recent',
    allChannels: 'All channels',
    channels: { one: '{n} channel', other: '{n} channels' },
    emptyTitle: 'No live channels yet',
    emptyBody: 'Add a source with live channels to watch TV here.',
    addSource: 'Add a source',
    loading: 'Loading channels',
    emptyGroup: 'No channels here.',
    noGuide: 'No guide for this channel',
    upNext: 'Up next at {time}',
    minLeft: '{n} min left',
    watch: 'Watch',
    fullScreen: 'Full screen',
    addFavourite: 'Add to favourites',
    removeFavourite: 'Remove from favourites',
    opening: 'Starting {name}',
    noNumber: 'No channel {n}',
    group: 'Group',
    groups: 'Groups',
    live: 'Live',
    guide: 'Guide',
  },
  it: {
    title: 'TV in diretta',
    favourites: 'Preferiti',
    recent: 'Recenti',
    allChannels: 'Tutti i canali',
    channels: { one: '{n} canale', other: '{n} canali' },
    emptyTitle: 'Ancora nessun canale',
    emptyBody: 'Aggiungi una fonte con canali in diretta per guardare la TV qui.',
    addSource: 'Aggiungi una fonte',
    loading: 'Caricamento dei canali',
    emptyGroup: 'Nessun canale qui.',
    noGuide: 'Nessuna guida per questo canale',
    upNext: 'Dopo, alle {time}',
    minLeft: 'Mancano {n} min',
    watch: 'Guarda',
    fullScreen: 'Schermo intero',
    addFavourite: 'Aggiungi ai preferiti',
    removeFavourite: 'Togli dai preferiti',
    opening: 'Avvio di {name}',
    noNumber: 'Nessun canale {n}',
    group: 'Gruppo',
    groups: 'Gruppi',
    live: 'Diretta',
    guide: 'Guida',
  },
};
