// List sync, one request at a time on the background lane.
// - Live: get_all_channels in one answer (R-stalker §1.5: a page has 14 rows); pages only when it gives nothing.
// - Films and series have no such call. Page 1 of every category comes first, then page 2 of each, up to a hard cap: the
//   result is a bounded part of the catalogue, reported as partial and capped.
// - A failed request rejects the sync: the app commits what a sync returns, so a list with holes would remove titles.
// - Nothing here asks for a play link.
import { HttpError, readJsonBounded } from '@monktv/source-core';
import type {
  CatalogSink, CatalogSinks, Category, LiveRow, MediaKind, MovieRow, SeriesRow, SourceContext, SyncOptions, SyncReport,
} from '@monktv/source-core';
import type { StalkerCfg } from './descriptor';
import { categoriesOf, liveRow, movieRow, pageOf, seriesRow, str, flag } from './normalize';
import type { Ctx } from './normalize';
import { isStalkerError } from './portal';
import type { J, Params, Portal } from './portal';

/** Most list pages of one sync, per kind. */
export const PAGE_CAPS = { live: 400, movie: 200, series: 200 } as const;
const LIST_TIMEOUT_MS = 30_000;
const PAUSE_POLL_MS = 50;
const loadStream = () => import('@monktv/source-core/json-stream');
const rest = (ms: number): Promise<void> => new Promise((r) => { setTimeout(r, ms); });

type Row = LiveRow | MovieRow | SeriesRow;
/** One category being read. */
interface List { cat?: Category; id: string; page: number; seen: Set<string>; total?: number; done: boolean }
interface Result { cats: Category[]; rows: Map<string, Row>; over: Set<string>; missing: number; partial: boolean }

