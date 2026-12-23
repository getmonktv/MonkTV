// Live data shared by TV, Search and the player: the channel lists and guides of the enabled sources (their headers:
// loaded once, again after a sync, a change of sources or of a guide's time shift; the channels themselves stay in
// storage), the rows and the rail as the user arranged them, the Recent list (channels that opened, newest first), the
// category the user chose last and a clock that ticks every 30 s.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { onChannelsChanged, type Channel, type Guide, type Programme, type Source } from '@monktv/sources';
import { currentLang, useStrings } from '../i18n';
import { nav, type ScreenId } from '../nav';
import { messageTone, player, playStrings } from '../play';
import {
  adultShown,
  openGroups,
  profiles,
  settings,
  sources,
  user,
  useAdultShown,
  useKids,
  useOpenGroups,
  useSettings,
  useUser,
} from '../state';
import { channelKeyParts, channelSnapshot, recentKeys } from '../state/user';
import {
  allOf,
  buildRail,
  createEpgBatcher,
  known,
  liveIndex,
  nowSec,
  readRow,
  shows,
  rowsFor,
  type EpgBatcher,
  type LiveIndex,
  type LiveRow,
  type RailEntry,
  type Rows,
  type SourceLive,
} from './model';
import { strings } from './strings';
import { atRest, toast } from '../ui';

export interface LiveData {
  sources: readonly SourceLive[];
  /** The first load finished. */
  loaded: boolean;
  /** Bumped when the positions of the channels the user keeps (model `known`) changed. */
  kept: number;
}

const liveData = createStore<LiveData>(() => ({ sources: [], loaded: false, kept: 0 }));

/** Finds where the channels the user keeps (Favourites, Recent) are in their lists, those not found yet; nothing when
 *  another load (`g`) replaced the lists meanwhile. */
async function findKept(list: readonly SourceLive[], g: number, into: Map<string, number> = known): Promise<boolean> {
  const want = new Map<SourceLive, string[]>();
  const by = new Map(list.map((d) => [d.source.entry.id, d]));
  const keys = favouriteKeys().concat(recentKeys(user.getState().entries));
  for (const k of keys) {
    if (into.has(k)) continue;
    const p = channelKeyParts(k);
    const d = p ? by.get(p.sourceId) : undefined;
    if (!d) continue;
    const l = want.get(d);
    if (l) l.push(k);
    else want.set(d, [k]);
  }
  if (!want.size) return false;
  await Promise.all(
    Array.from(want, async ([d, ks]) => {
      let found: number[] = [];
      try {
        found = await d.list.find(ks.map((k) => channelKeyParts(k)!.id));
      } catch {
        /* none found */
      }
      if (g === gen) ks.forEach((k, i) => into.set(k, found[i] ?? -1));
    }),
  );
  return true;
}

let gen = 0;
/** The load whose lists `liveData` holds. */
let shownGen = 0;
let running: AbortController | undefined;

/** Reads channels (then guides) of every enabled source that has channels, in the user's order. */
async function reload(): Promise<void> {
  const g = ++gen;
  running?.abort();
  const ctl = new AbortController();
  running = ctl;
  let list: Source[] = [];
  try {
    list = await sources.enabled();
  } catch {
    /* none */
  }
  const live = list.filter((s) => !!s.channels);
  const loaded = await Promise.all(
    live.map(async (source): Promise<SourceLive | undefined> => {
      try {
        const l = await source.channels!(ctl.signal);
        return l && l.count ? { source, list: l } : undefined;
      } catch {
        return undefined;
      }
    }),
  );
  if (g !== gen) return;
  // Guides come after: the lists show first. A source without one has null at once; one that showed a guide keeps
  // showing it until the new one replaces it (a sync never blanks the programmes on screen).
  const before = new Map(liveData.getState().sources.map((d) => [d.source.entry.id, d]));
  const shown = loaded
    .filter((d): d is SourceLive => !!d)
    .map((d): SourceLive => {
      if (!d.source.guide) return { ...d, guide: null };
      const old = before.get(d.source.entry.id)?.guide;
      return old ? { ...d, guide: old } : d;
    });
  // Positions of another list are no longer right: found again, and swapped with the lists.
  const moved = shown.some((d) => before.get(d.source.entry.id)?.list !== d.list) || shown.length !== before.size;
  const next = moved ? new Map<string, number>() : known;
  await findKept(shown, g, next);
  if (g !== gen) return;
  if (next !== known) {
    known.clear();
    next.forEach((v, k) => known.set(k, v));
  }
  shownGen = g;
  liveData.setState((s) => ({ sources: shown, loaded: true, kept: s.kept + 1 }));
  if (moved) renewZap();
  for (const d of shown) {
    if (d.guide === null) continue;
    const set = (guide: SourceLive['guide']): void => {
      if (g !== gen) return;
      liveData.setState((s) => ({ sources: s.sources.map((x) => (x.source === d.source ? { ...x, guide } : x)) }));
    };
    d.source.guide!(ctl.signal).then(
      (guide) => set(guide ?? null),
      () => set(null),
    );
  }
}

