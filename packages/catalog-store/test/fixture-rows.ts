// Test adapter: the w1 synthetic catalog (fixtures/iptv) → normalized hot rows, the way a source plugin would emit
// them (one row per VOD stream with all its categories, "0"/"" → undefined, separators flagged). Browser-safe: it only
// takes the catalog object (Node tests get it from fixtures/iptv/gen.mjs, the browser page from lib/catalog.mjs).
import { isSeparatorName, RowFlag } from '@monktv/source-core';
import type { CatalogSinks, Category, LiveRow, Locator, MediaKind, MovieRow, SeriesRow } from '@monktv/source-core';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Cat = any;

export const FIXTURE_PAIR = { u: 'u1', p: 'p@ss/1' };
const ENC_P = encodeURIComponent(FIXTURE_PAIR.p);
const num = (v: unknown): number | undefined => { const n = Number(v); return v === '' || v === null || v === undefined || !Number.isFinite(n) || n === 0 ? undefined : n; };
const EXT: Record<string, number> = { ts: 1, m3u8: 2, mp4: 3, mkv: 4, avi: 5 };
const extOf = (e: unknown): number => EXT[String(e)] ?? 15;

export function categoriesOf(names: readonly string[], adultFrom = Infinity): Category[] {
  return names.map((name, i) => (i >= adultFrom ? { rid: String(i + 1), name, order: i, adult: true } : { rid: String(i + 1), name, order: i }));
}

/** M3U-mode locators for one live row in five: short /U/P/ID (secret only through the template pair) or /live/U/P/ID.ts. */
export function m3uLocator(base: string, rid: number, i: number): Locator {
  if (i % 2) return { k: 'url', url: `${base}/${FIXTURE_PAIR.u}/${ENC_P}/${rid}` };
  return { k: 'url', url: `${base}/live/${FIXTURE_PAIR.u}/${ENC_P}/${rid}.ts` };
}

export interface FixtureRows { live: LiveRow[]; movie: MovieRow[]; series: SeriesRow[]; cats: Record<MediaKind, Category[]> }

export function fixtureRows(cat: Cat, o: { locators?: boolean } = {}): FixtureRows {
  const L = cat.live, V = cat.vod, S = cat.series;
  const live: LiveRow[] = [];
  for (let i = 0; i < L.count; i++) {
    const r = cat.liveRow(i);
    const row: LiveRow = { rid: r.stream_id, name: r.name, cats: r.category_id ? [Number(r.category_id) - 1] : [], num: r.num, ext: 1 };
    let flags = 0;
    if (isSeparatorName(r.name)) flags |= RowFlag.separator;
    if (Number(r.is_adult) === 1) flags |= RowFlag.adult;
    if (r.stream_type === 'radio_streams') flags |= RowFlag.radio;
    const arch = num(r.tv_archive_duration);
    if (arch) { flags |= RowFlag.archive; row.archiveDays = arch; }
    if (flags) row.flags = flags;
    if (r.stream_icon) row.logo = r.stream_icon;
    if (r.epg_channel_id) row.epgId = r.epg_channel_id;
    if (o.locators && i % 5 === 0) row.loc = m3uLocator(cat.base, r.stream_id, i);
    else if (o.locators) row.loc = { k: 'tpl', tpl: 1, id: r.stream_id, ext: 1 };
    live.push(row);
  }
  const movie: MovieRow[] = [];
  for (let j = 0; j < V.unique + V.adultRows; j++) {
    const r = cat.vodRow(j, 0);
    const row: MovieRow = { rid: r.stream_id, name: r.name, cats: (r.category_ids as number[]).map((c) => c - 1), ext: extOf(r.container_extension) };
    if (r.stream_icon) row.poster = r.stream_icon;
    const y = num(r.year); if (y) row.year = y;
    const rt = num(r.rating); if (rt) row.rating10 = Math.round(rt * 10);
    const t = num(r.tmdb); if (t) row.tmdb = t;
    const a = num(r.added); if (a) row.added = a;
    if (Number(r.is_adult) === 1) row.flags = RowFlag.adult;
    movie.push(row);
  }
  const series: SeriesRow[] = [];
  for (let s = 0; s < S.count; s++) {
    const r = cat.seriesRow(s);
    const row: SeriesRow = { rid: r.series_id, name: r.name, cats: (r.category_ids as number[]).map((c) => c - 1) };
    if (r.cover) row.cover = r.cover;
    const y = num(String(r.release_date).slice(0, 4)); if (y) row.year = y;
    const rt = num(r.rating); if (rt) row.rating10 = Math.round(rt * 10);
    const t = num(r.tmdb); if (t) row.tmdb = t;
    const u = num(r.last_modified); if (u) row.updated = u;
    series.push(row);
  }
  return {
    live, movie, series,
    cats: {
      live: categoriesOf(L.catNames, L.catNames.length - (L.adultRows ? 2 : 0)),
      movie: categoriesOf(V.catNames, V.catNames.length - (V.adultRows ? 2 : 0)),
      series: categoriesOf(S.catNames),
    },
  };
}

/** Feeds rows to sinks in batches of ≤ 1,000 (the plugin contract). */
export async function feed(sinks: CatalogSinks, fx: FixtureRows, kinds: readonly MediaKind[] = ['live', 'movie', 'series']): Promise<void> {
  for (const k of kinds) {
    const sink = sinks[k] as { categories(c: readonly Category[]): void; rows(b: readonly unknown[]): void | Promise<void> } | undefined;
    if (!sink) continue;
    sink.categories(fx.cats[k]);
    const rows = fx[k] as unknown[];
    for (let i = 0; i < rows.length; i += 1000) await sink.rows(rows.slice(i, i + 1000));
  }
}
