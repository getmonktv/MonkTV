// Films and episodes kept on the device: the list the Library shows, and the queue that saves them. A download is a
// stream to the provider, so there is one at a time and none while anything else streams: `hold` ends it (its connection
// closed) before a stream opens, `release` goes on from where it was. The file it saves is the one Play would open, or
// the one the user picked in Sources. What writes the file is the player's (`Downloads`, one per platform); everything
// else is here.
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { Kv } from '@monktv/platform/types';
import type { Catalog, Title } from '@monktv/catalog';
import type {
  DownloadEvent,
  DownloadFailure,
  Downloads as Files,
  Format,
  Stream,
  Subtitle,
  Support,
} from '@monktv/player/types';
import { savedText, StreamError } from '@monktv/player/types';
import type { Candidate, FindListener, FindResult, Source, TitleQuery } from '@monktv/sources';
import type { SavedPages } from '../state/saved';
import { titleKey, titleSnapshot, type UserStore } from '../state/user';
import { queryOf, type SavedFile } from './controller';
import { hiderOf, playOrder, withinLimits, type PickPrefs } from './pick';

/** Why a download stopped: the file's own reasons, or before it: no source has it, every file found is a playlist or
 *  outside the limits, the account is in use elsewhere. */
export type DownloadStop = DownloadFailure | 'no-source' | 'no-file' | 'in-use';

export interface Download {
  /** Its file's name on the device. */
  id: string;
  /** titleKey: the title, or its episode. */
  key: string;
  /** The profile that asked for it: only it sees it. */
  profile: string;
  title: Title;
  season?: number;
  episode?: number;
  /** The episode's name. */
  name?: string;
  /** When it was asked for, epoch ms: the queue's order. */
  at: number;
  state: 'queued' | 'saving' | 'paused' | 'failed' | 'done';
  why?: DownloadStop;
  received: number;
  /** The whole file's bytes, once known. */
  size?: number;
  source?: { id: string; name: string };
  candidate?: Candidate;
  /** The user chose the file: no other is taken when it fails. */
  picked?: boolean;
  format?: Format;
}

export interface DownloadsState {
  /** Every profile's, in the order they were asked for. */
  items: readonly Download[];
  loaded: boolean;
  /** Bytes still free, read when the list opens and when a file ends. */
  free?: number;
  /** What the queue waits for: something else to stop streaming, a connection, or one that is not mobile data. */
  waits?: 'stream' | 'offline' | 'wifi';
}

export interface DownloadsDeps {
  files: Files;
  kv: Kv;
  pages: SavedPages;
  user: UserStore;
  profile(): string;
  catalog(): Catalog;
  support(format: Format): Support;
  sources(): Promise<Source[]>;
  source(id: string): Promise<Source | undefined>;
  findAll(sources: Source[], query: TitleQuery, signal: AbortSignal, onResult: FindListener): Promise<void>;
  /** The subtitles to keep with a file: the add-ons', the user's languages first. */
  subtitles(query: TitleQuery, signal: AbortSignal): Promise<Subtitle[]>;
  /** The languages whose subtitles are kept. */
  languages(): readonly string[];
  readSubtitle(s: Subtitle, signal: AbortSignal): Promise<string>;
  pick(): PickPrefs;
  checkInUse(): boolean;
  /** Why the network may not be used now: there is none, or it is mobile data and the user keeps it out. */
  blocked(): 'offline' | 'wifi' | undefined;
  mobileData(): boolean;
  /** Runs before its link is asked for (stops a sync). */
  beforeStart(): Promise<void>;
  now?(): number;
}

export interface Episodes {
  season: number;
  episode: number;
  name?: string;
}

export interface DownloadsStore extends StoreApi<DownloadsState> {
  /** Reads the list and what is on the device, and goes on: once, though Android may show the app anew. */
  load(): Promise<void>;
  /** Queues a film or episodes; one already there is left as it is, unless the user picked another file for it. */
  add(title: Title, eps?: readonly Episodes[], pick?: { source: Source; candidate: Candidate }): void;
  pause(id: string): void;
  /** Goes on, or tries again. */
  resume(id: string): void;
  remove(ids: readonly string[]): Promise<void>;
  /** This profile's whole file of a title or an episode, as Play takes it. */
  saved(key: string): SavedFile | undefined;
  /** Something else streams from now on: resolves once this download's connection is closed. */
  hold(): Promise<void>;
  /** Nothing streams any more. */
  release(): void;
  /** The network, or what may be used of it, changed. */
  connection(): void;
  readFree(): Promise<void>;
}

