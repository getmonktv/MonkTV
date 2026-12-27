// The days' events, kept while the app runs (today's and the last two others opened). Today's are asked again only while
// a screen shows them and the app is in view: a competition with a game on (or about to start) every 30 s, one with
// games still to finish every 5 minutes, the others every half hour. All of football comes in one answer, once every half
// hour; between two, a competition is asked alone. Tennis and golf answer with a whole tournament (MBs): never waited
// for, and asked less often. Another day is asked when it is opened, again after half an hour, never on a timer.
import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { createSports, type League, type Match, type Sports, type SportEvent, type Standings } from '@monktv/catalog';
import { platform } from '../../platform';
import { dayAt, dayWindow, espnDays, inDay, sportDay } from './model';

const MIN = 60_000;
const LIVE_MS = MIN / 2;
const SOON_MS = 10 * MIN;
const FULL_MS = 30 * MIN;
/** Other days kept besides today. */
const OTHERS = 2;
/** The key of football's one answer, among the competitions'. */
const FOOTBALL = 'football';

export interface SportsDay {
  /** By competition id: its events, those of the days around included (a race weekend comes whole). */
  byLeague: ReadonlyMap<string, readonly SportEvent[]>;
  /** The first round has ended, tennis and golf aside. */
  loaded: boolean;
  /** Nothing came, and nothing is known. */
  failed: boolean;
  /** Football did not come, and none is known. */
  noFootball: boolean;
}
const EMPTY: SportsDay = { byLeague: new Map(), loaded: false, failed: false, noFootball: false };

export const sportsDays = createStore<{
  /** By the day's local midnight. */
  days: ReadonlyMap<number, SportsDay>;
  /** The next game of the followed football teams, by team key. */
  next: ReadonlyMap<string, SportEvent>;
}>(() => ({ days: new Map(), next: new Map() }));
/** When each competition of each day was last asked (ms): `${day}|${league}`. */
const asked = new Map<string, number>();
let espn: Sports | undefined;
const sports = (): Sports => (espn ??= createSports());

const heavy = (l: League): boolean => l.sport === 'tennis' || l.sport === 'golf';

/** The day is asked for afresh. */
const forget = (day: number): void => {
  for (const key of [...asked.keys()]) if (key.startsWith(`${day}|`)) asked.delete(key);
};

function patch(day: number, p: Partial<SportsDay>): void {
  const days = new Map(sportsDays.getState().days);
  const old = days.get(day) ?? EMPTY;
  // The last opened last: the others kept are the most recent.
  days.delete(day);
  days.set(day, { ...old, ...p });
  const today = sportDay(Date.now());
  const others = [...days.keys()].filter((d) => d !== today);
  for (const d of others.slice(0, Math.max(0, others.length - OTHERS))) {
    days.delete(d);
    forget(d);
  }
  sportsDays.setState({ days });
}

/** How long a competition's answer holds today: by what its games of the day are doing. */
function holds(l: League, list: readonly SportEvent[], day: number, now: number): number {
  const due = list.filter((e) => inDay(e, day, true) && e.state !== 'post' && (!e.off || e.off === 'delayed'));
  if (due.some((e) => e.state === 'in' || e.start - now < SOON_MS)) return heavy(l) ? 2 * MIN : LIVE_MS;
  return due.length ? (heavy(l) ? 15 : 5) * MIN : FULL_MS;
}

