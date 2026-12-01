// Our TMDB wire types must accept what tmdb-ts (2.3.0, devDependency, types only) says TMDB returns.
import { describe, expectTypeOf, it } from 'vitest';
import type { AlternativeTitles, Credits, ExternalIds, FindResult, Images, Movie, MovieDetails, Search, Translations, TrendingResults, TV, TvShowDetails, Videos } from 'tmdb-ts';
import type { MetaProvider, MetaProviderEntry } from '@monktv/meta-core';
import type {
  TmdbAltTitles, TmdbCredits, TmdbExternalIds, TmdbFindResult, TmdbImages, TmdbMovieDetails, TmdbMovieResult, TmdbSearch, TmdbTranslations, TmdbTvDetails, TmdbTvResult, TmdbVideos,
} from '../src/index';
import { createTmdb, tmdbEntry } from '../src/index';

type Appended = { credits: Credits; images: Images; external_ids: ExternalIds; videos: Videos; translations: Translations; alternative_titles: AlternativeTitles };

describe('TMDB wire types are assignable from tmdb-ts', () => {
  it('details with append_to_response', () => {
    expectTypeOf<MovieDetails & Appended>().toMatchTypeOf<TmdbMovieDetails>();
    expectTypeOf<TvShowDetails & Appended>().toMatchTypeOf<TmdbTvDetails>();
    expectTypeOf<MovieDetails>().toMatchTypeOf<TmdbMovieDetails>();
    expectTypeOf<Credits>().toMatchTypeOf<TmdbCredits>();
    expectTypeOf<Images>().toMatchTypeOf<TmdbImages>();
    expectTypeOf<Videos>().toMatchTypeOf<TmdbVideos>();
    expectTypeOf<ExternalIds>().toMatchTypeOf<TmdbExternalIds>();
  });
  it('search and find', () => {
    expectTypeOf<Search<Movie>>().toMatchTypeOf<TmdbSearch<TmdbMovieResult>>();
    expectTypeOf<Search<TV>>().toMatchTypeOf<TmdbSearch<TmdbTvResult>>();
    expectTypeOf<TrendingResults<'movie'>>().toMatchTypeOf<TmdbSearch<TmdbMovieResult>>();
    expectTypeOf<TrendingResults<'tv'>>().toMatchTypeOf<TmdbSearch<TmdbTvResult>>();
    expectTypeOf<Translations>().toMatchTypeOf<TmdbTranslations>();
    expectTypeOf<AlternativeTitles>().toMatchTypeOf<TmdbAltTitles>();
    expectTypeOf<FindResult>().toMatchTypeOf<TmdbFindResult>();
  });
  it('provider and entry', () => {
    expectTypeOf(createTmdb).returns.toEqualTypeOf<MetaProvider>();
    expectTypeOf(tmdbEntry).toEqualTypeOf<MetaProviderEntry>();
  });
});
