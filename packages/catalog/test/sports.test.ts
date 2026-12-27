// ESPN's scoreboards read into rows and a game's summary into a match: pure, no network.
import { describe, expect, it } from 'vitest';
import {
  LEAGUES,
  readCalendar,
  readFootball,
  readNext,
  readScoreboard,
  readStandings,
  readSummary,
  type League,
} from '../src/sports';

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
                  team: { displayName: 'Granito FC', shortDisplayName: 'Granito', logo: 'g.png' },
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
                { homeAway: 'away', score: '0', team: { displayName: 'Felce' } },
                { homeAway: 'home', score: '0', team: { displayName: 'Lavanda' } },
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
      home: { name: 'Granito FC', short: 'Granito', logo: 'g.png', score: '1' },
      away: { name: 'Ebano United', short: 'Ebano', score: '0' },
    });
    // ESPN says it ended 0–0: it was not played.
    expect(off).toMatchObject({ state: 'pre', off: 'postponed', home: { name: 'Lavanda' }, away: { name: 'Felce' } });
    expect(off!.home!.score).toBeUndefined();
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
      competitors: [
        { order: 2, athlete: { displayName: 'Ada Bianchi', shortName: 'A. Bianchi' } },
        { order: 1, athlete: { displayName: 'Bea Rossi', shortName: 'B. Rossi' } },
      ],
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
    expect(rows[2]!.order).toEqual([{ who: 'B. Rossi' }, { who: 'A. Bianchi' }]);
    // IndyCar and NASCAR do not name their one session.
    const one = {
      events: [
        { id: '8', date: '2026-12-06T13:00Z', name: 'A 500', competitions: [{ status: status('pre', '', '') }] },
      ],
    };
    expect(readScoreboard(league('racing/irl'), one)[0]!.part).toBe('Race');
  });

  const two = (home: object, away: object) => [
    { homeAway: 'home', team: { id: '1', displayName: 'Granito' }, ...home },
    { homeAway: 'away', team: { id: '2', displayName: 'Ebano' }, ...away },
  ];
  const one = (id: string, c: object) =>
    readScoreboard(league(id), { events: [{ id: '1', date: '2026-12-18T17:30Z', competitions: [c] }] })[0]!;

  it('reads who scored and how a tie was won; the kicks of the shoot-out are not goals', () => {
    const goal = (team: string, clock: string, who: string, more = {}) => ({
      scoringPlay: true,
      clock: { displayValue: clock },
      team: { id: team },
      athletesInvolved: [{ shortName: who }],
      ...more,
    });
    const e = one('soccer/ita.coppa_italia', {
      status: status('post', 'STATUS_FINAL_PEN', 'FT-Pens'),
      leg: { value: 2 },
      competitors: two(
        { score: '1', shootoutScore: 4, aggregateScore: 3.0, form: 'WWLDL' },
        { score: '1', shootoutScore: 5, aggregateScore: 3.0, winner: true },
      ),
      details: [
        goal('1', "24'", 'A. Pino', { penaltyKick: true }),
        // Scored by one of Granito's: Ebano gains it.
        goal('2', "40'", 'B. Cedro', { ownGoal: true }),
        { redCard: true, clock: { displayValue: "80'" }, team: { id: '2' }, athletesInvolved: [] },
        goal('2', "120'", 'C. Faggio', { shootout: true, penaltyKick: true }),
      ],
    });
    expect(e).toMatchObject({
      how: 'pens',
      home: { pens: 4, agg: 3, form: 'WWLDL', goals: [{ who: 'A. Pino', clock: "24'", kind: 'penalty' }] },
      away: { pens: 5, winner: true, reds: [{ clock: "80'" }] },
    });
    expect(e.away!.goals).toEqual([{ who: 'B. Cedro', clock: "40'", kind: 'own-goal' }]);
    expect(
      one('soccer/ita.1', { status: status('post', 'STATUS_FINAL_AET', 'AET'), competitors: two({}, {}) }).how,
    ).toBe('aet');
  });

  it('reads the periods, overtime and the best players of the other sports', () => {
    const lines = (...v: string[]) => v.map((displayValue) => ({ displayValue }));
    const nba = one('basketball/nba', {
      status: status('post', 'STATUS_FINAL', 'Final/2OT'),
      competitors: two(
        {
          score: '107',
          linescores: lines('27', '34'),
          leaders: [{ name: 'points', leaders: [{ displayValue: '22', athlete: { shortName: 'G. Alloro' } }] }],
        },
        { score: '96', linescores: lines('30', '25') },
      ),
    });
    expect(nba).toMatchObject({
      how: 'ot',
      home: { periods: ['27', '34'], best: { points: { who: 'G. Alloro', value: '22' } } },
    });
    // Rugby's: running totals in one game, points per half in another, no half time at all in a third.
    const rugby = (home: [string, ...string[]], away: [string, ...string[]]) => {
      const { home: h, away: a } = one('rugby/180659', {
        status: status('post', 'STATUS_FINAL', 'FT'),
        competitors: two(
          { score: home[0], linescores: lines(...home.slice(1)) },
          { score: away[0], linescores: lines(...away.slice(1)) },
        ),
      });
      return [h!.periods, a!.periods];
    };
    expect(rugby(['20', '5', '20'], ['13', '10', '13'])).toEqual([
      ['5', '15'],
      ['10', '3'],
    ]);
    expect(rugby(['27', '5', '22'], ['15', '5', '10'])).toEqual([
      ['5', '22'],
      ['5', '10'],
    ]);
    expect(rugby(['17', '0', '17'], ['21', '0', '21'])).toEqual([undefined, undefined]);
  });

  it('reads the tennis matches that matter, with the sets won', () => {
    const player = (homeAway: string, name: string, seed: number | undefined, sets: [number, boolean][]) => ({
      homeAway,
      athlete: { displayName: name, shortName: name, flag: { href: `${name}.png` } },
      ...(seed ? { curatedRank: { current: seed } } : {}),
      linescores: sets.map(([value, winner]) => ({ value, winner })),
    });
    const match = (id: string, round: string, seeds: [number?, number?] = []) => ({
      id,
      date: '2026-07-12T15:05Z',
      status: status('in', 'STATUS_IN_PROGRESS', 'Set 3'),
      round: { displayName: round },
      competitors: [
        player('away', 'Zeno', seeds[1], [
          [7, true],
          [6, false],
          [2, false],
        ]),
        player('home', 'Aldo', seeds[0], [
          [6, false],
          [7, true],
          [3, false],
        ]),
      ],
    });
    const tournament = (major: boolean, competitions: object[]) => ({
      events: [
        {
          id: '188-2026',
          date: '2026-06-22T04:00Z',
          name: 'Granito Open',
          major,
          groupings: [
            { grouping: { slug: 'mens-singles' }, competitions },
            { grouping: { slug: 'mens-doubles' }, competitions: [match('9', 'Final')] },
          ],
        },
      ],
    });
    const rounds = [
      match('1', 'Round 1'),
      match('2', 'Round 1', [3]),
      match('3', 'Qualifying Final', [1]),
      match('4', 'Quarterfinal'),
      match('5', 'Final'),
      match('6', 'Group Stage'),
    ];
    const ids = (major: boolean) => readScoreboard(league('tennis/wta'), tournament(major, rounds)).map((e) => e.id);
    expect(ids(true)).toEqual(['2', '4', '5', '6'].map((n) => `tennis/188-2026/${n}`));
    expect(ids(false)).toEqual(['tennis/188-2026/5', 'tennis/188-2026/6']);
    const how = (name: string) =>
      readScoreboard(
        league('tennis/atp'),
        tournament(true, [{ ...match('5', 'Final'), status: status('post', name, 'Final') }]),
      )[0]!.how;
    expect(['STATUS_RETIRED', 'STATUS_WALKOVER', 'STATUS_FINAL'].map(how)).toEqual(['ret', 'wo', undefined]);
    const final = readScoreboard(league('tennis/wta'), tournament(true, rounds))[2]!;
    // Whoever holds it, the men's match is the ATP's. The set being played does not count yet.
    expect(final).toMatchObject({
      league: { id: 'tennis/atp' },
      meeting: 'Granito Open',
      round: 'Final',
      home: { name: 'Aldo', logo: 'Aldo.png', score: '1', periods: ['6', '7'] },
      away: { name: 'Zeno', score: '1', periods: ['7', '6'] },
    });
  });

  it('reads a golf tournament once, over its days, with its leaders', () => {
    const golf = readScoreboard(league('golf/pga'), {
      events: [
        {
          id: '401909147',
          name: 'Q-School',
          date: '2026-12-10T05:00Z',
          endDate: '2026-12-13T05:00Z',
          competitions: [
            {
              date: '2026-12-10T05:00Z',
              status: status('in', 'STATUS_IN_PROGRESS', 'Round 3'),
              competitors: Array.from({ length: 60 }, (_, i) => ({
                order: i + 1,
                score: String(i - 12),
                athlete: { displayName: `Player ${i + 1}` },
              })),
            },
          ],
        },
      ],
    });
    expect(golf).toHaveLength(1);
    expect(golf[0]).toMatchObject({ id: 'golf/pga/401909147', state: 'in', end: Date.parse('2026-12-13T05:00Z') });
    expect(golf[0]!.order).toHaveLength(10);
    expect(golf[0]!.order![0]).toEqual({ who: 'Player 1', score: '-12' });
  });

  it('a team golf cup is the tournament, not one of its matches', () => {
    const match = (state: string) => ({
      date: '2026-09-27T16:00Z',
      status: status(state, '', ''),
      competitors: [1, 2].map((order) => ({ order, score: '2 & 1', athlete: { displayName: `P${order}` } })),
    });
    const [cup] = readScoreboard(league('golf/pga'), {
      events: [
        {
          id: '1',
          name: 'Granito Cup',
          date: '2026-09-24T16:00Z',
          endDate: '2026-09-27T16:00Z',
          status: status('in', 'STATUS_IN_PROGRESS', ''),
          competitions: [match('post'), match('pre')],
        },
      ],
    });
    expect(cup).toMatchObject({ state: 'in', start: Date.parse('2026-09-24T16:00Z') });
    expect(cup!.order).toBeUndefined();
  });

  it('reads a fight card as its main event, at its hour', () => {
    const fighter = (n: number, winner = false) => ({ athlete: { displayName: `Fighter ${n}` }, winner });
    const [ufc, ...rest] = readScoreboard(league('mma/ufc'), {
      events: [
        {
          id: '600062421',
          name: 'UFC 335',
          date: '2026-12-12T22:00Z',
          status: status('in', 'STATUS_IN_PROGRESS', ''),
          competitions: [
            { date: '2026-12-12T22:00Z', competitors: [fighter(1, true), fighter(2)] },
            { date: '2026-12-13T02:00Z', status: status('pre', '', ''), competitors: [fighter(3), fighter(4)] },
          ],
        },
      ],
    });
    expect(rest).toEqual([]);
    expect(ufc).toMatchObject({
      state: 'in',
      from: Date.parse('2026-12-12T22:00Z'),
      start: Date.parse('2026-12-13T02:00Z'),
      home: { name: 'Fighter 3' },
      away: { name: 'Fighter 4' },
    });
    expect(ufc!.bouts!.map((b) => [b.home.name, !!b.home.winner])).toEqual([
      ['Fighter 1', true],
      ['Fighter 3', false],
    ]);
  });

  it("splits all of football by competition, and finds a team's next game", () => {
    const game = (uid: string, more = {}) => ({
      id: '7',
      uid,
      date: '2026-12-20T14:00Z',
      competitions: [{ status: status('pre', 'STATUS_SCHEDULED', ''), competitors: two({ score: '0' }, {}) }],
      ...more,
    });
    const all = readFootball({ events: [game('s:600~l:730~e:7'), game('s:600~l:999999~e:8')] });
    expect([...all.keys()]).toEqual(['soccer/ita.1']);
    expect(all.get('soccer/ita.1')![0]).toMatchObject({ id: 'soccer/ita.1/7', state: 'pre' });
    // Not started: no 0–0.
    expect(all.get('soccer/ita.1')![0]!.home!.score).toBeUndefined();
    const calendar = {
      events: [
        game('', { league: { slug: 'club.friendly' } }),
        game('', { league: { slug: 'ita.1' } }),
        game('', { league: { slug: 'ita.coppa_italia' }, date: '2027-01-06T20:00Z' }),
      ],
    };
    expect(readNext(calendar, Date.parse('2026-12-19T00:00Z'))?.league.id).toBe('soccer/ita.1');
    expect(readNext(calendar, Date.parse('2026-12-21T00:00Z'))?.league.id).toBe('soccer/ita.coppa_italia');
    expect(readNext({}, 0)).toBeUndefined();
  });

  it('reads nothing from an answer with no events', () => {
    expect(readScoreboard(league('mma/ufc'), {})).toEqual([]);
    expect(readScoreboard(league('mma/ufc'), undefined)).toEqual([]);
  });

  it('reads a summary: the line-ups, the goals, cards and changes by side, the numbers', () => {
    const player = (name: string, pos: string, starter = true, more = {}) => ({
      starter,
      jersey: '9',
      athlete: { id: name, displayName: name, shortName: `${name[0]}. ${name}` },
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
          participants: [{ athlete: { id: 'Pia', displayName: 'Pia' } }, { athlete: { displayName: 'Rosa Pio' } }],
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
          period: { number: 2 },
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
        { name: 'Gina', short: 'G. Gina', jersey: '9', pos: 'G', starter: true },
        { name: 'Ugo', short: 'U. Ugo', jersey: '9', pos: 'F', starter: false, on: true },
      ],
    });
    expect(m.lineups?.away.formation).toBe('3-5-2');
    expect(m.moments).toEqual([
      { kind: 'goal', clock: "46'", period: 1, side: 'away', who: 'P. Pia', also: 'Rosa Pio' },
      { kind: 'penalty', clock: "70'", period: 1, side: 'home', who: 'Ugo' },
      { kind: 'yellow', clock: "73'", period: 1, side: 'home', who: 'Gina' },
      { kind: 'sub', clock: "80'", period: 2, side: 'home', who: 'Ugo', also: 'Gina' },
    ]);
    expect(m.stats).toEqual([
      { id: 'possession', home: 52.4, away: 47.6 },
      { id: 'shots', home: 13, away: 9 },
    ]);
    // The table: the group the sides are in, by rank.
    const row = (id: string, rank: number) => ({
      id,
      team: `Team ${id}`,
      logo: [{ href: `${id}.png` }],
      stats: [
        { name: 'rank', value: rank },
        { name: 'gamesPlayed', value: 16 },
        { name: 'pointDifferential', value: 25, displayValue: '+25' },
        { name: 'points', value: 42 },
      ],
    });
    const groups = [[row('8', 1)], [row('2', 2), row('1', 1)]].map((entries) => ({ standings: { entries } }));
    expect(readSummary({ ...json, standings: { groups } }).table).toEqual([
      { id: '1', rank: 1, name: 'Team 1', logo: '1.png', cells: ['16', '+25', '42'] },
      { id: '2', rank: 2, name: 'Team 2', logo: '2.png', cells: ['16', '+25', '42'] },
    ]);
    // Before the line-ups are out: none.
    expect(readSummary({}).lineups).toBeUndefined();
  });
});

