// UI strings of the Search screen (DESIGN §5.17). Both locales carry the same keys.
export const strings = {
  it: {
    placeholder: 'Cerca canali, film e serie',
    live: 'TV in diretta',
    movie: 'Film nella tua libreria',
    series: 'Serie nella tua libreria',
    noResults: 'Nessun risultato nella tua libreria',
    channel: 'Canale {n}',
    publicMovies: 'Film',
    publicSeries: 'Serie',
    inLibrary: 'Nella tua libreria',
  },
  en: {
    placeholder: 'Search channels, movies and series',
    live: 'Live TV',
    movie: 'Movies in your library',
    series: 'Series in your library',
    noResults: 'Nothing found in your library',
    channel: 'Channel {n}',
    publicMovies: 'Movies',
    publicSeries: 'Series',
    inLibrary: 'In your library',
  },
} as const;