export async function syncAll(portal: Portal, cfg: StalkerCfg, ctx: SourceContext, kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]> {
  const lim = opts.limits;
  const net = { http: ctx.http, signal: opts.signal };
  const batchN = Math.max(1, Math.min(1000, lim.batchRows));
  const wanted = (['live', 'movie', 'series'] as const).filter((k) => kinds.indexOf(k) >= 0 && sinks[k]);
  const reports: SyncReport[] = [];
  /** Shows that the portal files among the films: they belong to the series. */
  const shows: { row: J; cat?: Category }[] = [];
  let total = 0;

  const check = (): void => { if (opts.signal.aborted || ctx.signal.aborted) throw new HttpError('aborted', 'sync aborted'); };
  const turn = async (): Promise<void> => { for (check(); opts.paused(); check()) await rest(PAUSE_POLL_MS); };
  const ask = async (params: Params): Promise<unknown> => {
    await turn();
    const js = await portal.call(net, params, { lane: 'background', timeoutMs: LIST_TIMEOUT_MS });
    check();
    return js;
  };
  /** A category list; none when the portal has no such section. */
  const categories = async (type: string, action: string): Promise<{ cats: Category[]; listed: boolean }> => {
    try { return categoriesOf(await ask({ type, action })); } catch (e) {
      if (isStalkerError(e, 'STALKER_NO_DATA')) return { cats: [], listed: false };
      throw e;
    }
  };
  const context = async (): Promise<Ctx> => { await turn(); return { cfg, endpoint: (await portal.session(net)).endpoint }; };
  const result = (cats: Category[]): Result => ({ cats, rows: new Map(), over: new Set(), missing: 0, partial: false });

  const READ: Record<MediaKind, (cap: number) => Promise<Result>> = {
    async live(cap) {
      const { cats } = await categories('itv', 'get_genres');
      const c = await context();
      const res = result(cats);
      const index = new Map(cats.map((x) => [x.rid, x.order]));
      const add = (o: J): void => {
        const i = index.get(str(o.tv_genre_id) || '');
        admit(res, liveRow(o, i === undefined ? [] : [i], c), cap);
      };
      const all = await allChannels();
      if (all) await each(all, add);
      else await readPages(res, [{ id: '*', page: 0, seen: new Set(), done: false }], PAGE_CAPS.live,
        (l) => ({ type: 'itv', action: 'get_ordered_list', genre: l.id, fav: 0, force_ch_link_check: 0 }), (_l, o) => add(o));
      return res;
    },
    async movie(cap) {
      const { cats, listed } = await categories('vod', 'get_categories');
      const c = await context();
      const res = result(cats);
      await readPages(res, listsOf(cats, listed), PAGE_CAPS.movie, (l) => ordered('vod', l), (l, o) => {
        if (flag(o.is_series)) shows.push(l.cat ? { row: o, cat: l.cat } : { row: o });
        else admit(res, movieRow(o, l.cat ? [l.cat.order] : [], c), cap);
      });
      return res;
    },
    async series(cap) {
      const { cats, listed } = await categories('series', 'get_categories');
      const c = await context();
      const res = result(cats);
      await readPages(res, listsOf(cats, listed), PAGE_CAPS.series, (l) => ordered('series', l),
        (l, o) => admit(res, seriesRow(o, l.cat ? [l.cat.order] : [], c, false), cap));
      const own = new Map<string, number>();
      for (const s of shows) {
        let i: number | undefined;
        if (s.cat) {
          const rid = `v:${s.cat.rid}`;
          i = own.get(rid);
          if (i === undefined) { i = res.cats.length; own.set(rid, i); res.cats.push({ ...s.cat, rid, order: i }); }
        }
        admit(res, seriesRow(s.row, i === undefined ? [] : [i], c, true), cap);
      }
      return res;
    },
  };

  for (const kind of wanted) {
    const t0 = ctx.now();
    const cap = Math.max(0, Math.min(lim.maxRows[kind], (lim.maxTotalRows === undefined ? Infinity : lim.maxTotalRows) - total));
    const { cats, rows, over, missing, partial } = await READ[kind](cap);
    const sink = sinks[kind] as CatalogSink<MediaKind>;
    // Rows wait for the end of their kind: a later category can still add itself to one, and a sink packs what it gets.
    sink.categories(cats);
    const list = Array.from(rows.values());
    for (let i = 0; i < list.length; i += batchN) {
      check();
      await sink.rows(list.slice(i, i + batchN) as never);
      await rest(0);
    }
    check();
    await sink.checkpoint(`${kind}:done`);
    total += list.length;
    const report: SyncReport = { kind, rows: list.length, changed: list.length, ms: ctx.now() - t0, partial: partial || over.size > 0 };
    if (over.size || missing) report.capped = { cap: over.size ? cap : list.length, seen: list.length + over.size + missing };
    ctx.log.info('stalker: synced', kind, { rows: list.length, partial: report.partial, capped: !!report.capped, ms: report.ms });
    reports.push(report);
  }
  return reports;

  function admit(res: Result, row: Row | undefined, cap: number): void {
    if (!row) return;
    const key = String(row.rid), prev = res.rows.get(key);
    if (prev) { for (const i of row.cats) if (prev.cats.indexOf(i) < 0) (prev.cats as number[]).push(i); }
    else if (res.rows.size < cap) res.rows.set(key, row);
    else res.over.add(key);
  }

  function ordered(type: string, l: List): Params {
    return { type, action: 'get_ordered_list', category: l.id, sortby: 'added' };
  }

  /** One list per category, the one on screen first. Without categories the portal's `*` (all) is read, if it has the section. */
  function listsOf(cats: readonly Category[], section: boolean): List[] {
    if (!cats.length) return section ? [{ id: '*', page: 0, seen: new Set(), done: false }] : [];
    const first = cats.filter((c) => c.rid === opts.firstCategory);
    return first.concat(cats.filter((c) => c.rid !== opts.firstCategory)).map((cat) => ({ cat, id: cat.rid, page: 0, seen: new Set<string>(), done: false }));
  }

  async function each(items: readonly J[], add: (o: J) => void): Promise<void> {
    for (let i = 0; i < items.length; i++) {
      if (i && i % 500 === 0) { await rest(0); check(); }
      add(items[i]!);
    }
  }

  /** Every channel, or undefined when the portal gives no usable answer. A broken one is never used in part. */
  async function allChannels(): Promise<J[] | undefined> {
    await turn();
    const s = await portal.session(net);
    let body;
    try {
      const r = await portal.raw(net, s, { type: 'itv', action: 'get_all_channels' }, { timeoutMs: LIST_TIMEOUT_MS, maxBytes: lim.hardMaxBytes });
      body = r.body;
      if (!body) return undefined;
      const values: unknown[] = [];
      const read = await readJsonBounded(body, {
        maxParseBytes: lim.jsonParseMaxBytes, hardMaxBytes: lim.hardMaxBytes, loadStream, signal: opts.signal, onItem: (v) => { values.push(v); },
        ...(r.contentLength !== undefined ? { contentLength: r.contentLength } : {}),
      });
      const { items } = pageOf(values.find((v) => !!v && typeof v === 'object')); // `js`, beside the debug `text`
      return !read.truncated && items.length ? items : undefined;
    } catch (e) {
      check();
      // A moved portal, a cooldown or a dead network would fail every page as well.
      const kind = (e as { kind?: unknown }).kind;
      if (isStalkerError(e) || kind === 'aborted' || kind === 'cooldown' || (kind === 'network' && (e as HttpError).status === undefined)) throw e;
      ctx.log.warn('stalker: no full channel list, reading pages');
      return undefined;
    }
  }

  /** Pages of several lists in turns. Each stops at its end or at a page with nothing new, and all at `max` requests. */
  async function readPages(res: Result, lists: List[], max: number, params: (l: List) => Params, add: (l: List, o: J) => void): Promise<void> {
    let used = 0;
    for (let open = lists; open.length && used < max && !res.over.size; open = open.filter((l) => !l.done)) {
      for (const l of open) {
        if (used >= max || res.over.size) break;
        used++;
        let js: unknown = [];
        try { js = await ask({ ...params(l), p: ++l.page }); } catch (e) {
          // "No data" for one category is an empty category; for the only list it is a failure.
          if (!isStalkerError(e, 'STALKER_NO_DATA') || !l.cat) throw e;
        }
        const { items, total: n, size } = pageOf(js);
        if (n !== undefined) l.total = n;
        const before = l.seen.size;
        for (const o of items) {
          const id = str(o.id);
          if (!id || l.seen.has(id)) continue;
          l.seen.add(id);
          add(l, o);
        }
        // Nothing new: the end, or a portal that repeats its pages. A total that was not reached makes it partial.
        l.done = l.seen.size === before || (l.total !== undefined ? l.seen.size >= l.total : size !== undefined && items.length < size);
        if (l.seen.size === before && items.length) res.partial = true;
      }
    }
    for (const l of lists) {
      const left = l.total !== undefined ? Math.max(0, l.total - l.seen.size) : l.done ? 0 : 1;
      if (left) { res.partial = true; if (!l.done) res.missing += left; }
    }
  }
}