describe('readStandings', () => {
  const entry = (
    id: string,
    stats: Record<string, string>,
    who: object = { team: { id, displayName: `Team ${id}` } },
  ) => ({
    ...who,
    stats: Object.entries(stats).map(([name, displayValue]) => ({ name, displayValue })),
  });

  it("puts each group in its order, with the sport's own numbers", () => {
    const table = {
      season: { displayName: '2026-27 Italian Serie A' },
      children: [
        {
          name: 'Serie A',
          standings: {
            entries: [
              entry('2', { rank: '2', gamesPlayed: '16', pointDifferential: '-3', points: '20' }),
              entry('1', { rank: '1', gamesPlayed: '16', pointDifferential: '+25', points: '42' }),
              entry('3', {}),
            ],
          },
        },
        { name: 'Empty' },
      ],
    };
    expect(readStandings(league('soccer/ita.1'), table)).toEqual({
      kind: 'points',
      season: '2026-27',
      groups: [
        {
          name: 'Serie A',
          rows: [
            { id: '1', rank: 1, name: 'Team 1', cells: ['16', '+25', '42'] },
            { id: '2', rank: 2, name: 'Team 2', cells: ['16', '-3', '20'] },
          ],
        },
      ],
    });
    // American sports have no rank but a seed, and count wins; ESPN's season there may be the next one.
    const nba = entry('13', { playoffSeed: '1', wins: '30', losses: '14', winPercent: '.682', points: '8.0' });
    expect(
      readStandings(league('basketball/nba'), { season: { displayName: '2027' }, standings: { entries: [nba] } }),
    ).toEqual({
      kind: 'wins',
      groups: [{ name: '', rows: [{ id: '13', rank: 1, name: 'Team 13', cells: ['30', '14', '.682'] }] }],
    });
    // Racing: drivers by their flag.
    const driver = { athlete: { id: '7', displayName: 'Gino Alloro', flag: { href: 'ita.png' } } };
    const f1 = { children: [{ standings: { entries: [entry('7', { rank: '1', championshipPts: '442' }, driver)] } }] };
    expect(readStandings(league('racing/f1'), f1).groups[0]!.rows).toEqual([
      { id: '7', rank: 1, name: 'Gino Alloro', logo: 'ita.png', cells: ['442'] },
    ]);
    expect(readStandings(league('golf/pga'), undefined).groups).toEqual([]);
  });
});

describe('the next day with games', () => {
  it('reads it from a calendar of days, and leaves any other calendar alone', () => {
    const json = (calendarType: string, calendar: unknown[]) => ({ leagues: [{ calendarType, calendar }] });
    const days = ['2026-12-23T08:00Z', '2027-01-02T08:00Z', '2027-01-03T08:00Z', '2027-01-04T08:00Z'];
    expect(readCalendar(json('day', days), Date.parse('2026-12-28T05:00Z'))).toEqual(['20270102', '20270103']);
    expect(readCalendar(json('day', days), Date.parse('2027-02-01T05:00Z'))).toEqual([]);
    expect(readCalendar(json('list', [{ label: 'Cup' }]), 0)).toBeUndefined();
    expect(readCalendar(undefined, 0)).toBeUndefined();
  });
});
