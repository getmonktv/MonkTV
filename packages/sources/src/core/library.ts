// A Source built on a local library: lists downloaded by sync() and kept in kv, matched locally by find(), with the
// guide from XMLTV. Kinds that have lists (Xtream, M3U) only say how to download them and how to build a stream.
import type { Format, Stream } from '@monktv/player/types';
import { SourceError } from '../types';
import type {
  Account,
  Candidate,
  MediaInfo,
  Channel,
  Guide,
  GuideFrom,
  GuideStatus,
  InUse,
  Source,
  SourceEntry,
  StreamOptions,
  SyncProgress,
  TitleQuery,
} from '../types';
import { HeadBuilder, openList, saveHead } from './channels';
import { Meter } from './progress';
import type { Counts, Stage } from './progress';
import { comparable, matchRule, wanted } from './match';
import { best, containerOfName, described, fromText } from './media';
import type { Wanted } from './match';
import {
  forget,
  GUIDE_SHIFT,
  guideScope,
  kvCurrentPage,
  kvEachPage,
  kvGet,
  kvGetPage,
  kvRowsGen,
  kvSet,
  kvSetRows,
  memo,
  PAGE,
  state,
} from './store';
import { abortError, bisect, childController, hash, isAbort, pacer, raceAbort } from './util';
import { guideRows, PagedGuide } from '../xmltv/guide';
import type { GuideData, GuideRow, TextPage } from '../xmltv/guide';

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
interface VodRow {
  key: string;
  name: string;
  format: Format;
  /** What the provider's metadata says of the video (Xtream episode info). */
  info?: MediaInfo;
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

/** Takes a downloaded list as soon as it is whole, stores it and empties it: a kind hands each list over once and keeps
 *  nothing of it, so the next one downloads without it in memory. */
export interface Save {
  (name: 'live', rows: LiveRow[]): Promise<void>;
  (name: 'movies', rows: MovieRow[]): Promise<void>;
  (name: 'series', rows: SeriesRow[]): Promise<void>;
}

/** What the guide needs of the live list, in list order, for the channels with a guide id: id, guide id, shift
 *  (minutes) and catch-up days (0 for none). */
export interface GuideChannels {
  ids: string[];
  epg: string[];
  shift: number[];
  days: number[];
}

/** A sync's guide links (they may hold credentials: memory only), where they came from, and whether the source has
 *  a guide of its own (a user's link replaces it). */
export interface GuideLinks {
  urls: string[];
  from: Exclude<GuideFrom, 'none'>;
  own: boolean;
}

export interface ListKind {
  /** The stages of its sync in order, each with its share (Meter): its downloads, the lists stored, the guide. */
  plan?: readonly Stage[];
  /** Downloads the lists, handing each to `save`, and gives the guide's links. Tells `meter` each download's stage,
   *  bytes and items found, and yields often. */
  lists(signal: AbortSignal, meter: Meter, save: Save): Promise<GuideLinks>;
  stream(key: string, signal: AbortSignal, opts?: StreamOptions): Promise<Stream>;
  /** Episodes of a series whose row carries none. */
  episodes?(row: SeriesRow, signal: AbortSignal): Promise<EpisodeRow[]>;
  /** Adds what the provider's metadata says to the films found (API calls only, never a stream; find() waits). */
  describe?(films: Candidate[], signal: AbortSignal): Promise<void>;
  setGuide?(url: string): Promise<void>;
  account?(): Promise<Account | undefined>;
  inUse?(signal: AbortSignal): Promise<InUse | undefined>;
}

/** The channels' header and pages (core/channels), kept until a sync replaces them. */
const loadLive = (id: string) => memo(id, 'live', undefined, () => openList(id));

const listeners = new Set<(sourceId: string) => void>();
/** Called when a sync has stored a source's new channel list: the one read until then can no longer read its pages
 *  (they are gone), so whoever shows channels opens the new one at once rather than at the sync's end. */
export function onChannelsChanged(fn: (sourceId: string) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** What a sync has stored, in order: each list, then all of them, then the guide. */
export type SyncStep = 'live' | 'movies' | 'series' | 'lists' | 'guide';

/** Drops what memory holds of what a sync just replaced in storage, and tells whoever shows channels. */
export function synced(id: string, step: SyncStep): void {
  if (step === 'lists') forget(id);
  else if (step === 'guide') forget(id, 'guideObject');
  else forget(id, step === 'live' ? 'live' : `${step}Index`);
  if (step === 'live') listeners.forEach((f) => f(id));
  relay?.(step);
}
let relay: ((step: SyncStep) => void) | undefined;
/** A sync worker tells the page each step (core/thread). */
export function relaySteps(f: typeof relay): void {
  relay = f;
}

/** Runs a source's sync somewhere else and settles when it has stopped there (core/thread); `here` runs it in the
 *  page instead. */
type RemoteSync = (
  entry: SourceEntry,
  signal: AbortSignal,
  progress: (p: SyncProgress) => void,
  here: () => Promise<void>,
) => Promise<void>;
let remote: RemoteSync | undefined;
let place: 'worker' | 'page' | undefined;
/** Sources whose next sync is a trial, under the page's rules: their worker reached no server, so the worker tries
 *  again and the page right after it if it still reaches none (core/thread). */
export const trials = new Set<string>();
/** Where syncs run: 'worker', 'page' (the worker failed in this run of the app), undefined where the build has no
 *  worker (native, the dev server). With a source's id, under whose rules its next sync runs: 'page' for a trial. */
export const syncPlace = (id?: string): 'worker' | 'page' | undefined =>
  place === 'worker' && id !== undefined && trials.has(id) ? 'page' : place;
export function useRemote(r: RemoteSync): void {
  remote = r;
  place = 'worker';
}
/** The worker could not sync here: the rest of this run syncs in the page. */
export function fellBack(): void {
  place = 'page';
}

/** What each download of the last sync found (core/progress Counts). */
const COUNTS = 'syncCounts';
/** What the last sync found of the guide (GuideStatus). */
const GUIDE_STATUS = 'guideStatus';

/** The guide status a sync records from its links and what came of them. A failure, or a sync with no link, keeps
 *  the earlier guide (it stays in use), so its numbers stay too. */
export function guideStatus(
  links: GuideLinks,
  got: { matched: number; until: number } | { error: GuideStatus['error'] } | undefined,
  channels: number,
  before: GuideStatus | undefined,
  at: number,
): GuideStatus {
  const out: GuideStatus = { from: links.urls.length ? links.from : 'none', own: links.own };
  if (got && 'matched' in got) out.guide = { matched: got.matched, channels, until: got.until, at };
  else {
    if (got && got.error) out.error = got.error;
    if (before?.guide) out.guide = before.guide;
  }
  return out;
}

/** The guide is stored as a list: its head, then the programmes of each XMLTV channel (xmltv/guide guideRows). Their
 *  descriptions are the list `guideText`, one TextPage per stored page. */
const TEXT = 'guideText';

/** The stored guide with the user's shift, read a page at a time (PagedGuide). */
async function loadGuide(id: string, shift: number): Promise<Guide | undefined> {
  const text = (i: number): Promise<TextPage | undefined> =>
    kvCurrentPage<TextPage>(id, TEXT, i).then((rows) => (rows ? rows[0] : undefined));
  const g = await kvRowsGen(id, 'guide');
  if (g === undefined) {
    // A guide stored whole before guides were paged: held in memory until the next sync pages it.
    const whole = await kvGet<GuideData>(id, 'guide');
    return whole && !Array.isArray(whole) && whole.b ? PagedGuide.of(whole, shift, text) : undefined;
  }
  return PagedGuide.open((i) => kvGetPage<GuideRow>(id, 'guide', g, i), shift, text);
}

/** A row's place: page * 1024 + its index in the page (a page holds at most 1000 rows). */
const SLOT = 1024;
/** Row places by a 32-bit number (a hash or a TMDB id), sorted as `number * 2^21 + place`: 8 bytes a row. 2048 pages,
 *  2 million rows, at most. */
class Lookup {
  private add_: number[] = [];
  constructor(public v = new Float64Array(0)) {}
  add(n: number, place: number): void {
    if (place < 2 ** 21) this.add_.push(n * 2 ** 21 + place);
  }
  seal(): this {
    this.v = Float64Array.from(this.add_).sort();
    this.add_ = [];
    return this;
  }
  /** The first value at or after `n`'s. */
  private first(n: number): number {
    return bisect(this.v.length, (i) => this.v[i]! < n * 2 ** 21);
  }
  /** Whether a row has `n`. */
  has(n: number): boolean {
    const i = this.first(n);
    return i < this.v.length && this.v[i]! < (n + 1) * 2 ** 21;
  }
  get(n: number): number[] {
    const v = this.v,
      to = (n + 1) * 2 ** 21,
      out: number[] = [];
    for (let i = this.first(n); i < v.length && v[i]! < to; i++) out.push(v[i]! - n * 2 ** 21);
    return out;
  }
}

type VodList = 'movies' | 'series';
/** Format of a stored index: [INDEX_V, g, tmdb count, titles count, keys count, ...their values], as float64. */
const INDEX_V = 1;

/** What Play needs to find a film or a series without keeping the list: row places by TMDB id, by title and by key
 *  (a series row by its episodes' keys), for generation `g` of the list. The rows stay in storage. A sync builds it as
 *  it writes the list and stores it (`<list>Index`, ~1 MB for 31k films), so Play never reads every page; it stays in
 *  memory until a sync replaces the list. */
class VodIndex {
  constructor(
    public g = 0,
    readonly tmdb = new Lookup(),
    readonly titles = new Lookup(),
    readonly keys = new Lookup(),
  ) {}

  /** Adds page `page` of the list `name`. */
  add(name: VodList, rows: Array<MovieRow | SeriesRow>, page: number): void {
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i]!,
        place = page * SLOT + i;
      if (r.tmdb) this.tmdb.add(r.tmdb, place);
      if (r.title) this.titles.add(hash(r.title), place);
      const eps = (r as SeriesRow).episodes;
      if (name === 'movies') this.keys.add(hash(r.key), place);
      else if (eps) for (const e of eps) this.keys.add(hash(e.key), place);
    }
  }