const KEY = 'app:downloads';
const subsKey = (id: string): string => `app:saved:subs:${id}`;
/** Left free on the device. */
const RESERVE = 500e6;
/** Subtitle files kept per language, and in all. */
const SUBS_EACH = 2;
const SUBS_MAX = 8;
/** The provider may count this device's own stream this long after it closed: asked again every ASK_MS meanwhile. */
const OURS_MS = 30_000;
const ASK_MS = 5000;
/** What a server that did not answer stopped is asked for again after this, then twice as long, up to RETRY_MAX. */
const RETRY_MS = 30_000;
const RETRY_MAX = 10 * 60_000;

const pause = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((ok, no) => {
    const t = setTimeout(ok, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      no(new Error('stopped'));
    });
  });
/** `p`, or a rejection as soon as `signal` aborts. */
const until = <T>(p: Promise<T>, signal: AbortSignal): Promise<T> =>
  new Promise<T>((ok, no) => {
    if (signal.aborted) return no(new Error('stopped'));
    signal.addEventListener('abort', () => no(new Error('stopped')));
    p.then(ok, no);
  });

/** Whether a source's file may be kept: a file, not a playlist, and one this device plays. */
export const downloadable = (c: Candidate, support: (f: Format) => Support): boolean =>
  c.format !== 'hls' && (!c.format || support(c.format) !== 'no');

/** The subtitles worth keeping: SUBS_EACH per language the user reads, in the order given (the best timed first). */
export function subtitlesToKeep(
  all: readonly Subtitle[],
  languages: readonly string[],
  keyOf: (l: string | undefined) => string,
): Subtitle[] {
  const left = new Map(languages.map((l) => [keyOf(l), SUBS_EACH]));
  return all
    .filter((s) => {
      const n = left.get(keyOf(s.language)) ?? 0;
      if (n) left.set(keyOf(s.language), n - 1);
      return n > 0;
    })
    .slice(0, SUBS_MAX);
}

