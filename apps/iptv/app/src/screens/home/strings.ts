// UI strings of the Home screen (DESIGN §5.17). Both locales carry the same keys.
export const strings = {
  it: {
    continueWatching: 'Continua a guardare',
    favorites: 'Canali preferiti',
    recentMovies: 'Film aggiunti di recente',
    recentSeries: 'Serie aggiornate di recente',
    episode: 'S{s} E{e}',
    now: 'Ora: {t}',
    next: 'Dopo: {t}',
    noInfo: 'Nessuna informazione',
    empty: 'Aggiungi una sorgente per iniziare',
    notPlayable: 'Non riproducibile su questo dispositivo',
    unknownPlayable: 'Compatibilità sconosciuta',
  },
  en: {
    continueWatching: 'Continue watching',
    favorites: 'Favorite channels',
    recentMovies: 'Recently added movies',
    recentSeries: 'Recently updated series',
    episode: 'S{s} E{e}',
    now: 'Now: {t}',
    next: 'Next: {t}',
    noInfo: 'No information',
    empty: 'Add a source to get started',
    notPlayable: 'Not playable on this device',
    unknownPlayable: 'Compatibility unknown',
  },
} as const;