  /** Every page added: ready to search, for generation `g` of the list. */
  seal(g: number): this {
    this.g = g;
    this.tmdb.seal();
    this.titles.seal();
    this.keys.seal();
    return this;
  }

  bytes(): Uint8Array {
    const parts = [this.tmdb.v, this.titles.v, this.keys.v];
    const out = new Float64Array(5 + parts.reduce((n, p) => n + p.length, 0));
    out.set([INDEX_V, this.g, parts[0]!.length, parts[1]!.length, parts[2]!.length]);
    let at = 5;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return new Uint8Array(out.buffer);
  }

  static of(bytes: unknown): VodIndex | undefined {
    if (!(bytes instanceof Uint8Array) || bytes.byteLength % 8 || bytes.byteLength < 40) return undefined;
    // A copy: the stored view may not start on an 8-byte boundary.
    const v = new Float64Array(new Uint8Array(bytes).buffer);
    if (v[0] !== INDEX_V || 5 + v[2]! + v[3]! + v[4]! !== v.length) return undefined;
    const a = 5 + v[2]!,
      b = a + v[3]!;
    return new VodIndex(v[1]!, new Lookup(v.subarray(5, a)), new Lookup(v.subarray(a, b)), new Lookup(v.subarray(b)));
  }
}

function vodIndex(id: string, name: VodList): Promise<VodIndex | undefined> {
  return memo(id, `${name}Index`, undefined, async () => {
    const [stored, now] = await Promise.all([kvGet<Uint8Array>(id, `${name}Index`), kvRowsGen(id, name)]);
    const kept = VodIndex.of(stored);
    if (kept && now !== undefined && kept.g === now) return kept;
    // None stored for this list (one stored before indexes were, or a sync that stopped between): built from its pages.
    let ix = new VodIndex();
    const g = await kvEachPage<MovieRow | SeriesRow>(id, name, (rows, page) => {
      // Page 0 again: a sync replaced the list meanwhile.
      if (!page) ix = new VodIndex();
      ix.add(name, rows, page);
    });
    if (g === undefined) return undefined;
    ix.seal(g);
    // Not while a sync writes the list (it stores its own index), nor once the source is removed.
    const st = state(id);
    if (g >= 0 && !st.sync && !st.gone) await kvSet(id, `${name}Index`, ix.bytes()).catch(() => undefined);
    return ix;
  });
}

