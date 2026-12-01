// Live data shared by Live and the Guide: the channels and guides of the enabled sources (loaded once, again after a
// sync or a change of sources), the Recent list (channels that opened, newest first), the rail entry the user chose last
// (Live and the Guide show the same one) and a clock that ticks every 30 s.
import { useEffect } from 'react';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { Source } from '@monktv/sources';
import { player } from '../../play';
import { sources, user, type UserEntry } from '../../state';
import type { SourceLive } from './model';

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
  const shown = loaded.filter((d) => d.channels.length > 0);
  liveData.setState({ sources: shown, loaded: true });
  // Guides come after: the lists show first.
  for (const d of shown) {
    if (!d.source.guide) continue;
    d.source.guide(ctl.signal).then(
      (guide) => {
        if (g !== gen || !guide) return;
        liveData.setState((s) => ({ sources: s.sources.map((x) => (x.source === d.source ? { ...x, guide } : x)) }));
      },
      () => undefined,
    );
  }
}

let started = false;
/** Loads the data the first time Live or the Guide opens, and keeps it current. */
export function startLive(): void {
  if (started) return;
  started = true;
  void reload();
  sources.subscribe((s, prev) => {
    // A source was added, removed, moved or switched; or a sync finished (new lists and guide).
    if (s.entries !== prev.entries || (prev.syncing && prev.syncing !== s.syncing)) void reload();
  });
  // Recent: a channel that opened (from Live, the Guide, Home or CH±).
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

/** The rail entry chosen last in Live or the Guide (this session). */
export const liveChoice = createStore<{ railId?: string }>(() => ({}));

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
