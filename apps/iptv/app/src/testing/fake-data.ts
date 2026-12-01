// FakeDataClient: a deterministic in-memory DataClient (DESIGN §5.18) for screen tests, no worker, no network.
// Seeded PRNG (mulberry32): the same seed always yields the same catalog.
//   live   300 rows in 12 categories, 10 of them separator rows, provider numbering 1..n; EPG for 40 % of the channels
//   movie  1,200 rows in 10 categories; 15 % (180) are versions that share the TMDB id of an earlier row (reps() hides them)
//   series 200 rows in 6 categories; detail() returns seasons and episodes
// SectionView is backed by typed arrays exactly as §5.18: names in a UTF-8 blob + Uint32 offsets, Uint8 flags/ext,
// Uint32 num, CSR members/reps, precomputed Uint32 orders. Image URLs use the reserved .invalid TLD or the TMDB image
// path shape; nothing is ever fetched.
import { cleanTitle, Ext, RowFlag } from '@monktv/source-core';
import { blockedRows, lockedCategories } from '../data/access';
import type {
  AccountStatus, AddSourceResult, Category, DataClient, EpgProgram, EpgWindow, EpisodeKey, Episode, GroupPrefs, ItemKey, ItemRef, MediaKind,
  MovieDetail, ProgressEntry, RowView, SearchHit, SearchOptions, SearchResult, SectionView, Season, SeriesDetail, SortKey,
  SourceDescriptor, SourceId, SourceInput, SourceRecord, SyncStatus, TitleMatch, TitleQuery, UserState,
} from '../contracts';

export const FAKE_SOURCE_ID: SourceId = 'src_fake00000001';
export const FAKE_COUNTS = {
  live: 300, liveCategories: 12, separators: 10, epgShare: 0.4,
  movie: 1200, movieCategories: 10, movieVersions: 180,
  series: 200, seriesCategories: 6,
} as const;

export interface FakeDataOptions {
  seed?: number;
  /** Epoch ms used for EPG now/next and progress timestamps (default Date.now). */
  now?: () => number;
  /** SectionView.rev: 0 = gen 1 (raw, no 'name' order), 1 = gen 1.1 (default). */
  rev?: number;
  /** Result of addSource (default: an 'added' Xtream source). Lets settings tests render every §3 outcome. */
  addSource?: (input: SourceInput) => AddSourceResult | Promise<AddSourceResult>;
  /** Delay of every async method in ms (default 0: resolves in a microtask). */
  latencyMs?: number;
}

/** Recorded call, for assertions without spies. */
export interface FakeCall { method: string; args: readonly unknown[] }

// ── deterministic helpers ─────────────────────────────────────────────────

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Stable 32-bit hash of two integers (EPG titles, durations). */
const mix = (a: number, b: number): number => {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x7f4a7c15, 0xc2b2ae35);
  h ^= h >>> 13; h = Math.imul(h, 0x27d4eb2f); h ^= h >>> 16;
  return h >>> 0;
};

const WORDS = ['Alba', 'Notte', 'Mare', 'Sole', 'Vento', 'Fiume', 'Luna', 'Stella', 'Ombra', 'Fuoco', 'Neve', 'Pietra', 'Bosco',
  'Città', 'Strada', 'Ponte', 'Torre', 'Isola', 'Valle', 'Monte', 'Cuore', 'Tempo', 'Sogno', 'Viaggio', 'Segreto', 'Ritorno',
  'Silenzio', 'Destino', 'Orizzonte', 'Eco'];
const CH_PREFIX = ['IT:', 'UK:', 'DE:', 'FR:', 'ES:', ''];
const QUALITY = ['4K', 'FHD', 'SUB ITA', 'HEVC'];
const LIVE_CATS = ['Generalisti', 'Sport', 'News', 'Cinema', 'Bambini', 'Documentari', 'Musica', 'Intrattenimento', 'Regionali',
  'Internazionali', 'Radio', 'Adulti'];
