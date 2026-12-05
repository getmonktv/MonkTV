import type { Dict } from '../../i18n';

export interface TvStrings {
  title: string;
  now: string;
  noGuide: string;
  noChannels: string;
  noGuideAny: string;
  openSources: string;
  goTo: string;
  liveBug: string;
  archive: string;
  /** Phones: the group page's switch between the channel list and the guide. */
  showGuide: string;
  showList: string;
  categories: string;
  back: string;
  menu: {
    restart: string;
    next: string;
    favAdd: string;
    favRemove: string;
    hideGroup: string;
    lock: string;
    unlock: string;
    top: string;
    up: string;
    down: string;
  };
  /** A locked category: what the profile's PIN is asked for, and the dialog when the profile has none. */
  lock: {
    open: string;
    lock: string;
    unlock: string;
    noPinTitle: string;
    noPin: string;
    setPin: string;
    cancel: string;
  };
  /** The one-time hint for the held channel or group, by touch and by remote. */
  holdHint: string;
  holdHintTv: string;
}

export const strings: Dict<TvStrings> = {
  en: {
    title: 'TV',
    now: 'Now',
    noGuide: 'No guide for this channel',
    noChannels: 'No channels here.',
    noGuideAny: 'Your sources have no guide.',
    openSources: 'Open sources',
    goTo: 'Go to…',
    liveBug: 'LIVE',
    archive: 'ARCHIVE',
    showGuide: 'Channel guide',
    showList: 'All channels',
    categories: 'Categories',
    back: 'Back',
    menu: {
      restart: 'Watch from the start',
      next: 'Next show',
      favAdd: 'Add to favourites',
      favRemove: 'Remove from favourites',
      hideGroup: 'Hide category',
      lock: 'Lock with PIN',
      unlock: 'Unlock',
      top: 'Move to the top',
      up: 'Move up',
      down: 'Move down',
    },
    lock: {
      open: 'Enter the PIN to open this category',
      lock: 'Enter the PIN to lock this category',
      unlock: 'Enter the PIN to unlock this category',
      noPinTitle: 'Profile PIN needed',
      noPin: 'Set a PIN for this profile to lock categories.',
      setPin: 'Set a PIN',
      cancel: 'Cancel',
    },
    holdHint: 'Hold a channel to add it to your favourites, or a category to hide, lock or move it',
    holdHintTv: 'Hold OK on a channel to add it to your favourites, or on a category to hide, lock or move it',
  },
  it: {
    title: 'TV',
    now: 'Adesso',
    noGuide: 'Nessuna guida per questo canale',
    noChannels: 'Nessun canale qui.',
    noGuideAny: 'Le tue fonti non hanno una guida.',
    openSources: 'Apri le fonti',
    goTo: 'Vai a…',
    liveBug: 'LIVE',
    archive: 'ARCHIVIO',
    showGuide: 'Guida canali',
    showList: 'Tutti i canali',
    categories: 'Categorie',
    back: 'Indietro',
    menu: {
      restart: 'Guarda dall’inizio',
      next: 'Prossimo programma',
      favAdd: 'Aggiungi ai preferiti',
      favRemove: 'Rimuovi dai preferiti',
      hideGroup: 'Nascondi categoria',
      lock: 'Blocca con PIN',
      unlock: 'Sblocca',
      top: 'Sposta in cima',
      up: 'Sposta su',
      down: 'Sposta giù',
    },
    lock: {
      open: 'Inserisci il PIN per aprire questa categoria',
      lock: 'Inserisci il PIN per bloccare questa categoria',
      unlock: 'Inserisci il PIN per sbloccare questa categoria',
      noPinTitle: 'Serve il PIN del profilo',
      noPin: 'Imposta un PIN per questo profilo per bloccare le categorie.',
      setPin: 'Imposta un PIN',
      cancel: 'Annulla',
    },
    holdHint:
      'Tieni premuto un canale per aggiungerlo ai preferiti, o una categoria per nasconderla, bloccarla o spostarla',
    holdHintTv:
      'Tieni premuto OK su un canale per aggiungerlo ai preferiti, o su una categoria per nasconderla, bloccarla o spostarla',
  },
};
