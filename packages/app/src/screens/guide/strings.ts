import type { Dict } from '../../i18n';

export interface GuideStrings {
  title: string;
  now: string;
  earlier: string;
  later: string;
  today: string;
  tomorrow: string;
  yesterday: string;
  group: string;
  groups: string;
  noGuide: string;
  noChannels: string;
  emptyTitle: string;
  emptyBody: string;
  addSource: string;
  loading: string;
  future: string;
  noCatchup: string;
  onNow: string;
  catchup: string;
  minLeft: string;
}

export const strings: Dict<GuideStrings> = {
  en: {
    title: 'Guide',
    now: 'Now',
    earlier: 'Earlier',
    later: 'Later',
    today: 'Today',
    tomorrow: 'Tomorrow',
    yesterday: 'Yesterday',
    group: 'Group',
    groups: 'Groups',
    noGuide: 'No guide for this channel',
    noChannels: 'No channels here.',
    emptyTitle: 'No guide yet',
    emptyBody: 'Add a source with live channels to see what is on.',
    addSource: 'Add a source',
    loading: 'Loading channels',
    future: 'This programme has not started yet.',
    noCatchup: 'This channel does not keep this programme. Pick one that is on now.',
    onNow: 'On now',
    catchup: 'Catch-up',
    minLeft: '{n} min left',
  },
  it: {
    title: 'Guida',
    now: 'Adesso',
    earlier: 'Prima',
    later: 'Dopo',
    today: 'Oggi',
    tomorrow: 'Domani',
    yesterday: 'Ieri',
    group: 'Gruppo',
    groups: 'Gruppi',
    noGuide: 'Nessuna guida per questo canale',
    noChannels: 'Nessun canale qui.',
    emptyTitle: 'Ancora nessuna guida',
    emptyBody: 'Aggiungi una fonte con canali in diretta per vedere cosa danno.',
    addSource: 'Aggiungi una fonte',
    loading: 'Caricamento dei canali',
    future: 'Questo programma non è ancora iniziato.',
    noCatchup: 'Questo canale non conserva questo programma. Scegline uno in onda adesso.',
    onNow: 'In onda',
    catchup: 'Rivedi',
    minLeft: 'Mancano {n} min',
  },
};
