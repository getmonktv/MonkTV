// A Source built on a local library: lists downloaded by sync() and kept in kv, matched locally by find(), with the
// guide from XMLTV. Kinds that have lists (Xtream, M3U) only say how to download them and how to build a stream.
import type { Format, Stream } from '@monktv/player/types';
import { SourceError } from '../types';
import type { Account, Candidate, Channel, Guide, InUse, Programme, Source, SourceEntry, TitleQuery } from '../types';
import { comparable, matchRule, tagsOf, wanted } from './match';
import type { Wanted } from './match';
import { forget, GUIDE_SHIFT, kvGet, kvGetPage, kvGetRows, kvSet, kvSetRows, memo, state } from './store';
import { abortError, childController, isAbort, pacer, raceAbort } from './util';
import { CompactGuide } from '../xmltv/guide';
import type { GuideData, TextPage } from '../xmltv/guide';

/** A live channel as stored. `url` is sealed (see core/url seal). */
export interface LiveRow extends Channel {
  /** XMLTV channel id, lowercased. */
  epg?: string;
  /** Guide shift in minutes (tvg-shift). */
  shift?: number;
  url?: string;
  headers?: Record<string, string>;
  format?: Format;
  catchup?: { type: 'default' | 'append' | 'shift'; source?: string };
}

/** A movie or an episode. `key` is the Candidate key. */
export interface VodRow {
  key: string;
  name: string;
  format: Format;
  url?: string;
  headers?: Record<string, string>;
}

export interface MovieRow extends VodRow {
  /** comparable(name).title */
  title: string;
  year?: number;
  tmdb?: number;
}

export interface EpisodeRow extends VodRow {
  season: number;
  episode: number;
}

export interface SeriesRow {
  key: string;
  name: string;
  title: string;
  year?: number;
  tmdb?: number;
  /** Changes when the provider changed the series (Xtream last_modified). */
  stamp?: string;
  /** Present when the list itself carries the episodes (M3U). */
  episodes?: EpisodeRow[];
}

export interface Lists {
  live: LiveRow[];
  movies: MovieRow[];
  series: SeriesRow[];
  /** XMLTV URLs for the guide (may hold credentials: memory only). */
  epg: string[];
}

export interface ListKind {
  /** Downloads the lists. Reports progress over its own steps and yields often. */
  lists(signal: AbortSignal, progress: (done: number, total: number) => void): Promise<Lists>;
  stream(key: string, signal: AbortSignal, catchup?: Programme): Promise<Stream>;
  /** Episodes of a series whose row carries none. */
  episodes?(row: SeriesRow, signal: AbortSignal): Promise<EpisodeRow[]>;
  setGuide?(url: string): Promise<void>;
  account?(): Promise<Account | undefined>;
  inUse?(signal: AbortSignal): Promise<InUse | undefined>;
  limited?: boolean;
}

export const loadLive = (id: string): Promise<LiveRow[] | undefined> =>
  memo(id, 'live', () => kvGetRows<LiveRow>(id, 'live'));
export const loadMovies = (id: string): Promise<MovieRow[] | undefined> =>
  memo(id, 'movies', () => kvGetRows<MovieRow>(id, 'movies'));
export const loadSeries = (id: string): Promise<SeriesRow[] | undefined> =>
  memo(id, 'series', () => kvGetRows<SeriesRow>(id, 'series'));

/** The guide is stored as a list: its head, then the programmes of each XMLTV channel. Their descriptions are the list
 *  `guideText`, one TextPage per stored page. */
type GuideHead = Omit<GuideData, 'b'>;
type GuideRow = GuideHead | GuideData['b'][number];
const TEXT = 'guideText';

async function loadGuide(id: string): Promise<GuideData | undefined> {
  const rows = await kvGetRows<GuideRow>(id, 'guide');
  // A guide stored whole, before guides were paged.
  if (!rows || !Array.isArray(rows)) return rows as GuideData | undefined;
  const head = rows[0] as GuideHead | undefined;
  if (!head) return undefined;
  return { ...head, b: rows.slice(1) as GuideData['b'] };
}

