import { describe, expect, it } from 'vitest';
import { LEAGUES, type SportEvent } from '@monktv/catalog';
import type { Programme, Source } from '@monktv/sources';
import { listOf } from '@monktv/sources/testing';
import { liveIndex, liveRow } from '../../live/model';
import {
  leaguesOf,
  airs,
  clockParts,
  dayAt,
  dayWindow,
  espnDays,
  eventQueries,
  inDay,
  localClock,
  loser,
  onIt,
  scorers,
  sections,
  sideNames,
  sportDay,
  spots,
  startParts,
  stillShown,
  surname,
  tableRows,
  timeline,
} from './model';

const league = (id: string) => LEAGUES.find((l) => l.id === id)!;
const START = Date.parse('2026-12-18T19:45:00Z');
const S = START / 1000;
const game = (over: Partial<SportEvent> = {}): SportEvent => ({
  id: 'soccer/ita.1/1',
  league: league('soccer/ita.1'),
  start: START,
  state: 'pre',
  name: 'Milan at Inter',
  home: { name: 'Internazionale', short: 'Internazionale' },
  away: { name: 'AC Milan', short: 'AC Milan' },
  ...over,
});
const prog = (title: string, start: number, end: number): Programme => ({ title, start, end }) as Programme;

describe('sports: a game in the guides', () => {
  it('names a side as guides do: the Italian name, the short one', () => {
    expect(sideNames({ name: 'Internazionale', short: 'Internazionale' })).toEqual(['internazionale', 'inter']);
    expect(sideNames({ name: 'Bayern Munich', short: 'Bayern' })).toContain('bayern monaco');
    expect(sideNames({ name: 'Slovakia', short: 'Slovakia' })).toContain('slovacchia');
  });

  it('takes a programme naming both sides around the kick-off; not a replay, not another time', () => {
    const [q] = eventQueries(game());
    expect(q!.query).toBe('internazionale');
    const also = eventQueries(game())[1]!.also;
    expect(also).toContain('milan');
    const now = S - 600;
    expect(airs(game(), prog('Serie A: Inter - Milan', S - 1800, S + 7200), now, also)).toBe(true);
    expect(airs(game(), prog('Inter - Milan (replica)', S - 1800, S + 7200), now, also)).toBe(false);
    expect(airs(game(), prog('Inter - Milan', S + 86400, S + 93600), now, also)).toBe(false);
    expect(airs(game(), prog('Inter oggi', S - 1800, S + 7200), now, also)).toBe(false);
  });

  it('a race, a card or a tournament: its competition words', () => {
    const race: SportEvent = { id: 'racing/f1/9', league: league('racing/f1'), start: START, state: 'pre', name: 'GP' };
    expect(eventQueries(race).map((q) => q.query)).toEqual(['formula 1', 'f1']);
    expect(airs(race, prog('F1 Gran Premio - Gara', S - 900, S + 7200), S, [])).toBe(true);
  });
});

