// The names of the catalog's built-in rows, in every app language: the app names them, not the catalog (whose
// English titles are only a fallback). Unknown ids (genres, the user's rows) keep the catalog's name.
import type { Row } from '@monktv/catalog';
import type { Dict, Lang } from './index';

const NAMES: Dict<Record<string, string>> = {
  en: {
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
    'featured-movie': 'Highly rated movies',
    'featured-series': 'Highly rated series',
    'new-movie': 'New movies',
    'new-series': 'New series',
  },
  it: {
    trending: 'Di tendenza oggi',
    'trending-movie': 'Film di tendenza',
    'trending-series': 'Serie di tendenza',
    'top10-movie': 'Top 10 film',
    'top10-series': 'Top 10 serie',
    'popular-movie': 'Film popolari',
    'popular-series': 'Serie popolari',
    'top-rated': 'I più votati',
    'top-rated-movie': 'Film più votati',
    'top-rated-series': 'Serie più votate',
    'now-playing': 'Ora al cinema',
    'on-the-air': 'In onda',
    'airing-today': 'In onda oggi',
    upcoming: 'In arrivo',
    'featured-movie': 'Film molto apprezzati',
    'featured-series': 'Serie molto apprezzate',
    'new-movie': 'Film nuovi',
    'new-series': 'Serie nuove',
  },
};

export function rowTitle(row: Pick<Row, 'id' | 'title'>, lang: Lang): string {
  return NAMES[lang][row.id] ?? row.title;
}
