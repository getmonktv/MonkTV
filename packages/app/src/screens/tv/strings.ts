import type { Dict } from '../../i18n';

export interface TvStrings {
  title: string;
  /** The one source has no guide (or none has), or its guide did not load; the button to its guide link. */
  noGuide: string;
  noGuideFailed: string;
  guideAdd: string;
  guideWhy: string;
  openSources: string;
  goTo: string;
  /** Phones: the group page's switch between the channel list and the guide. */
  showGuide: string;
  showList: string;
  menu: {
    restart: string;
    hideGroup: string;
    lock: string;
    unlock: string;
    top: string;
    up: string;
    down: string;
  };
  /** A locked category: the profile's PIN asked for, and the dialog when the profile has none. */
  lock: {
    enter: string;
    noPinTitle: string;
    setPin: string;
  };
  /** The one-time hint for the held channel or group, by touch and by remote. */
  holdHint: string;
  holdHintTv: string;
}

export const strings: Dict<TvStrings> = {
  en: {
    title: 'TV',
    noGuide: 'No guide',
    noGuideFailed: 'Guide not loaded',
    guideAdd: 'Add guide',
    guideWhy: 'Details',
    openSources: 'Sources',
    goTo: 'Go to…',
    showGuide: 'Guide',
    showList: 'List',
    menu: {
      restart: 'Start over',
      hideGroup: 'Hide category',
      lock: 'Lock with PIN',
      unlock: 'Unlock',
      top: 'Move to the top',
      up: 'Move up',
      down: 'Move down',
    },
    lock: {
      enter: 'Enter the PIN',
      noPinTitle: 'PIN needed',
      setPin: 'Set PIN',
    },
    holdHint: 'Hold for more options',
    holdHintTv: 'Hold OK for more options',
  },
  it: {
    title: 'TV',
    noGuide: 'Nessuna guida',
    noGuideFailed: 'Guida non caricata',
    guideAdd: 'Aggiungi guida',
    guideWhy: 'Dettagli',
    openSources: 'Fonti',
    goTo: 'Vai a…',
    showGuide: 'Guida',
    showList: 'Elenco',
    menu: {
      restart: 'Dall’inizio',
      hideGroup: 'Nascondi categoria',
      lock: 'Blocca con PIN',
      unlock: 'Sblocca',
      top: 'Sposta in cima',
      up: 'Sposta su',
      down: 'Sposta giù',
    },
    lock: {
      enter: 'Inserisci il PIN',
      noPinTitle: 'Serve un PIN',
      setPin: 'Imposta PIN',
    },
    holdHint: 'Tieni premuto per altre opzioni',
    holdHintTv: 'Tieni premuto OK per altre opzioni',
  },
};