export function createDownloads(d: DownloadsDeps, languageKey: (l: string | undefined) => string): DownloadsStore {
  const store = createStore<DownloadsState>(() => ({ items: [], loaded: false }));
  const now = d.now ?? (() => Date.now());
  /** Something else streams. */
  let held = false;
  /** When it last did. */
  let streamed = 0;
  let running: { id: string; ctl: AbortController; over: Promise<void> } | undefined;
  /** The last one ended by hand: resolves once its connection is closed. */
  let closing: Promise<void> = Promise.resolve();
  /** What the one that runs waits for: its file's end. */
  let ended: ((e: DownloadEvent) => void) | undefined;
  /** The files of each download that did not work, until the app restarts. */
  const tried = new Map<string, Set<string>>();
  let retry: { timer?: ReturnType<typeof setTimeout>; ms: number } = { ms: RETRY_MS };

  const get = (id: string): Download | undefined => store.getState().items.find((x) => x.id === id);
  const write = (): void => void d.kv.set(KEY, store.getState().items).catch(() => undefined);
  const edit = (id: string, patch: Partial<Download>, keep = true): void => {
    store.setState({ items: store.getState().items.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
    if (keep) write();
  };
  const readFree = async (): Promise<void> => {
    const free = await d.files.free().catch(() => undefined);
    store.setState({ free });
  };

  d.files.watch((e) => {
    if (e.type === 'progress') {
      const x = get(e.id);
      if (!x || x.state !== 'saving') return;
      edit(e.id, { received: e.received, ...(e.total ? { size: e.total } : {}) }, x.size !== e.total);
      if (e.total && x.size !== e.total) void roomFor(e.total - e.received).then((ok) => ok || void full(e.id));
      return;
    }
    if (running?.id === e.id) ended?.(e);
    // The system ended it while the app was away.
    else if (e.type === 'done' && get(e.id)) {
      edit(e.id, { size: e.size, received: e.size });
      finish(e.id);
    }
  });
  // While something streams none is coming: the app has no reason to run on in the background.
  let left = 0;
  store.subscribe(({ items, waits }) => {
    const next = waits === 'stream' ? [] : items.filter((x) => x.state === 'saving' || x.state === 'queued');
    if (next.length !== left) d.files.left?.((left = next.length), next[0]?.title.name ?? '');
  });
  const roomFor = async (bytes: number): Promise<boolean> => {
    const free = await d.files.free().catch(() => undefined);
    return free === undefined || free - bytes >= RESERVE;
  };
  const full = async (id: string): Promise<void> => {
    if (running?.id !== id) return;
    await d.files.stop();
    ended?.({ id, type: 'failed', reason: 'no-space' });
  };

  /** The files to try, in the order Play would: the one chosen before, else each source's answer in the user's order.
   *  Returns whether every source answered. */
  async function* options(
    x: Download,
    signal: AbortSignal,
  ): AsyncGenerator<{ source: Source; candidate: Candidate }, boolean> {
    if (x.candidate && x.source) {
      const source = await until(d.source(x.source.id), signal);
      if (source) yield { source, candidate: x.candidate };
      if (x.picked) return true;
    }
    const list = await until(d.sources(), signal);
    const done = list.map(() => {
      let ok!: (r: FindResult | undefined) => void;
      return { p: new Promise<FindResult | undefined>((r) => (ok = r)), ok };
    });
    const page = await d.pages.get(x.title.id);
    const ep = x.season !== undefined && x.episode !== undefined ? { season: x.season, episode: x.episode } : undefined;
    void d
      .findAll(list, queryOf(page?.detail ?? d.catalog().knownTitle(x.title.id) ?? x.title, ep), signal, (s, r) =>
        done[list.indexOf(s)]?.ok(r),
      )
      .catch(() => undefined)
      .then(() => done.forEach((y) => y.ok(undefined)));
    const prefs = d.pick();
    const hidden = hiderOf(prefs.qualityFilters);
    const last = d.user.get(x.key)?.last ?? d.user.get(x.title.id)?.last;
    let all = true;
    for (let i = 0; i < list.length; i++) {
      const r = await until(done[i]!.p, signal);
      if (!r || 'error' in r) {
        if (!r || r.error.reason === 'unreachable' || r.error.reason === 'not-ready') all = false;
        continue;
      }
      const good = r.candidates.filter(
        (c) => c.sure && !c.waits && downloadable(c, d.support) && !hidden(c) && withinLimits(c, prefs),
      );
      const pin = last?.sourceId === list[i]!.entry.id ? last : undefined;
      for (const candidate of playOrder(good, pin, d.support)) yield { source: list[i]!, candidate };
    }
    return all;
  }

  /** Waits while the account's streams are all in use, if one of them may be this device's last. */
  async function accountFree(source: Source, signal: AbortSignal): Promise<boolean> {
    if (!source.inUse || !d.checkInUse()) return true;
    for (;;) {
      const u = await until(
        source.inUse(signal).catch(() => undefined),
        signal,
      );
      if (!u || u.active < u.max) return true;
      if (now() - streamed > OURS_MS) return false;
      await pause(ASK_MS, signal);
    }
  }

  const keepSubtitles = async (x: Download, c: Candidate, own: readonly Subtitle[], signal: AbortSignal) => {
    const ep = x.season !== undefined && x.episode !== undefined ? { season: x.season, episode: x.episode } : undefined;
    const q = queryOf(x.title, ep);
    if (c.videoHash) q.video = { hash: c.videoHash, ...(c.sizeBytes ? { size: c.sizeBytes } : {}) };
    const all = own.concat(await d.subtitles(q, signal).catch(() => []));
    const kept: Subtitle[] = [];
    for (const s of subtitlesToKeep(all, d.languages(), languageKey)) {
      const text = await d.readSubtitle(s, signal).catch(() => undefined);
      if (text) kept.push({ ...s, url: savedText(text), format: 'vtt' });
    }
    if (kept.length && get(x.id)) await d.kv.set(subsKey(x.id), kept);
  };

  /** The file's end, as its events tell it. */
  const end = (signal: AbortSignal): Promise<DownloadStop | undefined> =>
    until(
      new Promise<DownloadStop | undefined>((ok) => {
        ended = (e) => {
          if (e.type === 'failed') ok(e.reason);
          else if (e.type === 'done') {
            edit(e.id, { size: e.size, received: e.size });
            ok(undefined);
          }
        };
      }),
      signal,
    );

  async function one(
    x: Download,
    source: Source,
    c: Candidate,
    signal: AbortSignal,
  ): Promise<DownloadStop | undefined> {
    // What was saved is another file's: it goes.
    if (x.candidate && (x.candidate.key !== c.key || x.source?.id !== source.entry.id)) await d.files.remove([x.id]);
    edit(x.id, { candidate: c, source: { id: source.entry.id, name: source.entry.name } });
    if (c.sizeBytes && !(await roomFor(c.sizeBytes - (get(x.id)?.received ?? 0)))) return 'no-space';
    if (!(await accountFree(source, signal))) return 'in-use';
    let s: Stream;
    try {
      s = await until(source.stream(c.key, signal), signal);
    } catch (e) {
      if (signal.aborted) throw e;
      const why = e instanceof StreamError ? e.reason : 'network';
      return why === 'refused' || why === 'not-found' ? why : 'network';
    }
    if (s.live || s.unlimited || s.format === 'hls') return 'not-a-file';
    edit(x.id, { format: s.format });
    const over = end(signal);
    over.catch(() => undefined);
    const code = x.episode === undefined ? '' : ` · S${x.season} E${x.episode}`;
    await d.files.start({
      id: x.id,
      url: s.url,
      ...(s.headers ? { headers: s.headers } : {}),
      format: s.format,
      name: x.title.name + code,
      mobileData: d.mobileData(),
    });
    // Beside the file: they are no stream.
    void keepSubtitles(x, c, s.subtitles ?? [], new AbortController().signal).catch(() => undefined);
    return over;
  }

  async function run(x: Download, signal: AbortSignal): Promise<void> {
    await until(d.beforeStart(), signal);
    let why: DownloadStop = 'no-source';
    const bad = tried.get(x.id) ?? new Set<string>();
    tried.set(x.id, bad);
    const files = options(x, signal);
    for (;;) {
      const next = await files.next();
      if (next.done) {
        // Not every source was heard: the file may be there.
        if (!next.value) why = 'network';
        break;
      }
      const { source, candidate } = next.value;
      const key = `${source.entry.id} ${candidate.key}`;
      if (bad.has(key) && !x.picked) {
        why = 'no-file';
        continue;
      }
      const failure = await one(get(x.id) ?? x, source, candidate, signal);
      if (!failure) return finish(x.id);
      why = failure;
      // As Play: only a file that is not there, or is none, sends it to the next.
      if (failure !== 'not-found' && failure !== 'not-a-file' && failure !== 'browser') break;
      bad.add(key);
      if (x.picked) break;
    }
    edit(x.id, why === 'network' && d.blocked() ? { state: 'queued' } : { state: 'failed', why });
  }
  const finish = (id: string): void => {
    edit(id, { state: 'done', why: undefined });
    tried.delete(id);
    retry.ms = RETRY_MS;
    void readFree();
  };
  /** What the network stopped is queued again. */
  const again = (): void =>
    store.getState().items.forEach((x) => {
      if (x.state === 'failed' && x.why === 'network') edit(x.id, { state: 'queued', why: undefined });
    });

  const track = (x: Download, work: (signal: AbortSignal) => Promise<void>): void => {
    const ctl = new AbortController();
    const me = {
      id: x.id,
      ctl,
      over: work(ctl.signal)
        .catch(() => {
          if (!ctl.signal.aborted) edit(x.id, { state: 'failed', why: 'network' });
        })
        .then(() => {
          ended = undefined;
          if (running === me) running = undefined;
          if (!ctl.signal.aborted) advance();
        }),
    };
    running = me;
  };
  /** The next one starts, when nothing holds it. */
  function advance(): void {
    const waits = held ? 'stream' : d.blocked();
    if (store.getState().waits !== waits) store.setState({ waits });
    if (running || waits || !store.getState().loaded) return;
    const { items } = store.getState();
    const x = items.find((y) => y.state === 'queued');
    if (!x) {
      if (retry.timer || !items.some((y) => y.state === 'failed' && y.why === 'network')) return;
      retry.timer = setTimeout(() => {
        retry = { ms: Math.min(retry.ms * 2, RETRY_MAX) };
        again();
        advance();
      }, retry.ms);
      return;
    }
    edit(x.id, { state: 'saving', why: undefined });
    track(x, (signal) => run(x, signal));
  }
  /** Ends the one that runs, its connection closed; `state` is what it becomes. */
  function interrupt(state?: 'queued' | 'paused'): Promise<void> {
    const r = running;
    if (!r) return closing;
    running = undefined;
    r.ctl.abort();
    if (state) edit(r.id, { state });
    return (closing = Promise.all([closing, r.over]).then(async () => void (await d.files.stop())));
  }

  let loading = false;

  return Object.assign(store, {
    async load() {
      if (loading) return;
      loading = true;
      const saved = await d.kv.get<Download[]>(KEY).catch(() => undefined);
      const list = Array.isArray(saved) ? saved : [];
      const files = await d.files.files().catch(() => undefined);
      const on = new Map((files ?? []).map((f) => [f.id, f]));
      let adopted: Download | undefined;
      const items = list.map((x): Download => {
        const f = on.get(x.id);
        if (!files) return x.state === 'saving' ? { ...x, state: 'queued' } : x;
        if (f?.state === 'done') return { ...x, state: 'done', why: undefined, size: f.size, received: f.size };
        if (f?.state === 'running') return (adopted = { ...x, state: 'saving', why: undefined });
        const received = f ? Math.max(f.size, x.state === 'done' ? 0 : x.received) : 0;
        // A whole file that is gone (the system or the user cleared the app's storage) is saved again.
        const again = x.state === 'saving' || x.state === 'done' || (x.state === 'failed' && x.why === 'network');
        return { ...x, received, state: again ? 'queued' : x.state };
      });
      // What was asked for while this was read comes after.
      store.setState((s) => ({ items: items.concat(s.items), loaded: true }));
      write();
      const orphans = [...on.keys()].filter((id) => !get(id));
      if (orphans.length) void d.files.remove(orphans).catch(() => undefined);
      if (adopted) {
        const x = adopted;
        if (held) {
          edit(x.id, { state: 'queued' });
          await d.files.stop();
        } else
          track(x, async (signal) => {
            const why = await end(signal);
            if (why) edit(x.id, { state: 'failed', why });
            else finish(x.id);
          });
      }
      advance();
    },
    add(title, eps, pick) {
      const profile = d.profile();
      const at = now();
      const list: Array<Episodes | undefined> = eps ? eps.slice() : [undefined];
      list.forEach((ep, i) => {
        const key = titleKey(title, ep?.season, ep?.episode);
        const had = store.getState().items.find((x) => x.profile === profile && x.key === key);
        if (had && !pick) {
          if (had.state === 'failed' || had.state === 'paused') this.resume(had.id);
          return;
        }
        if (had) void this.remove([had.id]);
        const x: Download = {
          id: `d${at.toString(36)}${i.toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`,
          key,
          profile,
          title: titleSnapshot(title),
          ...(ep ? { season: ep.season, episode: ep.episode, ...(ep.name ? { name: ep.name } : {}) } : {}),
          at,
          state: 'queued',
          received: 0,
          ...(pick
            ? {
                picked: true,
                candidate: pick.candidate,
                source: { id: pick.source.entry.id, name: pick.source.entry.name },
              }
            : {}),
        };
        store.setState((s) => ({ items: s.items.concat([x]) }));
        void d.pages.keep(d.catalog(), title, ep);
      });
      write();
      advance();
    },
    pause(id) {
      if (running?.id === id) void interrupt('paused').then(advance);
      else edit(id, { state: 'paused' });
    },
    resume(id) {
      if (get(id)?.picked === undefined) tried.delete(id);
      edit(id, { state: 'queued', why: undefined });
      advance();
    },
    async remove(ids) {
      const gone = store.getState().items.filter((x) => ids.indexOf(x.id) >= 0);
      const stopped = running && ids.indexOf(running.id) >= 0 ? interrupt() : undefined;
      store.setState((s) => ({ items: s.items.filter((x) => ids.indexOf(x.id) < 0) }));
      write();
      await stopped;
      await d.files.remove(ids).catch(() => undefined);
      for (const x of gone) {
        tried.delete(x.id);
        void d.kv.del(subsKey(x.id)).catch(() => undefined);
        if (!store.getState().items.some((y) => y.title.id === x.title.id)) void d.pages.drop(x.title.id);
      }
      void readFree();
      advance();
    },
    saved(key) {
      const profile = d.profile();
      const x = store.getState().items.find((y) => y.key === key && y.profile === profile && y.state === 'done');
      const { source, candidate, format } = x ?? {};
      if (!x || !source || !candidate || !format) return undefined;
      return {
        source,
        candidate,
        stream: async (): Promise<Stream> => {
          const [url, subtitles] = await Promise.all([
            d.files.url(x.id),
            d.kv.get<Subtitle[]>(subsKey(x.id)).catch(() => undefined),
          ]);
          return { url, format, live: false, ...(subtitles ? { subtitles } : {}) };
        },
      };
    },
    async hold() {
      held = true;
      advance();
      await interrupt('queued');
    },
    release() {
      if (!held) return;
      held = false;
      streamed = now();
      advance();
    },
    connection() {
      // What the network stopped goes on with it, or waits for one it may use.
      again();
      if (d.blocked()) {
        advance();
        return void interrupt('queued');
      }
      advance();
    },
    readFree,
  } satisfies Omit<DownloadsStore, keyof StoreApi<DownloadsState>> & ThisType<DownloadsStore>);
}

/** The downloads of one title: the film, or its episodes in order. */
export const ofTitle = (items: readonly Download[], titleId: string): Download[] =>
  items
    .filter((x) => x.title.id === titleId)
    .sort((a, b) => (a.season ?? 0) - (b.season ?? 0) || (a.episode ?? 0) - (b.episode ?? 0));
