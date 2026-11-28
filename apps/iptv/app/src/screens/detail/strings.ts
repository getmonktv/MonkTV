// UI strings of the Detail screen (DESIGN §5.17). Both locales carry the same keys. `{x}` placeholders are filled by fmt().
export const strings = {
  it: {
    loading: 'Caricamento…',
    error: 'Dettagli non disponibili',
    play: 'Riproduci',
    resumeFrom: 'Riprendi da {t}',
    startOver: 'Dall’inizio',
    versions: 'Versioni',
    notPlayable: 'Non riproducibile su questo dispositivo',
    unknownPlayable: 'Compatibilità sconosciuta',
    playable: 'Riproducibile',
    cast: 'Cast',
    director: 'Regia',
    minutes: '{n} min',
    seasons: 'Stagioni',
    season: 'Stagione {n}',
    episode: 'S{s} E{e}',
    markSeasonWatched: 'Segna stagione come vista',
    watched: 'Visto',
    nextEpisode: 'Prossimo episodio: S{s} E{e}',
    imdb: 'IMDb {r}',
    tmdbAttribution: 'Questo prodotto usa l’API di TMDB ma non è approvato né certificato da TMDB.',
    noEpisodes: 'Nessun episodio',
  },
  en: {
    loading: 'Loading…',
    error: 'Details not available',
    play: 'Play',
    resumeFrom: 'Resume from {t}',
    startOver: 'Start over',
    versions: 'Versions',
    notPlayable: 'Not playable on this device',
    unknownPlayable: 'Compatibility unknown',
    playable: 'Playable',
    cast: 'Cast',
    director: 'Director',
    minutes: '{n} min',
    seasons: 'Seasons',
    season: 'Season {n}',
    episode: 'S{s} E{e}',
    markSeasonWatched: 'Mark season watched',
    watched: 'Watched',
    nextEpisode: 'Next episode: S{s} E{e}',
    imdb: 'IMDb {r}',
    tmdbAttribution: 'This product uses the TMDB API but is not endorsed or certified by TMDB.',
    noEpisodes: 'No episodes',
  },
} as const;

export type DetailStrings = { readonly [K in keyof typeof strings.en]: string };

/** Fills `{name}` placeholders. */
export function fmt(s: string, v: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? String(v[k]) : m));
}