/** Rows by key (episodes included), built once per sync. */
export function rowByKey(id: string, key: string): Promise<LiveRow | VodRow | undefined> {
  return memo(id, 'keys', async () => {
    const map = new Map<string, LiveRow | VodRow>();
    for (const r of (await loadLive(id)) ?? []) map.set(r.id, r);
    for (const r of (await loadMovies(id)) ?? []) map.set(r.key, r);
    for (const s of (await loadSeries(id)) ?? []) for (const e of s.episodes ?? []) map.set(e.key, e);
    return map;
  }).then((m) => m.get(key));
}

interface TitleIndex<R> {
  rows: R[];
  byTmdb: Map<number, number[]>;
  byTitle: Map<string, number[]>;
}

async function indexOf<R extends { title: string; tmdb?: number }>(
  rows: R[],
  signal: AbortSignal,
): Promise<TitleIndex<R>> {
  const byTmdb = new Map<number, number[]>(),
    byTitle = new Map<string, number[]>();
  const add = <K>(m: Map<K, number[]>, k: K, i: number): void => {
    const l = m.get(k);
    if (l) l.push(i);
    else m.set(k, [i]);
  };
  const tick = pacer(signal);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i]!;
    if (r.tmdb) add(byTmdb, r.tmdb, i);
    if (r.title) add(byTitle, r.title, i);
    if (!(i & 1023)) await tick();
  }
  return { rows, byTmdb, byTitle };
}

/** Rows that match the query, sure ones first, provider order kept. */
function matches<R extends { title: string; tmdb?: number; year?: number }>(
  idx: TitleIndex<R>,
  w: Wanted,
): Array<{ row: R; sure: boolean }> {
  const seen = new Set<number>();
  const out: Array<{ row: R; sure: boolean; i: number }> = [];
  const check = (i: number): void => {
    if (seen.has(i)) return;
    seen.add(i);
    const row = idx.rows[i]!;
    const r = matchRule(w, { tmdb: row.tmdb || 0, title: row.title, year: row.year || 0 });
    if (r) out.push({ row, sure: r === 'sure', i });
  };
  for (const i of idx.byTmdb.get(w.tmdb) ?? []) check(i);
  w.titles.forEach((t) => {
    for (const i of idx.byTitle.get(t) ?? []) check(i);
  });
  out.sort((a, b) => Number(b.sure) - Number(a.sure) || a.i - b.i);
  return out;
}

const candidate = (r: VodRow, sure: boolean, group?: string): Candidate => {
  const c: Candidate = { key: r.key, label: r.name, format: r.format, sure };
  const tags = tagsOf(r.name);
  if (tags.length) c.tags = tags;
  if (group) c.group = group;
  return c;
};

/** Series looked at per episode query: a common title can match many provider series. */
const MAX_SERIES = 6;

