import type { Dict } from '../../i18n';

export interface GuideStrings {
  title: string;
  now: string;
  noGuide: string;
  noChannels: string;
  emptyTitle: string;
  emptyBody: string;
  addSource: string;
  loading: string;
  onNow: string;
  catchup: string;
  minLeft: string;
  goTo: string;
  hourEarlier: string;
  hourLater: string;
  range: string;
  nowPlaying: string;
  noGuideAny: string;
  openSources: string;
}

export const strings: Dict<GuideStrings> = {
  en: {
    title: 'Guide',
    now: 'Now',
    noGuide: 'No guide for this channel',
    noChannels: 'No channels here.',
    emptyTitle: 'No guide yet',
    emptyBody: 'Add a source with live channels to see what’s on.',
    addSource: 'Add a source',
    loading: 'Loading channels',
    onNow: 'On now',
    catchup: 'Catch-up',
    minLeft: '{n} min left',
    goTo: 'Go to…',
    hourEarlier: 'One hour earlier',
    hourLater: 'One hour later',
    range: '{day} · {from}–{to}',
    nowPlaying: 'Playing: {name}',
    noGuideAny: 'Your sources have no guide.',
    openSources: 'Open sources',
  },
  it: {
    title: 'Guida',
    now: 'Adesso',
    noGuide: 'Nessuna guida per questo canale',
    noChannels: 'Nessun canale qui.',
    emptyTitle: 'Ancora nessuna guida',
    emptyBody: 'Aggiungi una fonte con canali in diretta per vedere cosa c’è in onda.',
    addSource: 'Aggiungi una fonte',
    loading: 'Caricamento dei canali',
    onNow: 'In onda',
    catchup: 'Rivedi',
    minLeft: 'Mancano {n} min',
    goTo: 'Vai a…',
    hourEarlier: 'Un’ora prima',
    hourLater: 'Un’ora dopo',
    range: '{day} · {from}–{to}',
    nowPlaying: 'In riproduzione: {name}',
    noGuideAny: 'Le tue fonti non hanno una guida.',
    openSources: 'Apri le fonti',
  },
};