/** One round of asking for `day` (exported for its test): what is due, as the header says. */
export async function round(day: number, signal: AbortSignal): Promise<void> {
  const sb = sports();
  const now = Date.now();
  const current = day === sportDay(now);
  const known = (): ReadonlyMap<string, readonly SportEvent[]> =>
    sportsDays.getState().days.get(day)?.byLeague ?? EMPTY.byLeague;
  const { from, to } = dayWindow(day);
  // Early in the morning a night game abroad still plays, on ESPN's day before.
  const days = espnDays(current ? Math.min(from, now - 180 * MIN) : from, to);
  const last = (key: string): number => asked.get(`${day}|${key}`) ?? 0;
  const due = (key: string, ms: number): boolean => !known().size || now - last(key) >= ms;
  const got = new Map<string, readonly SportEvent[]>();
  /** Every ESPN day of a competition's; the ask counts only once answered. */
  const ask = async (l: League): Promise<boolean> => {
    const key = `${day}|${l.id}`;
    const before = asked.get(key);
    asked.set(key, now);
    try {
      // A tournament comes whole on any of its days.
      const lists = await Promise.all((heavy(l) ? days.slice(-1) : days).map((d) => sb.scoreboard(l, d, signal)));
      got.set(l.id, once(lists.flat()));
      return true;
    } catch {
      if (before === undefined) asked.delete(key);
      else asked.set(key, before);
      return false;
    }
  };
  const put = (more: Partial<SportsDay> = {}): void => patch(day, { byLeague: new Map([...known(), ...got]), ...more });

  const list = (l: League): readonly SportEvent[] => known().get(l.id) ?? [];
  const isDue = (l: League): boolean => due(l.id, current ? holds(l, list(l), day, now) : FULL_MS);

  // Tennis and golf, one after another. A Slam's answer holds the women's matches too: theirs is not asked.
  const late = sb.leagues.filter((l) => heavy(l) && isDue(l));
  if (late.length)
    void (async () => {
      for (const l of late) {
        if (l.id === 'tennis/wta' && (got.get('tennis/atp') ?? known().get('tennis/atp'))?.some((e) => e.major))
          continue;
        if (await ask(l)) put();
        if (signal.aborted) return;
      }
    })();

  const soccer = sb.leagues.filter((l) => l.sport === 'soccer');
  const all = due(FOOTBALL, FULL_MS);
  const football = async (): Promise<boolean> => {
    if (!all) {
      // One with no game that day has nothing to follow.
      await Promise.all(soccer.filter((l) => list(l).length && isDue(l)).map(ask));
      return true;
    }
    try {
      const answers = await Promise.all(days.map((d) => sb.football(d, signal)));
      for (const l of soccer) {
        got.set(l.id, once(answers.flatMap((a) => a.get(l.id) ?? [])));
        asked.set(`${day}|${l.id}`, now);
      }
      asked.set(`${day}|${FOOTBALL}`, now);
      return true;
    } catch {
      if (signal.aborted) return false;
      // One by one, then, and those with a game after that; the one answer is tried again in half an hour.
      const some = (await Promise.all(soccer.map(ask))).some(Boolean);
      if (some) asked.set(`${day}|${FOOTBALL}`, now);
      return some;
    }
  };
  const others = sb.leagues.filter((l) => l.sport !== 'soccer' && !heavy(l) && isDue(l));
  const [ok, rest] = await Promise.all([football(), Promise.all(others.map(ask))]);
  // Left halfway: what came is kept, as it will not be asked again soon.
  if (signal.aborted) return put();
  const known2 = known();
  put({
    loaded: true,
    noFootball: !ok && !soccer.some((l) => known2.has(l.id)),
    failed: !ok && !rest.some(Boolean) && !known2.size,
  });
}

/** Each event once: two of ESPN's days may both hold a race weekend. */
const once = (list: readonly SportEvent[]): SportEvent[] => {
  const seen = new Set<string>();
  return list.filter((e) => !seen.has(e.id) && !!seen.add(e.id));
};

/** A day's events, each once: the men's and the women's answers both hold a combined tennis tournament. */
export const eventsOf = (byLeague: SportsDay['byLeague'], day: number, current: boolean): SportEvent[] =>
  once([...byLeague.values()].flat().filter((e) => inDay(e, day, current)));

// One loop however many screens show today (Sport, a game's page, Home's row): it runs while one does and the app is
// in view.
let users = 0;
let ctl = new AbortController();
let timer: ReturnType<typeof setTimeout> | undefined;
let offVisibility: (() => void) | undefined;

