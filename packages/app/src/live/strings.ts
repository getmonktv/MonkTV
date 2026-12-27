import type { Dict } from '../i18n';

export interface LiveStrings {
  categoryA11y: string;
  favourites: string;
  recent: string;
  allChannels: string;
  channels: { one: string; other: string };
  emptyTitle: string;
  allHidden: string;
  show: string;
  addSource: string;
  emptyGroup: string;
  noGuide: string;
  full: string;
  stop: string;
  resume: string;
  tryAgain: string;
  waiting: string;
  addFavourite: string;
  removeFavourite: string;
  noNumber: string;
  live: string;
  viewChannels: string;
  everywhere: string;
  lastChannel: string;
  categories: string;
  filterCategories: string;
  noCategoryMatch: string;
  manageGroups: string;
  programmes: string;
  today: string;
  tomorrow: string;
  yesterday: string;
  schedule: {
    onNow: string;
    ended: string;
    watch: string;
    watchLive: string;
    catchup: string;
    dayEmpty: string;
    now: string;
  };
}

export const strings: Dict<LiveStrings> = {
  en: {
    favourites: 'Favourites',
    recent: 'Recent',
    allChannels: 'All channels',
    channels: { one: '{n} channel', other: '{n} channels' },
    emptyTitle: 'No live channels yet',
    allHidden: 'All categories hidden',
    show: 'Show',
    addSource: 'Add source',
    emptyGroup: 'No channels',
    noGuide: 'No guide',
    full: 'Full screen',
    stop: 'Stop',
    resume: 'Play again',
    tryAgain: 'Try again',
    waiting: 'Waiting…',
    addFavourite: 'Add to favourites',
    removeFavourite: 'Remove from favourites',
    noNumber: 'No channel',
    live: 'Live',
    viewChannels: 'Channels',
    everywhere: 'Search everywhere for “{q}”',
    lastChannel: 'Last channel',
    categories: 'Categories',
    filterCategories: 'Filter categories',
    noCategoryMatch: 'No category',
    manageGroups: 'Edit categories',
    programmes: 'Schedule',
    today: 'Today',
    tomorrow: 'Tomorrow',
    yesterday: 'Yesterday',
    schedule: {
      onNow: 'On now',
      ended: 'Ended',
      watch: 'Watch',
      watchLive: 'Watch live',
      catchup: 'Watch again',
      dayEmpty: 'No programmes',
      now: 'Now',
    },
    categoryA11y: '{category}, {count}',
  },
  it: {
    favourites: 'Preferiti',
    recent: 'Recenti',
    allChannels: 'Tutti i canali',
    channels: { one: '{n} canale', other: '{n} canali' },
    emptyTitle: 'Ancora nessun canale',
    allHidden: 'Categorie tutte nascoste',
    show: 'Mostra',
    addSource: 'Aggiungi fonte',
    emptyGroup: 'Nessun canale',
    noGuide: 'Nessuna guida',
    full: 'Schermo intero',
    stop: 'Interrompi',
    resume: 'Riprendi',
    tryAgain: 'Riprova',
    waiting: 'In attesa…',
    addFavourite: 'Aggiungi ai preferiti',
    removeFavourite: 'Rimuovi dai preferiti',
    noNumber: 'Nessun canale',
    live: 'Diretta',
    viewChannels: 'Canali',
    everywhere: 'Cerca «{q}» ovunque',
    lastChannel: 'Ultimo canale',
    categories: 'Categorie',
    filterCategories: 'Filtra le categorie',
    noCategoryMatch: 'Nessuna categoria',
    manageGroups: 'Modifica categorie',
    programmes: 'Programmi',
    today: 'Oggi',
    tomorrow: 'Domani',
    yesterday: 'Ieri',
    schedule: {
      onNow: 'In onda',
      ended: 'Finito',
      watch: 'Guarda',
      watchLive: 'Guarda in diretta',
      catchup: 'Rivedi',
      dayEmpty: 'Nessun programma',
      now: 'Adesso',
    },
    categoryA11y: '{category}, {count}',
  },
};