/** The lists were replaced (a sync beside the channel that plays): CH± goes on in the new ones, in the category chosen
 *  last when it has the channel, else in its whole source. A list held whole (Home's, a match's, Search's) stays. */
function renewZap(): void {
  const s = player.getState();
  const p = s.playing ?? s.failure?.item;
  if (p?.kind !== 'channel' || !(player.zapList() as Partial<Rows>).stored) return;
  const { all, shown } = liveNow();
  player.setZapList(shown.indexOf(p.sourceId, p.channel) >= 0 ? shown : allOf(all, p.sourceId));
}

let started = false;
/** Loads the data the first time TV, Search or the player needs it, and keeps it current. */
export function startLive(): void {
  if (started) return;
  started = true;
  void reload();
  // A sync stored a new channel list: the old one's pages are gone.
  onChannelsChanged(() => void reload());
  sources.subscribe((s, prev) => {
    // A source was added, removed, moved or switched; a sync finished (new lists and guide); a guide moved in time.
    if (s.entries !== prev.entries || (prev.syncing && prev.syncing !== s.syncing) || s.guides !== prev.guides)
      void reload();
  });
  // Adult content shown or hidden (the switch, a kids profile): sources that are all adult come or go.
  let adult = adultShown();
  const onAdult = (): void => {
    if (adultShown() === adult) return;
    adult = !adult;
    void reload();
  };
  settings.subscribe(onAdult);
  profiles.subscribe(onAdult);
  // A new favourite or recent channel: where it is.
  user.subscribe((s, prev) => {
    if (s.entries === prev.entries) return;
    const g = shownGen;
    void findKept(liveData.getState().sources, g).then((any) => {
      if (any && g === gen) liveData.setState((x) => ({ kept: x.kept + 1 }));
    });
  });
  // Recent: a channel that opened (from TV, Home, Search or CH±).
  player.subscribe((s, prev) => {
    const p = s.playing;
    if (!p || p.kind !== 'channel' || s.working || s.failure) return;
    if (prev.playing === p && !prev.working) return;
    user.setLastUsed(
      p.userKey,
      { sourceId: p.sourceId, key: p.channel.id },
      { channel: channelSnapshot(p.sourceId, p.channel) },
    );
  });
}

export function useLiveData(): LiveData {
  return useStore(liveData);
}

/** One source's guide in the live data (undefined while it loads or when the source is not there; null: none). */
export const useSourceGuide = (sourceId: string | undefined): Guide | null | undefined =>
  useStore(liveData, (s) => (sourceId ? s.sources.find((d) => d.source.entry.id === sourceId)?.guide : undefined));

/** Favourite channel keys in the order they were added. */
function favouriteKeys(): string[] {
  return user.favouriteChannels().map((e) => e.key);
}

/** The category chosen last in TV (this session), also by a category found in Search. */
export const liveChoice = createStore<{ railId?: string }>(() => ({}));

const NO_SOURCES: readonly SourceLive[] = [];

