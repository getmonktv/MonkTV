// How often the day is asked: every competition every 5 minutes, those with a game on every round, tennis and golf
// apart every 15 minutes, never waited for.
import { describe, expect, it, vi } from 'vitest';
import type { League, Sports, SportEvent } from '@monktv/catalog';

const soccer: League = { id: 'soccer/ita.1', sport: 'soccer', name: 'Serie A' };
const nba: League = { id: 'basketball/nba', sport: 'basketball', name: 'NBA' };
const atp: League = { id: 'tennis/atp', sport: 'tennis', name: 'ATP' };
const asked: string[] = [];
let heavyFails = false;
const game = (league: League, state: SportEvent['state']): SportEvent => ({
  id: `${league.id}/1`,
  league,
  name: 'A – B',
  start: Date.now() - 60_000,
  state,
});
const fake = {
  leagues: [soccer, nba, atp],
  scoreboard: async (l: League) => {
    asked.push(l.sport);
    if (l === atp && heavyFails) throw new Error('down');
    return [game(l, l === soccer ? 'in' : 'post')];
  },
} as unknown as Sports;
vi.mock('@monktv/catalog', async (real) => ({ ...(await real<object>()), createSports: () => fake }));
const { round, sportsDay } = await import('./data');

const at = async (ms: number): Promise<string[]> => {
  vi.setSystemTime(ms);
  asked.length = 0;
  await round(new AbortController().signal);
  await new Promise((go) => setTimeout(go, 0));
  return [...asked].sort();
};

describe('the day asked again', () => {
  it('asks all, then only what plays, everything every 5 minutes, tennis apart every 15', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const t0 = Date.parse('2026-12-18T15:00:00Z');
    expect(await at(t0)).toEqual(['basketball', 'soccer', 'tennis']);
    expect(sportsDay.getState().byLeague.size).toBe(3);
    // 30 s on: only the competition with a game on.
    expect(await at(t0 + 30_000)).toEqual(['soccer']);
    // 5 minutes on: every competition but tennis.
    expect(await at(t0 + 5 * 60_000)).toEqual(['basketball', 'soccer']);
    // 15 minutes on: everything, tennis too; a failure there is asked again at the next round.
    heavyFails = true;
    expect(await at(t0 + 15 * 60_000)).toEqual(['basketball', 'soccer', 'tennis']);
    heavyFails = false;
    expect(await at(t0 + 15 * 60_000 + 30_000)).toEqual(['soccer', 'tennis']);
    expect(await at(t0 + 16 * 60_000)).toEqual(['soccer']);
    vi.useRealTimers();
  });
});
