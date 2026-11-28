// Bounded list ingest (DESIGN §2.7, §2.8): per kind, sequentially, background lane, categories first. The bulk list is
// read as counted bytes through readJsonBounded (JSON.parse under the DeviceClass cap, streaming parser above it). When
// the bulk request errors (5xx incl. 512, timeout) or truncates, every category is fetched with &category_id= one at a
// time, keeping what the bulk delivered (dedupe by rid). Loop guard as OwnTV XtreamSyncer.kt:399-425.
// Rows are emitted only once every request of the kind is done: a later category can still add a category to a row
// (VOD lists carry one row per (stream, category)), and a sink packs rows when it receives them. All rows are held in
// `rows` anyway (dedupe), bounded by the admission cap, so deferring the emit costs no extra memory.
import { HttpError, isHttpError, readJsonBounded } from '@tuo/source-core';
import type {
  AbortSignalLike, CatalogSink, CatalogSinks, Category, HttpResult, LiveRow, MediaKind, MovieRow, SeriesRow, SourceContext,
  SyncOptions, SyncReport,
} from '@tuo/source-core';
import { categoriesOf, hasCategory, inCategory, liveRow, movieRow, seriesRow } from './normalize';
import type { CatIndex, J } from './normalize';

type Row = LiveRow | MovieRow | SeriesRow;
type Norm = (o: J, index: CatIndex) => Row | undefined;
type Kind = { cats: string; list: string; norm: Norm };

export const KINDS: Record<MediaKind, Kind> = {
  live: { cats: 'get_live_categories', list: 'get_live_streams', norm: liveRow },
  movie: { cats: 'get_vod_categories', list: 'get_vod_streams', norm: movieRow },
  series: { cats: 'get_series_categories', list: 'get_series', norm: seriesRow },
};

const LIST_TIMEOUT_MS = 30_000;
const PAUSE_POLL_MS = 50;
const loadStream = () => import('@tuo/source-core/json-stream');

const aborted = (): HttpError => new HttpError('aborted', 'sync aborted');
const isAbort = (e: unknown): boolean =>
  (isHttpError(e) && e.kind === 'aborted') || (!!e && (e as { kind?: unknown }).kind === 'aborted');

/** Waits while `paused()` (no request may start), honouring abort within one poll. */
async function idle(opts: SyncOptions): Promise<void> {
  for (;;) {
    if (opts.signal.aborted) throw aborted();
    if (!opts.paused()) return;
    await new Promise<void>((r) => { setTimeout(r, PAUSE_POLL_MS); });
  }
}

export interface ListApi { url(action: string, extra?: string): string; ctx: SourceContext }

export async function syncAll(api: ListApi, kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]> {
  const reports: SyncReport[] = [];
  const total = { n: 0 };
  for (const k of ['live', 'movie', 'series'] as const) {
    const sink = sinks[k] as CatalogSink<MediaKind> | undefined;
    if (kinds.indexOf(k) < 0 || !sink) continue;
    reports.push(await syncKind(api, k, sink, opts, total));
  }
  return reports;
}

