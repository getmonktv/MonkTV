// What is asked and when: all of football once every half hour and between two only the competitions with a game to
// follow; the others by what their games do; tennis and golf apart, never waited for; another day once, again after half
// an hour; football's one answer failing, its competitions one by one.
import { beforeAll, afterAll, describe, expect, it, vi } from 'vitest';
import type { League, Sports, SportEvent } from '@monktv/catalog';
import { dayAt, sportDay } from './model';

const serieA: League = { id: 'soccer/ita.1', sport: 'soccer', name: 'Serie A' };
const liga: League = { id: 'soccer/esp.1', sport: 'soccer', name: 'LaLiga' };
const nba: League = { id: 'basketball/nba', sport: 'basketball', name: 'NBA' };
const atp: League = { id: 'tennis/atp', sport: 'tennis', name: 'ATP' };
const wta: League = { id: 'tennis/wta', sport: 'tennis', name: 'WTA' };
const asked: string[] = [];
let down: string[] = [];
let major = false;
const ask = (what: string): void => {
  asked.push(what);
  if (down.includes(what)) throw new Error('down');
};
const game = (l: League, state: SportEvent['state'], more: Partial<SportEvent> = {}): SportEvent => ({
  id: `${l.id}/1`,
  league: l,
  name: 'A – B',
  start: Date.now() + (state === 'pre' ? 3 * 3600_000 : -60_000),
  state,
  ...more,
});
const fake = {
  leagues: [serieA, liga, nba, atp, wta],
  scoreboard: async (l: League) => {
    ask(l.name);
    return l === liga ? [] : [game(l, l === serieA ? 'in' : 'pre', l === atp && major ? { major } : {})];
  },
  football: async () => {
    ask('football');
    return new Map([[serieA.id, [game(serieA, 'in')]]]);
  },
} as unknown as Sports;
vi.mock('@monktv/catalog', async (real) => ({ ...(await real<object>()), createSports: () => fake }));
const { eventsOf, round, sportsDays } = await import('./data');

const MIN = 60_000;
const at = async (ms: number, day = sportDay(ms)): Promise<string[]> => {
  vi.setSystemTime(ms);
  asked.length = 0;
  await round(day, new AbortController().signal);
  await new Promise((go) => setTimeout(go, 0));
  // A day may be two of ESPN's, by the time zone the test runs in.
  return [...new Set(asked)].sort();
};
const noon = (d: number): number => new Date(2026, 11, d, 12).getTime();

describe('what is asked and when', () => {
  beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'] }));
  afterAll(() => void vi.useRealTimers());

  it('today: football once every half hour, between two what plays and what is to finish', async () => {
    const t0 = noon(18);
    expect(await at(t0)).toEqual(['ATP', 'NBA', 'WTA', 'football']);
    expect(sportsDays.getState().days.get(sportDay(t0))).toMatchObject({ loaded: true, failed: false });
    expect(await at(t0 + MIN / 2)).toEqual(['Serie A']);
    expect(await at(t0 + 5 * MIN)).toEqual(['NBA', 'Serie A']);
    // Tennis, with games to come: every 15 minutes; one that fails is asked again at the next round.
    down = ['ATP'];
    expect(await at(t0 + 15 * MIN)).toEqual(['ATP', 'NBA', 'Serie A', 'WTA']);
    down = [];
    expect(await at(t0 + 15.5 * MIN)).toEqual(['ATP', 'Serie A']);
    expect(await at(t0 + 30 * MIN)).toEqual(['NBA', 'WTA', 'football']);
  });

  it('another day: once, again only after half an hour', async () => {
    const t0 = noon(18) + 60 * MIN;
    const tomorrow = dayAt(sportDay(t0), 1);
    expect(await at(t0, tomorrow)).toEqual(['ATP', 'NBA', 'WTA', 'football']);
    expect(await at(t0 + 20 * MIN, tomorrow)).toEqual([]);
    expect(await at(t0 + 31 * MIN, tomorrow)).toEqual(['ATP', 'NBA', 'WTA', 'football']);
  });

  it("a Slam's one answer holds the women's matches: theirs is not asked", async () => {
    major = true;
    expect(await at(noon(20))).toEqual(['ATP', 'NBA', 'football']);
    major = false;
  });

  it('football down: its competitions one by one; those down too, the day says so', async () => {
    down = ['football'];
    const day = sportDay(noon(22));
    expect(await at(noon(22))).toEqual(['ATP', 'LaLiga', 'NBA', 'Serie A', 'WTA', 'football']);
    expect(sportsDays.getState().days.get(day)?.noFootball).toBe(false);
    // Then only those with a game, until the one answer's next try.
    expect(await at(noon(22) + MIN / 2)).toEqual(['Serie A']);
    down = ['football', 'Serie A', 'LaLiga'];
    await at(noon(24));
    expect(sportsDays.getState().days.get(sportDay(noon(24)))).toMatchObject({ noFootball: true, failed: false });
    down = ['football', 'Serie A', 'LaLiga', 'NBA', 'ATP', 'WTA'];
    await at(noon(26));
    expect(sportsDays.getState().days.get(sportDay(noon(26)))).toMatchObject({ noFootball: true, failed: true });
    down = [];
  });

  it('a day dropped is asked whole again when it is opened again', async () => {
    const t0 = noon(28);
    const day = (n: number): number => dayAt(sportDay(t0), n);
    await at(t0);
    for (const n of [1, 2, 3]) await at(t0, day(n));
    expect(sportsDays.getState().days.has(day(1))).toBe(false);
    // Left halfway: what did not come is due the next time.
    const left = new AbortController();
    left.abort();
    down = ['football', 'Serie A', 'LaLiga'];
    await round(day(1), left.signal);
    down = [];
    expect(await at(t0 + MIN, day(1))).toContain('football');
  });

  it('a match in both the ATP and the WTA answer is one', () => {
    const e = game(atp, 'pre');
    const day = sportDay(e.start);
    expect(
      eventsOf(
        new Map([
          [atp.id, [e]],
          [wta.id, [{ ...e }]],
        ]),
        day,
        true,
      ),
    ).toEqual([e]);
  });
});
