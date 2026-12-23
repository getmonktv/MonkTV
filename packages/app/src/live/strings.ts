import type { Dict } from '../i18n';

export interface LiveStrings {
  categoryA11y: string;
  favourites: string;
  recent: string;
  allChannels: string;
  channels: { one: string; other: string };
  emptyTitle: string;
  addSource: string;
  loading: string;
  emptyGroup: string;
  allHidden: string;
  noGuide: string;
  noGuideShort: string;
  guideLoading: string;
  left: string;
  full: string;
  stop: string;
  resume: string;
  tryAgain: string;
  waiting: string;
  addFavourite: string;
  removeFavourite: string;
  opening: string;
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
    startsAt: string;
    left: string;
    watch: string;
    watchLive: string;
    catchup: string;
    noCatchup: string;
    gone: string;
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
    addSource: 'Add a source',
    loading: 'Loading channels',
    emptyGroup: 'No channels here.',
    allHidden: 'Every category of {source} is hidden.',
    noGuide: 'No guide for this channel',
    noGuideShort: 'No guide',
    guideLoading: 'Loading the guide',
    left: '{t} left',
    full: 'Full screen',
    stop: 'Stop',
    resume: 'Play again',
    tryAgain: 'Try again',
    waiting: 'Waiting for the stream…',
    addFavourite: 'Add to favourites',
    removeFavourite: 'Remove from favourites',
    opening: 'Starting {name}',
    noNumber: 'No channel {n}',
    live: 'Live',
    viewChannels: 'Channels',
    everywhere: 'Search everywhere for “{q}”',
    lastChannel: 'Last channel',
    categories: 'Categories',
    filterCategories: 'Filter categories',
    noCategoryMatch: 'No category matches “{q}”.',
    manageGroups: 'Hide or reorder categories',
    programmes: 'Schedule',
    today: 'Today',
    tomorrow: 'Tomorrow',
    yesterday: 'Yesterday',
    schedule: {
      onNow: 'On now',
      ended: 'Ended',
      startsAt: 'Starts at {time}',
      left: '{n} min left',
      watch: 'Watch',
      watchLive: 'Watch live',
      catchup: 'Watch again',
      noCatchup: 'This channel does not keep past programmes.',
      gone: 'No longer available.',
      dayEmpty: 'Nothing listed for this day.',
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
    addSource: 'Aggiungi una fonte',
    loading: 'Caricamento dei canali',
    emptyGroup: 'Nessun canale qui.',
    allHidden: 'Tutte le categorie di {source} sono nascoste.',
    noGuide: 'Nessuna guida per questo canale',
    noGuideShort: 'Nessuna guida',
    guideLoading: 'Guida in caricamento',
    left: 'Mancano {t}',
    full: 'Schermo intero',
    stop: 'Interrompi',
    resume: 'Riprendi',
    tryAgain: 'Riprova',
    waiting: 'In attesa dello stream…',
    addFavourite: 'Aggiungi ai preferiti',
    removeFavourite: 'Rimuovi dai preferiti',
    opening: 'Avvio di {name}',
    noNumber: 'Nessun canale {n}',
    live: 'Diretta',
    viewChannels: 'Canali',
    everywhere: 'Cerca «{q}» ovunque',
    lastChannel: 'Ultimo canale',
    categories: 'Categorie',
    filterCategories: 'Filtra le categorie',
    noCategoryMatch: 'Nessuna categoria corrisponde a «{q}».',
    manageGroups: 'Nascondi o riordina le categorie',
    programmes: 'Programmi',
    today: 'Oggi',
    tomorrow: 'Domani',
    yesterday: 'Ieri',
    schedule: {
      onNow: 'In onda',
      ended: 'Finito',
      startsAt: 'Inizia alle {time}',
      left: 'mancano {n} min',
      watch: 'Guarda',
      watchLive: 'Guarda in diretta',
      catchup: 'Rivedi',
      noCatchup: 'Questo canale non conserva i programmi passati.',
      gone: 'Non più disponibile.',
      dayEmpty: 'Nessun programma in guida per questo giorno.',
      now: 'Adesso',
    },
    categoryA11y: '{category}, {count}',
  },
};
