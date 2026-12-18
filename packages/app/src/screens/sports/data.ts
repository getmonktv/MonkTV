// Today's events, kept while the app runs and asked again only while a screen shows them and the app is in view: the
// competitions with a game on (or about to start) every 30 s, every competition every 5 minutes. Tennis and golf
// answer with every match of a tournament (MBs): asked apart every 15 minutes, so the rest never waits for them.
import { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { createSports, type League, type Match, type Sports, type SportEvent } from '@monktv/catalog';
import { platform } from '../../platform';

const LIVE_MS = 30_000;
const ALL_MS = 5 * 60_000;
const SOON_MS = 10 * 60_000;
const HEAVY_MS = 15 * 60_000;

export interface SportsDay {
  /** By competition id: its current scoreboard. */
  byLeague: ReadonlyMap<string, readonly SportEvent[]>;
  /** When every competition was last asked (ms), tennis and golf aside. */
  at: number;
  /** When tennis and golf were last asked (ms). */
  heavyAt: number;
  /** Every competition failed on the last full round, and none is known. */
  failed: boolean;
}

export const sportsDay = createStore<SportsDay>(() => ({ byLeague: new Map(), at: 0, heavyAt: 0, failed: false }));
let espn: Sports | undefined;

const busy = (e: SportEvent, now: number): boolean =>
  e.state === 'in' || (e.state === 'pre' && e.start - now < SOON_MS && (!e.off || e.off === 'delayed'));
const heavy = (l: League): boolean => l.sport === 'tennis' || l.sport === 'golf';

/** Asks for `leagues` and keeps each answer that comes. How many came. */
async function ask(sb: Sports, leagues: readonly League[], signal: AbortSignal): Promise<number> {
  const answers = await Promise.allSettled(leagues.map((l) => sb.scoreboard(l, signal)));
  if (signal.aborted) return 0;
  const byLeague = new Map(sportsDay.getState().byLeague);
  let ok = 0;
  answers.forEach((a, i) => {
    if (a.status !== 'fulfilled') return;
    ok++;
    byLeague.set(leagues[i]!.id, a.value);
  });
  if (ok) sportsDay.setState({ byLeague });
  return ok;
}

/** One round of asking (exported for its test): what is due, as the header says. */
export async function round(signal: AbortSignal): Promise<void> {
  const sb = (espn ??= createSports());
  const s = sportsDay.getState();
  const now = Date.now();
  if (now - s.heavyAt >= HEAVY_MS) {
    // Not waited for: the light competitions show first.
    sportsDay.setState({ heavyAt: now });
    void ask(sb, sb.leagues.filter(heavy), signal).then((ok) => {
      if (!ok) sportsDay.setState({ heavyAt: s.heavyAt });
    });
  }
  const full = now - s.at >= ALL_MS;
  const leagues = sb.leagues.filter(
    (l) => !heavy(l) && (full || (s.byLeague.get(l.id) ?? []).some((e) => busy(e, now))),
  );
  if (!leagues.length) return;
  const ok = await ask(sb, leagues, signal);
  if (full && !signal.aborted)
    sportsDay.setState({ at: ok ? now : s.at, failed: !ok && !sportsDay.getState().byLeague.size });
}

// One loop however many screens show the day (Sport and Home's row): it runs while one does and the app is in view.
let users = 0;
let ctl = new AbortController();
let timer: ReturnType<typeof setTimeout> | undefined;
let offVisibility: (() => void) | undefined;

function tick(): void {
  const signal = ctl.signal;
  void round(signal)
    .catch(() => undefined)
    .then(() => {
      if (!signal.aborted) timer = setTimeout(tick, LIVE_MS);
    });
}
function stop(): void {
  ctl.abort();
  clearTimeout(timer);
}
function start(): void {
  stop();
  ctl = new AbortController();
  tick();
}

/** Asks for a full round at once (Try again). */
export function refreshSports(): void {
  sportsDay.setState({ at: 0, heavyAt: 0, failed: false });
  if (users) start();
}

/** The day, asked again while a screen that calls this with `on` is mounted and the app is in view. */
export function useSportsDay(on = true): SportsDay {
  useEffect(() => {
    if (!on) return undefined;
    if (users++ === 0) {
      start();
      offVisibility = platform.onVisibility((v) => (v ? start() : stop()));
    }
    return () => {
      if (--users) return;
      stop();
      offVisibility?.();
      offVisibility = undefined;
    };
  }, [on]);
  return useStore(sportsDay);
}

/** The event of that id in the day known, if any. */
export const eventOf = (day: SportsDay, id: string): SportEvent | undefined => {
  for (const list of day.byLeague.values()) for (const e of list) if (e.id === id) return e;
  return undefined;
};

/** The game's line-ups, moments and numbers (ESPN's summary): asked when the page opens, then every minute while it
 *  plays and the page is on top. `failed`: the first ask failed. */
export function useMatch(e: SportEvent | undefined, on: boolean): { match?: Match; failed: boolean } {
  const [state, setState] = useState<{ id?: string; match?: Match; failed: boolean }>({ failed: false });
  const id = e?.id;
  const live = e?.state === 'in';
  useEffect(() => {
    if (!e || !on) return undefined;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = (): void => {
      void (espn ??= createSports()).match(e, ctl.signal).then(
        (match) => {
          if (ctl.signal.aborted) return;
          setState({ id: e.id, match, failed: false });
          if (live) timer = setTimeout(ask, 60_000);
        },
        () => {
          if (ctl.signal.aborted) return;
          setState((s) => (s.id === e.id && s.match ? s : { id: e.id, failed: true }));
          if (live) timer = setTimeout(ask, 60_000);
        },
      );
    };
    ask();
    return () => {
      ctl.abort();
      clearTimeout(timer);
    };
    // The event's identity and whether it plays, not each new score.
  }, [id, live, on]);
  return state.id === id ? state : { failed: false };
}
