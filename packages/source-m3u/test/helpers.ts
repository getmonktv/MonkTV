// Test helpers: a byte-chunk fake transport, a context factory and recording sinks. No network.
import { createHttpRouter, createRedactingLogger, INGEST_LIMITS } from '@monktv/source-core';
import type {
  AbortSignalLike, BuildTarget, ByteChunk, Category, EpisodeRow, FetchLike, IngestLimits, Logger, MediaKind, PlayExtras, RemoteId,
  ResponseLike, SourceContext, SyncReport,
} from '@monktv/source-core';
import { m3uSource } from '../src/index';
import type { M3uCfg } from '../src/descriptor';

export const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
export const never: AbortSignalLike = { aborted: false, addEventListener() { /* noop */ }, removeEventListener() { /* noop */ } };
export const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: false, deviceClass: 'desktop' };

/** A fetch that answers every URL with the given byte chunks (status 200). Counts calls. */
export function chunkFetch(chunks: () => Uint8Array[], status = 200): FetchLike & { calls: number } {
  const f = ((url: string) => {
    f.calls++;
    const list = chunks();
    let i = 0;
    const res: ResponseLike = {
      status, ok: status >= 200 && status < 300, url, redirected: false, type: 'basic',
      headers: { get: () => null },
      body: { getReader: () => ({
        read: (): Promise<ByteChunk> => Promise.resolve(i < list.length ? { done: false, value: list[i++] } : { done: true, value: undefined }),
        cancel: (): Promise<void> => { i = list.length; return Promise.resolve(); },
      }) },
      text: () => Promise.resolve(''), json: () => Promise.resolve(null), arrayBuffer: () => Promise.resolve(new ArrayBuffer(0)),
    };
    return Promise.resolve(res);
  }) as FetchLike & { calls: number };
  f.calls = 0;
  return f;
}

export interface Ctx extends SourceContext { logged: unknown[] }

export function ctxFor(fetch: FetchLike, secrets: readonly string[] = [], target: BuildTarget = WEB): Ctx {
  const http = createHttpRouter({ fetch, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies },
    { policy: { minSpacingMs: 0 } });
  const logged: unknown[] = [];
  const sink: Logger = { debug: (...a) => logged.push(a), info: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) };
  return { http, signal: never, log: createRedactingLogger(sink, () => secrets), target, now: () => Date.now(), logged };
}

export interface Recorded {
  rows: Record<MediaKind, any[]>;
  cats: Record<MediaKind, Category[] | undefined>;
  catCalls: Record<MediaKind, number>;
  batches: Record<MediaKind, number[]>;
  extras: Map<RemoteId, PlayExtras>;
  episodes: EpisodeRow[];
  episodeCalls: { series: RemoteId; n: number }[];
  reports: SyncReport[];
}

export function recorder(): Recorded {
  return {
    rows: { live: [], movie: [], series: [] }, cats: { live: undefined, movie: undefined, series: undefined },
    catCalls: { live: 0, movie: 0, series: 0 }, batches: { live: [], movie: [], series: [] }, extras: new Map(),
    episodes: [], episodeCalls: [], reports: [],
  };
}

export interface RunOptions {
  kinds?: readonly MediaKind[];
  episodes?: boolean;
  limits?: IngestLimits;
  ctx?: Ctx;
  signal?: AbortSignalLike;
  paused?: () => boolean;
  /** Do not keep rows (huge runs): count only. */
  countOnly?: boolean;
}

export async function runSync(cfg: M3uCfg, fetch: FetchLike, o: RunOptions = {}): Promise<Recorded> {
  const rec = recorder();
  const kinds = o.kinds ?? ['live', 'movie', 'series'];
  const ctx = o.ctx ?? ctxFor(fetch);
  const sink = (k: MediaKind) => ({
    categories(c: readonly Category[]) { rec.cats[k] = (rec.cats[k] ?? []).concat(c); rec.catCalls[k]++; }, // each call appends
    rows(b: readonly any[], ex?: ReadonlyMap<RemoteId, PlayExtras>) {
      rec.batches[k].push(b.length);
      if (o.countOnly) { (rec.rows[k] as any).n = ((rec.rows[k] as any).n ?? 0) + b.length; return; }
      for (const r of b) rec.rows[k].push(r);
      if (ex) ex.forEach((v, key) => rec.extras.set(`${k}:${String(key)}`, v));
    },
    checkpoint() { return Promise.resolve(); },
  });
  const sinks: any = {};
  for (const k of kinds) sinks[k] = sink(k);
  if (o.episodes) {
    sinks.episodes = { episodes(series: RemoteId, b: readonly EpisodeRow[]) {
      rec.episodeCalls.push({ series, n: b.length });
      if (!o.countOnly) for (const e of b) rec.episodes.push(e);
    } };
  }
  const session = m3uSource.open(cfg, ctx);
  rec.reports = await session.sync(kinds, sinks, { signal: o.signal ?? never, paused: o.paused ?? (() => false), limits: o.limits ?? INGEST_LIMITS.desktop });
  session.dispose();
  return rec;
}

/** Strips volatile fields so two runs can be compared. */
export function comparable(r: Recorded): unknown {
  return { rows: r.rows, cats: r.cats, extras: Array.from(r.extras.entries()), episodes: r.episodes,
    reports: r.reports.map((x) => ({ ...x, ms: 0 })) };
}
