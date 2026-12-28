// The names of the catalog's built-in rows, in every app language: the app names them, not the catalog (whose
// English titles are only a fallback). Unknown ids (genres, the user's rows) keep the catalog's name.
import type { Row } from '@monktv/catalog';
import { dict, type Lang } from './dict';

export const NAMES = dict<Record<string, string>>('rows', {
  trending: 'Trending today',
  'trending-movie': 'Trending movies',
  'trending-series': 'Trending series',
  'top10-movie': 'Top 10 movies',
  'top10-series': 'Top 10 series',
  'popular-movie': 'Popular movies',
  'popular-series': 'Popular series',
  'top-rated': 'Top rated',
  'top-rated-movie': 'Top rated movies',
  'top-rated-series': 'Top rated series',
  'now-playing': 'In cinemas now',
  'on-the-air': 'On the air',
  'airing-today': 'Airing today',
  upcoming: 'Coming soon',
  'featured-movie': 'Top rated movies',
  'featured-series': 'Top rated series',
  'new-movie': 'New movies',
  'new-series': 'New series',
});

export function rowTitle(row: Pick<Row, 'id' | 'title'>, lang: Lang): string {
  return NAMES[lang][row.id] ?? row.title;
}