const MOVIE_CATS = ['Azione', 'Commedia', 'Drammatico', 'Horror', 'Animazione', 'Fantascienza', 'Thriller', 'Romantico',
  'Documentario', 'Ultimi arrivi'];
const SERIES_CATS = ['Drama', 'Comedy', 'Crime', 'Sci-Fi', 'Kids', 'Docuserie'];

const enc = new TextEncoder();
const dec = new TextDecoder();
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

interface Built {
  section: SectionView;
  rid: Uint32Array;
  /** Movies: tmdb id per row (0 = none); used for version groups. */
  tmdb?: Uint32Array;
  year?: Uint16Array;
  epg?: Uint8Array;           // live: 1 = has EPG
  archiveDays?: Uint8Array;   // live
  rating10?: Uint8Array;
  added?: Uint32Array;
  folded: string[];
}

interface RawRow { name: string; cat: number; flags: number; ext: number; num: number; icon?: string; group: number; added: number; rating10: number }

/** Builds one SectionView from row arrays, with CSR categories and precomputed orders. */
function buildSection(kind: MediaKind, categories: Category[], rows: RawRow[], rev: number): { section: SectionView; folded: string[] } {
  const n = rows.length;
  // names: one UTF-8 blob + offsets
  const parts = rows.map((r) => enc.encode(r.name));
  const offsets = new Uint32Array(n + 1);
  for (let i = 0; i < n; i++) offsets[i + 1] = offsets[i]! + parts[i]!.length;
  const blob = new Uint8Array(offsets[n]!);
  for (let i = 0; i < n; i++) blob.set(parts[i]!, offsets[i]!);
  const icons = rows.map((r) => r.icon);
  const flags = new Uint8Array(n), ext = new Uint8Array(n), num = new Uint32Array(n);
  for (let i = 0; i < n; i++) { flags[i] = rows[i]!.flags; ext[i] = rows[i]!.ext; num[i] = rows[i]!.num; }
  // CSR members per category, provider order
  const counts = new Uint32Array(categories.length + 1);
  for (const r of rows) counts[r.cat + 1]!++;
  for (let c = 0; c < categories.length; c++) counts[c + 1]! += counts[c]!;
  const memberIdx = new Uint32Array(n);
  const fill = counts.slice(0, categories.length);
  for (let i = 0; i < n; i++) memberIdx[fill[rows[i]!.cat]!++] = i;
  const members = (cat: number) => memberIdx.subarray(counts[cat] ?? 0, counts[cat + 1] ?? 0);
  const repsCache = new Map<number, Uint32Array>();
  const reps = (cat: number) => {
    let r = repsCache.get(cat);
    if (!r) {
      const seen = new Set<number>();
      const out: number[] = [];
      for (const i of members(cat)) { const g = rows[i]!.group; if (!seen.has(g)) { seen.add(g); out.push(i); } }
      r = Uint32Array.from(out);
      repsCache.set(cat, r);
    }
    return r;
  };
  const folded = rows.map((r) => fold(r.name));
  const all = new Uint32Array(n).map((_, i) => i);
  const sorted = (cmp: (a: number, b: number) => number) => Uint32Array.from(Array.from(all).sort(cmp));
  const orders: Record<SortKey, Uint32Array> = {
    provider: all,
    name: sorted((a, b) => (folded[a]! < folded[b]! ? -1 : folded[a]! > folded[b]! ? 1 : a - b)),
    added: sorted((a, b) => rows[b]!.added - rows[a]!.added || a - b),
    rating: sorted((a, b) => rows[b]!.rating10 - rows[a]!.rating10 || a - b),
  };
  const catOf = new Uint16Array(n);
  for (let i = 0; i < n; i++) catOf[i] = rows[i]!.cat;
  const orderCache = new Map<string, Uint32Array>();
  const nameCache = new Map<number, string>();
  const section: SectionView = {
    kind, count: n, categories, flags, ext, num, rev,
    name(i) {
      let s = nameCache.get(i);
      if (s === undefined) {
        s = dec.decode(blob.subarray(offsets[i]!, offsets[i + 1]!));
        if (nameCache.size > 512) nameCache.clear();
        nameCache.set(i, s);
      }
      return s;
    },
    icon: (i) => icons[i],
    members,
    reps,
    order(sort, cat) {
      const key = sort === 'name' && rev < 1 ? 'provider' : sort;
      if (cat === undefined) return orders[key];
      const k = `${key}:${cat}`;
      let o = orderCache.get(k);
      if (!o) { o = orders[key].filter((i) => catOf[i] === cat); orderCache.set(k, o); }
      return o;
    },
  };
  return { section, folded };
}

