// The user's channels that air a day's events, found in their own guides (model's channelsFor), shared by Sport, a
// game's page and Home's Sport row: one search at a time, kept while the app runs.
import { useEffect, useState } from 'react';
import type { SportEvent } from '@monktv/catalog';
import { useLatest } from '../../nav';
import { nowSec, startLive, useLive, useNow } from '../../live/data';
import { useAdultShown, useOpenGroups, useSettings } from '../../state';
import type { LiveIndex } from '../../live/model';
import type { ProgrammeResult } from '../search/model';
import { channelsFor, isFollowed, stillShown } from './model';

export type Found = ReadonlyMap<string, readonly ProgrammeResult[]>;
const NONE: Found = new Map();
/** Home's row looks this far ahead. */
const AHEAD_MS = 12 * 3600_000;
/** How long after its start a game's replay may still be about to come. */
const REPLAY_MS = 6 * 3600_000;

/** The identity of a guide (a sync gives a new one) or of the user's categories: another one, and the channels are
 *  found again. */
const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (x: object): number => {
  let n = ids.get(x);
  if (n === undefined) ids.set(x, (n = nextId++));
  return n;
};

/** What was found for each event, and in what (the guides, the categories shown, whether it had ended): searched again
 *  when that changes. */
const known = new Map<string, { of: string; hits: readonly ProgrammeResult[] }>();
/** A few days' events. */
const KNOWN_MAX = 500;
const remember = (id: string, of: string, hits: readonly ProgrammeResult[]): void => {
  known.delete(id);
  known.set(id, { of, hits });
  if (known.size > KNOWN_MAX) for (const old of known.keys()) return void known.delete(old);
};

const ORDER = { in: 0, pre: 1, post: 2 } as const;

/** The channels that air each event of `day` (its local midnight); for one that ended, those that still keep it. One
 *  event after another (a slow TV keeps its keys), what plays first. `found` fills in as they come; `settled`, what
 *  orders the rows, once those not ended yet are done. An event whose search fails has none. Nothing is searched while
 *  `on` is false. */
export function useChannels(events: readonly SportEvent[], day: number, on = true): { found: Found; settled: Found } {
  const { data, all } = useLive();
  const hour = Math.floor(useNow() / 3600);
  const want = events.filter((e) => e.off !== 'postponed' && e.off !== 'canceled');
  const guides = data.sources
    .filter((d) => d.guide)
    .map((d) => `${d.source.entry.id}:${idOf(d.guide!)}`)
    .join();
  // Which channels show: adult ones, the groups hidden or locked, the locked ones the PIN opened.
  const rules = `${useAdultShown()}:${idOf(useSettings((s) => s.groups))}:${idOf(useOpenGroups())}`;
  // Again every hour: a tournament's channel is the one that shows it now, and a game that has just ended is kept only
  // once its programme ends too.
  const hourly = (e: SportEvent): boolean => !!e.end || (e.state === 'post' && hour * 3600_000 - e.start < REPLAY_MS);
  const stamp = (e: SportEvent): string => `${guides}|${rules}|${e.state === 'post'}|${hourly(e) ? hour : ''}`;
  const key = on ? want.map((e) => `${e.id}|${stamp(e)}`).join() : '';
  const latest = useLatest({ want, data, all });
  /** What is known already, without the channels of a category hidden or locked since. */
  const before = (list: readonly SportEvent[], idx: LiveIndex): Found =>
    new Map(list.map((e) => [e.id, stillShown(known.get(e.id)?.hits ?? [], idx)]));
  // The channels and guides load the first time something needs them (TV need not have opened).
  useEffect(() => {
    if (on) startLive();
  }, [on]);
  const [state, setState] = useState<{ found: Found; settled: Found }>(() => {
    const found = before(want, all);
    return { found, settled: found };
  });
  useEffect(() => {
    const { want: list, data: d, all: a } = latest.current;
    if (!key) return undefined;
    if (!guides) {
      setState({ found: NONE, settled: NONE });
      return undefined;
    }
    const ctl = new AbortController();
    const found = new Map(before(list, a));
    const todo = list
      .filter((e) => known.get(e.id)?.of !== stamp(e))
      .sort((x, y) => ORDER[x.state] - ORDER[y.state] || x.start - y.start);
    const settles = (rest: readonly SportEvent[]): boolean => !rest.some((e) => e.state !== 'post');
    const show = (settled: boolean): void =>
      setState((s) => {
        const now = new Map(found);
        return { found: now, settled: settled ? now : s.settled };
      });
    show(settles(todo));
    void (async () => {
      for (let i = 0; i < todo.length; i++) {
        const e = todo[i]!;
        const now = nowSec();
        const hits = await channelsFor(e, d.sources, a, day, now, ctl.signal).catch(() => []);
        if (ctl.signal.aborted) return;
        remember(e.id, stamp(e), hits);
        found.set(e.id, hits);
        show(settles(todo.slice(i + 1)));
      }
    })();
    return () => ctl.abort();
  }, [key]);
  return state;
}

/** Home's Sport row: what plays and what starts within 12 hours (nothing put off). */
export const comingUp = (events: readonly SportEvent[], now: number): SportEvent[] =>
  events.filter(
    (e) =>
      e.off !== 'postponed' &&
      e.off !== 'canceled' &&
      (e.state === 'in' || (e.state === 'pre' && e.start - now < AHEAD_MS)),
  );

/** Its order: playing first, then the followed teams' games, then the followed competitions', then those on the user's
 *  channels, then by start. */
export function gamesOrder(
  events: readonly SportEvent[],
  settled: Found,
  teams: ReadonlySet<string>,
  leagues: ReadonlySet<string>,
): SportEvent[] {
  const rank = new Map(
    events.map((e) => [
      e.id,
      (e.state === 'in' ? 0 : 6) +
        (isFollowed(e, teams) ? 0 : leagues.has(e.league.id) ? 2 : 4) +
        (settled.get(e.id)?.length ? 0 : 1),
    ]),
  );
  return events.slice().sort((a, b) => rank.get(a.id)! - rank.get(b.id)! || a.start - b.start);
}