export function listSource(entry: SourceEntry, kind: ListKind): Source {
  const id = entry.id;

  /** Waits for a sync that is still running when nothing was stored yet. */
  async function ready<T>(load: () => Promise<T | undefined>, signal: AbortSignal): Promise<T | undefined> {
    const v = await load();
    const running = state(id).sync;
    if (v !== undefined || !running) return v;
    await raceAbort(
      running.then(undefined, () => undefined),
      signal,
    );
    return load();
  }

  /** The stored lists, or 'not-ready' at once: waiting for a first sync would end as a timeout, an empty answer as
   *  "not found". */
  async function stored<T>(load: () => Promise<T | undefined>): Promise<T> {
    const v = await load();
    if (v === undefined) throw new SourceError('not-ready', 'The lists of this source are not downloaded yet.');
    return v;
  }

  async function find(q: TitleQuery, signal: AbortSignal): Promise<Candidate[]> {
    const w = wanted(q);
    if (q.type === 'movie') {
      const rows = await stored(() => loadMovies(id));
      const idx = await memo(id, 'movieIndex', () => indexOf(rows, new AbortController().signal));
      return matches(idx, w).map((m) => candidate(m.row, m.sure));
    }
    if (!q.season || !q.episode) return [];
    const rows = await stored(() => loadSeries(id));
    const idx = await memo(id, 'seriesIndex', () => indexOf(rows, new AbortController().signal));
    const out: Candidate[] = [];
    for (const m of matches(idx, w).slice(0, MAX_SERIES)) {
      const eps = m.row.episodes ?? (kind.episodes ? await kind.episodes(m.row, signal) : []);
      for (const e of eps)
        if (e.season === q.season && e.episode === q.episode) out.push(candidate(e, m.sure, m.row.key));
    }
    return out;
  }

  async function sync(signal: AbortSignal, progress?: (done: number, total?: number) => void): Promise<void> {
    const st = state(id);
    if (st.sync) return raceAbort(st.sync, signal);
    if (st.gone) throw abortError();
    const report = progress || (() => undefined);
    // removeSource aborts it too.
    const { controller, done } = childController(signal);
    st.stop = controller;
    signal = controller.signal;
    const run = (async () => {
      let steps = 1;
      const lists = await kind.lists(signal, (d, t) => {
        steps = t + 1;
        report(d, steps);
      });
      // A removed source refuses the write, an abort stops it between pages.
      await kvSetRows(id, 'live', lists.live, signal);
      await kvSetRows(id, 'movies', lists.movies, signal);
      await kvSetRows(id, 'series', lists.series, signal, (s) => 1 + (s.episodes ? s.episodes.length : 0));
      forget(id);
      if (lists.epg.length) {
        try {
          const { ingestGuide } = await import('../xmltv');
          const got = await ingestGuide(lists.epg, lists.live, { signal, scope: id });
          if (got) {
            const { b, ...head } = got.guide;
            // Texts first: until the guide switches too, its old one finds another stamp on them and shows none.
            await kvSetRows(id, TEXT, got.texts, signal, () => Infinity);
            const rows = ([head] as GuideRow[]).concat(b);
            await kvSetRows(id, 'guide', rows, signal, (r) => (Array.isArray(r) ? r[0].length : r.ids.length));
          }
          forget(id, 'guide');
          forget(id, 'guideObject');
        } catch (e) {
          // The lists are saved; a broken guide keeps the previous one.
          if (isAbort(e)) throw e;
        }
      }
      report(steps, steps);
    })();
    st.sync = run;
    const clear = (): void => {
      done();
      if (st.sync === run) {
        st.sync = undefined;
        st.stop = undefined;
      }
    };
    run.then(clear, clear);
    return run;
  }

  /** The user's guide shift in minutes (stored under the source, so removing it wipes it). */
  const guideShift = async (): Promise<number> => (await kvGet<number>(id, GUIDE_SHIFT)) ?? 0;

  const source: Source = {
    entry,
    find,
    stream: (key, signal, catchup) => kind.stream(key, signal, catchup),
    async channels(signal) {
      const rows = (await ready(() => loadLive(id), signal)) ?? [];
      return rows.map((r) => {
        const c: Channel = { id: r.id, name: r.name };
        if (r.number) c.number = r.number;
        if (r.logo) c.logo = r.logo;
        if (r.group) c.group = r.group;
        if (r.catchupDays) c.catchupDays = r.catchupDays;
        if (r.adult) c.adult = true;
        return c;
      });
    },
    async guide(signal): Promise<Guide | undefined> {
      const data = await ready(() => memo(id, 'guide', () => loadGuide(id)), signal);
      if (!data) return undefined;
      const text = (i: number): Promise<TextPage | undefined> =>
        kvGetPage<TextPage>(id, TEXT, i).then((rows) => (rows ? rows[0] : undefined));
      return memo(id, 'guideObject', async () => new CompactGuide(data, (await guideShift()) * 60, text));
    },
    guideShift,
    async setGuideShift(minutes) {
      const m = Math.max(-720, Math.min(720, Math.round(minutes / 30) * 30));
      await kvSet(id, GUIDE_SHIFT, m);
      forget(id, 'guideObject');
    },
    sync,
  };
  if (kind.limited) (source as { limited?: boolean }).limited = true;
  if (kind.setGuide) source.setGuide = kind.setGuide;
  if (kind.account) source.account = kind.account;
  if (kind.inUse) source.inUse = kind.inUse;
  return source;
}

/** Name → the fields find() compares. */
export function titleFields(
  name: string,
  year?: number,
  tmdb?: number,
): { title: string; year?: number; tmdb?: number } {
  const c = comparable(name);
  const out: { title: string; year?: number; tmdb?: number } = { title: c.title };
  const y = year || c.year;
  if (y) out.year = y;
  if (tmdb) out.tmdb = tmdb;
  return out;
}
