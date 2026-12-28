// The play controller: the only app code that calls playback.open. It walks the user's sources in order for a title,
// opens one candidate at a time, asks the user before opening on an account that looks full, coalesces CH± and recall
// presses into one open, and saves progress while something plays.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Catalog, Episode, Title, TitleDetail } from '@monktv/catalog';
import { StreamError, languageKey } from '@monktv/player/types';
import type {
  BrowserLimit,
  FailReason,
  Format,
  OpenResult,
  Playback,
  PlayFailure,
  Stream,
  Subtitle,
  Support,
} from '@monktv/player/types';
import type {
  Candidate,
  Channel,
  FindListener,
  FindResult,
  InUse,
  Programme,
  Source,
  TitleQuery,
} from '@monktv/sources';
import { releaseFit, releaseOf } from '@monktv/sources';
import { channelKey, stillToAir, titleKey, type LastUsed, type UserStore } from '../state/user';
import { ownOf } from '../state/addon-titles';
import { hiderOf, playOrder, withinLimits, type PickPrefs } from './pick';

/** What the UI says when playing stops; strings in play/strings.ts. 'refused-shared': refused by a source whose account
 *  allows a fixed number of streams (Source.limited), so it may be in use elsewhere; 'unknown-shared': the player could
 *  not tell such a refusal from a format it cannot read, so both are said. 'in-use': the account looked full
 *  before anything was opened, and the user chose Cancel. When a title walk opened nothing: 'unsure', only candidates
 *  that may be another title; 'not-ready', a source has not downloaded its lists yet; 'not-searched', a source could not
 *  search; 'limits', what was found is outside Settings › Playback's limits or hidden by its filters; 'nothing-found',
 *  every source searched and found nothing. */
export type PlayMessage =
  | FailReason
  | 'no-sources'
  | 'nothing-found'
  | 'unsure'
  | 'limits'
  | 'not-ready'
  | 'not-searched'
  | 'refused-shared'
  | 'unknown-shared'
  | 'in-use';

/** The message for a failure from a source with a stream limit: only one that may be a refusal names the account. */
const SHARED: Partial<Record<PlayMessage, PlayMessage>> = { refused: 'refused-shared', unknown: 'unknown-shared' };

export type Playing =
  | {
      kind: 'title';
      title: Title;
      season?: number;
      episode?: number;
      userKey: string;
      sourceId: string;
      sourceName: string;
      candidate: Candidate;
      /** It plays from the device: nothing streams. */
      saved?: boolean;
    }
  | { kind: 'channel'; channel: Channel; catchup?: Programme; userKey: string; sourceId: string; sourceName: string };

export interface PlayState {
  /** What is open (or opening, while `working`). */
  playing?: Playing;
  /** The channel CH± points at before the open (shown while the keys rest). */
  zapping?: { channel: Channel; sourceName: string };
  /** A title walk or an open is in progress. */
  working: boolean;
  /** While a title walk opens its next candidate: the one that did not play just before it (not found, a format the
   *  device cannot read, no answer), and when the next one started opening. The player says so (docs/design.md ›
   *  Trying the next source); gone with the walk. */
  retry?: { from: Playing; at: number };
  /** Why playing stopped, and what was playing (or opening) then: screens show it where that item is, and "Try again"
   *  opens it again. `detail` is the player's English diagnostic: for logs, never shown. */
  failure?: PlayStop;
  /** Waiting for the user's answer to `answer`. `working` stays true; nothing is open. */
  ask?: InUseAsk;
  /** The live channel that opened before the current one (recall, '0'). */
  previous?: { channel: Channel; sourceName: string };
  /** The title or episode the current request asks for (none for a channel, none after stop): the player's panels show
   *  it, also while it opens and `playing` is still what played before. */
  asked?: TitleRequest;
  /** What the sources found for the title (or episode) asked for last: by the walk, or by the title page's sources
   *  panel. The player's Sources panel lists it: nothing is searched again and no stream is probed to show it. */
  found?: Found;
}

interface Found {
  userKey: string;
  /** The sources asked, in the user's order (a walk may try a preferred one first). */
  sources: Source[];
  /** Per source id, once it answered. */
  results: Readonly<Record<string, FindResult>>;
}

/** The account looked full before anything was opened: the UI asks, then calls `answer`. */
interface InUseAsk {
  /** What would open (also `PlayState.playing` meanwhile). */
  item: Playing;
  active: number;
  max: number;
  /** A stream of this app from that source played less than 30 s ago: the count is probably that one. */
  recent: boolean;
}
type InUseAnswer = 'retry' | 'open' | 'cancel';

interface PlayStop {
  message: PlayMessage;
  detail?: string;
  /** In a browser: what the browser cannot do, which the apps can (the screen offers the app). */
  browser?: BrowserLimit;
  /** 'unsupported': the format the device could not decode (PlayFailure.codec), named on the screen. */
  codec?: string;
  item?: Playing;
  /** The title (and episode) the user asked for, also when no candidate was found: "Other sources" opens its page. */
  request?: TitleRequest;
}
interface TitleRequest {
  title: Title;
  season?: number;
  episode?: number;
}

type PlayOutcome = { ok: true } | { ok: false; message: PlayMessage } | { ok: false; superseded: true };

export interface EpisodeRef {
  season: number;
  episode: number;
}

/** The episode after the one playing, with the catalog's name and still for the Up Next card. */
export interface NextEpisode extends EpisodeRef {
  name?: string;
  still?: string;
  /** ISO date. */
  airDate?: string;
}

/** The episode after `ep` in the catalog: the next one of its season, else the first of the next season (episode 0 left
 *  out). Undefined after the last one, after the last special (they are outside the series' order) or when the catalog
 *  fails. Metadata only: no source is asked. */
