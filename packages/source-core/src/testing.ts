// @monktv/source-core/testing: plugin conformance kit (DESIGN §2.3). Framework-agnostic: returns failures and never
// imports a test runner. Runs a SourcePlugin (+ optional PlayResolver) against the fetch you pass (usually the mock).
import { hostClearTimeout, hostSetTimeout, newAbortController } from './env';
import { createHttpRouter } from './http';
import { INGEST_LIMITS } from './json';
import { createLessonStore, createMemoryKv } from './lessons';
import { createRedactingLogger } from './log';
import type {
  AbortSignalLike, BuildTarget, CatalogSink, CatalogSinks, Category, EpisodeRow, FetchLike, IngestLimits, Logger, MediaKind,
  PlayExtras, PlayResolver, RemoteId, RowOf, RowView, SourceContext, SourceInput, SourcePlugin, SyncReport,
} from './types';

export type ConformanceCheck =
  | 'probe-requests' | 'batch-size' | 'paused' | 'abort' | 'secret-leak' | 'detect-pure' | 'resolve-network' | 'limits'
  | 'categories' | 'mock-concurrency' | 'error';

export interface ConformanceFailure { check: ConformanceCheck | string; message: string }

export interface ConformanceOptions<Cfg extends object = object> {
  plugin: SourcePlugin<Cfg>;
  resolver?: PlayResolver<Cfg>;
  cfg: Cfg;
  /** Secret values that must never appear in logs, rows or locators. */
  secrets: readonly string[];
  fetch: FetchLike;
  /** Reads the mock's /__stats when the kit runs against tests/iptv-mock. */
  mockStats?: () => Promise<unknown>;
  /** Inputs for the detect purity check (default: none besides determinism of `{ text: '' }`). */
  detectInputs?: readonly SourceInput[];
  /** Kinds to sync (default: plugin.capabilities.kinds). */
  kinds?: readonly MediaKind[];
  target?: BuildTarget;
  /** Abort deadline (default 100 ms) and paused window (default 120 ms). */
  abortDeadlineMs?: number;
  pausedWindowMs?: number;
  /** Hard cap for any single sync run (default 30 s). */
  syncTimeoutMs?: number;
}

const DEFAULT_TARGET: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: false, deviceClass: 'desktop' };

interface Recorder {
  rows: { kind: MediaKind; batch: readonly unknown[] }[];
  episodes: EpisodeRow[][];
  cats: Category[][];
  /** Breaks of the `categories` rule, without names or ids (they could hold a secret). */
  catErrors: Set<string>;
  extras: unknown[];
  checkpoints: string[];
  onBatch?: () => void;
}

function recordingSinks(kinds: readonly MediaKind[], rec: Recorder): CatalogSinks {
  const sink = <K extends MediaKind>(kind: K): CatalogSink<K> => {
    const sent = new Set<string>();
    return {
      categories(cats) {
        rec.cats.push(cats.slice());
        for (const c of cats) {
          if (sent.has(c.rid)) rec.catErrors.add(`${kind}: a category was sent more than once (categories() appends)`);
          sent.add(c.rid);
        }
      },
      rows(batch: readonly RowOf<K>[], extras?: ReadonlyMap<RemoteId, PlayExtras>) {
        if (batch.some((r) => r.cats.some((c) => c >= sent.size))) rec.catErrors.add(`${kind}: a row refers to a category not sent yet`);
        rec.rows.push({ kind, batch: batch.slice() });
        if (extras) extras.forEach((v) => rec.extras.push(v));
        if (rec.onBatch) rec.onBatch();
      },
      checkpoint(c) { rec.checkpoints.push(c); return Promise.resolve(); },
    };
  };
  const out: CatalogSinks = { episodes: { episodes(_s, b) { rec.episodes.push(b.slice()); } } };
  if (kinds.indexOf('live') >= 0) out.live = sink('live');
  if (kinds.indexOf('movie') >= 0) out.movie = sink('movie');
  if (kinds.indexOf('series') >= 0) out.series = sink('series');
  return out;
}