function generate(seed: number, rev: number, nowSec: number): Record<MediaKind, Built> {
  const rnd = mulberry32(seed);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(rnd() * a.length)]!;
  const title = (words: number) => Array.from({ length: words }, () => pick(WORDS)).join(' ');

  // live: 12 categories × 25 rows; the first row of the first 10 categories is a separator
  const liveCats: Category[] = LIVE_CATS.map((name, i) => ({ rid: String(100 + i), name, order: i, ...(name === 'Adulti' ? { adult: true } : {}) }));
  const perCat = FAKE_COUNTS.live / FAKE_COUNTS.liveCategories;
  const liveRows: RawRow[] = [];
  const liveEpg = new Uint8Array(FAKE_COUNTS.live), liveArchive = new Uint8Array(FAKE_COUNTS.live);
  // exactly 40 % of all live rows (120) get EPG, drawn from the non-separator rows
  const epgPick = new Set<number>();
  const epgWanted = Math.round(FAKE_COUNTS.epgShare * FAKE_COUNTS.live);
  while (epgPick.size < epgWanted) {
    const i = Math.floor(rnd() * FAKE_COUNTS.live);
    if (!(i % perCat === 0 && i / perCat < FAKE_COUNTS.separators)) epgPick.add(i);
  }
  let num = 0;
  for (let c = 0; c < FAKE_COUNTS.liveCategories; c++) {
    for (let k = 0; k < perCat; k++) {
      const i = liveRows.length;
      if (k === 0 && c < FAKE_COUNTS.separators) {
        liveRows.push({ name: `----- ${LIVE_CATS[c]} -----`, cat: c, flags: RowFlag.separator | RowFlag.noEpg, ext: Ext.ts, num: 0, group: i, added: 0, rating10: 0 });
        continue;
      }
      const hasEpg = epgPick.has(i) ? 1 : 0;
      const archive = rnd() < 0.15 ? 7 : 0;
      liveEpg[i] = hasEpg; liveArchive[i] = archive;
      let flags = 0;
      if (!hasEpg) flags |= RowFlag.noEpg;
      if (archive) flags |= RowFlag.archive;
      if (liveCats[c]!.adult) flags |= RowFlag.adult;
      if (c === 10) flags |= RowFlag.radio;
      const variant = rnd() < 0.1 ? ` ${pick(['HD', 'FHD', '+1', 'HEVC'])}` : '';
      liveRows.push({
        name: `${pick(CH_PREFIX)} ${title(1 + Math.floor(rnd() * 2))} ${1 + Math.floor(rnd() * 9)}${variant}`.trim(),
        cat: c, flags, ext: rnd() < 0.7 ? Ext.ts : Ext.m3u8, num: ++num,
        ...(rnd() < 0.8 ? { icon: `https://logos.example.invalid/live/${i}.png` } : {}),
        group: i, added: 0, rating10: 0,
      });
    }
  }
  // movies: 1,200 rows, 180 version rows copy the tmdb id, title and category of an earlier base row
  const movieCats: Category[] = MOVIE_CATS.map((name, i) => ({ rid: String(200 + i), name, order: i }));
  const versionSlots = new Set<number>();
  while (versionSlots.size < FAKE_COUNTS.movieVersions) versionSlots.add(1 + Math.floor(rnd() * (FAKE_COUNTS.movie - 1)));
  const movieRows: RawRow[] = [];
  const movieTmdb = new Uint32Array(FAKE_COUNTS.movie), movieYear = new Uint16Array(FAKE_COUNTS.movie);
  const bases: number[] = [];
  for (let i = 0; i < FAKE_COUNTS.movie; i++) {
    const ext = rnd() < 0.75 ? Ext.mp4 : rnd() < 0.8 ? Ext.mkv : Ext.avi;
    const added = nowSec - Math.floor(rnd() * 400 * 86400);
    const rating10 = Math.floor(rnd() * 100);
    if (versionSlots.has(i) && bases.length) {
      const b = bases[Math.floor(rnd() * bases.length)]!;
      const base = movieRows[b]!;
      movieTmdb[i] = movieTmdb[b]!; movieYear[i] = movieYear[b]!;
      movieRows.push({ name: `${base.name} ${pick(QUALITY)}`, cat: base.cat, flags: 0, ext, num: 0, ...(base.icon ? { icon: base.icon } : {}), group: base.group, added, rating10 });
      continue;
    }
    const year = 1970 + Math.floor(rnd() * 56);
    const tmdb = rnd() < 0.85 ? 10_000 + i * 7 : 0;
    movieTmdb[i] = tmdb; movieYear[i] = year;
    bases.push(i);
    movieRows.push({
      name: `${title(1 + Math.floor(rnd() * 3))} (${year})`, cat: Math.floor(rnd() * FAKE_COUNTS.movieCategories), flags: 0, ext, num: 0,
      icon: rnd() < 0.85 ? `https://image.tmdb.org/t/p/w600_and_h900_bestv2/fake${i.toString(36)}.jpg` : `https://posters.example.invalid/movie/${i}.jpg`,
      group: i, added, rating10,
    });
  }
  // series: 200 rows
  const seriesCats: Category[] = SERIES_CATS.map((name, i) => ({ rid: String(300 + i), name, order: i }));
  const seriesRows: RawRow[] = [];
  const seriesYear = new Uint16Array(FAKE_COUNTS.series);
  for (let i = 0; i < FAKE_COUNTS.series; i++) {
    const year = 1990 + Math.floor(rnd() * 36);
    seriesYear[i] = year;
    seriesRows.push({
      name: `${title(1 + Math.floor(rnd() * 2))} (${year})`, cat: Math.floor(rnd() * FAKE_COUNTS.seriesCategories), flags: 0, ext: Ext.none, num: 0,
      icon: `https://posters.example.invalid/series/${i}.jpg`, group: i,
      added: nowSec - Math.floor(rnd() * 400 * 86400), rating10: Math.floor(rnd() * 100),
    });
  }
  const rids = (n: number, base: number) => new Uint32Array(n).map((_, i) => base + i);
  const out = {} as Record<MediaKind, Built>;
  const live = buildSection('live', liveCats, liveRows, rev);
  out.live = { ...live, rid: rids(FAKE_COUNTS.live, 1000), epg: liveEpg, archiveDays: liveArchive };
  const movie = buildSection('movie', movieCats, movieRows, rev);
  out.movie = { ...movie, rid: rids(FAKE_COUNTS.movie, 50_000), tmdb: movieTmdb, year: movieYear, rating10: Uint8Array.from(movieRows, (r) => r.rating10), added: Uint32Array.from(movieRows, (r) => r.added) };
  const series = buildSection('series', seriesCats, seriesRows, rev);
  out.series = { ...series, rid: rids(FAKE_COUNTS.series, 90_000), year: seriesYear };
  return out;
}

