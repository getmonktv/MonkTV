// Test helpers: the real router of source-core over the local mock or an in-memory portal. Synthetic values only.
import { createHttpRouter, createRedactingLogger, INGEST_LIMITS } from '@monktv/source-core';
import type {
  AbortSignalLike, BuildTarget, CatalogSink, CatalogSinks, Category, FetchLike, IngestLimits, LiveRow, Logger, MediaKind, MovieRow, PlayRequest,
  ResolveContext, RouterPolicy, RowOf, RowView, SeriesRow, SourceContext, SyncOptions,
} from '@monktv/source-core';
import type { StalkerCfg } from '../src/descriptor';
import { stalkerSource } from '../src/index';
import { stalkerResolver } from '../src/resolver';

export const MAC = '00:1A:79:12:34:56'; // the MAC of fixtures/iptv
export const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };
export const NEVER: AbortSignalLike = { aborted: false, addEventListener() { /* noop */ }, removeEventListener() { /* noop */ } };

export interface Call { url: string; action: string; q: URLSearchParams; headers: Record<string, string>; redirect: unknown; credentials: unknown }
export interface Ctx extends SourceContext { calls: Call[]; logged: unknown[][]; actions(): string[]; inFlight: { now: number; max: number } }

export function makeCtx(o: { fetch?: FetchLike; target?: BuildTarget; signal?: AbortSignalLike; timeScale?: number; policy?: Partial<RouterPolicy>; paused?: () => boolean } = {}): Ctx {
  const calls: Call[] = [], logged: unknown[][] = [];
  const inFlight = { now: 0, max: 0 };
  const f: FetchLike = async (url, init) => {
    const u = new URL(url);
    calls.push({ url, q: u.searchParams, action: u.searchParams.has('action') ? `${u.searchParams.get('type')}.${u.searchParams.get('action')}` : u.pathname,
      headers: init?.headers ?? {}, redirect: init?.redirect, credentials: init?.credentials });
    inFlight.max = Math.max(inFlight.max, ++inFlight.now);
    try { return await (o.fetch ? o.fetch(url, init) : fetch(url, init as RequestInit) as never); } finally { inFlight.now--; }
  };
  const scale = o.timeScale ?? 1;
  const http = createHttpRouter({ fetch: f, canSetForbiddenHeaders: true, corsApplies: false }, {
    policy: { minSpacingMs: 0, ...o.policy }, ...(o.paused ? { paused: o.paused, pausePollMs: 10 } : {}),
    setTimeout: (fn, ms) => setTimeout(fn, Math.ceil(ms * scale)), clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });
  const sink: Logger = { debug: (...a) => logged.push(a), info: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) };
  // No list of secrets: the plugin itself must never log one.
  return { http, signal: o.signal ?? NEVER, log: createRedactingLogger(sink, () => []), target: o.target ?? ANDROID, now: () => Date.now(), calls, logged, inFlight,
    actions: () => calls.map((c) => c.action) };
}

export interface Recorded { cats: Partial<Record<MediaKind, Category[]>>; live: LiveRow[]; movie: MovieRow[]; series: SeriesRow[]; batches: number[] }
export function recordingSinks(): { sinks: CatalogSinks; rec: Recorded } {
  const rec: Recorded = { cats: {}, live: [], movie: [], series: [], batches: [] };
  const sink = <K extends MediaKind>(k: K): CatalogSink<K> => ({
    categories(c) { rec.cats[k] = [...(rec.cats[k] ?? []), ...c]; },
    rows(b: readonly RowOf<K>[]) { rec.batches.push(b.length); (rec[k] as RowOf<K>[]).push(...JSON.parse(JSON.stringify(b)) as RowOf<K>[]); },
    checkpoint: () => Promise.resolve(),
  });
  return { sinks: { live: sink('live'), movie: sink('movie'), series: sink('series') }, rec };
}
export const limits = (patch: Partial<IngestLimits> = {}): IngestLimits => Object.assign({}, INGEST_LIMITS.phone, patch);

export async function sync(cfg: StalkerCfg, ctx: Ctx, o: Partial<SyncOptions> & { kinds?: readonly MediaKind[]; sinks?: CatalogSinks } = {}) {
  const { sinks, rec } = recordingSinks();
  const session = stalkerSource.open(cfg, ctx);
  try {
    const reports = await session.sync(o.kinds ?? ['live', 'movie', 'series'], o.sinks ?? sinks,
      { signal: o.signal ?? NEVER, paused: o.paused ?? (() => false), limits: o.limits ?? limits(), ...(o.firstCategory ? { firstCategory: o.firstCategory } : {}) });
    return { reports, rec };
  } finally { session.dispose(); }
}

export const view = (kind: MediaKind, row: { rid: RowView['ref']['rid']; name: string; loc?: RowView['loc'] }): RowView =>
  ({ ref: { source: 'src_test00000001', kind, rid: row.rid }, name: row.name, ext: 0, ...(row.loc ? { loc: row.loc } : {}) });

/** One attempt of the controller: a new resolve() with a real HttpClient. */
export function play(cfg: StalkerCfg, ctx: Ctx, row: RowView, more: Partial<PlayRequest> = {}, rctx: Partial<ResolveContext<StalkerCfg>> = {}) {
  const lessons = { get: () => undefined, set: () => { throw new Error('a lesson is stored'); } };
  return stalkerResolver.resolve({ ref: row.ref, row, ...more }, { cfg, target: ANDROID, lessons, http: ctx.http, signal: NEVER, ...rctx });
}

/** What a rejected promise carries: the code of a StalkerError or the kind of an HttpError. */
export async function failure(p: Promise<unknown>): Promise<{ code: string; message: string; origin?: string }> {
  try { await p; } catch (e) {
    const x = e as { code?: string; kind?: string; message: string; origin?: string };
    return { code: x.code ?? x.kind ?? 'other', message: x.message, ...(x.origin !== undefined ? { origin: x.origin } : {}) };
  }
  return { code: 'ok', message: '' };
}
