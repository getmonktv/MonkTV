import { describe, expectTypeOf, it } from 'vitest';
import type { PlayerSource } from '@monktv/player-core';
import type {
  AccountMeter, ActiveSource, AddSourceResult, ByteReaderLike, CatalogSink, ConnectionGuard, DetectResult, EpisodeKey, HttpClient, HttpResult,
  IngestLimits, ItemKey, LessonStore, Locator, LiveRow, Logger, PlayResolver, ProbeResult, ReadJsonBoundedResult, RowOf, SourceDescriptor,
  SourcePlugin, SourceRecord, StreamLease, SyncSession, UrlTemplate,
} from '../src/index';
import { addSource, cleanTitle, createConnectionGuard, createHttpRouter, detectInput, readJsonBounded, resolveSourceRecord, SOURCE_API_VERSION } from '../src/index';
import type { ConformanceFailure } from '../src/testing';
import { runSourceConformance } from '../src/testing';
import type { JsonItemStream } from '../src/json-stream';

describe('source-core contracts', () => {
  it('identity and rows', () => {
    expectTypeOf<ItemKey>().toMatchTypeOf<`${string}|${'live' | 'movie' | 'series'}|${string}`>();
    expectTypeOf<EpisodeKey>().toMatchTypeOf<`${ItemKey}|e|${string}`>();
    expectTypeOf<RowOf<'live'>>().toEqualTypeOf<LiveRow>();
    expectTypeOf<Locator>().toMatchTypeOf<{ k: 'tpl'; tpl: number; id: number; ext: number } | { k: 'url'; url: string }>();
    expectTypeOf<UrlTemplate['secret']>().toEqualTypeOf<'xtream-pair'>();
    expectTypeOf(SOURCE_API_VERSION).toEqualTypeOf<1>();
    // @ts-expect-error rid is required
    const bad: LiveRow = { name: 'x', cats: [] };
    void bad;
  });
  it('plugin contracts', () => {
    expectTypeOf<SourcePlugin>().toMatchTypeOf<SourceDescriptor>();
    expectTypeOf<SourcePlugin['probe']>().returns.toEqualTypeOf<Promise<ProbeResult<object>>>();
    expectTypeOf<SyncSession['sync']>().returns.toEqualTypeOf<Promise<import('../src/index').SyncReport[]>>();
    expectTypeOf<CatalogSink<'movie'>['rows']>().parameter(0).toEqualTypeOf<readonly import('../src/index').MovieRow[]>();
    expectTypeOf<PlayResolver['resolve']>().returns.toEqualTypeOf<Promise<PlayerSource>>();
    expectTypeOf<LessonStore['set']>().parameters.toEqualTypeOf<[string, string, number]>();
    expectTypeOf(detectInput).returns.toEqualTypeOf<DetectResult[]>();
  });
  it('transport and guard', () => {
    expectTypeOf(createHttpRouter).returns.toMatchTypeOf<{ for(url: string): HttpClient }>();
    expectTypeOf<HttpResult['body']>().toEqualTypeOf<ByteReaderLike | undefined>();
    expectTypeOf(createConnectionGuard).returns.toMatchTypeOf<ConnectionGuard>();
    expectTypeOf<ConnectionGuard['acquire']>().returns.toEqualTypeOf<Promise<StreamLease>>();
    expectTypeOf<AccountMeter['acquireApi']>().parameter(0).toEqualTypeOf<'foreground' | 'background'>();
  });
  it('records, ingest, names, kit', () => {
    expectTypeOf(addSource).returns.toEqualTypeOf<Promise<AddSourceResult>>();
    expectTypeOf(resolveSourceRecord).returns.toEqualTypeOf<Promise<ActiveSource>>();
    expectTypeOf<SourceRecord['mode']>().toEqualTypeOf<'primary' | 'degraded'>();
    expectTypeOf(readJsonBounded).returns.toEqualTypeOf<Promise<ReadJsonBoundedResult>>();
    expectTypeOf<IngestLimits['maxRows']>().toEqualTypeOf<Readonly<Record<'live' | 'movie' | 'series', number>>>();
    expectTypeOf(cleanTitle).returns.toMatchTypeOf<{ title: string; year?: number; tags: readonly string[]; lang?: string }>();
    expectTypeOf(runSourceConformance).returns.toEqualTypeOf<Promise<ConformanceFailure[]>>();
    expectTypeOf<JsonItemStream['end']>().returns.toEqualTypeOf<{ truncated: boolean }>();
    expectTypeOf<Logger>().toHaveProperty('warn');
  });
});
