// UI strings of the Guide screen (DESIGN §5.17).
export const strings = {
  en: {
    title: 'TV guide',
    noInfo: 'No information',
    earlier: 'Earlier',
    now: 'Now',
    noChannels: 'No channels in this group',
    loading: 'Loading…',
  },
  it: {
    title: 'Guida TV',
    noInfo: 'Nessuna informazione',
    earlier: 'Prima',
    now: 'Ora',
    noChannels: 'Nessun canale in questo gruppo',
    loading: 'Caricamento…',
  },
} as const;

export type GuideStrings = { readonly [K in keyof typeof strings.en]: string };
export const guideStrings = (locale: 'it' | 'en'): GuideStrings => strings[locale] ?? strings.en;
