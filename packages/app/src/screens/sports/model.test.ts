import { describe, expect, it } from 'vitest';
import { LEAGUES, type SportEvent } from '@monktv/catalog';
import type { Programme } from '@monktv/sources';
import { airs, dayOrder, eventQueries, localClock, sideNames, spots, startParts, today } from './model';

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

describe('sports: the day', () => {
  it('keeps what plays, what starts from midnight to 6 the next morning, and what ended today', () => {
    const now = new Date(2026, 11, 18, 15).getTime();
    const at = (d: number, h: number) => new Date(2026, 11, d, h).getTime();
    expect(today(game({ start: at(18, 21) }), now)).toBe(true);
    expect(today(game({ start: at(19, 2) }), now)).toBe(true);
    expect(today(game({ start: at(19, 9) }), now)).toBe(false);
    expect(today(game({ start: at(17, 21), state: 'post' }), now)).toBe(false);
    expect(today(game({ start: at(17, 21), state: 'in' }), now)).toBe(true);
  });

  it('orders playing, to come, ended; the games on your channels first in each', () => {
    const e = (id: string, state: SportEvent['state'], h: number) => game({ id, state, start: START + h * 3600_000 });
    const list = [
      e('a', 'post', -3),
      e('b', 'pre', 2),
      e('c', 'in', 0),
      e('d', 'pre', 1),
      e('f', 'post', -1),
      e('g', 'in', 0.5),
    ];
    const yours = new Set(['g', 'b']);
    expect(dayOrder(list, (x) => yours.has(x.id)).map((x) => x.id)).toEqual(['g', 'c', 'b', 'd', 'f', 'a']);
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
  it('without a formation that fits, lines by position', () => {
    const at = spots({ players: napoli.players.slice(0, 4) });
    expect(at.map((s) => s.player.name)).toEqual(['Milinkovic-Savic', 'Olivera', 'Rrahmani', 'Beukema']);
    expect(new Set(at.slice(1).map((s) => s.depth)).size).toBe(1);
  });
});