const newRecorder = (): Recorder => ({ rows: [], episodes: [], cats: [], catErrors: new Set(), extras: [], checkpoints: [] });
const sleep = (ms: number): Promise<void> => new Promise((r) => { hostSetTimeout(r, ms); });
const nowMs = (): number => Date.now();

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | 'timeout'> {
  return new Promise((resolve, reject) => {
    const h = hostSetTimeout(() => resolve('timeout'), ms);
    p.then((v) => { hostClearTimeout(h); resolve(v); }, (e) => { hostClearTimeout(h); reject(e); });
  });
}

function containsSecret(json: string, secrets: readonly string[]): string | undefined {
  for (const s of secrets) {
    if (!s) continue;
    if (json.indexOf(s) >= 0) return s;
    const enc = encodeURIComponent(s);
    if (enc !== s && json.indexOf(enc) >= 0) return s;
    const js = JSON.stringify(s).slice(1, -1);
    if (js !== s && json.indexOf(js) >= 0) return s;
  }
  return undefined;
}

const mask = (s: string): string => (s.length <= 2 ? '***' : `${s.charAt(0)}***`);

export async function runSourceConformance<Cfg extends object>(o: ConformanceOptions<Cfg>): Promise<ConformanceFailure[]> {
  const failures: ConformanceFailure[] = [];
  const fail = (check: ConformanceCheck, message: string): void => { failures.push({ check, message }); };
  const target = o.target ?? DEFAULT_TARGET;
  const kinds = o.kinds ?? o.plugin.capabilities.kinds;
  const abortDeadline = o.abortDeadlineMs ?? 100;
  const pausedWindow = o.pausedWindowMs ?? 120;
  const syncTimeout = o.syncTimeoutMs ?? 30_000;

  // Every request the plugin makes goes through this counter.
  let requests = 0, pausedFlag = false, requestsWhilePaused = 0, inResolve = false, requestsInResolve = 0;
  const countingFetch: FetchLike = (url, init) => {
    requests++;
    if (pausedFlag) requestsWhilePaused++;
    if (inResolve) requestsInResolve++;
    return o.fetch(url, init);
  };
  // No spacing and no router-side pause: the kit tests the plugin's own behaviour, not the router's.
  const router = createHttpRouter({ fetch: countingFetch, canSetForbiddenHeaders: target.canSetForbiddenHeaders, corsApplies: target.corsApplies },
    { policy: { minSpacingMs: 0 } });
  const logged: unknown[] = [];
  const sink: Logger = { debug: (...a) => logged.push(a), info: (...a) => logged.push(a), warn: (...a) => logged.push(a), error: (...a) => logged.push(a) };
  const log = createRedactingLogger(sink, () => o.secrets);
  const ctxWith = (signal: AbortSignalLike): SourceContext => ({ http: router, signal, log, target, now: nowMs });
  const never: AbortSignalLike = { aborted: false, addEventListener() { /* noop */ }, removeEventListener() { /* noop */ } };
  const allReports: SyncReport[] = [];
  const allRecorders: Recorder[] = [];

  // 1. detect is pure: synchronous, deterministic, never touches the network.
  for (const input of o.detectInputs ?? [{ text: '' }]) {
    const before = requests;
    try {
      const a = o.plugin.detect(input) as unknown;
      if (a && typeof (a as Promise<unknown>).then === 'function') { fail('detect-pure', 'detect returned a Promise'); continue; }
      const b = o.plugin.detect(input);
      if (JSON.stringify(a) !== JSON.stringify(b)) fail('detect-pure', 'detect is not deterministic for the same input');
    } catch (e) {
      fail('detect-pure', `detect threw: ${e instanceof Error ? e.message : String(e)}`);
    }
    await sleep(0);
    if (requests !== before) fail('detect-pure', `detect made ${requests - before} request(s)`);
  }

  // 2. probe: at most `capabilities.probeRequests` requests (default 1).
  {
    const before = requests;
    try { await o.plugin.probe(o.cfg, ctxWith(never)); } catch (e) { fail('error', `probe threw: ${e instanceof Error ? e.message : String(e)}`); }
    await sleep(0);
    const max = o.plugin.capabilities.probeRequests ?? 1;
    if (requests - before > max) fail('probe-requests', `probe made ${requests - before} requests (max ${max})`);
  }

  const limits: IngestLimits = INGEST_LIMITS[target.deviceClass];
  const runSync = async (lim: IngestLimits, rec: Recorder, signal: AbortSignalLike, paused: () => boolean): Promise<SyncReport[] | 'timeout' | Error> => {
    const session = o.plugin.open(o.cfg, ctxWith(signal));
    try {
      const r = await withTimeout(session.sync(kinds, recordingSinks(kinds, rec), { signal, paused, limits: lim }), syncTimeout);
      return r;
    } catch (e) {
      return e instanceof Error ? e : new Error(String(e));
    } finally {
      try { session.dispose(); } catch (_e) { /* ignore */ }
    }
  };

  // 3. Full sync: batches ≤ 1000 (and ≤ limits.batchRows).
  const full = newRecorder();
  allRecorders.push(full);
  const fullRes = await runSync(limits, full, never, () => false);
  if (fullRes === 'timeout') fail('error', `sync did not finish within ${syncTimeout} ms`);
  else if (fullRes instanceof Error) fail('error', `sync failed: ${fullRes.message}`);
  else allReports.push(...fullRes);
  const maxBatch = full.rows.reduce((m, b) => Math.max(m, b.batch.length), 0);
  if (maxBatch > Math.min(1000, limits.batchRows)) fail('batch-size', `a rows() batch had ${maxBatch} rows (max ${Math.min(1000, limits.batchRows)})`);
  const perKind: Record<MediaKind, number> = { live: 0, movie: 0, series: 0 };
  for (const b of full.rows) perKind[b.kind] += b.batch.length;

  // 4. Paused: no request may start while paused() is true (the window opens before sync starts).
  {
    const rec = newRecorder();
    allRecorders.push(rec);
    pausedFlag = true;
    const release = sleep(pausedWindow).then(() => { pausedFlag = false; });
    const r = await runSync(limits, rec, never, () => pausedFlag);
    await release;
    pausedFlag = false;
    if (r instanceof Error) fail('error', `paused sync failed: ${r.message}`);
    if (requestsWhilePaused > 0) fail('paused', `${requestsWhilePaused} request(s) started while paused() was true`);
  }

  // 5. Abort: the sync settles within the deadline after abort.
  {
    const ac = newAbortController();
    const rec = newRecorder();
    allRecorders.push(rec);
    let abortedAt = 0;
    const doAbort = (): void => { if (!abortedAt) { abortedAt = nowMs(); ac.abort(); } };
    rec.onBatch = doAbort;
    const timer = hostSetTimeout(doAbort, 20);
    const session = o.plugin.open(o.cfg, ctxWith(ac.signal));
    const p = session.sync(kinds, recordingSinks(kinds, rec), { signal: ac.signal, paused: () => false, limits }).then(() => 'resolved', () => 'rejected');
    const outcome = await withTimeout(p, syncTimeout);
    hostClearTimeout(timer);
    const settledAt = nowMs();
    try { session.dispose(); } catch (_e) { /* ignore */ }
    if (abortedAt) {
      const waited = outcome === 'timeout' ? syncTimeout : settledAt - abortedAt;
      if (waited > abortDeadline) fail('abort', `sync took ${waited} ms to settle after abort (max ${abortDeadline} ms)`);
    }
  }

  // 6. Limits: with admission caps at half of what the plugin delivers, it must stop packing and report capped.
  {
    const caps: Record<MediaKind, number> = {
      live: Math.max(1, Math.floor(perKind.live / 2)), movie: Math.max(1, Math.floor(perKind.movie / 2)), series: Math.max(1, Math.floor(perKind.series / 2)),
    };
    const tight: IngestLimits = { ...limits, maxRows: caps, batchRows: Math.max(1, Math.min(limits.batchRows, 2)) };
    const rec = newRecorder();
    allRecorders.push(rec);
    const r = await runSync(tight, rec, never, () => false);
    if (r instanceof Error) fail('error', `capped sync failed: ${r.message}`);
    else if (r !== 'timeout') {
      allReports.push(...r);
      const got: Record<MediaKind, number> = { live: 0, movie: 0, series: 0 };
      let biggest = 0;
      for (const b of rec.rows) { got[b.kind] += b.batch.length; biggest = Math.max(biggest, b.batch.length); }
      for (const k of kinds) {
        if (got[k] > caps[k]) fail('limits', `${k}: ${got[k]} rows emitted with maxRows ${caps[k]}`);
        else if (perKind[k] > caps[k]) {
          const rep = r.find((x) => x.kind === k);
          if (!rep || !rep.capped) fail('limits', `${k}: rows beyond maxRows ${caps[k]} but SyncReport.capped is missing`);
        }
      }
      if (biggest > tight.batchRows) fail('limits', `a batch had ${biggest} rows with limits.batchRows ${tight.batchRows}`);
    }
  }

  // 7. Resolver: no network (router fetch counted, plus a ctx.http whose fetch throws).
  if (o.resolver) {
    const first = full.rows.find((b) => b.batch.length);
    if (first) {
      const row = first.batch[0] as { rid: RemoteId; name: string; ext?: number; loc?: RowView['loc']; num?: number; epgId?: string; archiveDays?: number };
      const view: RowView = { ref: { source: 'src_conformance0', kind: first.kind, rid: row.rid }, name: row.name, ext: row.ext ?? 0 };
      if (row.loc) view.loc = row.loc;
      let thrown = 0;
      const throwingFetch: FetchLike = () => { thrown++; return Promise.reject(new Error('conformance: resolve must not use the network')); };
      const http = createHttpRouter({ fetch: throwingFetch, canSetForbiddenHeaders: false, corsApplies: false }, { policy: { minSpacingMs: 0 } });
      inResolve = true;
      try {
        await o.resolver.resolve({ ref: view.ref, row: view }, { cfg: o.cfg, target, lessons: createLessonStore(createMemoryKv()), http, signal: never });
      } catch (_e) { /* a resolver may reject rows it cannot play; only network use is checked */ }
      await sleep(0);
      inResolve = false;
      if (thrown || requestsInResolve) fail('resolve-network', `resolve made ${thrown + requestsInResolve} network request(s)`);
    }
  }

  // 8. Secrets: redacted log, every emitted row/category/extras/episode/locator and the reports (minus template pairs).
  {
    const leak = (what: string, value: unknown): void => {
      let json = '';
      try { json = JSON.stringify(value); } catch (_e) { json = String(value); }
      const s = containsSecret(json, o.secrets);
      if (s) fail('secret-leak', `${what} contains a secret value (${mask(s)})`);
    };
    leak('log', logged);
    for (const r of allRecorders) {
      r.catErrors.forEach((m) => fail('categories', m));
      for (const b of r.rows) leak(`${b.kind} rows`, b.batch);
      leak('categories', r.cats);
      leak('extras', r.extras);
      leak('episodes', r.episodes);
      leak('checkpoints', r.checkpoints);
    }
    leak('sync reports', allReports.map((r) => ({ ...r, templates: r.templates ? r.templates.map((t) => ({ ...t, pair: undefined })) : undefined })));
  }

  if (o.mockStats) {
    try {
      const stats = (await o.mockStats()) as { maxApiConcurrent?: number };
      if (stats && typeof stats.maxApiConcurrent === 'number' && stats.maxApiConcurrent > 2) {
        fail('mock-concurrency', `mock saw ${stats.maxApiConcurrent} concurrent API requests (max 1 per lane = 2)`);
      }
    } catch (e) { fail('error', `mockStats failed: ${e instanceof Error ? e.message : String(e)}`); }
  }
  return dedupe(failures);
}

function dedupe(f: ConformanceFailure[]): ConformanceFailure[] {
  const seen = new Set<string>();
  return f.filter((x) => { const k = `${x.check}|${x.message}`; if (seen.has(k)) return false; seen.add(k); return true; });
}
