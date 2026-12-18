// ESPN's scoreboards read into rows and a game's summary into a match: pure, no network.
import { describe, expect, it } from 'vitest';
import { LEAGUES, readScoreboard, readSummary, type League } from '../src/sports';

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
    expect(off).toMatchObject({ state: 'post', off: 'postponed', home: { name: 'Lavanda' }, away: { name: 'Felce' } });
  });

  it('reads a race weekend as one row per session, each at its own time', () => {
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
    const rows = readScoreboard(f1, weekend(['post', 'post', 'in']));
    expect(rows.map((r) => [r.id, r.part, r.state, r.start])).toEqual([
      ['racing/f1/9/0', 'FP1', 'post', Date.parse('2026-12-04T09:30Z')],
      ['racing/f1/9/1', 'Qual', 'post', Date.parse('2026-12-05T14:00Z')],
      ['racing/f1/9/2', 'Race', 'in', Date.parse('2026-12-06T13:00Z')],
    ]);
    expect(rows[2]).toMatchObject({ name: 'Granito Grand Prix', clock: 'Lap 12/58' });
    expect(rows[2]!.home).toBeUndefined();
    expect(rows[2]!.end).toBeUndefined();
  });

  it('reads a tournament or a fight card once, over its days (shapes as ESPN gave them in December 2026)', () => {
    const player = (n: number) => ({ id: String(n), athlete: { displayName: `Player ${n}` } });
    // Golf: one competition holding the whole field.
    const golf = readScoreboard(league('golf/pga'), {
      events: [
        {
          id: '401909147',
          name: 'Q-School',
          date: '2026-12-10T05:00Z',
          endDate: '2026-12-13T05:00Z',
          status: status('in', 'STATUS_IN_PROGRESS', 'Round 3'),
          competitions: [
            {
              date: '2026-12-10T05:00Z',
              status: status('in', 'STATUS_IN_PROGRESS', 'Round 3'),
              competitors: [1, 2, 3].map(player),
            },
          ],
        },
      ],
    });
    expect(golf).toEqual([
      expect.objectContaining({
        id: 'golf/pga/401909147',
        name: 'Q-School',
        state: 'in',
        start: Date.parse('2026-12-10T05:00Z'),
        end: Date.parse('2026-12-13T05:00Z'),
      }),
    ]);
    expect(golf[0]!.home).toBeUndefined();
    // Tennis: the matches in groupings, the tournament one row.
    const tennis = readScoreboard(league('tennis/atp'), {
      events: [
        {
          id: '865-2026',
          name: 'Next Gen ATP Finals',
          date: '2026-12-09T05:00Z',
          endDate: '2026-12-14T04:59Z',
          status: status('pre', 'STATUS_SCHEDULED', 'Dec 9'),
          groupings: [{ competitions: [{ competitors: [1, 2].map(player) }] }],
        },
      ],
    });
    expect(tennis).toEqual([
      expect.objectContaining({ name: 'Next Gen ATP Finals', end: Date.parse('2026-12-14T04:59Z') }),
    ]);
    // A fight card: thirteen fights, one row.
    const ufc = readScoreboard(league('mma/ufc'), {
      events: [
        {
          id: '600062421',
          name: 'UFC Fight Night: Rodriguez vs. Garcia',
          date: '2027-01-16T22:00Z',
          status: status('pre', 'STATUS_SCHEDULED', 'Sat, January 16th'),
          competitions: Array.from({ length: 13 }, (_, i) => ({
            date: '2027-01-16T22:00Z',
            competitors: [2 * i, 2 * i + 1].map(player),
          })),
        },
      ],
    });
    expect(ufc.map((r) => [r.id, r.name, r.home])).toEqual([
      ['mma/ufc/600062421', 'UFC Fight Night: Rodriguez vs. Garcia', undefined],
    ]);
  });

  it('reads nothing from an answer with no events', () => {
    expect(readScoreboard(league('mma/ufc'), {})).toEqual([]);
    expect(readScoreboard(league('mma/ufc'), undefined)).toEqual([]);
  });

  it('reads a summary: the line-ups, the goals, cards and changes by side, the numbers', () => {
    const player = (name: string, pos: string, starter = true, more = {}) => ({
      starter,
      jersey: '9',
      athlete: { displayName: name, shortName: name.slice(0, 1) + '.' },
      position: { abbreviation: pos },
      ...more,
    });
    const json = {
      header: {
        competitions: [
          {
            competitors: [
              { homeAway: 'home', team: { id: '1' } },
              { homeAway: 'away', team: { id: '2' } },
            ],
          },
        ],
      },
      rosters: [
        {
          homeAway: 'home',
          formation: '4-3-3',
          roster: [player('Gina', 'G'), player('Ugo', 'F', false, { subbedIn: true })],
        },
        { homeAway: 'away', formation: '3-5-2', roster: [player('Pia', 'G')] },
      ],
      keyEvents: [
        { type: { type: 'kickoff' }, clock: { displayValue: '' } },
        {
          type: { type: 'goal', text: 'Goal' },
          scoringPlay: true,
          clock: { displayValue: "46'" },
          team: { id: '2' },
          participants: [{ athlete: { displayName: 'Pia' } }],
        },
        {
          type: { type: 'penalty---scored', text: 'Penalty - Scored' },
          scoringPlay: true,
          clock: { displayValue: "70'" },
          team: { id: '1' },
          participants: [{ athlete: { displayName: 'Ugo' } }],
        },
        {
          type: { type: 'yellow-card', text: 'Yellow Card' },
          clock: { displayValue: "73'" },
          team: { id: '1' },
          participants: [{ athlete: { displayName: 'Gina' } }],
        },
        {
          type: { type: 'substitution' },
          clock: { displayValue: "80'" },
          team: { id: '1' },
          participants: [{ athlete: { displayName: 'Ugo' } }, { athlete: { displayName: 'Gina' } }],
        },
      ],
      boxscore: {
        teams: [
          {
            team: { id: '1' },
            statistics: [
              { name: 'possessionPct', displayValue: '52.4' },
              { name: 'totalShots', displayValue: '13' },
            ],
          },
          {
            team: { id: '2' },
            statistics: [
              { name: 'possessionPct', displayValue: '47.6' },
              { name: 'totalShots', displayValue: '9' },
            ],
          },
        ],
      },
    };
    const m = readSummary(json);
    expect(m.lineups?.home).toEqual({
      formation: '4-3-3',
      players: [
        { name: 'Gina', short: 'G.', jersey: '9', pos: 'G', starter: true },
        { name: 'Ugo', short: 'U.', jersey: '9', pos: 'F', starter: false, on: true },
      ],
    });
    expect(m.lineups?.away.formation).toBe('3-5-2');
    expect(m.moments).toEqual([
      { kind: 'goal', clock: "46'", side: 'away', who: 'Pia' },
      { kind: 'penalty', clock: "70'", side: 'home', who: 'Ugo' },
      { kind: 'yellow', clock: "73'", side: 'home', who: 'Gina' },
      { kind: 'sub', clock: "80'", side: 'home', who: 'Ugo', also: 'Gina' },
    ]);
    expect(m.stats).toEqual([
      { id: 'possession', home: 52.4, away: 47.6 },
      { id: 'shots', home: 13, away: 9 },
    ]);
    // Before the line-ups are out: none.
    expect(readSummary({}).lineups).toBeUndefined();
  });
});