export async function episodeAfter(
  catalog: Catalog,
  titleId: string,
  ep: EpisodeRef,
): Promise<NextEpisode | undefined> {
  const signal = new AbortController().signal;
  const of = (e: Episode, season: number): NextEpisode => ({
    season,
    episode: e.episode,
    ...(e.name ? { name: e.name } : {}),
    ...(e.still ? { still: e.still } : {}),
    ...(e.airDate ? { airDate: e.airDate } : {}),
  });
  try {
    const eps = await catalog.episodes(titleId, ep.season, signal);
    const same = eps.find((e) => e.episode === ep.episode + 1);
    if (same) return of(same, ep.season);
    if (ep.season === 0) return undefined;
    const next = await catalog.episodes(titleId, ep.season + 1, signal);
    const first = next.filter((e) => e.episode > 0).sort((a, b) => a.episode - b.episode)[0];
    return first ? of(first, ep.season + 1) : undefined;
  } catch {
    return undefined;
  }
}

/** A title or an episode kept on the device (play/downloads.ts). */
export interface SavedFile {
  source: { id: string; name: string };
  candidate: Candidate;
  stream(): Promise<Stream>;
}

export interface PlayDeps {
  playback: Pick<Playback, 'open' | 'close' | 'state' | 'subscribe'>;
  support(format: Format): Support;
  /** A page in a browser (player's `browser`): what it cannot play, the apps can. */
  browser?: boolean;
  /** Enabled sources, opened, in the user's order. */
  sources(): Promise<Source[]>;
  findAll(sources: Source[], query: TitleQuery, signal: AbortSignal, onResult: FindListener): Promise<void>;
  /** The add-ons' subtitles for a film or an episode (any source plays it): requests to add-ons, never a stream. */
  subtitles?(query: TitleQuery, signal: AbortSignal): Promise<Subtitle[]>;
  user: UserStore;
  /** Its file on the device, which plays in place of any stream. */
  saved?(userKey: string): SavedFile | undefined;
  /** Runs right before every open (stops a sync): the open asks its source nothing until it resolves. */
  beforeOpen?(): void | Promise<void>;
  catalog?(): Catalog;
  /** Settings › Playback "Warn if the account is in use". Read at every open. Default: true. */
  checkInUse?(): boolean;
  /** Settings › Playback's limits of the automatic pick and its quality filters. Read at every walk. Default: none. */
  pick?(): PickPrefs;
  /** Tests. */
  now?(): number;
}

export interface PlayController extends StoreApi<PlayState> {
  /** Plays a movie or an episode from the first source that has it: from where the user stopped, or from the start. */
  playTitle(
    title: Title | TitleDetail,
    episode?: Partial<EpisodeRef>,
    prefer?: { sourceId: string; group?: string },
    fromStart?: boolean,
  ): Promise<PlayOutcome>;
  /** The candidate the user picked on the title page. */
  playCandidate(
    source: Source,
    candidate: Candidate,
    title: Title,
    episode?: Partial<EpisodeRef>,
  ): Promise<PlayOutcome>;
  /** Opens a channel (or a past programme of it). `zap`: the channels CH± walks from it, in the order the user sees
   *  them. Without it CH± walks nothing, unless the channel is the one that plays or just failed (Try again). */
  playChannel(source: Source, channel: Channel, opt?: { zap?: ZapSource; catchup?: Programme }): Promise<PlayOutcome>;
  /** A screen that lists the channel that plays now: CH± walks its list, in the order the user sees it. */
  setZapList(list: ZapSource): void;
  /** The list CH± walks. */
  zapList(): ZapSource;
  /** CH+ (1) or CH− (−1), only while a live channel plays, opens or has just failed. False when there is nothing to zap.
   *  Opens once the keys rest; back where it started, nothing opens. */
  zap(by: 1 | -1): boolean;
  /** The previous live channel (recall, '0'), opened once the keys rest like CH±; presses in a burst go back and forth.
   *  False when no live channel plays, opens or failed, or there is no previous one. */
  recall(): boolean;
  /** Forgets the channels watched before, or only those `gone` says no longer show (their group hidden or locked, adult
   *  content hidden). */
  forget(gone?: (sourceId: string, c: Channel) => boolean): void;
  /** The user's answer to `ask`. Ignored when nothing is asked. */
  answer(a: InUseAnswer): void;
  /** What the UI says for a failure the player reported by itself (a drop): 'refused' or 'unknown' from a source with a
   *  stream limit becomes 'refused-shared' or 'unknown-shared'. */
  message(reason: FailReason): PlayMessage;
  /** The episode after the one playing, from the catalog (metadata only: nothing is searched or opened), looked up
   *  once per playback. None when it has not aired. */
  nextEpisode(): Promise<NextEpisode | undefined>;
  /** Plays the next episode, preferring the last source and release group: the normal play path, so the stream that
   *  played is closed before the next one opens. `fromCredits`: pressed over the credits, so the one left is watched. */
  playNext(fromCredits?: boolean): Promise<PlayOutcome>;
  /** Searches the enabled sources for a title or an episode into `found` (the title page's sources panel). Opens no
   *  stream. A newer search, a request for something else or stop ends it; while a walk searches, it does nothing. */
  search(title: Title | TitleDetail, episode?: Partial<EpisodeRef>): Promise<void>;
  /** The search for `userKey` is no longer shown: it ends, unless that title or episode is what is asked to play. */
  endSearch(userKey: string): void;
  stop(): Promise<void>;
  clearFailure(): void;
}

/** Providers count a closed stream for up to 17 s (measured). Within this time of our own stream from the same source, a
 *  full count is taken for that stream: it is asked again every CHECK_MS, quietly SETTLE_CHECKS times, then under the
 *  dialog until it frees or the dialog closes. Never a stream: one API call each time. */
