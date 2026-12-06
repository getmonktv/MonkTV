// Live data shared by TV, Search and the player: the channels and guides of the enabled sources (loaded once, again
// after a sync, a change of sources or of a guide's time shift), the rows and the rail as the user arranged them, the
// Recent list (channels that opened, newest first), the category the user chose last and a clock that ticks every 30 s.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Guide, Programme, Source } from '@monktv/sources';
import { useStrings } from '../../i18n';
import { player } from '../../play';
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
  type UserEntry,
} from '../../state';
import {
  allRows,
  buildRail,
  createEpgBatcher,
  rowsFor,
  type EpgBatcher,
  type LiveRow,
  type RailEntry,
  type SourceLive,
} from './model';
import { strings } from './strings';
import { atRest } from '../../ui';

export interface LiveData {
  sources: readonly SourceLive[];
  /** The first load finished. */
  loaded: boolean;
}

export const liveData = createStore<LiveData>(() => ({ sources: [], loaded: false }));

let gen = 0;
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
    live.map(async (source): Promise<SourceLive> => {
      try {
        return { source, channels: await source.channels!(ctl.signal) };
      } catch {
        return { source, channels: [] };
      }
    }),
  );
  if (g !== gen) return;
  // Guides come after: the lists show first. A source without one has null at once; one that showed a guide keeps
  // showing it until the new one replaces it (a sync never blanks the programmes on screen).
  const before = new Map(liveData.getState().sources.map((d) => [d.source.entry.id, d.guide]));
  const shown = loaded
    .filter((d) => d.channels.length > 0)
    .map((d): SourceLive => {
      if (!d.source.guide) return { ...d, guide: null };
      const old = before.get(d.source.entry.id);
      return old ? { ...d, guide: old } : d;
    });
  liveData.setState({ sources: shown, loaded: true });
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

let started = false;
/** Loads the data the first time TV, Search or the player needs it, and keeps it current. */
export function startLive(): void {
  if (started) return;
  started = true;
  void reload();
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
  // Recent: a channel that opened (from TV, Home, Search or CH±).
  player.subscribe((s, prev) => {
    const p = s.playing;
    if (!p || p.kind !== 'channel' || s.working || s.failure) return;
    if (prev.playing === p && !prev.working) return;
    const c = p.channel;
    user.setLastUsed(
      p.userKey,
      { sourceId: p.sourceId, key: c.id },
      {
        channel: {
          sourceId: p.sourceId,
          id: c.id,
          name: c.name,
          ...(c.logo ? { logo: c.logo } : {}),
          ...(c.number !== undefined ? { number: c.number } : {}),
        },
      },
    );
  });
}

export function useLiveData(): LiveData {
  return useStore(liveData);
}

const RECENT_MAX = 30;
/** Channel keys that opened, newest first. */
export function recentKeys(entries: Readonly<Record<string, UserEntry>>): string[] {
  return Object.keys(entries)
    .map((k) => entries[k]!)
    .filter((e) => e.channel && e.last)
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT_MAX)
    .map((e) => e.key);
}
/** Favourite channel keys in the order they were added. */
export function favouriteKeys(): string[] {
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
  if (
    list.length !== prev.length ||
    list.some((d, i) => d.source !== prev[i]!.source || d.channels !== prev[i]!.channels)
  )
    ref.current = list.map((d) => ({ source: d.source, channels: d.channels }));
  return ref.current;
}

/** Stable identity for a list of keys that did not change. */
function useKeys(keys: string[]): string[] {
  const ref = useRef(keys);
  if (ref.current.join('\n') !== keys.join('\n')) ref.current = keys;
  return ref.current;
}

export interface LiveModel {
  data: LiveData;
  all: ReturnType<typeof allRows>;
  rail: RailEntry[];
  favs: string[];
  recent: string[];
  /** The rail entry shown: the one chosen (saved, or last this session), else Favourites, else the first source. */
  entry: RailEntry | undefined;
  /** Its rows. */
  rows: LiveRow[];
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
  const all = useMemo(() => allRows(lists, showAdult, groups, open), [lists, showAdult, groups, open]);
  const shut = withShut && !kids;
  const rail = useMemo(
    () =>
      buildRail(
        lists,
        all,
        favs,
        recent,
        { favourites: t.favourites, recent: t.recent, all: t.allChannels },
        groups,
        shut,
      ),
    [lists, all, favs, recent, t, groups, shut],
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
  const rows = useMemo(() => rowsFor(entry, all, favs, recent), [entry, all, favs, recent]);
  return { data, all, rail, favs, recent, entry, rows, choose };
}

/** Outside React (the player's number entry), with the rules of useLive: every row, and the rows of the entry chosen
 *  last (the list CH± walks). */
export function liveNow(): { all: ReturnType<typeof allRows>; shown: LiveRow[] } {
  const s = settings.getState();
  const all = allRows(liveData.getState().sources, adultShown(), s.groups, openGroups.getState());
  const id = liveChoice.getState().railId ?? '';
  const [kind, sourceId, ...group] = id.split(':');
  const entry: RailEntry | undefined =
    kind === 'fav' || kind === 'recent'
      ? { id, kind, label: '', count: 0 }
      : kind === 'all' || kind === 'g'
        ? { id, kind: kind === 'g' ? 'group' : 'all', label: '', count: 0, sourceId: sourceId!, group: group.join(':') }
        : undefined;
  return { all, shown: rowsFor(entry, all, favouriteKeys(), recentKeys(user.getState().entries)) };
}

/** Whether `key`'s channel plays already (live, not a catch-up, no failure): watching it again opens nothing. */
export function playsAlready(key: string): boolean {
  const s = player.getState();
  const p = s.playing;
  return !!p && p.kind === 'channel' && !p.catchup && p.userKey === key && !s.failure;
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

// ── Clock ──
const clock = createStore<{ now: number }>(() => ({ now: Math.floor(Date.now() / 1000) }));
let users = 0;
let tick: ReturnType<typeof setInterval> | undefined;
/** Epoch seconds, current to 30 s, while mounted. */
export function useNow(): number {
  useEffect(() => {
    if (users++ === 0) {
      clock.setState({ now: Math.floor(Date.now() / 1000) });
      tick = setInterval(() => clock.setState({ now: Math.floor(Date.now() / 1000) }), 30000);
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
export const nowSec = (): number => Math.floor(Date.now() / 1000);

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