// ── EPG: per channel a fixed programme length and phase, so any window is O(programmes in it) ──

const SLOT_MIN = [30, 45, 60, 90, 120];
function programmesOf(ch: number, from: number, to: number): { start: number; stop: number; title: string }[] {
  const len = SLOT_MIN[mix(ch, 1) % SLOT_MIN.length]! * 60;
  const phase = (mix(ch, 2) % len);
  const out = [];
  let k = Math.floor((from - phase) / len);
  for (let start = phase + k * len; start < to; start += len, k++) {
    if (start + len <= from) continue;
    out.push({ start, stop: start + len, title: `${WORDS[mix(ch, k) % WORDS.length]} ${WORDS[mix(k, ch) % WORDS.length]}` });
  }
  return out;
}
function packWindow(chs: readonly number[], per: (ch: number) => { start: number; stop: number; title: string }[]): EpgWindow {
  const lists = chs.map(per);
  const total = lists.reduce((s, l) => s + l.length, 0);
  const w: EpgWindow = { ch: Uint32Array.from(chs), start: new Uint32Array(total), stop: new Uint32Array(total), title: [], offsets: new Uint32Array(chs.length + 1) };
  const titles: string[] = [];
  let p = 0;
  lists.forEach((l, i) => {
    for (const x of l) { w.start[p] = x.start; w.stop[p] = x.stop; titles.push(x.title); p++; }
    w.offsets[i + 1] = p;
  });
  return { ...w, title: titles };
}

