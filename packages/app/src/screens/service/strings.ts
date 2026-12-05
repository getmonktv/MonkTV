import type { Dict } from '../../i18n';

export const strings: Dict<{
  popularSeries: string;
  popularMovies: string;
  newSeries: string;
  newMovies: string;
  ratedSeries: string;
  ratedMovies: string;
  failed: string;
  retry: string;
  source: string;
}> = {
  en: {
    popularSeries: 'Popular series',
    popularMovies: 'Popular movies',
    newSeries: 'New series',
    newMovies: 'New movies',
    ratedSeries: 'Top rated series',
    ratedMovies: 'Top rated movies',
    failed: 'This page did not load. Check the connection and try again.',
    retry: 'Try again',
    source: 'What streams where: data from JustWatch.',
  },
  it: {
    popularSeries: 'Serie popolari',
    popularMovies: 'Film popolari',
    newSeries: 'Nuove serie',
    newMovies: 'Nuovi film',
    ratedSeries: 'Serie più votate',
    ratedMovies: 'Film più votati',
    failed: 'Questa pagina non si è caricata. Controlla la connessione e riprova.',
    retry: 'Riprova',
    source: 'Dove si guarda cosa: dati di JustWatch.',
  },
};