async function syncKind(api: ListApi, kind: MediaKind, sink: CatalogSink<MediaKind>, opts: SyncOptions, total: { n: number }): Promise<SyncReport> {
  const { ctx } = api;
  const t0 = ctx.now();
  const K = KINDS[kind];
  const lim = opts.limits;
  const batchN = Math.max(1, Math.min(1000, lim.batchRows));
  const cap = Math.max(0, Math.min(lim.maxRows[kind], (lim.maxTotalRows === undefined ? Infinity : lim.maxTotalRows) - total.n));
  const signal: AbortSignalLike = opts.signal;
  const check = (): void => { if (signal.aborted || ctx.signal.aborted) throw aborted(); };

  const get = async (action: string, extra: string, as: 'json' | 'bytes'): Promise<HttpResult> => {
    await idle(opts);
    const url = api.url(action, extra);
    return ctx.http.for(url).get(url, { as, lane: 'background', signal, timeoutMs: LIST_TIMEOUT_MS });
  };

  // Categories first; a failure is not fatal (rows keep empty cats) but makes the report partial.
  let partial = false;
  let catsJson: unknown;
  try {
    const r = await get(K.cats, '', 'json');
    if (r.status >= 200 && r.status < 300) catsJson = r.json; else partial = true;
  } catch (e) {
    if (isAbort(e)) throw e;
    partial = true;
  }
  const { cats, index } = categoriesOf(catsJson);
  sink.categories(cats);

  // Rows by rid (provider order), merged cats; rows beyond the admission cap are only counted.
  const rows = new Map<string, Row>();
  const over = new Set<string>();
  let pending: Row[] = [];
  /** `fromCat`: index of the category a per-category request asked for; it is the row's category when the row itself
   *  names none (panels that omit category_id in per-category answers). */
  const add = (v: unknown, fromCat?: number): void => {
    if (!v || typeof v !== 'object') return;
    const row = K.norm(v as J, index);
    if (!row) return;
    if (fromCat !== undefined && !row.cats.length && !hasCategory(v as J)) row.cats = [fromCat];
    const key = String(row.rid);
    const prev = rows.get(key);
    if (prev) {
      // VOD lists carry one row per (stream, category): merge the categories into the first row.
      const pc = prev.cats as number[];
      for (const c of row.cats) if (pc.indexOf(c) < 0) pc.push(c);
      return;
    }
    if (over.has(key)) return;
    if (rows.size >= cap) { over.add(key); return; }
    rows.set(key, row);
    pending.push(row);
  };
  let emitted = 0;
  const emit = async (): Promise<void> => {
    const out = pending;
    pending = [];
    for (let i = 0; i < out.length; i += batchN) {
      check();
      const r = sink.rows(out.slice(i, i + batchN) as never);
      if (r && typeof (r as Promise<void>).then === 'function') await r;
    }
    emitted += out.length;
  };

  /** One list request: items go to `onItem`; true when the whole JSON array arrived. */
  const fetchList = async (extra: string, onItem: (v: unknown) => void): Promise<boolean> => {
    try {
      const r = await get(K.list, extra, 'bytes');
      if (r.status < 200 || r.status >= 300 || !r.body) {
        if (r.body) await r.body.cancel();
        return false;
      }
      const res = await readJsonBounded(r.body, {
        maxParseBytes: lim.jsonParseMaxBytes, hardMaxBytes: lim.hardMaxBytes, onItem, loadStream, signal,
        ...(r.contentLength !== undefined ? { contentLength: r.contentLength } : {}),
      });
      return !res.truncated;
    } catch (e) {
      if (isAbort(e) || signal.aborted) throw isAbort(e) ? e : aborted();
      ctx.log.warn('xtream: list request failed', kind, extra ? 'category' : 'bulk', e instanceof Error ? e.message : String(e));
      return false;
    }
  };

  let bulkItems = 0;
  const bulkOk = await fetchList('', (v) => { bulkItems++; add(v); });
  if (!bulkOk) {
    await sink.checkpoint(`${kind}:bulk`);
    // Per-category fallback, the category on screen first.
    const order: Category[] = cats.slice();
    const first = opts.firstCategory === undefined ? -1 : order.findIndex((c) => c.rid === opts.firstCategory);
    if (first > 0) order.unshift(order.splice(first, 1)[0] as Category);
    let fails = 0;
    for (const cat of order) {
      if (over.size) break;               // capped: no point in asking for more
      let n = 0, foreign = 0;
      const ci = index.get(cat.rid);
      const ok = await fetchList(`&category_id=${encodeURIComponent(cat.rid)}`, (v) => {
        n++;
        if (v && typeof v === 'object' && hasCategory(v as J) && !inCategory(v as J, cat.rid)) foreign++;
        add(v, ci);
      });
      await sink.checkpoint(`${kind}:${cat.rid}`);
      // The panel ignores category_id: most rows name other categories, or (OwnTV's rule) one category returns about
      // the whole bulk count and still truncates like the bulk did. A complete category answer is never compared with
      // the bulk count: after a truncated bulk that count is only the part that arrived.
      const ignored = (n > 5 && foreign * 2 > n) || (!ok && bulkItems > 0 && n >= 0.9 * bulkItems);
      if (ignored) {
        ctx.log.warn('xtream: panel ignores category_id, stopping the per-category fallback', kind);
        partial = true;
        break;
      }
      if (!ok) {
        partial = true;
        if (++fails >= 3) break;
        continue;
      }
      fails = 0;
    }
  }
  await emit();
  await sink.checkpoint(`${kind}:done`);
  total.n += emitted;
  const report: SyncReport = { kind, rows: emitted, changed: emitted, ms: ctx.now() - t0, partial };
  if (over.size) report.capped = { cap, seen: rows.size + over.size };
  ctx.log.info('xtream: synced', kind, { rows: emitted, partial, capped: !!over.size, ms: report.ms });
  return report;
}