describe('sports: the days', () => {
  const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
  const day = new Date(2026, 11, 18).getTime();

  it('goes from 6 to 6: a night game belongs to the evening before', () => {
    expect(sportDay(at(18, 15))).toBe(day);
    expect(sportDay(at(19, 5))).toBe(day);
    expect(sportDay(at(19, 6))).toBe(dayAt(day, 1));
    expect(inDay(game({ start: at(18, 21) }), day, true)).toBe(true);
    expect(inDay(game({ start: at(19, 2) }), day, true)).toBe(true);
    expect(inDay(game({ start: at(19, 9) }), day, true)).toBe(false);
    expect(inDay(game({ start: at(18, 2), state: 'post' }), day, true)).toBe(false);
  });

  it('shows what plays on the current day only; a tournament on each of its days', () => {
    const late = game({ start: at(18, 2), state: 'in' });
    expect(inDay(late, day, true)).toBe(true);
    expect(inDay(late, dayAt(day, -1), false)).toBe(false);
    const golf = game({ start: at(17, 5), end: at(20, 5), state: 'pre' });
    expect([16, 17, 18, 20, 22].map((d) => inDay(golf, new Date(2026, 11, d).getTime(), false))).toEqual([
      true,
      true,
      true,
      true,
      false,
    ]);
    // Being played, still on each of its days.
    const on = { ...golf, state: 'in' as const };
    expect([16, 18, 20, 22].map((d) => inDay(on, new Date(2026, 11, d).getTime(), false))).toEqual([
      true,
      true,
      true,
      false,
    ]);
  });

  it('holds every hour of the year, the two when the clocks change included', () => {
    for (let ms = new Date(2026, 0, 1).getTime(); ms < new Date(2027, 0, 1).getTime(); ms += 30 * 60_000) {
      const { from, to } = dayWindow(sportDay(ms));
      if (ms < from || ms >= to) throw new Error(new Date(ms).toString());
    }
  });

  it("asks ESPN for New York's days that hold it", () => {
    // Central Europe's day (05:00Z to 05:00Z in winter) is exactly one of theirs; London's touches two.
    const z = (s: string) => Date.parse(s);
    expect(espnDays(z('2026-12-18T05:00:00Z'), z('2026-12-19T05:00:00Z'))).toEqual(['20261218']);
    expect(espnDays(z('2026-07-18T04:00:00Z'), z('2026-07-19T04:00:00Z'))).toEqual(['20260718']);
    expect(espnDays(z('2026-12-18T06:00:00Z'), z('2026-12-19T06:00:00Z'))).toEqual(['20261218', '20261219']);
    const { from, to } = dayWindow(day);
    expect(to - from).toBe(24 * 3600_000);
  });

  it('lists the followed teams, then each competition once: with a game on, then on your channels, then the rest', () => {
    const e = (id: string, state: SportEvent['state'], h: number, of = 'soccer/ita.1', over = {}) =>
      game({ id, state, start: START + h * 3600_000, league: league(of), ...over });
    const mine = { home: { id: '110', name: 'Internazionale', short: 'Inter Milan' } };
    const list = [
      e('a', 'post', -3),
      e('b', 'pre', 2),
      e('c', 'pre', 1),
      e('d', 'in', 0, 'soccer/eng.1'),
      e('e', 'post', -1, 'soccer/eng.1'),
      e('f', 'pre', 1, 'basketball/nba'),
      e('g', 'pre', 3, 'soccer/ita.coppa_italia', mine),
      e('h', 'pre', 3, 'hockey/nhl'),
    ];
    const next = [e('n', 'pre', 90, 'soccer/ita.1', mine)];
    const order = (leagues: string[]) =>
      sections(list, {
        teams: new Set(['soccer/110']),
        leagues: new Set(leagues),
        onYours: (x) => x.id === 'f',
        next,
      }).map((s) => [s.kind, s.events.map((x) => x.id).join('')]);
    // A competition followed comes before one with a game on.
    expect(order(['hockey/nhl'])[1]).toEqual(['league', 'h']);
    expect(order([])).toEqual([
      ['yours', 'g'],
      ['league', 'de'],
      ['league', 'f'],
      ['league', 'cba'],
      ['league', 'h'],
      ['next', 'n'],
    ]);
  });

  it("names the day's competitions, those followed first, and how many games each has", () => {
    const list = ['soccer/eng.1', 'soccer/eng.1', 'soccer/ita.1'].map((of, i) =>
      game({ id: `${i}`, league: league(of) }),
    );
    const got = (all?: () => boolean) =>
      leaguesOf(list, new Set(['soccer/eng.1', 'racing/f1']), all).map((x) => [x.league.id, x.count]);
    expect(got()).toEqual([
      ['soccer/eng.1', 2],
      ['soccer/ita.1', 1],
    ]);
    expect(got(() => true)).toContainEqual(['racing/f1', 0]);
  });

  it('plays a channel only once it shows the game: from a quarter of an hour before its programme', () => {
    const r = { programme: prog('Inter - Milan', S - 1800, S + 7200) } as Parameters<typeof onIt>[1];
    expect(onIt(game(), r, S - 1800 - 1200)).toBe(false);
    expect(onIt(game(), r, S - 1800 - 600)).toBe(true);
    expect(onIt(game({ state: 'in' }), r, S - 7200)).toBe(true);
    expect(onIt(game({ state: 'post' }), r, S)).toBe(false);
  });

  it('forgets a channel found before its category was hidden or locked, until the PIN opens it', () => {
    const source = { entry: { id: 'a', kind: 'm3u', name: 'A', enabled: true } } as Source;
    const channels = [
      { id: '1', name: 'News 1', group: 'News', pos: 0 },
      { id: '2', name: 'Sport 1', group: 'Sport', pos: 1 },
    ];
    const data = [{ source, list: listOf(channels) }];
    const found = channels.map((c) => ({ row: liveRow(source, c) })) as unknown as Parameters<typeof stillShown>[0];
    const names = (all: Parameters<typeof stillShown>[1]) => stillShown(found, all).map((r) => r.row.channel.name);
    expect(names(liveIndex(data, false))).toEqual(['News 1', 'Sport 1']);
    expect(names(liveIndex(data, false, { a: { hidden: ['Sport'] } }))).toEqual(['News 1']);
    expect(names(liveIndex(data, false, { a: { locked: ['Sport'] } }))).toEqual(['News 1']);
    expect(names(liveIndex(data, false, { a: { locked: ['Sport'] } }, { a: ['Sport'] }))).toHaveLength(2);
  });
});