/** The sources' channel lists, one array (without guides) as long as they are the same: a guide that arrives changes
 *  `LiveData.sources` but rebuilds no row and no rail. */
function useChannelLists(list: readonly SourceLive[]): readonly SourceLive[] {
  const ref = useRef<readonly SourceLive[]>([]);
  const prev = ref.current;
  if (list.length !== prev.length || list.some((d, i) => d.source !== prev[i]!.source || d.list !== prev[i]!.list))
    ref.current = list.map((d) => ({ source: d.source, list: d.list }));
  return ref.current;
}

/** The name a kept channel was saved with (its snapshot). */
const keptName = (key: string): string | undefined => user.getState().entries[key]?.channel?.name;

/** Stable identity for a list of keys that did not change. */
function useKeys(keys: string[]): string[] {
  const ref = useRef(keys);
  if (ref.current.join('\n') !== keys.join('\n')) ref.current = keys;
  return ref.current;
}

export interface LiveModel {
  data: LiveData;
  /** What shows of each source. */
  all: LiveIndex;
  rail: RailEntry[];
  recent: string[];
  /** The rail entry shown: the one chosen (saved, or last this session), else Favourites, else the first source. */
  entry: RailEntry | undefined;
  /** Its rows, read as they show. */
  rows: Rows;
  choose(id: string): void;
}

/** The rows and the rail as the user arranged them (adult content, hidden, locked and ordered groups), and the entry
 *  shown. `withShut`: the rail lists the locked groups still shut (TV, where the profile's PIN opens them; never on a
 *  kids profile, which cannot). `active` false: no rows and no rail yet (Search until a query needs live results). */
export function useLive(savedRail?: string, withShut = false, active = true): LiveModel {
  const t = useStrings(strings);
  const data = useLiveData();
  const showAdult = useAdultShown();
  const kids = useKids();
  const groups = useSettings((s) => s.groups);
  const open = useOpenGroups();
  const entries = useUser((s) => s.entries);
  const favs = useKeys(useMemo(() => favouriteKeys(), [entries]));
  const recent = useKeys(useMemo(() => recentKeys(entries), [entries]));
  const lists = useChannelLists(active ? data.sources : NO_SOURCES);
  const kept = data.kept;
  const all = useMemo(() => liveIndex(lists, showAdult, groups, open), [lists, showAdult, groups, open]);
  const shut = withShut && !kids;
  const rail = useMemo(
    () =>
      buildRail(all, favs, recent, { favourites: t.favourites, recent: t.recent, all: t.allChannels }, groups, shut),
    // `kept`: where the kept channels are changed.
    [all, favs, recent, t, groups, shut, kept],
  );
  const [chosen, choose] = useState<string | undefined>(() => savedRail ?? liveChoice.getState().railId);
  // The entry shown stays when the rail changes (a first favourite does not switch the list under the user).
  // A shut group is never the one shown: it opens only through the PIN.
  const entry =
    rail.find((e) => e.id === chosen && e.lock !== 'shut') ??
    rail.find((e) => e.id === liveChoice.getState().railId && e.lock !== 'shut') ??
    rail.find((e) => e.kind === 'fav') ??
    rail.find((e) => e.kind === 'all');
  const railId = entry?.id;
  useEffect(() => {
    if (railId) liveChoice.setState({ railId });
  }, [railId]);
  // Only what the entry's rows read: the entry is fixed by its id; Favourites and Recent also read their keys, where
  // their channels are (`kept`) and their names (the provider tag). A zap or a favourite rebuilds no other category.
  const keys = entry?.kind === 'fav' ? favs : entry?.kind === 'recent' ? recent : undefined;
  const names = keys ? keys.map(keptName).join('\n') : '';
  const rows = useMemo(() => rowsFor(entry, all, favs, recent, keptName), [railId, all, keys, keys ? kept : 0, names]);
  return { data, all, rail, recent, entry, rows, choose };
}

/** Outside React (the player's number entry), with the rules of useLive: what shows of each source, and the rows of
 *  the entry chosen last (the list CH± walks). */
