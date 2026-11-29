// UI strings of the Live screen (DESIGN §5.17). Both locales carry the same keys; the screen picks by services.locale.
import { accessStrings } from '../access/strings';

export const strings = {
  en: {
    ...accessStrings.en,
    favorites: 'Favorites',
    history: 'History',
    catchup: 'Catch-up',
    all: 'All channels',
    expand: 'Show',
    collapse: 'Hide',
    noChannels: 'No channels in this group',
    noInfo: 'No information',
    loading: 'Loading…',
    numberNotFound: 'No channel with this number',
    chooseFeed: 'Choose feed',
    feeds: 'Feeds',
    preview: 'Preview',
    previewHint: 'OK again for full screen',
    pressOk: 'OK to play',
    archive: 'Catch-up',
    lastChannel: 'Last channel',
    channelsLabel: 'Channels',
    categoriesLabel: 'Categories',
  },
  it: {
    ...accessStrings.it,
    favorites: 'Preferiti',
    history: 'Cronologia',
    catchup: 'Catch-up',
    all: 'Tutti i canali',
    expand: 'Mostra',
    collapse: 'Nascondi',
    noChannels: 'Nessun canale in questo gruppo',
    noInfo: 'Nessuna informazione',
    loading: 'Caricamento…',
    numberNotFound: 'Nessun canale con questo numero',
    chooseFeed: 'Scegli feed',
    feeds: 'Feed',
    preview: 'Anteprima',
    previewHint: 'OK di nuovo per lo schermo intero',
    pressOk: 'OK per guardare',
    archive: 'Catch-up',
    lastChannel: 'Ultimo canale',
    channelsLabel: 'Canali',
    categoriesLabel: 'Categorie',
  },
} as const;

export type LiveStrings = { readonly [K in keyof typeof strings.en]: string };
export const liveStrings = (locale: 'it' | 'en'): LiveStrings => strings[locale] ?? strings.en;