/** The rows at the places `pick` gives, in provider order, read page by page from storage; undefined when no list is
 *  stored. A sync that replaces the list meanwhile makes it look again in the new one. */
async function rowsAt<R>(
  id: string,
  name: VodList,
  pick: (ix: VodIndex) => number[],
): Promise<Array<{ row: R; place: number }> | undefined> {
  for (;;) {
    const p = vodIndex(id, name);
    const ix = await p;
    if (!ix) return undefined;
    const places = Array.from(new Set(pick(ix))).sort((a, b) => a - b);
    const out: Array<{ row: R; place: number }> = [];
    let n = -1,
      page: R[] | undefined = [];
    for (const place of places) {
      if (Math.floor(place / SLOT) !== n) {
        n = Math.floor(place / SLOT);
        page = await kvGetPage<R>(id, name, ix.g, n);
        if (!page) break;
      }
      const row = page[place % SLOT];
      if (row) out.push({ row, place });
    }
    if (page) return out;
    forget(id, `${name}Index`, p);
  }
}

async function liveByKey(id: string, key: string): Promise<LiveRow | undefined> {
  const live = await loadLive(id);
  const [pos] = live ? await live.find([key]) : [-1];
  if (pos === undefined || pos < 0) return undefined;
  const g = await kvRowsGen(id, 'live');
  const r =
    g === undefined ? undefined : (await kvGetPage<LiveRow>(id, 'live', g, Math.floor(pos / PAGE)))?.[pos % PAGE];
  return r && r.id === key ? r : undefined;
}

