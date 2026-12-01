// Test helpers over tests/jellyfin-mock (no real server is ever contacted).
import { INGEST_LIMITS, createHttpRouter, createRedactingLogger } from '@monktv/source-core';
import type {
  AbortSignalLike, BuildTarget, CatalogSink, CatalogSinks, Category, FetchLike, IngestLimits, Logger, MediaKind, MovieRow, RowOf, SeriesRow,
  SourceContext, SyncOptions,
} from '@monktv/source-core';
// @ts-ignore -- plain ESM module without types
import { PASSWORD, USER } from '../../../tests/jellyfin-mock/server.mjs';
import { jellyfinSource } from '../src/index';
import type { JellyfinCfg } from '../src/index';

export const NEVER: AbortSignalLike = { aborted: false, addEventListener() { /* noop */ }, removeEventListener() { /* noop */ } };
export const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
export const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };

export interface Call { url: string; method: string; headers: Record<string, string>; body?: string }
export interface Ctx extends SourceContext { calls: Call[]; logged: unknown[][] }

export function makeCtx(o: { target?: BuildTarget; fetch?: FetchLike; pageProtocol?: string; timeScale?: number } = {}): Ctx {
  const target = o.target ?? WEB;
  const calls: Call[] = [], logged: unknown[][] = [];
  const f: FetchLike = (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET', headers: init?.headers ?? {}, ...(init?.body !== undefined ? { body: init.body } : {}) });
    return o.fetch ? o.fetch(url, init) : fetch(url, init as RequestInit) as never;
  };
  const scale = o.timeScale ?? 1;
  const http = createHttpRouter({ fetch: f, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies }, {
    policy: { minSpacingMs: 0 }, ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}),
    setTimeout: (fn, ms) => setTimeout(fn, Math.ceil(ms * scale)),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });
  const sink: Logger = { debug: (...a) => logged.push(a), info: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) };
  // No list of secrets: the plugin itself must never log one.
  return { http, signal: NEVER, log: createRedactingLogger(sink, () => []), target, now: () => Date.now(), calls, logged };
}

export async function signIn(url: string, ctx: Ctx = makeCtx(), more: Partial<JellyfinCfg> = {}): Promise<JellyfinCfg> {
  const r = await jellyfinSource.probe({ base: url, user: USER, pass: PASSWORD, ...more }, ctx);
  if (!r.ok) throw new Error(`sign-in failed: ${r.reason}`);
  return r.cfg;
}

export interface Recorded { cats: Record<string, Category[]>; movie: MovieRow[]; series: SeriesRow[]; batches: number[]; checkpoints: string[] }
export function recordingSinks(onRows?: () => void | Promise<void>): { sinks: CatalogSinks; rec: Recorded } {
  const rec: Recorded = { cats: {}, movie: [], series: [], batches: [], checkpoints: [] };
  const sink = <K extends 'movie' | 'series'>(k: K): CatalogSink<K> => ({
    categories(c) { rec.cats[k] = [...(rec.cats[k] ?? []), ...c]; },
    async rows(b: readonly RowOf<K>[]) {
      rec.batches.push(b.length);
      (rec[k] as RowOf<K>[]).push(...JSON.parse(JSON.stringify(b)) as RowOf<K>[]);
      if (onRows) await onRows();
    },
    checkpoint(c) { rec.checkpoints.push(c); return Promise.resolve(); },
  });
  return { sinks: { movie: sink('movie'), series: sink('series') }, rec };
}

export const limits = (patch: Partial<IngestLimits> = {}): IngestLimits => Object.assign({}, INGEST_LIMITS.desktop, patch);

export async function sync(cfg: JellyfinCfg, ctx: Ctx, o: Partial<SyncOptions> & { kinds?: readonly MediaKind[]; onRows?: () => void | Promise<void> } = {}) {
  const { sinks, rec } = recordingSinks(o.onRows);
  const reports = await jellyfinSource.open(cfg, ctx).sync(o.kinds ?? ['movie', 'series'], sinks,
    { signal: o.signal ?? NEVER, paused: o.paused ?? (() => false), limits: o.limits ?? limits() });
  return { reports, rec };
}
