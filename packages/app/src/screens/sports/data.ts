// Today's events, kept while the app runs and asked again only while a screen shows them and the app is in view: the
// competitions with a game on (or about to start) every 30 s, every competition every 5 minutes. Tennis and golf
// answer with every match of a tournament (MBs): they wait for the 5 minutes.
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { createSports, type League, type Sports, type SportEvent } from '@monktv/catalog';
import { platform } from '../../platform';

const LIVE_MS = 30_000;
const ALL_MS = 5 * 60_000;
const SOON_MS = 10 * 60_000;

export interface SportsDay {
  /** By competition id: its current scoreboard. */
  byLeague: ReadonlyMap<string, readonly SportEvent[]>;
  /** When every competition was last asked (ms). */
  at: number;
  /** Every competition failed on the last full round, and none is known. */
  failed: boolean;
}

export const sportsDay = createStore<SportsDay>(() => ({ byLeague: new Map(), at: 0, failed: false }));
let espn: Sports | undefined;
/** The mounted screen's: a round now. */
let restart: (() => void) | undefined;

const busy = (e: SportEvent, now: number): boolean =>
  e.state === 'in' || (e.state === 'pre' && e.start - now < SOON_MS && !e.off);
const heavy = (l: League): boolean => l.sport === 'tennis' || l.sport === 'golf';

async function round(signal: AbortSignal): Promise<void> {
  espn ??= createSports();
  const s = sportsDay.getState();
  const now = Date.now();
  const full = now - s.at >= ALL_MS;
  const leagues = full
    ? espn.leagues
    : espn.leagues.filter((l) => !heavy(l) && (s.byLeague.get(l.id) ?? []).some((e) => busy(e, now)));
  if (!leagues.length) return;
  const sb = espn;
  const answers = await Promise.allSettled(leagues.map((l) => sb.scoreboard(l, signal)));
  if (signal.aborted) return;
  const byLeague = new Map(sportsDay.getState().byLeague);
  let ok = 0;
  answers.forEach((a, i) => {
    if (a.status !== 'fulfilled') return;
    ok++;
    byLeague.set(leagues[i]!.id, a.value);
  });
  sportsDay.setState({
    byLeague,
    ...(full ? { at: ok ? now : s.at, failed: !ok && !byLeague.size } : {}),
  });
}

/** Asks for a full round at once (Try again). */
export function refreshSports(): void {
  sportsDay.setState({ at: 0, failed: false });
  restart?.();
}

/** The day, asked again while the calling screen is mounted and the app is in view. */
export function useSportsDay(): SportsDay {
  useEffect(() => {
    let ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = (): void => {
      const signal = ctl.signal;
      void round(signal)
        .catch(() => undefined)
        .then(() => {
          if (!signal.aborted) timer = setTimeout(tick, LIVE_MS);
        });
    };
    const stop = (): void => {
      ctl.abort();
      clearTimeout(timer);
    };
    const start = (): void => {
      stop();
      ctl = new AbortController();
      tick();
    };
    start();
    restart = start;
    const off = platform.onVisibility((v) => (v ? start() : stop()));
    return () => {
      stop();
      off();
      if (restart === start) restart = undefined;
    };
  }, []);
  return useStore(sportsDay);
}
