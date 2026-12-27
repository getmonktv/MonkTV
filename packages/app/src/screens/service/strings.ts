import type { Dict } from '../../i18n';

export const strings: Dict<{
  popularSeries: string;
  popularMovies: string;
  newSeries: string;
  newMovies: string;
  ratedSeries: string;
  ratedMovies: string;
  failed: string;
  none: string;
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
    failed: 'Page not loaded',
    none: 'No titles',
    retry: 'Try again',
    source: 'Data: JustWatch',
  },
  it: {
    popularSeries: 'Serie popolari',
    popularMovies: 'Film popolari',
    newSeries: 'Nuove serie',
    newMovies: 'Nuovi film',
    ratedSeries: 'Serie più votate',
    ratedMovies: 'Film più votati',
    failed: 'Pagina non caricata',
    none: 'Nessun titolo',
    retry: 'Riprova',
    source: 'Dati: JustWatch',
  },
};
