import type { Dict } from '../../i18n';

export const strings: Dict<{
  title: string;
  field: string;
  placeholder: string;
  recent: string;
  clearRecent: string;
  hint: string;
  channels: string;
  titles: string;
  live: string;
  movie: string;
  series: string;
  noResults: string;
  noChannels: string;
  failed: string;
  loadingChannels: string;
  short: string;
  trending: string;
}> = {
  en: {
    title: 'Search',
    field: 'Search',
    placeholder: 'Movies, series, channels',
    recent: 'Recent searches',
    clearRecent: 'Clear recent searches',
    hint: 'Find movies, series and live channels.',
    channels: 'Live channels',
    titles: 'Movies and series',
    live: 'Live',
    movie: 'Movie',
    series: 'Series',
    noResults: 'Nothing found for “{q}”. Check the spelling or try another title.',
    noChannels: 'No channel matches.',
    failed: 'Search is not working right now. Check the connection and try again.',
    loadingChannels: 'Loading channels',
    trending: 'Trending now',
    short: 'Type one more letter to search movies and series.',
  },
  it: {
    title: 'Cerca',
    field: 'Cerca',
    placeholder: 'Film, serie, canali',
    recent: 'Ricerche recenti',
    clearRecent: 'Cancella le ricerche recenti',
    hint: 'Trova film, serie e canali in diretta.',
    channels: 'Canali in diretta',
    titles: 'Film e serie',
    live: 'Diretta',
    movie: 'Film',
    series: 'Serie',
    noResults: 'Nessun risultato per “{q}”. Controlla come è scritto o prova un altro titolo.',
    noChannels: 'Nessun canale corrisponde.',
    failed: 'La ricerca non funziona in questo momento. Controlla la connessione e riprova.',
    loadingChannels: 'Caricamento dei canali',
    trending: 'Di tendenza',
    short: 'Scrivi un’altra lettera per cercare film e serie.',
  },
};