const RECENT_MS = 30_000;
const CHECK_MS = 1000;
const SETTLE_CHECKS = 3;
/** CH± and recall presses become one open after this much rest. */
const ZAP_REST_MS = 350;
/** Progress is saved this often while something plays. */
const PROGRESS_MS = 10_000;
/** Waits `ms`, or rejects as soon as `signal` aborts. */
const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((ok, no) => {
    if (signal.aborted) return no(signal.reason);
    const timer = setTimeout(ok, ms);
    signal.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        no(signal.reason);
      },
      { once: true },
    );
  });

export type Zap = { source: Source; channel: Channel };
const same = (a: Zap, b: Zap): boolean => a.source.entry.id === b.source.entry.id && a.channel.id === b.channel.id;
/** The channels CH± walks, read as it walks them (a list of 300 000 channels is not in memory). */
interface ZapList {
  readonly length: number;
  /** The channel at `i` when it is in memory now. */
  at(i: number): Zap | undefined;
  get(i: number): Promise<Zap | undefined>;
  /** Where a source's channel is in the list, −1 when not. */
  indexOf(sourceId: string, channel: Channel): number;
}
type ZapSource = ZapList | ReadonlyArray<Zap>;
const zapListOf = (z: ZapSource): ZapList =>
  Array.isArray(z)
    ? {
        length: z.length,
        at: (i) => z[i],
        get: async (i) => z[i],
        indexOf: (sid, c) => z.findIndex((y) => y.source.entry.id === sid && y.channel.id === c.id),
      }
    : (z as ZapList);