describe('sports: how a result reads', () => {
  const side = (score: string, over = {}) => ({ name: 'A', short: 'A', score, ...over });
  const ended = (home: object, away: object, over: Partial<SportEvent> = {}) =>
    game({ state: 'post', home: home as SportEvent['home'], away: away as SportEvent['away'], ...over });

  it('greys who lost, never in a second leg, where the winner is who goes through', () => {
    expect(loser(ended(side('2', { winner: true }), side('1')))).toBe('away');
    expect(loser(ended(side('1'), side('1')))).toBeUndefined();
    expect(loser(ended(side('3', { agg: 5 }), side('2', { agg: 7, winner: true })))).toBeUndefined();
    expect(loser(ended(side('1', { pens: 4 }), side('1', { pens: 5, winner: true }), { how: 'pens' }))).toBe('home');
    // Tennis: who retired had won as many sets.
    expect(loser(ended(side('2'), side('2', { winner: true }), { how: 'ret' }))).toBe('home');
  });

  it("puts a scorer's goals together", () => {
    const marks = { penalty: '(pen.)', 'own-goal': '(o.g.)' };
    const list = [
      { who: 'R. Højlund', clock: "15'" },
      { who: 'G. Di Lorenzo', clock: "40'", kind: 'penalty' as const },
      { who: 'R. Højlund', clock: "60'" },
      { clock: "80'" },
    ];
    expect(scorers(list, marks)).toEqual(["Højlund 15', 60'", "Di Lorenzo 40' (pen.)", "80'"]);
    expect(surname('Vinícius Júnior')).toBe('Vinícius Júnior');
  });

  it('splits the moments by period, each goal with the score it makes', () => {
    const m = (kind: 'goal' | 'yellow', side: 'home' | 'away', period: number) => ({
      kind,
      side,
      period,
      clock: "1'",
      who: 'A',
    });
    const got = timeline([m('goal', 'home', 1), m('yellow', 'away', 1), m('goal', 'away', 2), m('goal', 'away', 2)]);
    expect(got.map((p) => p.map((x) => x.score))).toEqual([
      ['1–0', undefined],
      ['1–1', '1–2'],
    ]);
  });

  it('shows a long table around the two sides', () => {
    const table = Array.from({ length: 36 }, (_, i) => ({
      id: `${i + 1}`,
      rank: i + 1,
      name: 'T',
      cells: ['1', '0', '1'],
    }));
    expect(tableRows(table, ['1', '20']).map((r) => r?.rank)).toEqual([1, 2, 3, undefined, 18, 19, 20, 21, 22]);
    expect(tableRows(table.slice(0, 20), ['1', '20'])).toHaveLength(20);
  });

  it("splits ESPN's clock for a row", () => {
    expect(clockParts('Q3 - 4:12')).toEqual({ big: 'Q3', small: '4:12' });
    expect(clockParts("67'")).toEqual({ big: "67'" });
  });
});