export function liveNow(): { all: LiveIndex; shown: Rows } {
  const s = settings.getState();
  const all = liveIndex(liveData.getState().sources, adultShown(), s.groups, openGroups.getState());
  const id = liveChoice.getState().railId ?? '';
  const [kind, sourceId, ...group] = id.split(':');
  const entry: RailEntry | undefined =
    kind === 'fav' || kind === 'recent'
      ? { id, kind, label: '', count: 0 }
      : kind === 'all' || kind === 'g'
        ? { id, kind: kind === 'g' ? 'group' : 'all', label: '', count: 0, sourceId: sourceId!, group: group.join(':') }
        : undefined;
  return { all, shown: rowsFor(entry, all, favouriteKeys(), recentKeys(user.getState().entries), keptName) };
}

/** Whether `key`'s channel plays already (live, not a catch-up, no failure): watching it again opens nothing. */
export function playsAlready(key: string): boolean {
  const s = player.getState();
  const p = s.playing;
  return !!p && p.kind === 'channel' && !p.catchup && p.userKey === key && !s.failure;
}

/** Plays a live channel. A failure shows as a toast while `on`, the screen that asked, is still on top (any screen
 *  when omitted); the player screen shows its own failures. */
export function playLive(
  source: Source,
  channel: Channel,
  opt?: Parameters<typeof player.playChannel>[2],
  on?: ScreenId,
): void {
  void player.playChannel(source, channel, opt).then((out) => {
    if (out.ok || !('message' in out) || (on !== undefined && nav.top().screen !== on)) return;
    const { toasts } = playStrings[currentLang()] ?? playStrings.en;
    toast(toasts[out.message] ?? toasts.unknown, messageTone(out.message));
  });
}

// ── Guides ──
/** Each source's guide by source id, a new map only when a guide changed (so whatever shows programmes repaints, the
 *  guide grid's rows through their context), and the batcher of the mounted rows' programme lines: a guide that
 *  arrives (or new lists) makes every mounted row read it again, keeping its line until then. */
export function useGuides(list: readonly SourceLive[]): {
  guides: ReadonlyMap<string, Guide | null | undefined>;
  epg: EpgBatcher;
} {
  const ref = useRef<ReadonlyMap<string, Guide | null | undefined>>(new Map());
  const prev = ref.current;
  if (
    list.length !== prev.size ||
    list.some((d) => !prev.has(d.source.entry.id) || prev.get(d.source.entry.id) !== d.guide)
  )
    ref.current = new Map(list.map((d) => [d.source.entry.id, d.guide]));
  const guides = ref.current;
  const epg = useMemo(() => createEpgBatcher((sid) => ref.current.get(sid)), []);
  useEffect(() => () => epg.dispose(), [epg]);
  useEffect(() => {
    epg.refresh();
  }, [epg, list]);
  return { guides, epg };
}

// ── Reading on demand ──

/** The row at `i` of `rows`: at once when its page is in memory, else read (undefined meanwhile: a placeholder). Kept
 *  while mounted, even when its page leaves the list's small cache. */
export function useRow(rows: Rows, i: number): LiveRow | undefined {
  const now = rows.at(i);
  const [got, setGot] = useState<{ rows: Rows; i: number; r: LiveRow } | undefined>(undefined);
  useEffect(() => {
    if (now) return undefined;
    let on = true;
    void rows.get(i).then((r) => {
      if (on && r) setGot({ rows, i, r });
    });
    return () => {
      on = false;
    };
  }, [rows, i, now]);
  return now ?? (got && got.rows === rows && got.i === i ? got.r : undefined);
}

/** Reads the page of `guide` that holds a channel's programmes when it is not in memory; gives a value that changes
 *  once it is (a dependency for what reads them). */
export function useGuideFor(guide: Guide | null | undefined, channelId: string | undefined): number {
  const [n, setN] = useState(0);
  const missing = !!guide && channelId !== undefined && guide.nowNext(channelId, 0) === undefined;
  useEffect(() => {
    if (!missing || !guide || channelId === undefined) return undefined;
    let on = true;
    void guide.load([channelId]).then(() => {
      if (on) setN((x) => x + 1);
    });
    return () => {
      on = false;
    };
  }, [guide, channelId, missing]);
  return n;
}

