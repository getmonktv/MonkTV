// The user's channels that air the day's events, found in their own guides (model's channelsFor), shared by Sport and
// Home's Sport row: one search at a time, kept while the app runs.
import { useEffect, useState } from 'react';
import type { SportEvent } from '@monktv/catalog';
import { useLatest } from '../../nav';
import { nowSec, startLive, useLive, useNow } from '../../live/data';
import type { ProgrammeResult } from '../search/model';
import { channelsFor, dayOrder } from './model';

export type Found = ReadonlyMap<string, readonly ProgrammeResult[]>;
const NONE: Found = new Map();
const AHEAD_MS = 12 * 3600_000;

/** Each guide's identity: a sync gives a new one, so the channels are found again. */
const guideIds = new WeakMap<object, number>();
let nextGuide = 0;
const guideId = (g: object): number => {
  let n = guideIds.get(g);
  if (n === undefined) guideIds.set(g, (n = nextGuide++));
  return n;
};

/** The last search's channels, kept while the app runs: back from the player, the order is the one left. */
let lastFound: Found = NONE;
/** Every event's channels found this hour, whichever search found them (the match page shows them). */
const known = new Map<string, readonly ProgrammeResult[]>();
export const channelsKnown = (id: string): readonly ProgrammeResult[] | undefined => known.get(id);

/** The channels that air each event that plays or starts within 12 hours, found once per hour, per day's events and
 *  per guide, one event after another (a slow TV keeps its keys). `found` fills in as they come; `settled` is the last
 *  complete search's, what orders the rows. An event whose search fails has none. Nothing is searched while `on` is
 *  false. */
export function useChannels(events: readonly SportEvent[], on = true): { found: Found; settled: Found } {
  const { data, all } = useLive();
  const now = useNow();
  const want = events.filter(
    (e) =>
      e.off !== 'postponed' &&
      e.off !== 'canceled' &&
      (e.state === 'in' || (e.state === 'pre' && e.start - now * 1000 < AHEAD_MS)),
  );
  const guides = data.sources.filter((d) => d.guide).map((d) => `${d.source.entry.id}:${guideId(d.guide!)}`);
  const key = on ? `${want.map((e) => e.id).join()}|${Math.floor(now / 3600)}|${guides.join()}` : '';
  const latest = useLatest({ want, data, all });
  // The channels and guides load the first time something needs them (TV need not have opened).
  useEffect(() => {
    if (on) startLive();
  }, [on]);
  const [state, setState] = useState<{ found: Found; settled: Found }>({ found: lastFound, settled: lastFound });
  useEffect(() => {
    const { want: list, data: d, all: a } = latest.current;
    if (!key) return undefined;
    if (!guides.length || !list.length) {
      lastFound = NONE;
      setState({ found: NONE, settled: NONE });
      return undefined;
    }
    const ctl = new AbortController();
    void (async () => {
      const found = new Map<string, readonly ProgrammeResult[]>();
      for (const e of list) {
        const hits = await channelsFor(e, d.sources, a, nowSec(), ctl.signal).catch(() => []);
        if (ctl.signal.aborted) return;
        found.set(e.id, hits);
        known.set(e.id, hits);
        setState((s) => ({ ...s, found: new Map([...s.found, [e.id, hits]]) }));
      }
      lastFound = found;
      setState({ found, settled: found });
    })();
    return () => ctl.abort();
  }, [key]);
  return state;
}

/** Home's Sport row: what plays and what starts within 12 hours (nothing put off), playing first, yours first. */
export function comingUp(events: readonly SportEvent[], settled: Found, now: number): SportEvent[] {
  const near = events.filter(
    (e) =>
      e.off !== 'postponed' &&
      e.off !== 'canceled' &&
      (e.state === 'in' || (e.state === 'pre' && e.start - now < AHEAD_MS)),
  );
  return dayOrder(near, (e) => !!settled.get(e.id)?.length);
}
