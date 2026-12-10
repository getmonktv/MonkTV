import type { Dict } from '../../i18n';

export interface TvStrings {
  title: string;
  noGuideAny: string;
  /** The one source has no guide, or its guide did not load; the button to its guide link. */
  noGuideOne: string;
  noGuideFailed: string;
  guideAdd: string;
  guideWhy: string;
  openSources: string;
  goTo: string;
  liveBug: string;
  archive: string;
  /** Phones: the group page's switch between the channel list and the guide. */
  showGuide: string;
  showList: string;
  menu: {
    restart: string;
    next: string;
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
  };
  /** The one-time hint for the held channel or group, by touch and by remote. */
  holdHint: string;
  holdHintTv: string;
}

export const strings: Dict<TvStrings> = {
  en: {
    title: 'TV',
    noGuideAny: 'Your sources have no guide.',
    noGuideOne: '{name} has no programme guide.',
    noGuideFailed: 'The programme guide of {name} did not load.',
    guideAdd: 'Add a guide link',
    guideWhy: 'See why',
    openSources: 'Open sources',
    goTo: 'Go to…',
    liveBug: 'LIVE',
    archive: 'ARCHIVE',
    showGuide: 'Channel guide',
    showList: 'All channels',
    menu: {
      restart: 'Watch from the start',
      next: 'Next show',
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
    },
    holdHint: 'Hold a channel to add it to your favourites, or a category to hide, lock or move it',
    holdHintTv: 'Hold OK on a channel to add it to your favourites, or on a category to hide, lock or move it',
  },
  it: {
    title: 'TV',
    noGuideAny: 'Le tue fonti non hanno una guida.',
    noGuideOne: '{name} non ha una guida dei programmi.',
    noGuideFailed: 'La guida dei programmi di {name} non è arrivata.',
    guideAdd: 'Aggiungi un link della guida',
    guideWhy: 'Vedi perché',
    openSources: 'Apri le fonti',
    goTo: 'Vai a…',
    liveBug: 'LIVE',
    archive: 'ARCHIVIO',
    showGuide: 'Guida canali',
    showList: 'Tutti i canali',
    menu: {
      restart: 'Guarda dall’inizio',
      next: 'Prossimo programma',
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
    },
    holdHint:
      'Tieni premuto un canale per aggiungerlo ai preferiti, o una categoria per nasconderla, bloccarla o spostarla',
    holdHintTv:
      'Tieni premuto OK su un canale per aggiungerlo ai preferiti, o su una categoria per nasconderla, bloccarla o spostarla',
  },
};