// ── user state ────────────────────────────────────────────────────────────

class FakeUserState implements UserState {
  private fav = new Set<ItemKey>();
  private hist: ItemKey[] = [];
  private prog = new Map<string, ProgressEntry>();
  private marks = new Map<string, boolean>();
  private grp = new Map<SourceId, GroupPrefs>();
  private matches = new Map<string, string>();
  private pinValue: string | undefined;
  private subs = new Set<() => void>();
  constructor(private readonly delay: <T>(v: T) => Promise<T>) {}
  private changed() { for (const cb of this.subs) cb(); }
  favorites() { return [...this.fav]; }
  isFavorite(k: ItemKey) { return this.fav.has(k); }
  setFavorite(k: ItemKey, on: boolean) { if (on) this.fav.add(k); else this.fav.delete(k); this.changed(); return this.delay(undefined); }
  history() { return this.hist.slice(); }
  pushHistory(k: ItemKey) { this.hist = [k, ...this.hist.filter((x) => x !== k)].slice(0, 30); this.changed(); return this.delay(undefined); }
  progress(k: ItemKey | EpisodeKey) { return this.prog.get(k); }
  setProgress(k: ItemKey | EpisodeKey, p: ProgressEntry) { this.prog.set(k, p); this.changed(); return this.delay(undefined); }
  isWatched(k: ItemKey | EpisodeKey) {
    const m = this.marks.get(k);
    if (m !== undefined) return m;
    const p = this.prog.get(k);
    return !!p && p.dur > 0 && (p.pos >= 0.9 * p.dur || p.dur - p.pos < 120);
  }
  setWatched(keys: readonly (ItemKey | EpisodeKey)[], watched: boolean) { for (const k of keys) this.marks.set(k, watched); this.changed(); return this.delay(undefined); }
  groups(source: SourceId): GroupPrefs { return this.grp.get(source) ?? { hidden: [], renamed: {}, locked: [] }; }
  setGroups(source: SourceId, prefs: GroupPrefs) { this.grp.set(source, prefs); this.changed(); return this.delay(undefined); }
  epgMatch(source: SourceId, ch: number) { return this.matches.get(`${source}|${ch}`); }
  setEpgMatch(source: SourceId, ch: number, epgId: string | undefined) {
    if (epgId === undefined) this.matches.delete(`${source}|${ch}`); else this.matches.set(`${source}|${ch}`, epgId);
    this.changed(); return this.delay(undefined);
  }
  pin = {
    isSet: () => this.pinValue !== undefined,
    set: (pin: string) => { this.pinValue = pin; this.changed(); return this.delay(undefined); },
    verify: (pin: string) => this.delay(this.pinValue !== undefined && pin === this.pinValue),
    clear: () => { this.pinValue = undefined; this.changed(); return this.delay(undefined); },
  };
  on(cb: () => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
}

// ── the client ────────────────────────────────────────────────────────────

const fakeXtreamDescriptor: SourceDescriptor = {
  id: 'xtream', apiVersion: 1, label: 'Xtream Codes (fake)', priority: 30,
  capabilities: { kinds: ['live', 'movie', 'series'], detail: ['movie', 'series'], epg: ['xmltv-url'], catchup: true, account: true, ids: 'numeric', needs: {} },
  form: [], secrets: [], detect: () => null,
};

export class FakeDataClient implements DataClient {
  readonly calls: FakeCall[] = [];
  readonly user: UserState;
  private readonly data: Record<MediaKind, Built>;
  private readonly now: () => number;
  private records: SourceRecord[];
  private active: SourceId | undefined = FAKE_SOURCE_ID;
  private status: SyncStatus = { phase: 'idle', source: FAKE_SOURCE_ID, mode: 'primary' };
  private statusSubs = new Set<(s: SyncStatus) => void>();
  private readonly opts: FakeDataOptions;

