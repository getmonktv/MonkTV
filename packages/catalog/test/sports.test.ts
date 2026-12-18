// ESPN's scoreboards read into rows: pure, no network.
import { describe, expect, it } from 'vitest';
import { LEAGUES, readScoreboard, type League } from '../src/sports';

const league = (id: string): League => LEAGUES.find((l) => l.id === id)!;
const status = (state: string, name: string, shortDetail: string, displayClock?: string) => ({
  type: { state, name, shortDetail },
  ...(displayClock ? { displayClock } : {}),
});

describe('readScoreboard', () => {
  it('reads a game: its sides, score, state and minute', () => {
    const json = {
      events: [
        {
          id: '1',
          date: '2026-12-18T17:30Z',
          name: 'Ebano at Granito',
          competitions: [
            {
              date: '2026-12-18T17:30Z',
              status: status('in', 'STATUS_IN_PROGRESS', "67'", "67'"),
              competitors: [
                {
                  homeAway: 'home',
                  score: '1',
                  team: { displayName: 'Granito FC', shortDisplayName: 'Granito', abbreviation: 'GRA', logo: 'g.png' },
                },
                { homeAway: 'away', score: '0', team: { displayName: 'Ebano United', shortDisplayName: 'Ebano' } },
              ],
            },
          ],
        },
        {
          id: '2',
          date: '2026-12-18T20:45Z',
          name: 'Felce at Lavanda',
          competitions: [
            {
              status: status('post', 'STATUS_POSTPONED', 'Postponed'),
              competitors: [
                { homeAway: 'away', team: { displayName: 'Felce' } },
                { homeAway: 'home', team: { displayName: 'Lavanda' } },
              ],
            },
          ],
        },
        { id: '3', name: 'no date' },
      ],
    };
    const [live, off, ...rest] = readScoreboard(league('soccer/ita.1'), json);
    expect(rest).toEqual([]);
    expect(live).toMatchObject({
      id: 'soccer/ita.1/1',
      start: Date.parse('2026-12-18T17:30Z'),
      state: 'in',
      clock: "67'",
      home: { name: 'Granito FC', short: 'Granito', abbr: 'GRA', logo: 'g.png', score: '1' },
      away: { name: 'Ebano United', short: 'Ebano', score: '0' },
    });
    expect(off).toMatchObject({ state: 'post', off: true, home: { name: 'Lavanda' }, away: { name: 'Felce' } });
  });

  it('reads a race weekend once, at the session that plays, else the next', () => {
    const session = (abbreviation: string, date: string, state: string) => ({
      date,
      type: { abbreviation },
      status: status(
        state,
        state === 'in' ? 'STATUS_IN_PROGRESS' : 'STATUS_SCHEDULED',
        state === 'in' ? 'Lap 12/58' : '',
      ),
      competitors: [{ athlete: { displayName: 'A' } }, { athlete: { displayName: 'B' } }],
    });
    const weekend = (states: string[]) => ({
      events: [
        {
          id: '9',
          date: '2026-12-04T09:30Z',
          endDate: '2026-12-06T15:00Z',
          name: 'Granito Grand Prix',
          competitions: [
            session('FP1', '2026-12-04T09:30Z', states[0]!),
            session('Qual', '2026-12-05T14:00Z', states[1]!),
            session('Race', '2026-12-06T13:00Z', states[2]!),
          ],
        },
      ],
    });
    const f1 = league('racing/f1');
    expect(readScoreboard(f1, weekend(['post', 'pre', 'pre']))[0]).toMatchObject({
      name: 'Granito Grand Prix',
      part: 'Qual',
      state: 'pre',
      start: Date.parse('2026-12-05T14:00Z'),
      end: Date.parse('2026-12-06T15:00Z'),
    });
    const racing = readScoreboard(f1, weekend(['post', 'post', 'in']))[0]!;
    expect(racing).toMatchObject({ part: 'Race', state: 'in', clock: 'Lap 12/58' });
    expect(racing.home).toBeUndefined();
  });

  it('reads nothing from an answer with no events', () => {
    expect(readScoreboard(league('mma/ufc'), {})).toEqual([]);
    expect(readScoreboard(league('mma/ufc'), undefined)).toEqual([]);
  });
});
