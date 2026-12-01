// Library sync: the user's views, then every view of a kind, page by page, one request at a time (background lane).
// - Each page is handed over (awaited) before the next request, so memory stays at one page plus the ids seen.
// - A failed request throws: the app commits whatever a sync returns, so a list with holes must never be returned.
// - Order: DateCreated then SortName, ascending, so items added during a sync come last. When the total changes between
//   pages (a removal moves the items after it one place up), the view is read once more and only new ids are emitted.
import { HttpError } from '@monktv/source-core';
import type { CatalogSink, CatalogSinks, Category, MediaKind, MovieRow, SeriesRow, SourceContext, SyncOptions, SyncReport } from '@monktv/source-core';
import { getJson, itemsOf } from './api';
import type { J } from './api';
import type { JellyfinCfg } from './descriptor';
import { movieRow, seriesRow, str } from './normalize';
import { baseOf, enc } from './resolver';

const LIST_TIMEOUT_MS = 30_000;
const PAUSE_POLL_MS = 50;
const KINDS = ['movie', 'series'] as const;
type Kind = (typeof KINDS)[number];
const SPEC = {
  movie: { type: 'Movie', view: 'movies', fields: 'ProviderIds,DateCreated', row: movieRow },
  series: { type: 'Series', view: 'tvshows', fields: 'ProviderIds,DateCreated,DateLastMediaAdded', row: seriesRow },
} as const;

/** Largest page where lists are never parsed at once (no worker: jsonParseMaxBytes 0): 500 items are about 1 MB. */
const PAGE_MAX_BYTES = 8 * 1024 * 1024;
/** Items per page: one page stays far below the parse limit of the smallest TVs. */
export const pageSize = (deviceClass: string): number => (deviceClass === 'tv-low' ? 200 : 500);

export async function syncAll(cfg: JellyfinCfg, ctx: SourceContext, kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]> {
  const wanted = KINDS.filter((k) => kinds.indexOf(k) >= 0 && sinks[k]);
  if (!wanted.length) return []; // the app's live step: nothing to ask
  const lim = opts.limits;
  const check = (): void => { if (opts.signal.aborted || ctx.signal.aborted) throw new HttpError('aborted', 'sync aborted'); };
  const get = async (path: string): Promise<J> => {
    for (check(); opts.paused(); check()) await new Promise<void>((r) => { setTimeout(r, PAUSE_POLL_MS); });
    return getJson(cfg, ctx, path, { signal: opts.signal, lane: 'background', timeoutMs: LIST_TIMEOUT_MS, maxBytes: lim.jsonParseMaxBytes || PAGE_MAX_BYTES });
  };
  const views = itemsOf(await get('/UserViews')).items;
  const reports: SyncReport[] = [];
  let total = 0;
  for (const kind of wanted) {
    const cap = Math.max(0, Math.min(lim.maxRows[kind], (lim.maxTotalRows === undefined ? Infinity : lim.maxTotalRows) - total));
    const r = await syncKind(kind, views, cap, sinks[kind] as CatalogSink<MediaKind>);
    total += r.rows;
    reports.push(r);
  }
  return reports;

  async function syncKind(kind: Kind, all: readonly J[], cap: number, sink: CatalogSink<MediaKind>): Promise<SyncReport> {
    const t0 = ctx.now();
    const spec = SPEC[kind];
    const base = baseOf(cfg);
    const batchN = Math.max(1, Math.min(1000, lim.batchRows));
    const size = pageSize(lim.deviceClass);
    // A view without a collection type is a mixed library (films and series).
    const cats: Category[] = [];
    for (const v of all) {
      const rid = str(v.Id), type = str(v.CollectionType);
      if (!rid || cats.some((c) => c.rid === rid) || (type && type.toLowerCase() !== spec.view && type.toLowerCase() !== 'unknown')) continue;
      cats.push({ rid, name: str(v.Name) || '', order: cats.length });
    }
    sink.categories(cats);
    const seen = new Set<string>(); // every id, so an item of two views is one row (in its first view)
    let rows = 0, over = 0, skipped = 0, partial = false;

    /** Reads one view; true when its total changed between pages. */
    const readView = async (cat: Category): Promise<boolean> => {
      let moved = false, last: number | undefined;
      const inView = new Set<string>();
      for (let start = 0; ;) {
        const { items, total: n } = itemsOf(await get(`/Items?ParentId=${enc(cat.rid)}&Recursive=true&IncludeItemTypes=${spec.type}`
          + `&Fields=${enc(spec.fields)}&SortBy=DateCreated,SortName&SortOrder=Ascending&EnableUserData=false&EnableImageTypes=Primary`
          + `&ImageTypeLimit=1&StartIndex=${start}&Limit=${size}`));
        if (last !== undefined && n !== undefined && n !== last) moved = true;
        if (n !== undefined) last = n;
        const batch: (MovieRow | SeriesRow)[] = [];
        const before = inView.size;
        for (const o of items) {
          const id = str(o.Id);
          if (!id) continue;
          inView.add(id);
          if (seen.has(id)) continue;
          seen.add(id);
          const row = spec.row(o, [cat.order], base);
          if (!row) skipped++;
          else if (rows + batch.length >= cap) over++;
          else batch.push(row);
        }
        for (let i = 0; i < batch.length; i += batchN) {
          check();
          const part = batch.slice(i, i + batchN);
          await sink.rows(part as never);
          rows += part.length;
        }
        await sink.checkpoint(`${kind}:${cat.rid}:${start}`);
        check();
        start += items.length;
        if (over) { over += Math.max(0, (last || 0) - start); return false; } // capped: no point in asking for more
        // The total alone never ends a list: a full page is always followed by another request.
        if (!items.length || (items.length < size && (last === undefined || start >= last))) break;
        if (inView.size === before) { partial = true; return false; } // the same page again: the server ignores StartIndex
      }
      if (last !== undefined && inView.size < last && !moved) partial = true;
      return moved;
    };

    for (const cat of cats) {
      if (over) break;
      if ((await readView(cat)) && !over && (await readView(cat))) partial = true; // still changing: the next sync settles it
    }
    const report: SyncReport = { kind, rows, changed: rows, ms: ctx.now() - t0, partial: partial || over > 0 };
    if (over) report.capped = { cap, seen: rows + over };
    ctx.log.info('jellyfin: synced', kind, { rows, skipped, partial: report.partial, capped: !!over, ms: report.ms });
    return report;
  }
}
