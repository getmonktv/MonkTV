// The play controller: the only app code that calls playback.open. It walks the user's sources in order for a title,
// opens one candidate at a time, coalesces CH± presses into one open, and saves progress while something plays.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Catalog, Title, TitleDetail } from '@monktv/catalog';
import type { FailReason, Format, OpenResult, Playback, PlaybackState, Stream, Support } from '@monktv/player/types';
import type { Candidate, Channel, FindListener, FindResult, Programme, Source, TitleQuery } from '@monktv/sources';
import { channelKey, titleKey, type UserStore } from '../state/user';

/** What the UI says when playing stops; strings in play/strings.ts. 'refused-shared': refused by a source whose account
 *  allows a fixed number of streams (Source.limited), so it may be in use elsewhere. */
export type PlayMessage = FailReason | 'no-sources' | 'nothing-found' | 'refused-shared';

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
    }
  | { kind: 'channel'; channel: Channel; catchup?: Programme; userKey: string; sourceId: string; sourceName: string };

export interface PlayState {
  /** What is open (or opening, while `working`). */
  playing?: Playing;
  /** The channel CH± points at before the open (shown while the keys rest). */
  zapping?: { channel: Channel; sourceName: string };
  /** A title walk or an open is in progress. */
  working: boolean;
  /** Why playing stopped, and what was playing (or opening) then: screens show it where that item is, and "Try again"
   *  opens it again. `detail` is the player's English diagnostic: for logs, never shown. */
  failure?: PlayFailure;
}

export interface PlayFailure {
  message: PlayMessage;
  detail?: string;
  item?: Playing;
  /** The title (and episode) the user asked for, also when no candidate was found: "Other sources" opens its page. */
  request?: TitleRequest;
}
export interface TitleRequest {
  title: Title;
  season?: number;
  episode?: number;
}

export type PlayOutcome = { ok: true } | { ok: false; message: PlayMessage } | { ok: false; superseded: true };

export interface EpisodeRef {
  season: number;
  episode: number;
}

export interface PlayDeps {
  playback: Pick<Playback, 'open' | 'close' | 'state' | 'subscribe'>;
  support(format: Format): Support;
  /** Enabled sources, opened, in the user's order. */
  sources(): Promise<Source[]>;
  findAll(sources: Source[], query: TitleQuery, signal: AbortSignal, onResult: FindListener): Promise<void>;
  user: UserStore;
  /** Runs right before every open (stops a sync). */
  beforeOpen?(): void;
  catalog?(): Catalog;
  zapRestMs?: number;
  progressMs?: number;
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
  playChannel(source: Source, channel: Channel, catchup?: Programme): Promise<PlayOutcome>;
  /** The channels CH± walks, in the order the user sees them. A title play clears it. */
  setZapList(list: ReadonlyArray<{ source: Source; channel: Channel }>): void;
  /** CH+ (1) or CH− (−1), only while a live channel plays, opens or has just failed. False when there is nothing to zap. */
  zap(by: 1 | -1): boolean;
  /** The episode after the one playing, from the catalog. */
  nextEpisode(): Promise<EpisodeRef | undefined>;
  /** Plays the next episode, preferring the last source and release group. */
  playNext(): Promise<PlayOutcome>;
  stop(): Promise<void>;
  clearFailure(): void;
}

const IDLE: readonly PlaybackState['status'][] = ['idle', 'ended', 'failed'];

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

/** What the sources are asked for a title or an episode. The title page's sources panel asks the same. */
export function queryOf(t: Title | TitleDetail, ep?: Partial<EpisodeRef>): TitleQuery {
  const aka = (t as TitleDetail).aka ?? [];
  const titles = [t.name, t.originalName].concat(aka).filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  const q: TitleQuery = { type: t.type, titles };
  if (t.tmdb !== undefined) q.tmdb = t.tmdb;
  if (t.imdb) q.imdb = t.imdb;
  if (t.year) q.year = t.year;
  if (ep?.season !== undefined) q.season = ep.season;
  if (ep?.episode !== undefined) q.episode = ep.episode;
  return q;
}

