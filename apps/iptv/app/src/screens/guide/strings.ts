// UI strings of the Guide screen (DESIGN §5.17). `{n}` is a duration ("16 min", "1 h 17 min").
export const strings = {
  en: {
    noInfo: 'No guide for this channel',
    earlier: 'Earlier',
    loadEarlier: 'OK: load earlier programmes',
    now: 'Now',
    today: 'Today',
    tomorrow: 'Tomorrow',
    yesterday: 'Yesterday',
    group: 'Group',
    groups: 'Groups',
    startsIn: 'starts in {n}',
    left: '{n} left',
    ended: 'ended',
    hintWatch: 'Watch the channel',
    hintTime: 'Change the time',
    hintEarlier: 'Load earlier programmes',
    before: '30 minutes earlier',
    after: '30 minutes later',
    noChannels: 'No channels in this group',
    loading: 'Loading…',
  },
  it: {
    noInfo: 'Nessuna guida per questo canale',
    earlier: 'Prima',
    loadEarlier: 'OK: carica i programmi precedenti',
    now: 'Adesso',
    today: 'Oggi',
    tomorrow: 'Domani',
    yesterday: 'Ieri',
    group: 'Gruppo',
    groups: 'Gruppi',
    startsIn: 'inizia tra {n}',
    left: 'mancano {n}',
    ended: 'terminato',
    hintWatch: 'Guarda il canale',
    hintTime: 'Cambia orario',
    hintEarlier: 'Carica i programmi precedenti',
    before: '30 minuti prima',
    after: '30 minuti dopo',
    noChannels: 'Nessun canale in questo gruppo',
    loading: 'Caricamento…',
  },
} as const;

export type GuideStrings = { readonly [K in keyof typeof strings.en]: string };
export const guideStrings = (locale: 'it' | 'en'): GuideStrings => strings[locale] ?? strings.en;

/** "inizia tra 16 min", "mancano 1 h 17 min" or "terminato". */
export function timing(t: GuideStrings, start: number, stop: number, nowSec: number): string {
  if (stop <= nowSec) return t.ended;
  const min = Math.ceil(((start > nowSec ? start : stop) - nowSec) / 60);
  const h = Math.floor(min / 60);
  const n = h ? `${h} h${min % 60 ? ` ${min % 60} min` : ''}` : `${min} min`;
  return (start > nowSec ? t.startsIn : t.left).replace('{n}', n);
}

/** "Oggi", "Domani", "Ieri", or undefined for any other day. */
export function nearDay(t: GuideStrings, sec: number, nowSec: number): string | undefined {
  // Noon of each local day: a clock change does not move it to another day.
  const noon = (x: number): number => new Date(x * 1000).setHours(12, 0, 0, 0);
  const d = Math.round((noon(sec) - noon(nowSec)) / 86_400_000);
  return d === 0 ? t.today : d === 1 ? t.tomorrow : d === -1 ? t.yesterday : undefined;
}