describe('localClock', () => {
  it('words the clock in Italian, and leaves minutes and English alone', () => {
    expect(localClock('HT', 'it')).toBe('Intervallo');
    expect(localClock('Halftime', 'it')).toBe('Intervallo');
    expect(localClock('End of 3rd', 'it')).toBe('Fine 3°');
    expect(localClock('Top 5th', 'it')).toBe('Alto 5°');
    expect(localClock('1st - 12:34', 'it')).toBe('1° - 12:34');
    expect(localClock('Lap 31/58', 'it')).toBe('Giro 31/58');
    expect(localClock("67'", 'it')).toBe("67'");
    expect(localClock('Q3 - 4:12', 'it')).toBe('Q3 - 4:12');
    expect(localClock('Halftime', 'en')).toBe('Halftime');
  });
});

describe('startParts', () => {
  it("puts a 12-hour clock's AM or PM under the time", () => {
    expect(startParts('10:30 PM')).toEqual({ big: '10:30', small: 'PM' });
    expect(startParts('10:30\u202fPM')).toEqual({ big: '10:30', small: 'PM' });
    expect(startParts('21:00')).toEqual({ big: '21:00' });
  });
});

describe('spots', () => {
  const p = (name: string, pos: string) => ({ name, pos, starter: true });
  // Napoli's 3-4-2-1 as ESPN gave it (13 Dec 2026), in its order.
  const napoli = {
    formation: '3-4-2-1',
    players: [
      p('Milinkovic-Savic', 'G'),
      p('Rrahmani', 'CD'),
      p('Olivera', 'CD-L'),
      p('Beukema', 'CD-R'),
      p('Gilmour', 'CM-L'),
      p('McTominay', 'CM-R'),
      p('Lang', 'LM'),
      p('Di Lorenzo', 'RM'),
      p('Hojlund', 'F'),
      p('De Bruyne', 'CF-L'),
      p('Giovane', 'CF-R'),
      { name: 'Spinazzola', pos: 'SUB', starter: false },
    ],
  };
  it('puts the keeper at the goal and each line of the formation left to right', () => {
    const at = spots(napoli);
    expect(at).toHaveLength(11);
    const line = (depth: number) =>
      at
        .filter((s) => s.depth === depth)
        .sort((a, b) => a.across - b.across)
        .map((s) => s.player.name);
    const depths = [...new Set(at.map((s) => s.depth))].sort((a, b) => a - b);
    expect(depths.map(line)).toEqual([
      ['Milinkovic-Savic'],
      ['Olivera', 'Rrahmani', 'Beukema'],
      ['Lang', 'Gilmour', 'McTominay', 'Di Lorenzo'],
      ['De Bruyne', 'Giovane'],
      ['Hojlund'],
    ]);
  });
  it('gives each the room to the next in its line, so five names fit side by side', () => {
    const five = spots({ ...napoli, formation: '5-4-1' }).filter((s) => s.depth === 0.28);
    expect(five).toHaveLength(5);
    const xs = five.map((s) => s.across).sort((a, b) => a - b);
    for (let i = 1; i < 5; i++) expect(xs[i]! - xs[i - 1]!).toBeCloseTo(five[0]!.room);
  });
  it('without a formation that fits, lines by position', () => {
    const at = spots({ players: napoli.players.slice(0, 4) });
    expect(at.map((s) => s.player.name)).toEqual(['Milinkovic-Savic', 'Olivera', 'Rrahmani', 'Beukema']);
    expect(new Set(at.slice(1).map((s) => s.depth)).size).toBe(1);
  });
});