interface Deferred<T> {
  promise: Promise<T>;
  resolve(v: T): void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

/** How long a stream waits for the add-ons' subtitles, from when they were asked. */
const SUBS_MS = 4000;

/** Every subtitle file the add-ons answered, once each (by URL): the languages in `languages` (the user's, in order of
 *  preference) first, then the rest in the add-ons' order. Nothing is left out: the sheet groups and collapses them
 *  (screens/player/tracks.ts), and a file is fetched only once chosen. */
export function orderSubtitles(all: readonly Subtitle[], languages: readonly string[]): Subtitle[] {
  const keys = languages.map(languageKey).filter((k, i, a) => !!k && a.indexOf(k) === i);
  const rank = (s: Subtitle): number => {
    const r = keys.indexOf(languageKey(s.language));
    return r < 0 ? keys.length : r;
  };
  const seen = new Set<string>();
  return all
    .filter((s) => !seen.has(s.url) && !!seen.add(s.url))
    .map((s, i) => ({ s, i, r: rank(s) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.s);
}

/** The add-ons' subtitles, each language's versions timed to the release that plays first (its group, then its cut,
 *  resolution and frame rate: `releaseFit`), the plain before SDH among equal fits; the best fit of each language says
 *  it `matches`. No fit: the add-ons' order. Languages keep their places in the list, so the player's automatic pick
 *  (its language's first) takes the best fit. */
export function timedFirst(
  subs: readonly Subtitle[],
  video: Pick<Candidate, 'label' | 'release' | 'resolution'>,
): Subtitle[] {
  const r = releaseOf(video.label);
  if (!r.type && video.release) r.type = video.release;
  if (!r.resolution && video.resolution) r.resolution = video.resolution;
  // One made for the very file (found by its hash) fits best of all.
  const fit = subs.map((x) => (x.exact ? Infinity : x.release ? releaseFit(releaseOf(x.release), r) : 0));
  const langs = new Map<string, number[]>();
  subs.forEach((x, i) => {
    const k = languageKey(x.language);
    langs.set(k, (langs.get(k) ?? []).concat(i));
  });
  const out = subs.slice();
  for (const at of langs.values()) {
    const top = Math.max(...at.map((i) => fit[i]!));
    const sorted = at
      .slice()
      .sort((a, b) => fit[b]! - fit[a]! || (fit[a] ? +!!subs[a]!.sdh - +!!subs[b]!.sdh : 0) || a - b);
    at.forEach((pos, n) => {
      const i = sorted[n]!;
      out[pos] = top > 0 && fit[i] === top ? { ...subs[i]!, matches: true } : subs[i]!;
    });
  }
  return out;
}

/** The stream with the add-ons' subtitles after its own, which say they come from its source; the add-ons' versions
 *  timed to `video` first. */
const withSubtitles = (s: Stream, extra: Subtitle[], from: string, video: Candidate): Stream => {
  if (s.live) return s;
  const own = (s.subtitles ?? []).map((x) => (x.from ? x : { ...x, from }));
  return own.length || extra.length ? { ...s, subtitles: own.concat(timedFirst(extra, video)) } : s;
};

/** A title's candidate as the item that plays. */
const titlePlaying = (
  title: Title,
  userKey: string,
  source: { id: string; name: string },
  candidate: Candidate,
  season?: number,
  episode?: number,
): Extract<Playing, { kind: 'title' }> => ({
  kind: 'title',
  title,
  userKey,
  sourceId: source.id,
  sourceName: source.name,
  candidate,
  season,
  episode,
});
/** The candidate's stream, from `startAt` unless it is live, with the add-ons' subtitles for it (`subs`; those timed to
 *  it first) and the codecs the catalog names (the player picks its engine by them, iOS). */
const titleStream =
  (source: Source, c: Candidate, subs: (c: Candidate) => Promise<Subtitle[]>, startAt: number | undefined) =>
  async (signal: AbortSignal): Promise<Stream> => {
    const [s, extra] = await Promise.all([source.stream(c.key, signal), subs(c)]);
    const codecs = { ...(c.videoCodec ? { video: c.videoCodec } : {}), ...(c.audio ? { audio: c.audio } : {}) };
    const known = c.videoCodec || c.audio ? { ...s, codecs } : s;
    return withSubtitles(startAt !== undefined && !s.live ? { ...known, startAt } : known, extra, source.entry.name, c);
  };
/** Remembers the source and candidate that played the title (`userKey`: the title or its episode). */
const rememberUsed = (user: UserStore, p: Extract<Playing, { kind: 'title' }>): LastUsed => {
  const c = p.candidate;
  const last = { sourceId: p.sourceId, key: c.key, ...(c.group ? { group: c.group } : {}) };
  user.setLastUsed(p.userKey, last, { title: p.title, season: p.season, episode: p.episode });
  return last;
};

/** What the sources are asked for a title or an episode. The title page's sources panel asks the same. */
export function queryOf(t: Title | TitleDetail, ep?: Partial<EpisodeRef>): TitleQuery {
  const aka = (t as TitleDetail).aka ?? [];
  const titles = [t.name, t.originalName].concat(aka).filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  const q: TitleQuery = { type: t.type, titles };
  if (t.tmdb !== undefined) q.tmdb = t.tmdb;
  if (t.imdb) q.imdb = t.imdb;
  if (t.year) q.year = t.year;
  const own = ownOf(t.id);
  if (own) q.own = own;
  if (ep?.season !== undefined) q.season = ep.season;
  if (ep?.episode !== undefined) q.episode = ep.episode;
  // Counted across seasons when the details give their sizes (specials, season 0, aside).
  const seasons = (t as TitleDetail).seasons;
  if (seasons && ep?.season !== undefined && ep.season >= 1 && ep.episode !== undefined) {
    const before = seasons.filter((s) => s.number >= 1 && s.number < ep.season!);
    if (before.length === ep.season - 1) q.absolute = before.reduce((n, s) => n + s.episodeCount, ep.episode);
  }
  return q;
}

export function createPlayController(d: PlayDeps): PlayController {
  const store = createStore<PlayState>(() => ({ working: false }));
  const now = d.now ?? (() => Date.now());
  /** Bumped by every new request: an older walk stops at its next step. */
  let gen = 0;
  let walk: AbortController | undefined;
  let zapList: ZapList = zapListOf([]);
  /** Where CH± or recall points while the keys rest; `zapAt` caches its index in the zap list. */
  let pending: Zap | undefined;
  let zapAt: number | undefined;
  let zapTimer: ReturnType<typeof setTimeout> | undefined;
  /** The live channel that opened last, and the one before it (a different one). */
  let cur: Zap | undefined, prev: Zap | undefined;
  /** The source of the stream that opened last, and when it last played (`recent`). */
  let held: { sourceId: string; at: number } | undefined;
  let asking: Deferred<InUseAnswer | 'superseded'> | undefined;
  /** The title asked for by the current request (none for a channel). */
  let request: TitleRequest | undefined;
  /** The search that fills `found`; it goes on after the walk opened something, so the Sources panel lists it all. */
  let search: AbortController | undefined;
  let searches = 0;
  /** Sources whose accounts allow a fixed number of streams, among those played from. */
  const limited = new Set<string>();
  const note = (s: Source): void => {
    if (s.limited) limited.add(s.entry.id);
  };

  const cancelZap = (): void => {
    if (zapTimer !== undefined) clearTimeout(zapTimer);
    zapTimer = undefined;
    pending = zapAt = undefined;
  };
  /** Ends the question: the user's answer, or 'superseded' (a new request, CH±, stop). */
  const settle = (a: InUseAnswer | 'superseded'): void => {
    const q = asking;
    if (!q) return;
    asking = undefined;
    store.setState({ ask: undefined });
    q.resolve(a);
  };
  /** Our own stream from `sourceId` played less than RECENT_MS ago: the provider may still count it. */
  const ours = (sourceId: string): boolean => !!held && held.sourceId === sourceId && now() - held.at < RECENT_MS;
  /** Asks the user about a full account. When the stream counted is likely ours, `source` is asked again every CHECK_MS
   *  while the question shows: once it frees, the question ends as Retry (the open goes on by itself). When the checks
   *  stop with the question still shown (RECENT_MS passed, or the account call failed), it says so: `recent` false,
   *  with Try again. */
  function ask(item: Playing, u: InUse, source: Source): Promise<InUseAnswer | 'superseded'> {
    settle('superseded');
    const q = (asking = deferred<InUseAnswer | 'superseded'>());
    const recent = ours(item.sourceId);
    store.setState({ ask: { item, active: u.active, max: u.max, recent } });
    if (recent && source.inUse) {
      const ctl = new AbortController();
      void q.promise.then(() => ctl.abort());
      void (async () => {
        try {
          while (asking === q && ours(item.sourceId)) {
            await pause(CHECK_MS, ctl.signal);
            const c = await source.inUse!(ctl.signal);
            if (asking === q && c && c.active < c.max) settle('retry');
          }
        } catch {
          // Answered meanwhile (aborted), or the account call failed: the same as the window passing.
        }
        const st = store.getState().ask;
        if (asking === q && st) store.setState({ ask: { ...st, recent: false } });
      })();
    }
    return q.promise;
  }
  /** A failure that may be a refusal, from a source with a stream limit (IPTV), says the account may be in use. */
  const messageOf = (m: PlayMessage): PlayMessage => {
    const st = store.getState();
    const item = st.playing ?? st.failure?.item;
    return (item && limited.has(item.sourceId) && SHARED[m]) || m;
  };
  const keyOf = (r: TitleRequest | undefined): string | undefined => r && titleKey(r.title, r.season, r.episode);
  const dropSearch = (): void => {
    search?.abort();
    search = undefined;
    if (store.getState().found) store.setState({ found: undefined });
  };
  /** One search of `list` into `found`, replacing the one before. */
  const searchFor = (
    list: Source[],
    title: Title | TitleDetail,
    ep: Partial<EpisodeRef> | undefined,
    onResult?: FindListener,
  ): Promise<void> => {
    search?.abort();
    const ctl = (search = new AbortController());
    store.setState({ found: { userKey: titleKey(title, ep?.season, ep?.episode), sources: list, results: {} } });
    return d.findAll(list, queryOf(title, ep), ctl.signal, (s, r) => {
      const f = store.getState().found;
      if (search === ctl && f) store.setState({ found: { ...f, results: { ...f.results, [s.entry.id]: r } } });
      onResult?.(s, r);
    });
  };
  /** The add-ons' subtitles for what starts now, asked at once: the stream waits for them at most SUBS_MS after
   *  they were asked, so a slow add-on never holds the video (it is usually found and opened by then). With `video`
   *  (a candidate whose add-on gave its file's hash), those made for that file. */
  const askSubtitles = (
    title: Title | TitleDetail,
    ep?: Partial<EpisodeRef>,
    video?: Candidate,
  ): Promise<Subtitle[]> => {
    if (!d.subtitles) return Promise.resolve([]);
    const ctl = new AbortController();
    const q = queryOf(title, ep);
    if (video?.videoHash) q.video = { hash: video.videoHash, ...(video.sizeBytes ? { size: video.sizeBytes } : {}) };
    const asked = d.subtitles(q, ctl.signal).catch((): Subtitle[] => []);
    const late = new Promise<Subtitle[]>((ok) =>
      setTimeout(() => {
        ctl.abort();
        ok([]);
      }, SUBS_MS),
    );
    return Promise.race([asked, late]);
  };
  /** Each candidate's subtitles: those asked at the start, and for a file whose hash its add-on gave, those made for
   *  it first (each file once). */
  const addonSubtitles = (
    title: Title | TitleDetail,
    ep?: Partial<EpisodeRef>,
  ): ((c: Candidate) => Promise<Subtitle[]>) => {
    const early = askSubtitles(title, ep);
    return (c) =>
      c.videoHash
        ? Promise.all([askSubtitles(title, ep, c), early]).then(([own, all]) =>
            own.concat(all.filter((x) => !own.some((y) => y.url === x.url))),
          )
        : early;
  };
  /** Ends what the last request started (its question, walk, search and CH± wait) and starts `req`; `patch` is the new
   *  request's state, by default working. stop() ends everything with no request and nothing working. */
  const begin = (req?: TitleRequest, patch: Partial<PlayState> = { working: true }): number => {
    settle('superseded');
    // What played keeps its position: the next open (another source, another episode) resumes it.
    saveProgress();
    // Another source of the same title or episode keeps its search; anything else ends it.
    if (!req || store.getState().found?.userKey !== keyOf(req)) dropSearch();
    request = req;
    walk?.abort();
    walk = undefined;
    cancelZap();
    // A search still waiting for the source list never starts after this request.
    ++searches;
    store.setState({ ...patch, failure: undefined, zapping: undefined, asked: req, retry: undefined });
    return ++gen;
  };
  const fail = (
    g: number,
    reason: PlayMessage,
    detail?: string,
    browser?: BrowserLimit,
    codec?: string,
  ): PlayOutcome => {
    const message = messageOf(reason);
    if (g === gen) {
      const what = store.getState().playing;
      store.setState({
        working: false,
        playing: undefined,
        retry: undefined,
        failure: { message, detail, browser, ...(codec ? { codec } : {}), item: what, request },
      });
    }
    return { ok: false, message };
  };
  const superseded = (g: number): PlayOutcome => {
    if (g === gen) store.setState({ working: false, retry: undefined });
    return { ok: false, superseded: true };
  };
  // One that would start a download on the user's service waits for the user to pick it.
  const usable = (c: Candidate): boolean => c.sure && !c.waits && (!c.format || d.support(c.format) !== 'no');
  const NO_PICK: PickPrefs = { autoMinQuality: 0, autoMaxQuality: 0, autoMaxSizeGb: 0, qualityFilters: [] };

  type Checked = OpenResult | { ok: false; cancelled: true };
  /**
   * One open of `item` from `source`. With the check on, an account whose provider counts every stream in use is asked
   * about first: nothing opens without the user's answer, and each answer is one new open. `unchecked`: the sources the
   * user chose "Open anyway" for, in this request.
   */
  async function openChecked(
    g: number,
    source: Source,
    item: Playing,
    build: (signal: AbortSignal) => Promise<Stream>,
    unchecked: Set<string>,
    retry?: PlayState['retry'],
  ): Promise<Checked> {
    let check = !!source.inUse && (d.checkInUse?.() ?? true) && !unchecked.has(source.entry.id);
    // The app shows again after hiding closed it, or a live drop is back online: the same item, where it was, through
    // the same check (the provider may still count the stream that just closed: then the user is asked).
    const again = (at: number | undefined) => {
      // Downloaded while the app was away: the same file, from the device.
      const file = item.kind === 'title' ? d.saved?.(item.userKey) : undefined;
      if (item.kind === 'title' && file?.source.id === item.sourceId && file.candidate.key === item.candidate.key)
        return void openSaved(item.title, item, file, at);
      void single(
        gen,
        item,
        source,
        at === undefined ? build : (signal) => build(signal).then((s) => ({ ...s, startAt: at })),
      );
    };
    for (;;) {
      // An object: TypeScript does not follow assignments made inside the closure.
      const seen: { full?: InUse } = {};
      reached = undefined;
      store.setState(retry ? { playing: item, retry } : { playing: item });
      const stopping = d.beforeOpen?.();
      const res = await d.playback.open(async (signal) => {
        // A sync's requests to the server have ended before this open sends its own (one at a time per server).
        await stopping;
        // A full count right after our own stream from this source is likely that stream: asked again before the user.
        for (let n = 0; check; n++) {
          const u = await source.inUse!(signal);
          if (!u || u.active < u.max) break;
          if (n >= SETTLE_CHECKS || !ours(source.entry.id)) {
            seen.full = u;
            throw new StreamError(
              'refused',
              `The provider counts ${u.active} of ${u.max} streams in use; nothing was opened`,
            );
          }
          await pause(CHECK_MS, signal);
        }
        return build(signal);
      }, again);
      if (res.ok) held = { sourceId: source.entry.id, at: now() };
      if (g !== gen || !seen.full || res.ok || 'superseded' in res) return res;
      const a = await ask(item, seen.full, source);
      if (a === 'superseded') return { ok: false, superseded: true };
      if (a === 'cancel') return { ok: false, cancelled: true };
      if (a === 'open') {
        unchecked.add(source.entry.id);
        check = false;
      }
      // 'retry': again with the check on (one API call, pressed by the user).
    }
  }

  /** The file on the device, from where the user stopped; it opens again by itself as any other (openChecked). */
  async function openSaved(
    title: Title | TitleDetail,
    ep: Partial<EpisodeRef> | undefined,
    file: SavedFile,
    startAt?: number,
  ): Promise<PlayOutcome> {
    const userKey = titleKey(title, ep?.season, ep?.episode);
    const playing = {
      ...titlePlaying(title, userKey, file.source, file.candidate, ep?.season, ep?.episode),
      saved: true,
    };
    // Said from the start: a download goes on beside it.
    const g = begin({ title, season: ep?.season, episode: ep?.episode }, { working: true, playing });
    zapList = zapListOf([]);
    const open = async (n: number, startAt: number | undefined): Promise<PlayOutcome> => {
      const { videoCodec: video, audio } = file.candidate;
      const res = await d.playback.open(
        async () => ({ ...(await file.stream()), codecs: { video, audio }, ...(startAt ? { startAt } : {}) }),
        (at) => void open(gen, at),
        true,
      );
      if (n !== gen || (!res.ok && 'superseded' in res)) return superseded(n);
      if (!res.ok) return fail(n, res.failure.reason, res.failure.detail, res.failure.browser, res.failure.codec);
      store.setState({ working: false });
      return { ok: true };
    };
    return open(g, startAt ?? d.user.resumeAt(userKey));
  }

  async function playTitle(
    title: Title | TitleDetail,
    ep?: Partial<EpisodeRef>,
    prefer?: { sourceId: string; group?: string },
    fromStart?: boolean,
  ): Promise<PlayOutcome> {
    const file = d.saved?.(titleKey(title, ep?.season, ep?.episode));
    if (file) return openSaved(title, ep, file, fromStart ? 0 : undefined);
    const g = begin({ title, season: ep?.season, episode: ep?.episode });
    zapList = zapListOf([]);
    const subs = addonSubtitles(title, ep);
    const mine = await d.sources();
    if (g !== gen) return superseded(g);
    if (!mine.length) return fail(g, 'no-sources');
    let list = mine;
    const season = ep?.season,
      episode = ep?.episode;
    const userKey = titleKey(title, season, episode);
    const last = prefer ?? d.user.get(userKey)?.last ?? d.user.get(title.id)?.last;
    if (prefer) {
      const i = list.findIndex((s) => s.entry.id === prefer.sourceId);
      if (i > 0) list = [list[i]!].concat(list.slice(0, i), list.slice(i + 1));
    }
    // null: the search ended without an answer from that source.
    const results = list.map(() => deferred<FindResult | null>());
    const ctl = new AbortController();
    walk = ctl;
    const aborted = new Promise<'aborted'>((res) => ctl.signal.addEventListener('abort', () => res('aborted')));
    // `found` keeps the user's order; the walk reads its own.
    void searchFor(mine, title, ep, (s, r) => {
      results[list.indexOf(s)]?.resolve(r);
    })
      .catch(() => undefined)
      .then(() => results.forEach((x) => x.resolve(null)));
    const startAt = fromStart ? undefined : d.user.resumeAt(userKey);
    const unchecked = new Set<string>();
    /** The candidate that did not play just before the next one opens. */
    let failed: Playing | undefined;
    let lastFailure: PlayFailure | undefined;
    /** Why nothing opened when no open failed: never "nothing found" for a source that did not search, or found
     *  something it did not play by itself. */
    const prefs = d.pick?.() ?? NO_PICK;
    const hidden = hiderOf(prefs.qualityFilters);
    let unsure = false,
      limited = false,
      unplayable = false,
      notReady = false,
      notSearched = false;
    try {
      for (let i = 0; i < list.length; i++) {
        // Source #i is tried only after its own answer, whatever the others answered meanwhile.
        const r = await Promise.race([results[i]!.promise, aborted]);
        if (g !== gen || r === 'aborted') return superseded(g);
        if (!r || !('candidates' in r)) {
          if (r && r.error.reason === 'not-ready') notReady = true;
          else notSearched = true;
          continue;
        }
        const source = list[i]!;
        note(source);
        const pickable = (c: Candidate): boolean => usable(c) && !hidden(c) && withinLimits(c, prefs);
        for (const c of r.candidates)
          if (!c.sure) unsure = true;
          else if (!usable(c)) unplayable = true;
          else if (!pickable(c)) limited = true;
        // The source's order, the last used first (its group next), a format the device only may play after the rest.
        const pin = last && last.sourceId === source.entry.id ? last : undefined;
        const cands = playOrder(r.candidates.filter(pickable), pin, d.support);
        for (const c of cands) {
          const playing = titlePlaying(title, userKey, source.entry, c, season, episode);
          const res = await openChecked(
            g,
            source,
            playing,
            titleStream(source, c, subs, startAt),
            unchecked,
            failed && { from: failed, at: now() },
          );
          if (g !== gen) return superseded(g);
          if (res.ok) {
            store.setState({ working: false, retry: undefined });
            const lastUsed = rememberUsed(d.user, playing);
            if (userKey !== title.id) d.user.setLastUsed(title.id, lastUsed, { title });
            return { ok: true };
          }
          if ('superseded' in res) return superseded(g);
          if ('cancelled' in res) return fail(g, 'in-use');
          lastFailure = res.failure;
          const reason = res.failure.reason;
          // Not found, a format it cannot read or no answer: the next candidate (no answer: the next source).
          if (reason === 'not-found' || reason === 'unsupported' || reason === 'network' || reason === 'no-peers')
            failed = playing;
          if (reason === 'not-found' || reason === 'unsupported' || reason === 'no-peers') continue;
          if (reason === 'network') break;
          // refused, unknown (maybe refused), busy, offline: never worked around.
          return fail(g, reason, res.failure.detail, res.failure.browser, res.failure.codec);
        }
      }
    } finally {
      // The search goes on: the Sources panel lists everything found.
      ctl.abort();
      if (walk === ctl) walk = undefined;
    }
    if (lastFailure) return fail(g, lastFailure.reason, lastFailure.detail, lastFailure.browser, lastFailure.codec);
    const why = limited
      ? 'limits'
      : unsure
        ? 'unsure'
        : unplayable
          ? 'unsupported'
          : notReady
            ? 'not-ready'
            : notSearched
              ? 'not-searched'
              : 'nothing-found';
    // Only formats this browser cannot read were found: the app can.
    return fail(g, why, undefined, why === 'unsupported' && d.browser ? 'format' : undefined);
  }

  async function single(
    g: number,
    playing: Playing,
    source: Source,
    build: (signal: AbortSignal) => Promise<Stream>,
    after?: () => void,
  ): Promise<PlayOutcome> {
    const res = await openChecked(g, source, playing, build, new Set());
    if (g !== gen) return superseded(g);
    if (res.ok) {
      store.setState({ working: false });
      after?.();
      return { ok: true };
    }
    if ('superseded' in res) return superseded(g);
    if ('cancelled' in res) return fail(g, 'in-use');
    return fail(g, res.failure.reason, res.failure.detail, res.failure.browser, res.failure.codec);
  }

  /** A live channel opened: it becomes the current one, and the one before it the previous. */
  function moved(t: Zap): void {
    if (cur && same(cur, t)) return;
    prev = cur;
    cur = t;
    store.setState({ previous: prev ? { channel: prev.channel, sourceName: prev.source.entry.name } : undefined });
  }

  /** One open of `t` once the keys rest: a burst of presses costs one connection. Back where it started (CH+ CH−, 0 0):
   *  nothing opens. */
  function schedule(t: Zap): void {
    if (asking) {
      // The question was about the channel being left.
      settle('superseded');
      ++gen;
    }
    pending = t;
    store.setState({ zapping: { channel: t.channel, sourceName: t.source.entry.name } });
    if (zapTimer !== undefined) clearTimeout(zapTimer);
    zapTimer = setTimeout(() => {
      zapTimer = undefined;
      const x = pending;
      pending = zapAt = undefined;
      if (!x) return;
      const st = store.getState(),
        p = st.playing;
      if (
        p &&
        !st.working &&
        !st.failure &&
        p.kind === 'channel' &&
        !p.catchup &&
        p.sourceId === x.source.entry.id &&
        p.channel.id === x.channel.id
      ) {
        store.setState({ zapping: undefined });
        return;
      }
      void openChannel(x.source, x.channel);
    }, ZAP_REST_MS);
  }

  /** The live channel that plays, opens or just failed; undefined over a film or catch-up. */
  const liveItem = (): Extract<Playing, { kind: 'channel' }> | undefined => {
    const st = store.getState();
    const p = st.playing ?? st.failure?.item;
    return p && p.kind === 'channel' && !p.catchup ? p : undefined;
  };

  const openChannel = (source: Source, channel: Channel, catchup?: Programme): Promise<PlayOutcome> => {
    const g = begin();
    note(source);
    const playing: Playing = {
      kind: 'channel',
      channel,
      userKey: channelKey(source.entry.id, channel.id),
      sourceId: source.entry.id,
      sourceName: source.entry.name,
      catchup,
    };
    return single(
      g,
      playing,
      source,
      // A panel's live link as MPEG-TS where this device plays it.
      (signal) => source.stream(channel.id, signal, { ts: d.support('ts') === 'yes', catchup }),
      () => {
        if (!catchup) moved({ source, channel });
      },
    );
  };

  // ── Progress ──
  /** This playback's lookup of the episode after it: one per playback, whatever it answers (the player, Up Next and
   *  Continue watching share it; a finale's missing next season is not asked again on every progress tick past 95 %). */
  let follow: { of: Playing; next: Promise<NextEpisode | undefined> } | undefined;
  const nextOf = (p: Playing | undefined): Promise<NextEpisode | undefined> => {
    const catalog = d.catalog?.();
    if (!p || p.kind !== 'title' || p.season === undefined || p.episode === undefined || !catalog)
      return Promise.resolve(undefined);
    if (follow?.of !== p)
      follow = { of: p, next: episodeAfter(catalog, p.title.id, { season: p.season, episode: p.episode }) };
    return follow.next;
  };
  type PlayingTitle = Extract<Playing, { kind: 'title' }>;
  /** An episode just became watched: keeps the one after it for Continue watching. */
  const followUp = (p: PlayingTitle): void => {
    const key = p.userKey;
    const e = d.user.get(key);
    if (p.season === undefined || !e || !e.watched || e.next) return;
    void nextOf(p).then((next) => {
      if (next) d.user.setNext(key, next);
    });
  };
  /** Where the title that plays is, from its first picture to its end. Kept here: once the player closed, its state is
   *  blank. None while a title opens (only where it would start is known) nor once it ended (it is watched). */
  let reached: { position: number; duration: number } | undefined;
  /** The episode left from its credits: it may play on until the next one opens, and stays watched. */
  let finished: Playing | undefined;
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  const aboutOf = (p: PlayingTitle) => ({ title: p.title, season: p.season, episode: p.episode });
  const saveProgress = (): void => {
    const p = store.getState().playing;
    if (!p || p.kind !== 'title' || p === finished || !reached || !(reached.position > 0)) return;
    d.user.setProgress(p.userKey, reached.position, reached.duration, aboutOf(p));
    followUp(p);
  };
  const setFinished = (p: PlayingTitle): void => {
    d.user.setWatched(p.userKey, true, aboutOf(p));
    followUp(p);
  };
  let wasPlaying = false;
  d.playback.subscribe((s) => {
    const playingNow = s.status === 'playing' || s.status === 'paused' || s.status === 'buffering';
    // The last stream that opened played until now (or until it stopped).
    if (held && (playingNow || wasPlaying)) held.at = now();
    wasPlaying = playingNow;
    if (s.status === 'opening' || s.status === 'ended') reached = undefined;
    // The buffering before the first picture may not know the length yet.
    else if (!s.live && playingNow && (reached || s.status !== 'buffering'))
      reached = { position: s.position, duration: s.duration };
    if (playingNow && progressTimer === undefined) progressTimer = setInterval(saveProgress, PROGRESS_MS);
    if (!playingNow && progressTimer !== undefined) {
      clearInterval(progressTimer);
      progressTimer = undefined;
      if (s.status === 'idle' || s.status === 'failed') saveProgress();
    }
    if (s.status === 'ended') {
      const p = store.getState().playing;
      if (p && p.kind === 'title') setFinished(p);
    }
  });

  // No source has an episode still to air; one with no date may be out (add-ons often give none).
  const nextEpisode = (): Promise<NextEpisode | undefined> =>
    nextOf(store.getState().playing).then((n) => (stillToAir(n?.airDate, new Date(now())) ? undefined : n));

  return Object.assign(store, {
    playTitle,
    playCandidate(source: Source, candidate: Candidate, title: Title, ep?: Partial<EpisodeRef>) {
      const season = ep?.season,
        episode = ep?.episode;
      const file = d.saved?.(titleKey(title, season, episode));
      if (file && file.source.id === source.entry.id && file.candidate.key === candidate.key)
        return openSaved(title, ep, file);
      const g = begin({ title, season, episode });
      note(source);
      zapList = zapListOf([]);
      const subs = addonSubtitles(title, ep);
      const userKey = titleKey(title, season, episode);
      const startAt = d.user.resumeAt(userKey);
      const playing = titlePlaying(title, userKey, source.entry, candidate, season, episode);
      return single(g, playing, source, titleStream(source, candidate, subs, startAt), () => {
        rememberUsed(d.user, playing);
      });
    },
    playChannel(source: Source, channel: Channel, opt: { zap?: ZapSource; catchup?: Programme } = {}) {
      const st = store.getState();
      const p = st.playing ?? st.failure?.item;
      // A new channel never walks a list another screen left behind; Try again keeps the one it had.
      const again = !!p && p.kind === 'channel' && p.sourceId === source.entry.id && p.channel.id === channel.id;
      if (opt.zap || !again) zapList = zapListOf(opt.zap ?? []);
      return openChannel(source, channel, opt.catchup);
    },
    setZapList(list: ZapSource) {
      zapList = zapListOf(list);
      // Found again in the new list.
      zapAt = undefined;
    },
    zapList: () => zapList,
    zap(by: 1 | -1) {
      const list = zapList;
      const n = list.length;
      const p = liveItem();
      // Only from a live channel: never over a film, and never from a list another screen left behind.
      if (!n || !p) return false;
      const from = pending;
      if (zapAt === undefined)
        zapAt = from ? list.indexOf(from.source.entry.id, from.channel) : list.indexOf(p.sourceId, p.channel);
      const at = ((zapAt < 0 ? (by > 0 ? -1 : 0) : zapAt) + by + n) % n;
      zapAt = at;
      const z = list.at(at);
      if (z) schedule(z);
      else {
        // Read first (a page of the list): nothing pending opens meanwhile.
        if (zapTimer !== undefined) clearTimeout(zapTimer);
        zapTimer = undefined;
        void list.get(at).then((x) => {
          // Another press came meanwhile, or (the list replaced, by a sync) none did.
          if (zapList === list ? zapAt !== at : zapAt !== undefined || zapTimer !== undefined) return;
          if (x && zapList === list) schedule(x);
          else {
            // It cannot be read: the channel that plays shows again.
            cancelZap();
            store.setState({ zapping: undefined });
          }
        });
      }
      return true;
    },
    recall() {
      if (!liveItem() || !prev || !cur) return false;
      // A burst of presses goes back and forth; the pending target decides the direction.
      const to = pending && same(pending, prev) ? cur : prev;
      zapAt = undefined;
      schedule(to);
      return true;
    },
    forget(gone: (sourceId: string, c: Channel) => boolean = () => true) {
      const left = (z: Zap | undefined): boolean => !!z && gone(z.source.entry.id, z.channel);
      if (left(cur)) cur = prev = undefined;
      else if (left(prev)) prev = undefined;
      if (!prev && store.getState().previous) store.setState({ previous: undefined });
    },
    answer: settle,
    message: messageOf,
    nextEpisode,
    async playNext(fromCredits = false) {
      const p = store.getState().playing;
      const next = await nextEpisode();
      if (!p || p.kind !== 'title' || !next) return { ok: false, message: 'nothing-found' } as PlayOutcome;
      if (fromCredits) {
        finished = p;
        setFinished(p);
      }
      return playTitle(p.title, next, { sourceId: p.sourceId, group: p.candidate.group });
    },
    async search(title: Title | TitleDetail, ep?: Partial<EpisodeRef>) {
      const n = ++searches;
      const list = await d.sources();
      // Never in place of the search a walk is reading: ending it would end the walk.
      if (n === searches && !walk) await searchFor(list, title, ep).catch(() => undefined);
    },
    endSearch(userKey: string) {
      if (store.getState().found?.userKey === userKey && keyOf(request) !== userKey) dropSearch();
    },
    async stop() {
      begin(undefined, { working: false, playing: undefined });
      await d.playback.close();
    },
    clearFailure() {
      if (store.getState().failure) store.setState({ failure: undefined });
    },
  });
}
