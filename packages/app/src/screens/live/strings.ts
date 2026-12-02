import type { Dict } from '../../i18n';

export interface LiveStrings {
  /** The search field's placeholder and label: channels and the guide. */
  searchLive: string;
  /** The rail's search entry (TV). */
  railSearch: string;
  onNowBadge: string;
  tomorrowAt: string;
  noLiveMatch: string;
  categoryA11y: string;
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
  syncFailedEmpty: string;
  allHidden: string;
  noGuide: string;
  noGuideShort: string;
  guideLoading: string;
  upNext: string;
  minLeft: string;
  watch: string;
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
  viewGuide: string;
  search: string;
  closeSearch: string;
  searchIn: string;
  everywhere: string;
  noChannelMatch: string;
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
    dayEmpty: string;
    now: string;
    nowAt: string;
  };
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
    syncFailedEmpty: 'No channels: the last update of {source} failed.',
    allHidden: 'Every group of {source} is hidden.',
    noGuide: 'No guide for this channel',
    noGuideShort: 'No guide',
    guideLoading: 'Loading the guide',
    upNext: 'Up next at {time}',
    minLeft: '{n} min left',
    watch: 'Watch',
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
    viewGuide: 'Guide',
    search: 'Find a channel',
    closeSearch: 'Close the search',
    searchIn: 'Search in {category}',
    everywhere: 'Search everywhere for “{q}”',
    noChannelMatch: 'No channel in {category} matches “{q}”.',
    lastChannel: 'Last channel',
    categories: 'Categories',
    filterCategories: 'Filter categories',
    noCategoryMatch: 'No category matches “{q}”.',
    manageGroups: 'Hide or reorder groups',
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
      dayEmpty: 'Nothing listed for this day.',
      now: 'Now',
      nowAt: 'now {time}',
    },
    searchLive: 'Channels and programmes',
    railSearch: 'Search',
    onNowBadge: 'On now',
    tomorrowAt: 'Tomorrow {time}',
    noLiveMatch: 'No channel or programme matches “{q}”.',
    categoryA11y: '{category}, {count}',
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
    syncFailedEmpty: 'Nessun canale: l’ultimo aggiornamento di {source} non è riuscito.',
    allHidden: 'Tutti i gruppi di {source} sono nascosti.',
    noGuide: 'Nessuna guida per questo canale',
    noGuideShort: 'Nessuna guida',
    guideLoading: 'Guida in caricamento',
    upNext: 'Dopo, alle {time}',
    minLeft: 'Mancano {n} min',
    watch: 'Guarda',
    full: 'Schermo intero',
    stop: 'Interrompi',
    resume: 'Riprendi',
    tryAgain: 'Riprova',
    waiting: 'In attesa dello stream…',
    addFavourite: 'Aggiungi ai preferiti',
    removeFavourite: 'Togli dai preferiti',
    opening: 'Avvio di {name}',
    noNumber: 'Nessun canale {n}',
    live: 'Diretta',
    viewChannels: 'Canali',
    viewGuide: 'Guida',
    search: 'Cerca un canale',
    closeSearch: 'Chiudi la ricerca',
    searchIn: 'Cerca in {category}',
    everywhere: 'Cerca «{q}» ovunque',
    noChannelMatch: 'Nessun canale in {category} corrisponde a «{q}».',
    lastChannel: 'Ultimo canale',
    categories: 'Categorie',
    filterCategories: 'Filtra le categorie',
    noCategoryMatch: 'Nessuna categoria corrisponde a «{q}».',
    manageGroups: 'Nascondi o riordina i gruppi',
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
      dayEmpty: 'Nessun programma in guida per questo giorno.',
      now: 'Adesso',
      nowAt: 'ora {time}',
    },
    searchLive: 'Canali e programmi',
    railSearch: 'Cerca',
    onNowBadge: 'In onda',
    tomorrowAt: 'Domani {time}',
    noLiveMatch: 'Nessun canale o programma corrisponde a «{q}».',
    categoryA11y: '{category}, {count}',
  },
};