export function createPlayController(d: PlayDeps): PlayController {
  const store = createStore<PlayState>(() => ({ working: false }));
  const zapRestMs = d.zapRestMs ?? 350;
  const progressMs = d.progressMs ?? 10000;
  /** Bumped by every new request: an older walk stops at its next step. */
  let gen = 0;
  let walk: AbortController | undefined;
  let zapList: ReadonlyArray<{ source: Source; channel: Channel }> = [];
  let zapAt: number | undefined;
  let zapTimer: ReturnType<typeof setTimeout> | undefined;
  /** The title asked for by the current request (none for a channel). */
  let request: TitleRequest | undefined;
  /** Sources whose accounts allow a fixed number of streams, among those played from. */
  const limited = new Set<string>();
  const note = (s: Source): void => {
    if (s.limited) limited.add(s.entry.id);
  };

  const cancelZap = (): void => {
    if (zapTimer !== undefined) clearTimeout(zapTimer);
    zapTimer = undefined;
    zapAt = undefined;
  };
  const begin = (req?: TitleRequest): number => {
    request = req;
    walk?.abort();
    walk = undefined;
    cancelZap();
    store.setState({ working: true, failure: undefined, zapping: undefined });
    return ++gen;
  };
  const fail = (g: number, reason: PlayMessage, detail?: string): PlayOutcome => {
    const item = store.getState().playing;
    const message: PlayMessage = reason === 'refused' && item && limited.has(item.sourceId) ? 'refused-shared' : reason;
    if (g === gen) {
      const what = store.getState().playing;
      store.setState({
        working: false,
        playing: undefined,
        failure: {
          message,
          ...(detail ? { detail } : {}),
          ...(what ? { item: what } : {}),
          ...(request ? { request } : {}),
        },
      });
    }
    return { ok: false, message };
  };
  const superseded = (g: number): PlayOutcome => {
    if (g === gen) store.setState({ working: false });
    return { ok: false, superseded: true };
  };
  const open = (resolve: (signal: AbortSignal) => Promise<Stream>): Promise<OpenResult> => {
    d.beforeOpen?.();
    return d.playback.open(resolve);
  };
  const usable = (c: Candidate): boolean => c.sure && (!c.format || d.support(c.format) !== 'no');

  async function playTitle(
    title: Title | TitleDetail,
    ep?: Partial<EpisodeRef>,
    prefer?: { sourceId: string; group?: string },
    fromStart?: boolean,
  ): Promise<PlayOutcome> {
    const g = begin({
      title,
      ...(ep?.season !== undefined ? { season: ep.season } : {}),
      ...(ep?.episode !== undefined ? { episode: ep.episode } : {}),
    });
    zapList = [];
    let list = await d.sources();
    if (g !== gen) return superseded(g);
    if (!list.length) return fail(g, 'no-sources');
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
    void d
      .findAll(list, queryOf(title, ep), ctl.signal, (s, r) => {
        results[list.indexOf(s)]?.resolve(r);
      })
      .catch(() => undefined)
      .then(() => results.forEach((x) => x.resolve(null)));
    const startAt = fromStart ? undefined : d.user.resumeAt(userKey);
    let lastFailure: { reason: FailReason; detail: string } | undefined;
    try {
      for (let i = 0; i < list.length; i++) {
        // Source #i is tried only after its own answer, whatever the others answered meanwhile.
        const r = await Promise.race([results[i]!.promise, aborted]);
        if (g !== gen || r === 'aborted') return superseded(g);
        if (!r || !('candidates' in r)) continue;
        const source = list[i]!;
        note(source);
        let cands = r.candidates.filter(usable);
        if (last && last.sourceId === source.entry.id) {
          const rank = (c: Candidate): number =>
            'key' in last && c.key === last.key ? 0 : last.group && c.group === last.group ? 1 : 2;
          cands = cands
            .map((c, k) => ({ c, k }))
            .sort((a, b) => rank(a.c) - rank(b.c) || a.k - b.k)
            .map((x) => x.c);
        }
        for (const c of cands) {
          const playing: Playing = {
            kind: 'title',
            title,
            userKey,
            sourceId: source.entry.id,
            sourceName: source.entry.name,
            candidate: c,
            ...(season !== undefined ? { season } : {}),
            ...(episode !== undefined ? { episode } : {}),
          };
          store.setState({ playing });
          const res = await open(async (signal) => {
            const s = await source.stream(c.key, signal);
            return startAt !== undefined && !s.live ? { ...s, startAt } : s;
          });
          if (g !== gen) return superseded(g);
          if (res.ok) {
            store.setState({ working: false });
            const lastUsed = { sourceId: source.entry.id, key: c.key, ...(c.group ? { group: c.group } : {}) };
            d.user.setLastUsed(userKey, lastUsed, {
              title,
              ...(season !== undefined ? { season } : {}),
              ...(episode !== undefined ? { episode } : {}),
            });
            if (userKey !== title.id) d.user.setLastUsed(title.id, lastUsed, { title });
            return { ok: true };
          }
          if ('superseded' in res) return superseded(g);
          lastFailure = res.failure;
          const reason = res.failure.reason;
          if (reason === 'not-found' || reason === 'unsupported') continue;
          if (reason === 'network') break;
          // refused, busy, offline: never worked around.
          return fail(g, reason, res.failure.detail);
        }
      }
    } finally {
      ctl.abort();
      if (walk === ctl) walk = undefined;
    }
    return lastFailure ? fail(g, lastFailure.reason, lastFailure.detail) : fail(g, 'nothing-found');
  }

  async function single(
    g: number,
    playing: Playing,
    resolve: (signal: AbortSignal) => Promise<Stream>,
    after?: () => void,
  ): Promise<PlayOutcome> {
    store.setState({ playing });
    const res = await open(resolve);
    if (g !== gen) return superseded(g);
    if (res.ok) {
      store.setState({ working: false });
      after?.();
      return { ok: true };
    }
    if ('superseded' in res) return superseded(g);
    return fail(g, res.failure.reason, res.failure.detail);
  }

  const playChannel = (source: Source, channel: Channel, catchup?: Programme): Promise<PlayOutcome> => {
    const g = begin();
    note(source);
    const playing: Playing = {
      kind: 'channel',
      channel,
      userKey: channelKey(source.entry.id, channel.id),
      sourceId: source.entry.id,
      sourceName: source.entry.name,
      ...(catchup ? { catchup } : {}),
    };
    return single(g, playing, (signal) => source.stream(channel.id, signal, catchup));
  };

  // ── Progress ──
  let progressTimer: ReturnType<typeof setInterval> | undefined;
  const saveProgress = (): void => {
    const p = store.getState().playing;
    const s = d.playback.state();
    if (!p || p.kind !== 'title' || s.live || !(s.position > 0)) return;
    d.user.setProgress(p.userKey, s.position, s.duration, {
      title: p.title,
      ...(p.season !== undefined ? { season: p.season, episode: p.episode } : {}),
    });
  };
  d.playback.subscribe((s) => {
    const playingNow = s.status === 'playing' || s.status === 'paused' || s.status === 'buffering';
    if (playingNow && progressTimer === undefined) progressTimer = setInterval(saveProgress, progressMs);
    if (!playingNow && progressTimer !== undefined) {
      clearInterval(progressTimer);
      progressTimer = undefined;
      if (IDLE.indexOf(s.status) >= 0 && s.status !== 'ended') saveProgress();
    }
    if (s.status === 'ended') {
      const p = store.getState().playing;
      if (p && p.kind === 'title')
        d.user.setWatched(p.userKey, true, {
          title: p.title,
          ...(p.season !== undefined ? { season: p.season, episode: p.episode } : {}),
        });
    }
  });

  async function nextEpisode(): Promise<EpisodeRef | undefined> {
    const p = store.getState().playing;
    const catalog = d.catalog?.();
    if (!p || p.kind !== 'title' || p.season === undefined || p.episode === undefined || !catalog) return undefined;
    const signal = new AbortController().signal;
    try {
      const eps = await catalog.episodes(p.title.id, p.season, signal);
      if (eps.some((e) => e.episode === p.episode! + 1)) return { season: p.season, episode: p.episode + 1 };
      const next = await catalog.episodes(p.title.id, p.season + 1, signal);
      const first = next.filter((e) => e.episode > 0).sort((a, b) => a.episode - b.episode)[0];
      return first ? { season: p.season + 1, episode: first.episode } : undefined;
    } catch {
      return undefined;
    }
  }

  return Object.assign(store, {
    playTitle,
    playCandidate(source: Source, candidate: Candidate, title: Title, ep?: Partial<EpisodeRef>) {
      const season = ep?.season,
        episode = ep?.episode;
      const g = begin({
        title,
        ...(season !== undefined ? { season } : {}),
        ...(episode !== undefined ? { episode } : {}),
      });
      note(source);
      zapList = [];
      const userKey = titleKey(title, season, episode);
      const startAt = d.user.resumeAt(userKey);
      const playing: Playing = {
        kind: 'title',
        title,
        userKey,
        sourceId: source.entry.id,
        sourceName: source.entry.name,
        candidate,
        ...(season !== undefined ? { season } : {}),
        ...(episode !== undefined ? { episode } : {}),
      };
      return single(
        g,
        playing,
        async (signal) => {
          const s = await source.stream(candidate.key, signal);
          return startAt !== undefined && !s.live ? { ...s, startAt } : s;
        },
        () => {
          const lastUsed = {
            sourceId: source.entry.id,
            key: candidate.key,
            ...(candidate.group ? { group: candidate.group } : {}),
          };
          d.user.setLastUsed(userKey, lastUsed, {
            title,
            ...(season !== undefined ? { season } : {}),
            ...(episode !== undefined ? { episode } : {}),
          });
        },
      );
    },
    playChannel,
    setZapList(list: ReadonlyArray<{ source: Source; channel: Channel }>) {
      zapList = list;
    },
    zap(by: 1 | -1) {
      const n = zapList.length;
      const st = store.getState();
      const p = st.playing ?? st.failure?.item;
      // Only from a live channel: never over a film, and never from a list another screen left behind.
      if (!n || !p || p.kind !== 'channel' || p.catchup) return false;
      if (zapAt === undefined)
        zapAt = zapList.findIndex((z) => z.source.entry.id === p.sourceId && z.channel.id === p.channel.id);
      zapAt = ((zapAt < 0 ? (by > 0 ? -1 : 0) : zapAt) + by + n) % n;
      const target = zapList[zapAt]!;
      store.setState({ zapping: { channel: target.channel, sourceName: target.source.entry.name } });
      if (zapTimer !== undefined) clearTimeout(zapTimer);
      // One open after the keys rest: a burst of presses costs one connection.
      zapTimer = setTimeout(() => {
        zapTimer = undefined;
        const t = zapList[zapAt ?? -1];
        zapAt = undefined;
        if (t) void playChannel(t.source, t.channel);
      }, zapRestMs);
      return true;
    },
    nextEpisode,
    async playNext() {
      const p = store.getState().playing;
      const next = await nextEpisode();
      if (!p || p.kind !== 'title' || !next) return { ok: false, message: 'nothing-found' } as PlayOutcome;
      return playTitle(p.title, next, {
        sourceId: p.sourceId,
        ...(p.candidate.group ? { group: p.candidate.group } : {}),
      });
    },
    async stop() {
      saveProgress();
      ++gen;
      walk?.abort();
      walk = undefined;
      cancelZap();
      store.setState({ working: false, playing: undefined, zapping: undefined, failure: undefined });
      await d.playback.close();
    },
    clearFailure() {
      if (store.getState().failure) store.setState({ failure: undefined });
    },
  });
}
