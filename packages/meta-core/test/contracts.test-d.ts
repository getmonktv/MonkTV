import { describe, expectTypeOf, it } from 'vitest';
import type { SubtitleInput } from '@monktv/player-core';
import type { CleanTitle, MovieDetail, SeriesDetail } from '@monktv/source-core';
import type {
  ImageRef, MergePolicy, MetaContext, MetaField, MetaId, MetaMatch, MetaProvider, MetaProviderEntry, MetaQuery, MetaRecord, MetaView,
  PriorityDispatcher, SubtitleHit, SubtitleProvider,
} from '../src/index';
import { cleanTitle, createPriorityDispatcher, imageUrl, linkMeta, mergeMeta, scoreMatch } from '../src/index';

describe('meta-core contracts (DESIGN §4.3, §2.3)', () => {
  it('ids and records', () => {
    expectTypeOf<'tmdb:movie:603'>().toMatchTypeOf<MetaId>();
    expectTypeOf<'imdb:tt0133093'>().toMatchTypeOf<MetaId>();
    expectTypeOf<MetaQuery['title']>().toEqualTypeOf<CleanTitle>();
    expectTypeOf<MetaRecord['poster']>().toEqualTypeOf<ImageRef | undefined>();
    expectTypeOf<MetaView['sources']>().toEqualTypeOf<Partial<Record<MetaField, string>>>();
    expectTypeOf<MetaMatch['via']>().toEqualTypeOf<'provider-id' | 'external-id' | 'title-year'>();
  });
  it('functions', () => {
    expectTypeOf(mergeMeta).toEqualTypeOf<(p: MovieDetail | SeriesDetail, r: readonly Partial<MetaRecord>[], policy: MergePolicy) => MetaView>();
    expectTypeOf(scoreMatch).parameter(1).toEqualTypeOf<MetaQuery>();
    expectTypeOf(scoreMatch).returns.toBeNumber();
    expectTypeOf(imageUrl).returns.toBeString();
    expectTypeOf(linkMeta).returns.resolves.toEqualTypeOf<MetaMatch | null>();
    expectTypeOf(createPriorityDispatcher).returns.toEqualTypeOf<PriorityDispatcher>();
    expectTypeOf(cleanTitle).returns.toEqualTypeOf<CleanTitle>();
  });
  it('providers', () => {
    expectTypeOf<MetaProvider['lookup']>().returns.resolves.toEqualTypeOf<MetaMatch[]>();
    expectTypeOf<MetaProviderEntry['load']>().returns.resolves.toEqualTypeOf<MetaProvider>();
    expectTypeOf<MetaContext['deviceClass']>().toEqualTypeOf<'tv-low' | 'tv' | 'phone' | 'tablet' | 'desktop'>();
    expectTypeOf<SubtitleProvider['fetch']>().returns.resolves.toEqualTypeOf<SubtitleInput>();
    expectTypeOf<SubtitleHit['format']>().toEqualTypeOf<'vtt' | 'srt' | 'ass'>();
  });
});