  constructor(o: FakeDataOptions = {}) {
    this.opts = o;
    this.now = o.now ?? (() => Date.now());
    this.data = generate(o.seed ?? 1, o.rev ?? 1, Math.floor(this.now() / 1000));
    this.user = new FakeUserState(this.delay);
    this.records = [{ id: FAKE_SOURCE_ID, plugin: 'xtream', label: 'Fake provider', cfg: {}, secretsKey: 'secret:fake', mode: 'primary', addedAt: 0 }];
  }

  private delay = <T>(v: T): Promise<T> =>
    this.opts.latencyMs ? new Promise((r) => setTimeout(() => r(v), this.opts.latencyMs)) : Promise.resolve(v);
  private log(method: string, args: readonly unknown[]) { this.calls.push({ method, args }); }
  private built(source: SourceId, kind: MediaKind): Built {
    if (!this.records.some((r) => r.id === source)) throw new Error(`FakeDataClient: unknown source ${source}`);
    return this.data[kind];
  }
  private rowView(source: SourceId, kind: MediaKind, i: number): RowView {
    const b = this.built(source, kind);
    if (i < 0 || i >= b.section.count) throw new RangeError(`FakeDataClient: ${kind} row ${i} out of range`);
    const s = b.section;
    const icon = s.icon(i);
    return {
      ref: { source, kind, rid: b.rid[i]! }, name: s.name(i), ext: s.ext[i]!,
      ...(icon ? { logo: icon } : {}),
      ...(s.num && s.num[i] ? { num: s.num[i] } : {}),
      ...(b.epg?.[i] ? { epgId: `ch${i}.fake` } : {}),
      ...(b.archiveDays?.[i] ? { archiveDays: b.archiveDays[i] } : {}),
      ...(kind === 'movie' ? { containerExt: s.ext[i]! } : {}),
    };
  }
  /** indexOf at once (tests). */
  indexOfRef(ref: ItemRef): number { return this.built(ref.source, ref.kind).rid.indexOf(Number(ref.rid)); }
  indexOf(ref: ItemRef): Promise<number> { return this.delay(this.indexOfRef(ref)); }
  groupOf(source: SourceId, kind: MediaKind, idx: number): Promise<number[]> {
    this.log('groupOf', [source, kind, idx]);
    return this.delay(kind === 'movie' ? this.versionsOf(idx) : [idx]);
  }
  /** Account answers of this session (tests set them). */
  readonly accounts = new Map<SourceId, AccountStatus>();
  account(source: SourceId): AccountStatus | undefined { return this.accounts.get(source); }
  /** Version group members of a movie row (same TMDB id), provider order. */
  versionsOf(i: number): number[] {
    const t = this.data.movie.tmdb![i]!;
    if (!t) return [i];
    const out: number[] = [];
    this.data.movie.tmdb!.forEach((x, j) => { if (x === t) out.push(j); });
    return out;
  }
  /** Rows of a live channel that have EPG (40 %). */
  hasEpg(i: number): boolean { return !!this.data.live.epg![i]; }
  /** Pushes a SyncStatus to subscribers (tests). */
  emitSync(s: SyncStatus): void { this.status = s; for (const cb of this.statusSubs) cb(s); }