/** `guide` once the channel's programmes are in memory (read now when they are not); undefined while they are read,
 *  as while a guide loads. */
export function useLoadedGuide(
  guide: Guide | null | undefined,
  channelId: string | undefined,
): Guide | null | undefined {
  useGuideFor(guide, channelId);
  return guide && channelId !== undefined && guide.nowNext(channelId, 0) === undefined ? undefined : guide;
}

/** The programmes of a channel from `from` to `to`: undefined while its guide (or the page of it that holds the
 *  channel's programmes: useProgrammes) loads; [] without one. */
export function windowOf(
  guide: Guide | null | undefined,
  id: string,
  from: number,
  to: number,
): Programme[] | undefined {
  return guide === undefined ? undefined : guide ? guide.window(id, from, to) : [];
}

/** A channel's programmes from `from` to `to` (windowOf), its page of the guide read first when it is not in memory. */
export function useProgrammes(
  guide: Guide | null | undefined,
  id: string | undefined,
  from: number,
  to: number,
): Programme[] | undefined {
  const read = useGuideFor(guide, id);
  return useMemo(
    () => (id === undefined ? undefined : windowOf(guide, id, from, to)),
    // `read`: the channel's programmes were read.
    [guide, id, from, to, read],
  );
}

/** The row of a channel the user keeps (Recent's first: the categories page's card), when it shows. */
export function useKeptRow(key: string | undefined, idx: LiveIndex): LiveRow | undefined {
  const [got, setGot] = useState<LiveRow | undefined>(undefined);
  const kept = useStore(liveData, (s) => s.kept);
  useEffect(() => {
    const p = key ? channelKeyParts(key) : undefined;
    const pos = key ? known.get(key) : undefined;
    const d = p ? idx.of.get(p.sourceId)?.d : undefined;
    if (!p || !d || pos === undefined || !shows(idx, p.sourceId, pos)) {
      setGot(undefined);
      return undefined;
    }
    let on = true;
    void readRow({ d, pos }).then((r) => {
      if (on) setGot(r);
    });
    return () => {
      on = false;
    };
  }, [key, idx, kept]);
  return got && got.key === key ? got : undefined;
}

// ── Clock ──
const clock = createStore<{ now: number }>(() => ({ now: nowSec() }));
let users = 0;
let tick: ReturnType<typeof setInterval> | undefined;
/** Epoch seconds, current to 30 s, while mounted. */
export function useNow(): number {
  useEffect(() => {
    if (users++ === 0) {
      clock.setState({ now: nowSec() });
      tick = setInterval(() => clock.setState({ now: nowSec() }), 30000);
    }
    return () => {
      if (--users === 0 && tick !== undefined) {
        clearInterval(tick);
        tick = undefined;
      }
    };
  }, []);
  return useStore(clock, (s) => s.now);
}
export { nowSec };

/** A programme's description, read from storage once the keys rest (a guide keeps none in memory): it shows shortly
 *  after the programme is focused or opened, never while a key is held. */
export function useDescription(
  guide: Guide | null | undefined,
  channelId: string | undefined,
  p: Programme | undefined,
): string | undefined {
  const [got, setGot] = useState<{ k: string; v?: string }>();
  const start = p ? p.start : undefined;
  const k = guide && channelId !== undefined && start !== undefined ? `${channelId}|${start}` : '';
  useEffect(() => {
    if (!guide || channelId === undefined || start === undefined) return undefined;
    let on = true;
    const key = `${channelId}|${start}`;
    const cancel = atRest(() => {
      guide.description(channelId, start).then(
        (v) => {
          if (on) setGot({ k: key, v });
        },
        () => undefined,
      );
    });
    return () => {
      on = false;
      cancel();
    };
  }, [guide, channelId, start]);
  return got && got.k === k ? got.v : undefined;
}
