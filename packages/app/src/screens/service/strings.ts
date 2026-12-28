import { dict } from '../../i18n/dict';

export const strings = dict<{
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
}>('service', {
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
});