async function vodByKey(id: string, key: string): Promise<VodRow | undefined> {
  const h = hash(key);
  for (const m of (await rowsAt<MovieRow>(id, 'movies', (ix) => ix.keys.get(h))) ?? [])
    if (m.row.key === key) return m.row;
  for (const s of (await rowsAt<SeriesRow>(id, 'series', (ix) => ix.keys.get(h))) ?? [])
    for (const e of s.row.episodes ?? []) if (e.key === key) return e;
  return undefined;
}

/** A channel, a film or an episode by its key (Candidate key or channel id). Film and episode keys (`m:`, `e:`) look
 *  in their lists first, so their Play reads no channel index. */
export async function rowByKey(id: string, key: string): Promise<LiveRow | VodRow | undefined> {
  const order = /^[me]:/.test(key) ? [vodByKey, liveByKey] : [liveByKey, vodByKey];
  for (const look of order) {
    const r = await look(id, key);
    if (r) return r;
  }
  return undefined;
}

/** Rows that match the query, sure ones first, provider order kept. */
async function matches<R extends { title: string; tmdb?: number; year?: number }>(
  id: string,
  name: VodList,
  w: Wanted,
): Promise<Array<{ row: R; sure: boolean }>> {
  const found = await rowsAt<R>(id, name, (ix) => {
    const places = ix.tmdb.get(w.tmdb);
    w.titles.forEach((t) => {
      for (const p of ix.titles.get(hash(t))) places.push(p);
    });
    return places;
  });
  if (!found) throw new SourceError('not-ready', 'The lists of this source are not downloaded yet.');
  const out: Array<{ row: R; sure: boolean; place: number }> = [];
  for (const { row, place } of found) {
    const r = matchRule(w, { tmdb: row.tmdb || 0, title: row.title, year: row.year || 0 });
    if (r) out.push({ row, sure: r === 'sure', place });
  }
  out.sort((a, b) => Number(b.sure) - Number(a.sure) || a.place - b.place);
  return out;
}

