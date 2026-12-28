import type { Goal, Moment, Sport, SportEvent, Standings, StatId } from '@monktv/catalog';
import { dict } from '../../i18n/dict';

export const strings = dict<{
  title: string;
  all: string;
  /** The games the user's channels air. */
  /** Every competition of the sport chosen. */
  allLeagues: string;
  sports: Record<Sport, string>;
  /** The followed teams' games, and the next game of those with none that day. */
  yours: string;
  next: string;
  final: string;
  /** Under a start after midnight, in a language with a 24-hour clock. */
  night: string;
  tbd: string;
  /** A row's half time, where there is room for a minute. */
  halftime: string;
  off: Record<NonNullable<SportEvent['off']>, string>;
  /** The same of a race or a tournament, with no two sides (Italian agrees with what it says it of). */
  offAlone: Record<NonNullable<SportEvent['off']>, string>;
  /** Under "Final" in a row: how it was won, and the two legs' goals. */
  how: Record<NonNullable<SportEvent['how']>, string>;
  aggRow: string;
  /** The same on the game's page. */
  wonOnPens: string;
  howLong: Record<NonNullable<SportEvent['how']>, string>;
  aggregate: string;
  /** After a scorer's minute; a red card's. */
  marks: Record<NonNullable<Goal['kind']> | 'red', string>;
  /** Tennis rounds, by ESPN's name (another shows as ESPN writes it). */
  rounds: Readonly<Record<string, string>>;
  /** A side's last results: won, drawn, lost. */
  form: Record<'W' | 'D' | 'L', string>;
  /** A race weekend's sessions, by ESPN's abbreviation (another shows as ESPN writes it). */
  parts: Readonly<Record<string, string>>;
  /** Competitions' names where the language has its own, by id. */
  leagues: Readonly<Record<string, string>>;
  more: string;
  /** The one-time tip on the page: what a held OK (a held finger) does. */
  hint: string;
  hintTv: string;
  watchAgain: string;
  /** The channel of a game not on yet. */
  airsOn: string;
  findChannel: string;
  follow: string;
  unfollow: string;
  /** The one-time tips: what a side's star does on a game's page, a competition's on Sport. */
  starHint: string;
  leagueHint: string;
  /** ESPN's clock: {n} is the inning, the period or the laps (`close` ends an inning, `end` a period). Not read in English. */
  clock: Record<'half' | 'top' | 'bottom' | 'middle' | 'close' | 'end' | 'lap' | 'ot' | 'nth', string>;
  gone: string;
  lineups: string;
  /** The hour they usually come out ({t}). */
  noLineups: string;
  moments: string;
  stats: string;
  /** After a player's name in the timeline; a plain goal says who made the assist. */
  kinds: Record<Exclude<Moment['kind'], 'goal' | 'sub'>, string>;
  assist: string;
  inFor: string;
  statNames: Record<StatId, string>;
  table: string;
  /** Its heads: played, goal difference, points; won, lost, share won; points alone. */
  heads: Record<Standings['kind'], readonly string[]>;
  /** A table among others, by ESPN's name ({n}: "A", "1"). */
  group: string;
  groups: Readonly<Record<string, string>>;
  noTable: string;
  tableFailed: string;
  periods: string;
  sets: string;
  result: string;
  positions: string;
  fights: string;
  leaders: string;
  best: Record<'points' | 'rebounds' | 'assists', string>;
  matchFailed: string;
  empty: string;
  noFootball: string;
  failed: string;
  retry: string;
  credit: string;
}>('sports', {
  title: 'Sport',
  all: 'All',
  allLeagues: 'All',
  sports: {
    soccer: 'Football',
    basketball: 'Basketball',
    football: 'American football',
    hockey: 'Hockey',
    baseball: 'Baseball',
    motor: 'Motorsport',
    mma: 'MMA',
    tennis: 'Tennis',
    golf: 'Golf',
    rugby: 'Rugby',
    cricket: 'Cricket',
  },
  yours: 'Your teams',
  next: 'Next',
  final: 'Final',
  night: '',
  tbd: 'Time not set',
  halftime: 'HT',
  off: { postponed: 'Postponed', canceled: 'Cancelled', suspended: 'Suspended', delayed: 'Delayed' },
  offAlone: { postponed: 'Postponed', canceled: 'Cancelled', suspended: 'Suspended', delayed: 'Delayed' },
  how: { aet: 'AET', pens: 'On pens', ot: 'Overtime', so: 'Shoot-out', ret: 'Retired', wo: 'Walkover' },
  aggRow: 'Agg. {a}–{b}',
  wonOnPens: '{a}–{b} on penalties',
  howLong: {
    aet: 'After extra time',
    pens: 'On penalties',
    ot: 'After overtime',
    so: 'After a shoot-out',
    ret: 'By retirement',
    wo: 'Walkover',
  },
  aggregate: 'Aggregate {a}–{b}',
  marks: { penalty: '(pen.)', 'own-goal': '(o.g.)', red: '(red)' },
  rounds: { 'Group Stage': 'Group', Quarterfinal: 'Quarter', Semifinal: 'Semi' },
  form: { W: 'W', D: 'D', L: 'L' },
  parts: {
    FP1: 'Practice 1',
    FP2: 'Practice 2',
    FP3: 'Practice 3',
    Qual: 'Qualifying',
    SS: 'Sprint qualifying',
    SR: 'Sprint',
    Race: 'Race',
  },
  leagues: {},
  more: '+{n}',
  hint: 'Hold for details',
  hintTv: 'Hold OK for details',
  watchAgain: 'Watch again',
  airsOn: 'On {channel}',
  findChannel: 'Find a channel',
  follow: 'Follow {team}',
  unfollow: 'Stop following {team}',
  starHint: 'Starred teams come first',
  leagueHint: 'Starred competitions come first',
  clock: {
    half: 'Halftime',
    top: 'Top {n}',
    bottom: 'Bot {n}',
    middle: 'Mid {n}',
    close: 'End {n}',
    end: 'End of {n}',
    lap: 'Lap {n}',
    ot: 'OT',
    nth: '{n}',
  },
  gone: 'No longer available',
  lineups: 'Line-ups',
  noLineups: 'Line-ups around {t}',
  moments: 'Timeline',
  stats: 'Stats',
  kinds: { penalty: 'penalty', 'own-goal': 'own goal', yellow: 'booked', red: 'sent off' },
  assist: 'assist {name}',
  inFor: '↓ {name}',
  statNames: {
    possession: 'Possession',
    shots: 'Shots',
    onTarget: 'On target',
    corners: 'Corners',
    fouls: 'Fouls',
    offsides: 'Offsides',
    saves: 'Saves',
    yellow: 'Yellow cards',
    red: 'Red cards',
  },
  table: 'Table',
  heads: { points: ['P', 'GD', 'Pts'], wins: ['W', 'L', '%'], championship: ['Pts'] },
  group: 'Group {n}',
  groups: { 'Driver Standings': 'Drivers', 'Constructor Standings': 'Constructors' },
  noTable: 'No table yet',
  tableFailed: 'Table not loaded',
  periods: 'Periods',
  sets: 'Sets',
  result: 'Result',
  positions: 'Positions',
  fights: 'Fights',
  leaders: 'Top players',
  best: { points: 'Points', rebounds: 'Rebounds', assists: 'Assists' },
  matchFailed: 'Details not loaded',
  empty: 'No events',
  noFootball: 'Football not loaded',
  failed: 'Results not loaded',
  retry: 'Try again',
  credit: 'Results: ESPN',
});
