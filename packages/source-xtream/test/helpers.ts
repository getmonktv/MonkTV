// Test helpers: a SourceContext over the local mock (no provider is ever contacted) and recording sinks.
import { createHttpRouter, createRedactingLogger, INGEST_LIMITS } from '@tuo/source-core';
import type {
  AbortSignalLike, BuildTarget, CatalogSink, CatalogSinks, Category, FetchLike, IngestLimits, Logger, MediaKind, RowOf, SourceContext,
} from '@tuo/source-core';

export const USER = 'u1', PASS = 'p@ss/1';          // the synthetic fixture credentials (fixtures/iptv/README.md)
export const NEVER: AbortSignalLike = { aborted: false, addEventListener() { /* noop */ }, removeEventListener() { /* noop */ } };
export const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: false, deviceClass: 'desktop' };

export interface Ctx extends SourceContext { logged: unknown[][]; requests: string[] }

/** Router over Node's fetch with 0 ms spacing; `timeScale` shrinks every router timer (timeouts) for fast tests. */
export function makeCtx(o: { timeScale?: number; signal?: AbortSignalLike } = {}): Ctx {
  const requests: string[] = [];
  const f: FetchLike = (url, init) => { requests.push(url); return fetch(url, init as RequestInit) as never; };
  const scale = o.timeScale ?? 1;
  const http = createHttpRouter({ fetch: f, canSetForbiddenHeaders: true, corsApplies: false }, {
    policy: { minSpacingMs: 0 },
    setTimeout: (fn, ms) => setTimeout(fn, Math.ceil(ms * scale)),
    clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });
  const logged: unknown[][] = [];
  const sink: Logger = { debug: (...a) => logged.push(a), info: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) };
  return { http, signal: o.signal ?? NEVER, log: createRedactingLogger(sink, () => [USER, PASS]), target: WEB, now: () => Date.now(), logged, requests };
}

export interface Recorded { cats: Partial<Record<MediaKind, Category[]>>; rows: Record<MediaKind, unknown[]>; batches: number[]; checkpoints: string[] }

export function recordingSinks(): { sinks: CatalogSinks; rec: Recorded } {
  const rec: Recorded = { cats: {}, rows: { live: [], movie: [], series: [] }, batches: [], checkpoints: [] };
  const sink = <K extends MediaKind>(k: K): CatalogSink<K> => ({
    categories(c) { rec.cats[k] = c.slice(); },
    rows(b: readonly RowOf<K>[]) { rec.batches.push(b.length); for (const r of b) rec.rows[k].push(r); return Promise.resolve(); },
    checkpoint(c) { rec.checkpoints.push(c); return Promise.resolve(); },
  });
  return { sinks: { live: sink('live'), movie: sink('movie'), series: sink('series') }, rec };
}

export const limits = (patch: Partial<IngestLimits> = {}): IngestLimits => Object.assign({}, INGEST_LIMITS.desktop, patch);