function tick(): void {
  const signal = ctl.signal;
  void round(sportDay(Date.now()), signal)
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

/** Asks for everything of `day` at once (Try again). */
export function refreshSports(day: number): void {
  forget(day);
  patch(day, { failed: false, noFootball: false, loaded: false });
  if (day === sportDay(Date.now())) {
    if (users) start();
  } else void round(day, new AbortController().signal);
}

/** A day (its local midnight), asked for while a screen that calls this with `on` is mounted: today's again and again
 *  while the app is in view, another's once. `current`: it is today (a day picked ahead becomes it at 6). */
export function useSportsDay(day: number, current: boolean, on = true): SportsDay {
  useEffect(() => {
    if (!on) return undefined;
    if (!current) {
      const one = new AbortController();
      void round(day, one.signal);
      return () => one.abort();
    }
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
  }, [day, current, on]);
  return useStore(sportsDays, (s) => s.days.get(day)) ?? EMPTY;
}

/** The event of that id among all that is known. */
export function eventOf(s: ReturnType<typeof sportsDays.getState>, id: string): SportEvent | undefined {
  // The day opened last first: its answer is the newest.
  for (const d of [...s.days.values()].reverse())
    for (const list of d.byLeague.values()) for (const e of list) if (e.id === id) return e;
  for (const e of s.next.values()) if (e.id === id) return e;
  return undefined;
}

/** When each followed team's calendar was last asked (ms). */
const calendars = new Map<string, number>();
/** How far ahead a next game is worth showing. */
const NEXT_DAYS = 14;

/** The next games of the football teams among `teams` (team keys), each calendar asked once a day, one after another,
 *  while `on`. */
export function useNext(teams: readonly string[], day: number, on: boolean): readonly SportEvent[] {
  const key = teams.filter((k) => k.startsWith('soccer/')).join();
  useEffect(() => {
    if (!on || !key) return undefined;
    const one = new AbortController();
    void (async () => {
      for (const team of key.split(',')) {
        if ((calendars.get(team) ?? 0) >= day) continue;
        const e = await sports()
          .next(team.slice('soccer/'.length), one.signal)
          .catch(() => null);
        if (one.signal.aborted) return;
        if (e === null) continue;
        calendars.set(team, Date.now());
        const next = new Map(sportsDays.getState().next);
        if (e) next.set(team, e);
        else next.delete(team);
        sportsDays.setState({ next });
      }
    })();
    return () => one.abort();
  }, [key, day, on]);
  const next = useStore(sportsDays, (s) => s.next);
  return useMemo(() => {
    const until = dayAt(day, NEXT_DAYS);
    // Two followed teams may meet.
    return once(
      key.split(',').flatMap((k) => {
        const e = next.get(k);
        return e && e.start >= dayWindow(day).to && e.start < until ? [e] : [];
      }),
    );
  }, [key, day, next]);
}

/** Asks for something about a competition while `league` is given: its answer (undefined until it comes), `failed`. */
function useAnswer<T>(
  league: League | undefined,
  key: string | number,
  ask: (l: League, signal: AbortSignal) => Promise<T>,
): { answer?: T; failed?: boolean } {
  const [state, setState] = useState<{ of?: string; answer?: T; failed?: boolean }>({});
  const of = league && `${league.id}|${key}`;
  useEffect(() => {
    if (!league) return undefined;
    const one = new AbortController();
    ask(league, one.signal).then(
      (answer) => !one.signal.aborted && setState({ of, answer }),
      () => !one.signal.aborted && setState({ of, failed: true }),
    );
    return () => one.abort();
  }, [of]);
  return of && state.of === of ? state : {};
}

/** The day of a competition's first event after `day`, looked for while `league` is given. */
export function useNextDay(league: League | undefined, day: number): number | undefined {
  const { answer } = useAnswer(league, day, (l, signal) => sports().nextStart(l, dayWindow(day).to, signal));
  return answer && sportDay(answer);
}

/** A competition's tables, asked when its page opens and by `again` (another number). */
export function useStandings(league: League | undefined, again: number): { table?: Standings; failed: boolean } {
  const { answer, failed } = useAnswer(league, again, (l, signal) => sports().standings(l, signal));
  return { ...(answer ? { table: answer } : {}), failed: !!failed };
}

/** A football game's line-ups, moments, numbers and table (ESPN's summary): asked when the page opens, then every
 *  minute while it plays, the page is on top and the app in view. `failed`: the first ask failed. */
export function useMatch(e: SportEvent | undefined, on: boolean): { match?: Match; failed: boolean } {
  const [state, setState] = useState<{ id?: string; match?: Match; failed: boolean }>({ failed: false });
  const id = e?.id;
  const live = e?.state === 'in';
  useEffect(() => {
    if (!e || !on) return undefined;
    const ctl = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let inView = true;
    const again = (): void => {
      clearTimeout(timer);
      if (live && inView) timer = setTimeout(ask, 60_000);
    };
    const ask = (): void => {
      void sports()
        .match(e, ctl.signal)
        .then(
          (match) => {
            if (ctl.signal.aborted) return;
            setState({ id: e.id, match, failed: false });
            again();
          },
          () => {
            if (ctl.signal.aborted) return;
            setState((s) => (s.id === e.id && s.match ? s : { id: e.id, failed: true }));
            again();
          },
        );
    };
    ask();
    const unwatch = platform.onVisibility((v) => {
      inView = v;
      if (v && live) ask();
      else clearTimeout(timer);
    });
    return () => {
      unwatch();
      ctl.abort();
      clearTimeout(timer);
    };
    // The event's identity and whether it plays, not each new score.
  }, [id, live, on]);
  return state.id === id ? state : { failed: false };
}