  sources() { return this.records.slice(); }
  activeSource() { return this.active; }
  setActiveSource(id: SourceId) { this.log('setActiveSource', [id]); this.active = id; }
  async addSource(input: SourceInput): Promise<AddSourceResult> {
    this.log('addSource', [input]);
    if (this.opts.addSource) {
      const r = await this.opts.addSource(input);
      if ('record' in r) this.active = r.record.id;       // the host activates any record it returns
      return this.delay(r);
    }
    const record: SourceRecord = { id: `src_fake${String(this.records.length + 1).padStart(8, '0')}`, plugin: 'xtream', label: 'Added (fake)', cfg: {}, secretsKey: 'secret:added', mode: 'primary', addedAt: this.now() };
    this.records.push(record);
    this.active = record.id;
    return this.delay({ status: 'added', record, upgraded: true, detection: { descriptor: fakeXtreamDescriptor, detection: { plugin: 'xtream', cfg: {}, score: 90 }, available: true }, account: { status: 'active', maxConnections: 1, activeConnections: 0 } });
  }
  removeSource(id: SourceId) {
    this.log('removeSource', [id]);
    this.records = this.records.filter((r) => r.id !== id);
    if (this.active === id) this.active = this.records[0]?.id;
    return this.delay(undefined);
  }
  section(source: SourceId, kind: MediaKind): SectionView | undefined {
    if (!this.records.some((r) => r.id === source)) return undefined;
    return this.data[kind].section;
  }
  row(source: SourceId, kind: MediaKind, i: number) { this.log('row', [source, kind, i]); return this.delay(this.rowView(source, kind, i)); }
  detail(ref: ItemRef): Promise<MovieDetail | SeriesDetail> {
    this.log('detail', [ref]);
    const i = this.indexOfRef(ref);
    if (i < 0) return Promise.reject(new Error('FakeDataClient: unknown item'));
    const rnd = mulberry32(mix(i, ref.kind === 'movie' ? 11 : 13));
    const words = (n: number) => Array.from({ length: n }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(' ');
    const cast = Array.from({ length: 4 }, () => `${words(1)} ${words(1)}`);
    if (ref.kind === 'movie') {
      const tmdb = this.data.movie.tmdb![i]!;
      return this.delay({ ref, plot: `${words(12)}.`, cast, director: `${words(1)} ${words(1)}`, genres: [words(1)], runtimeSec: (80 + Math.floor(rnd() * 70)) * 60,
        backdrops: [`https://backdrops.example.invalid/movie/${i}.jpg`], ...(tmdb ? { tmdb } : {}), containerExt: this.data.movie.section.ext[i]! });
    }
    const seasonsN = 1 + Math.floor(rnd() * 5);
    const seasons: Season[] = [];
    const episodes: Episode[] = [];
    const rid = Number(ref.rid);
    for (let s = 1; s <= seasonsN; s++) {
      const count = 6 + Math.floor(rnd() * 7);
      seasons.push({ n: s, name: `Stagione ${s}`, count });
      for (let e = 1; e <= count; e++) episodes.push({ rid: rid * 1000 + s * 100 + e, season: s, ep: e, title: words(2), ext: Ext.mp4, durationSec: (20 + Math.floor(rnd() * 40)) * 60 });
    }
    return this.delay({ ref, plot: `${words(14)}.`, cast, genres: [words(1)], backdrops: [`https://backdrops.example.invalid/series/${i}.jpg`], seasons, episodes });
  }
  /** As the worker: rows that search and matchTitles leave out unless `unlocked`. */
  private blocked(source: SourceId, kind: MediaKind, unlocked = false): Uint8Array | undefined {
    const s = this.data[kind].section;
    return unlocked ? undefined : blockedRows(s, lockedCategories(s, this.user.groups(source), false));
  }
  /** A simple version of the worker's rules (catalog-store match.ts): the section of the query's kind, equal titles after
   *  cleaning, years at most 1 apart. The fake series have no TMDB id. */
  matchTitles(qs: readonly TitleQuery[], o: { deep?: boolean; unlocked?: boolean } = {}): Promise<TitleMatch[][]> {
    this.log('matchTitles', [qs, o]);
    const source = this.active ?? FAKE_SOURCE_ID;
    return this.delay(qs.map((q) => {
      const kind = q.kind ?? 'movie', b = this.data[kind];
      const blocked = this.blocked(source, kind, o.unlocked);
      const titles = q.titles.map((t) => cleanTitle(t).title);
      const out: TitleMatch[] = [];
      for (let i = 0; i < b.section.count; i++) {
        const id = b.tmdb?.[i] ?? 0, sameId = !!id && id === q.tmdb;
        if (blocked?.[i] || (!sameId && (!o.deep || (id && q.tmdb)))) continue;
        const sameTitle = titles.indexOf(cleanTitle(b.section.name(i)).title) >= 0;
        const gap = q.year ? Math.abs(q.year - b.year![i]!) : undefined;
        if (gap !== undefined && gap > 1 ? sameId : sameId || sameTitle) {
          out.push({ source, idx: i, sure: sameTitle && (sameId ? gap === undefined || gap <= 1 : gap === 0) });
        }
      }
      return out.filter((x) => x.sure).concat(out.filter((x) => !x.sure));
    }));
  }
  search(q: string, o: SearchOptions): Promise<SearchResult> {
    this.log('search', [q, o]);
    const needle = fold(q.trim());
    const source = o.source ?? this.active ?? FAKE_SOURCE_ID;
    const kinds = o.focus && o.kinds.includes(o.focus) ? [o.focus, ...o.kinds.filter((k) => k !== o.focus)] : [...o.kinds];
    const hits: SearchHit[] = [];
    const idxs: Partial<Record<MediaKind, number[]>> = {};
    const digits = /^\d+$/.test(needle) ? Number(needle) : -1;
    for (const kind of kinds) {
      const b = this.data[kind];
      const prev = o.prev && needle.startsWith(o.prev.q) ? o.prev.idxs[kind] : undefined;
      const pool = prev ?? Array.from(b.section.order('provider'));
      const blocked = this.blocked(source, kind, o.unlocked);
      const found: number[] = [];
      for (const i of pool) {
        if ((b.section.flags[i]! & RowFlag.separator) || blocked?.[i]) continue;
        if (!needle || b.folded[i]!.includes(needle) || (digits >= 0 && b.section.num?.[i] === digits)) found.push(i);
      }
      idxs[kind] = found;
      for (const i of found.slice(0, Math.min(o.limit, 50))) hits.push({ source, kind, idx: i, score: b.folded[i]!.startsWith(needle) ? 2 : 1 });
    }
    return this.delay({ hits, token: { q: needle, source, idxs } });
  }
  epg = {
    nowNext: (source: SourceId, idx: readonly number[]): Promise<EpgWindow> => {
      this.log('epg.nowNext', [source, idx]);
      this.built(source, 'live');
      const now = Math.floor(this.now() / 1000);
      return this.delay(packWindow(idx, (ch) => {
        if (!this.hasEpg(ch)) return [];
        const cur = programmesOf(ch, now, now + 1)[0]!;
        return [cur, programmesOf(ch, cur.stop, cur.stop + 1)[0]!];
      }));
    },
    window: (source: SourceId, idx: readonly number[], from: number, to: number): Promise<EpgWindow> => {
      this.log('epg.window', [source, idx, from, to]);
      this.built(source, 'live');
      return this.delay(packWindow(idx, (ch) => (this.hasEpg(ch) ? programmesOf(ch, from, to) : [])));
    },
    archive: (ref: ItemRef): Promise<EpgProgram[]> => {
      this.log('epg.archive', [ref]);
      const i = this.indexOfRef(ref);
      const days = this.data.live.archiveDays![i] ?? 0;
      if (i < 0 || !days) return this.delay([]);
      const now = Math.floor(this.now() / 1000);
      return this.delay(programmesOf(i, now - days * 86400, now).map((p) => ({ ch: `ch${i}.fake`, ...p })));
    },
  };
  sync = {
    status: (): SyncStatus => this.status,
    refresh: (source: SourceId) => { this.log('sync.refresh', [source]); return this.delay(undefined); },
    on: (cb: (s: SyncStatus) => void) => { this.statusSubs.add(cb); return () => { this.statusSubs.delete(cb); }; },
  };
}