const candidate = (r: VodRow, sure: boolean, group?: string): Candidate => {
  const c: Candidate = { key: r.key, label: r.name, format: r.format, sure };
  if (group) c.group = group;
  // The key's extension (Xtream's container_extension), else the format the link's extension gave.
  const container = containerOfName(r.key) ?? (r.format === 'other' ? undefined : r.format.toUpperCase());
  return described(c, fromText(r.name), container ? { container } : undefined, r.info);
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

  async function find(q: TitleQuery, signal: AbortSignal): Promise<Candidate[]> {
    const w = wanted(q);
    if (q.type === 'movie') {
      const films = (await matches<MovieRow>(id, 'movies', w)).map((m) => candidate(m.row, m.sure));
      if (kind.describe && films.length) await kind.describe(films, signal);
      return best(films);
    }
    if (!q.season || !q.episode) return [];
    const out: Candidate[] = [];
    for (const m of (await matches<SeriesRow>(id, 'series', w)).slice(0, MAX_SERIES)) {
      const eps = m.row.episodes ?? (kind.episodes ? await kind.episodes(m.row, signal) : []);
      for (const e of eps)
        if (e.season === q.season && e.episode === q.episode) out.push(candidate(e, m.sure, m.row.key));
    }
    return best(out);
  }

  /** The index alone, no page: find()'s rows all have the query's TMDB id or one of its names (matchRule), so none
   *  in the index means none matches. */
  async function has(q: TitleQuery): Promise<boolean | undefined> {
    const ix = await vodIndex(id, q.type === 'movie' ? 'movies' : 'series');
    if (!ix) return undefined;
    if (q.tmdb && ix.tmdb.has(q.tmdb)) return true;
    for (const t of wanted(q).titles) if (ix.titles.has(hash(t))) return true;
    return false;
  }

  async function sync(signal: AbortSignal, progress?: (p: SyncProgress) => void): Promise<void> {
    const st = state(id);
    if (st.sync) return raceAbort(st.sync, signal);
    if (st.gone) throw abortError();
    const meter = new Meter(kind.plan ?? [], progress || (() => undefined));
    // removeSource aborts it too.
    const { controller, done } = childController(signal);
    st.stop = controller;
    signal = controller.signal;
    // What memory holds of the old lists goes before the new ones download, not after: here, wherever they download.
    for (const k of ['live', 'moviesIndex', 'seriesIndex', 'guideObject']) forget(id, k);
    const here = async (): Promise<void> => {
      let chans: GuideChannels | undefined;
      /** Channels in the new list. */
      let channels = 0;
      // What the last sync found moves a download that says no length.
      meter.guess(await kvGet<Counts>(id, COUNTS));
      const tick = pacer(signal);
      const save = async (name: 'live' | VodList, rows: Array<LiveRow | MovieRow | SeriesRow>): Promise<void> => {
        meter.stage(name, true);
        meter.count(0, rows.length);
        let stored = 0;
        if (name === 'live') {
          const c: GuideChannels = (chans = { ids: [], epg: [], shift: [], days: [] });
          channels = rows.length;
          for (let i = 0; i < rows.length; i++) {
            if (!(i & 1023)) await tick();
            const r = rows[i] as LiveRow;
            if (!r.epg) continue;
            c.ids.push(r.id);
            c.epg.push(r.epg);
            c.shift.push(r.shift || 0);
            c.days.push(r.catchupDays || 0);
          }
        }
        // A removed source refuses the write, an abort stops it between pages. Films and series get their index too,
        // channels their header (core/channels), both built from the pages as they are written.
        const ix = name === 'live' ? undefined : new VodIndex();
        const head = name === 'live' ? new HeadBuilder() : undefined;
        const g = await kvSetRows<LiveRow | MovieRow | SeriesRow>(
          id,
          name,
          rows,
          signal,
          (r) => (name === 'series' ? 1 + ((r as SeriesRow).episodes?.length ?? 0) : 1),
          (page, i) => {
            if (ix) ix.add(name as VodList, page as Array<MovieRow | SeriesRow>, i);
            else for (const r of page) head!.add(r as LiveRow);
            meter.count((stored += page.length), rows.length);
          },
        );
        if (ix) await kvSet(id, `${name}Index`, ix.seal(g).bytes());
        if (head) await saveHead(id, head, g, signal);
        rows.length = 0;
        synced(id, name);
      };
      const links = await kind.lists(signal, meter, save);
      const epg = links.urls;
      synced(id, 'lists');
      let got: Parameters<typeof guideStatus>[1];
      if (epg.length && chans && !chans.ids.length) got = { error: 'unmatched' };
      if (epg.length && chans && chans.ids.length) {
        try {
          meter.stage('guide', false);
          const { ingestGuide } = await import('../xmltv');
          const g = await ingestGuide(epg, chans, { signal, scope: guideScope(id), meter });
          got = 'error' in g ? g : { matched: g.matched, until: g.until };
          if (!('error' in g)) {
            meter.stage('guide', true);
            const { rows, weight } = guideRows(g.guide);
            const total = g.texts.length + rows.length;
            let stored = 0;
            const each = (page: unknown[]): void => meter.count((stored += page.length), total);
            // Texts first: until the guide switches too, its old one finds another stamp on them and shows none.
            await kvSetRows(id, TEXT, g.texts, signal, () => Infinity, each);
            await kvSetRows(id, 'guide', rows, signal, weight, each);
          }
          synced(id, 'guide');
        } catch (e) {
          // The lists are saved; a guide that could not be stored keeps the previous one, and so does its status.
          if (isAbort(e)) throw e;
          got = undefined;
        }
      }
      // A source with no channels has no guide to speak of.
      if (channels && kind.setGuide) {
        const before = await kvGet<GuideStatus>(id, GUIDE_STATUS);
        await kvSet(id, GUIDE_STATUS, guideStatus(links, got, channels, before, Date.now()));
      } else if (await kvGet(id, GUIDE_STATUS)) await kvSet(id, GUIDE_STATUS, null);
      meter.end();
      await kvSet(id, COUNTS, meter.counts).catch(() => undefined);
    };
    // The same slots either way: ready(), wipe and a second sync of the source wait for the remote run as for this one.
    const run = remote && place === 'worker' ? remote(entry, signal, progress || (() => undefined), here) : here();
    run.then(undefined, () => meter.stop());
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
    // Every list source is an IPTV account with a stream limit.
    limited: true,
    find,
    has,
    stream: (key, signal, opts) => kind.stream(key, signal, opts),
    channels: (signal) => ready(() => loadLive(id), signal),
    guide: (signal) =>
      ready(() => memo(id, 'guideObject', undefined, async () => loadGuide(id, (await guideShift()) * 60)), signal),
    guideShift,
    async guideStatus() {
      return (await kvGet<GuideStatus | null>(id, GUIDE_STATUS)) ?? undefined;
    },
    async setGuideShift(minutes) {
      const m = Math.max(-720, Math.min(720, Math.round(minutes / 30) * 30));
      await kvSet(id, GUIDE_SHIFT, m);
      forget(id, 'guideObject');
    },
    sync,
  };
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
