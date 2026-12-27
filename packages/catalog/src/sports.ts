// Sports results: each competition's scoreboard from ESPN's public site API (no key; CORS open, so every build calls it
// from the device: no server of ours). A scoreboard is a competition's games on one of ESPN's days, which are New York's:
// without a date it answers with its own current day, still yesterday's in a European morning. Football's
// competitions come in one answer (`soccer/all`). Only public names, times and scores; nothing about sources.
import { createGet, type Get } from './http';

export type Sport =
  | 'soccer'
  | 'basketball'
  | 'football'
  | 'hockey'
  | 'baseball'
  | 'motor'
  | 'mma'
  | 'tennis'
  | 'golf'
  | 'rugby'
  | 'cricket';

export interface League {
  /** ESPN's path: 'soccer/ita.1'. */
  id: string;
  sport: Sport;
  name: string;
  /** Words a TV guide names its events with (one competition, many games: a race, a card, a tournament). */
  words?: readonly string[];
  /** A football competition's number in `soccer/all` (its events name it only so). */
  espn?: string;
  /** Its mark; none where ESPN has only a generic one. */
  logo?: string;
  /** It is played for a table (`Sports.standings`): a league, or a cup's groups. */
  table?: true;
}

export interface Goal {
  /** "R. Højlund"; ESPN does not always know. */
  who?: string;
  /** "15'". */
  clock: string;
  kind?: 'penalty' | 'own-goal';
}

/** A side's best at something: "G. Allen", "22". */
export interface Best {
  who: string;
  value: string;
}

export interface Side {
  /** ESPN's team id, the same in every competition of its sport; none for a player. */
  id?: string;
  name: string;
  /** 'Inter Milan' for 'Internazionale', 'Lakers', 'J. Sinner'. */
  short: string;
  /** The crest, or a player's flag. */
  logo?: string;
  /** Tennis: the sets won. */
  score?: string;
  /** ESPN's winner: in a second leg, who goes through. */
  winner?: boolean;
  /** Penalties scored in the shoot-out. */
  pens?: number;
  /** The goals of both legs (a second leg only). */
  agg?: number;
  /** The points of each period; tennis: the games of each set played out. */
  periods?: string[];
  /** Football: its goals (an own goal is its gain, by a player of the other side) and its red cards. */
  goals?: Goal[];
  reds?: Goal[];
  /** Football: the last five results, the latest first: "WWLDL". */
  form?: string;
  /** Basketball: its best players of the game. */
  best?: { points?: Best; rebounds?: Best; assists?: Best };
}

export interface SportEvent {
  /** `${league.id}/${ESPN id}`. */
  id: string;
  league: League;
  /** Epoch ms (a fight card: its main event). */
  start: number;
  /** A golf tournament's last day, epoch ms: it has days, not an hour. */
  end?: number;
  /** A fight card's first fight, epoch ms. */
  from?: number;
  /** The hour is not set yet: `start` holds only the day. */
  tbd?: boolean;
  state: 'pre' | 'in' | 'post';
  /** Why it is not played as planned: put off to another day, called off, stopped while it played, or late. */
  off?: 'postponed' | 'canceled' | 'suspended' | 'delayed';
  /** While it plays: the clock as the sport words it ("67'", "Q3 4:12", "HT", "Lap 31/58"). */
  clock?: string;
  /** How it was won, when not in the normal time: tennis, by a retirement or a walkover. */
  how?: 'aet' | 'pens' | 'ot' | 'so' | 'ret' | 'wo';
  /** "Lazio at Frosinone", "Abu Dhabi Grand Prix". */
  name: string;
  /** A game's two sides, a fight card's main event; none for a race or a golf tournament. */
  home?: Side;
  away?: Side;
  /** What it is part of: "Wimbledon", "Etihad Airways Abu Dhabi Grand Prix". */
  meeting?: string;
  /** One of the four big tennis tournaments: the men's answer holds the women's matches too. */
  major?: boolean;
  /** Tennis: "Quarterfinal", "Final". */
  round?: string;
  venue?: string;
  /** A race's or a golf tournament's field, the first first (golf: ten, with their scores). */
  order?: { who: string; score?: string }[];
  /** A fight card's fights, the main event last. */
  bouts?: { home: Side; away: Side }[];
  /** The session of a race weekend this row is about, as ESPN abbreviates it: "Race", "Qual", "FP1", "SR". */
  part?: string;
}

const LOGOS = 'https://a.espncdn.com/i';
/** A football cup by knock-out only: ESPN's id, its number in `soccer/all`, its logo's. */
const cup = (id: string, espn: number, name: string, logo?: number): League => ({
  id: `soccer/${id}`,
  sport: 'soccer',
  name,
  espn: String(espn),
  ...(logo ? { logo: `${LOGOS}/leaguelogos/soccer/500/${logo}.png` } : {}),
});
/** A football competition with a table. */
const soccer = (...a: Parameters<typeof cup>): League => ({ ...cup(...a), table: true });
/** Another sport's mark, by its file's name. */
const mark = (name: string): string => `${LOGOS}/teamlogos/leagues/500/${name}.png`;

/** The competitions asked for, the most watched first in each sport. */
export const LEAGUES: readonly League[] = [
  soccer('ita.1', 730, 'Serie A', 12),
  soccer('ita.2', 3931, 'Serie B', 99),
  cup('ita.coppa_italia', 3956, 'Coppa Italia', 2192),
  cup('ita.super_cup', 8103, 'Supercoppa Italiana'),
  soccer('uefa.champions', 775, 'Champions League', 2),
  soccer('uefa.europa', 776, 'Europa League', 2310),
  soccer('uefa.europa.conf', 20296, 'Conference League', 20296),
  cup('uefa.champions_qual', 19874, 'Champions League Qualifying', 2),
  cup('uefa.europa_qual', 19887, 'Europa League Qualifying', 2310),
  cup('uefa.europa.conf_qual', 20221, 'Conference League Qualifying', 20296),
  cup('uefa.super_cup', 5462, 'UEFA Super Cup', 1272),
  soccer('uefa.nations', 2395, 'Nations League', 2395),
  soccer('uefa.euro', 781, 'UEFA Euro', 74),
  soccer('uefa.euroq', 3947, 'Euro Qualifying', 56),
  soccer('fifa.world', 606, 'FIFA World Cup', 4),
  soccer('fifa.worldq.uefa', 786, 'World Cup Qualifying', 67),
  soccer('fifa.cwc', 5501, 'Club World Cup', 1932),
  cup('fifa.friendly', 3922, 'International Friendly', 53),
  soccer('uefa.wchampions', 19483, "Women's Champions League", 2408),
  soccer('eng.1', 700, 'Premier League', 23),
  cup('eng.fa', 3918, 'FA Cup', 40),
  cup('eng.league_cup', 3920, 'EFL Cup', 41),
  soccer('esp.1', 740, 'LaLiga', 15),
  cup('esp.copa_del_rey', 3951, 'Copa del Rey', 80),
  cup('esp.super_cup', 8102, 'Supercopa de España', 431),
  soccer('ger.1', 720, 'Bundesliga', 10),
  cup('ger.dfb_pokal', 3954, 'DFB-Pokal', 2061),
  soccer('fra.1', 710, 'Ligue 1', 9),
  cup('fra.coupe_de_france', 3952, 'Coupe de France', 182),
  soccer('por.1', 715, 'Primeira Liga', 14),
  soccer('ned.1', 725, 'Eredivisie', 11),
  soccer('bel.1', 3901, 'Belgian Pro League', 6),
  soccer('sco.1', 735, 'Scottish Premiership', 45),
  soccer('tur.1', 3946, 'Süper Lig', 18),
  soccer('ksa.1', 21231, 'Saudi Pro League', 2488),
  soccer('usa.1', 770, 'MLS', 19),
  soccer('mex.1', 760, 'Liga MX', 22),
  soccer('bra.1', 630, 'Brasileirão', 85),
  soccer('arg.1', 745, 'Liga Profesional', 1),
  soccer('conmebol.libertadores', 783, 'Copa Libertadores', 58),
  { id: 'basketball/nba', sport: 'basketball', name: 'NBA', logo: mark('nba'), table: true },
  { id: 'basketball/wnba', sport: 'basketball', name: 'WNBA', logo: mark('wnba'), table: true },
  { id: 'football/nfl', sport: 'football', name: 'NFL', logo: mark('nfl'), table: true },
  { id: 'hockey/nhl', sport: 'hockey', name: 'NHL', logo: mark('nhl'), table: true },
  { id: 'baseball/mlb', sport: 'baseball', name: 'MLB', logo: mark('mlb'), table: true },
  { id: 'racing/f1', sport: 'motor', name: 'Formula 1', words: ['formula 1', 'f1'], logo: mark('f1'), table: true },
  {
    id: 'racing/irl',
    sport: 'motor',
    name: 'IndyCar',
    words: ['indycar'],
    logo: `${LOGOS}/espn/teamlogos/500/indycar_series.png`,
    table: true,
  },
  { id: 'racing/nascar-premier', sport: 'motor', name: 'NASCAR', words: ['nascar'], table: true },
  { id: 'mma/ufc', sport: 'mma', name: 'UFC', words: ['ufc'], logo: mark('ufc') },
  { id: 'tennis/atp', sport: 'tennis', name: 'ATP', words: ['atp', 'tennis'] },
  { id: 'tennis/wta', sport: 'tennis', name: 'WTA', words: ['wta', 'tennis'] },
  { id: 'golf/pga', sport: 'golf', name: 'PGA Tour', words: ['pga', 'golf'], logo: mark('pgatour') },
  { id: 'golf/lpga', sport: 'golf', name: 'LPGA Tour', words: ['lpga', 'golf'], logo: mark('lpga') },
  {
    id: 'rugby/180659',
    sport: 'rugby',
    name: 'Six Nations',
    words: ['sei nazioni', 'six nations', '6 nazioni'],
    table: true,
  },
  { id: 'rugby/271937', sport: 'rugby', name: 'Champions Cup', table: true },
  { id: 'rugby/164205', sport: 'rugby', name: 'Rugby World Cup', table: true },
  { id: 'rugby/244293', sport: 'rugby', name: 'The Rugby Championship' },
  { id: 'rugby/270557', sport: 'rugby', name: 'United Rugby Championship', table: true },
  { id: 'rugby/267979', sport: 'rugby', name: 'Premiership Rugby', table: true },
];

// ── ESPN's answer, the fields read ──

interface EspnStatus {
  displayClock?: string;
  type?: { name?: string; state?: string; shortDetail?: string };
}
interface EspnTeam {
  id?: string;
  displayName?: string;
  shortDisplayName?: string;
  logo?: string;
  logos?: { href?: string }[];
}
interface EspnCompetitor {
  homeAway?: string;
  order?: number;
  score?: string | { displayValue?: string };
  shootoutScore?: number;
  aggregateScore?: number;
  winner?: boolean;
  form?: string;
  team?: EspnTeam;
  athlete?: { displayName?: string; shortName?: string; flag?: { href?: string } };
  curatedRank?: { current?: number };
  linescores?: { value?: number; displayValue?: string; winner?: boolean }[];
  leaders?: { name?: string; leaders?: { displayValue?: string; athlete?: { shortName?: string } }[] }[];
}
interface EspnDetail {
  clock?: { displayValue?: string };
  team?: { id?: string };
  scoringPlay?: boolean;
  redCard?: boolean;
  penaltyKick?: boolean;
  ownGoal?: boolean;
  shootout?: boolean;
  athletesInvolved?: { shortName?: string; displayName?: string }[];
}
interface EspnCompetition {
  id?: string;
  date?: string;
  timeValid?: boolean;
  type?: { abbreviation?: string; text?: string };
  round?: { displayName?: string };
  leg?: { value?: number };
  venue?: { fullName?: string };
  status?: EspnStatus;
  competitors?: EspnCompetitor[];
  details?: EspnDetail[];
}
interface EspnEvent {
  id?: string;
  /** "s:600~l:730~e:401874836": the competition's number after `l:`. */
  uid?: string;
  date?: string;
  endDate?: string;
  name?: string;
  shortName?: string;
  major?: boolean;
  status?: EspnStatus;
  competitions?: EspnCompetition[];
  groupings?: { grouping?: { slug?: string }; competitions?: EspnCompetition[] }[];
  /** A team's calendar only. */
  league?: { slug?: string };
}

const STATES = new Set(['pre', 'in', 'post']);
const OFF: readonly [RegExp, NonNullable<SportEvent['off']>][] = [
  [/POSTPONED/, 'postponed'],
  [/CANCELL?ED/, 'canceled'],
  [/SUSPENDED|ABANDONED/, 'suspended'],
  [/DELAYED/, 'delayed'],
];
const offOf = (name: string): SportEvent['off'] => OFF.find(([re]) => re.test(name))?.[1];

/** Won otherwise than in the normal time: football and tennis name it in the status, the American leagues in its short text ("Final/OT"). */
function howOf(s: EspnStatus | undefined): SportEvent['how'] {
  const name = s?.type?.name ?? '';
  if (/_AET$/.test(name)) return 'aet';
  if (/_PEN$/.test(name)) return 'pens';
  if (/_RETIRED$/.test(name)) return 'ret';
  if (/_WALKOVER$/.test(name)) return 'wo';
  const word = /\/\d*(OT|SO)$/.exec(s?.type?.shortDetail ?? '')?.[1] ?? /_\d?(OT)$/.exec(name)?.[1];
  return word === 'SO' ? 'so' : word ? 'ot' : undefined;
}

/** The value, unless there is none: an object without empty fields. */
const has = <K extends string, V>(key: K, v: V | undefined): { [P in K]?: V } =>
  (v === undefined || v === '' ? {} : { [key]: v }) as { [P in K]?: V };

/** A side's goals or red cards; the kicks of a shoot-out are not goals. */
function marks(c: EspnCompetition, team: string | undefined, of: 'scoringPlay' | 'redCard'): Goal[] | undefined {
  const mine = (c.details ?? []).filter((d) => d[of] && !d.shootout && !!team && d.team?.id === team);
  if (!mine.length) return undefined;
  return mine.map((d) => ({
    ...has('who', d.athletesInvolved?.[0]?.shortName ?? d.athletesInvolved?.[0]?.displayName),
    clock: d.clock?.displayValue ?? '',
    ...(d.ownGoal ? { kind: 'own-goal' as const } : d.penaltyKick ? { kind: 'penalty' as const } : {}),
  }));
}

function side(sport: Sport, x: EspnCompetitor, c: EspnCompetition): Side | undefined {
  const t = x.team;
  const name = (t?.displayName ?? x.athlete?.displayName)?.trim();
  if (!name) return undefined;
  const lines = x.linescores ?? [];
  const tennis = sport === 'tennis';
  // A set counts once somebody won it.
  const sets = lines.filter((_, i) => c.competitors?.some((y) => y.linescores?.[i]?.winner));
  const periods = tennis ? sets.map((l) => String(l.value ?? '')) : lines.map((l) => l.displayValue ?? '');
  const score = tennis
    ? lines.length
      ? String(lines.filter((l) => l.winner).length)
      : undefined
    : typeof x.score === 'object'
      ? x.score.displayValue
      : x.score;
  const top = (stat: string): Best | undefined => {
    const l = x.leaders?.find((y) => y.name === stat)?.leaders?.[0];
    return l?.athlete?.shortName && l.displayValue ? { who: l.athlete.shortName, value: l.displayValue } : undefined;
  };
  const best = sport === 'basketball' && {
    ...has('points', top('points')),
    ...has('rebounds', top('rebounds')),
    ...has('assists', top('assists')),
  };
  const soccer = sport === 'soccer';
  return {
    ...has('id', t?.id),
    name,
    short: (t?.shortDisplayName ?? x.athlete?.shortName ?? name).trim(),
    ...has('logo', t?.logo ?? t?.logos?.[0]?.href ?? x.athlete?.flag?.href),
    ...has('score', score),
    ...(x.winner ? { winner: true } : {}),
    ...has('pens', x.shootoutScore),
    ...(c.leg?.value === 2 && x.aggregateScore !== undefined ? { agg: Math.round(x.aggregateScore) } : {}),
    ...(periods.length && !soccer && sport !== 'mma' ? { periods } : {}),
    ...(soccer ? { ...has('goals', marks(c, t?.id, 'scoringPlay')), ...has('reds', marks(c, t?.id, 'redCard')) } : {}),
    ...(soccer ? has('form', x.form) : {}),
    ...(best && Object.keys(best).length ? { best } : {}),
  };
}

/** Rugby's halves: some games give the points of each, others the score at the end of each, and many say 0–0 at half
 *  time for want of it (those have none). */
function halves(...sides: [Side, Side]): void {
  const known = sides.some((s) => Number(s.periods?.[0]) > 0);
  for (const s of sides) {
    const at = s.periods;
    if (!known) delete s.periods;
    else if (at && at[at.length - 1] === s.score)
      s.periods = at.map((v, i) => String(Number(v) - Number(at[i - 1] ?? 0)));
  }
}

/** A competition's two sides, the home one first. */
function sidesOf(sport: Sport, c: EspnCompetition): { home: Side; away: Side } | undefined {
  const pair = c.competitors;
  if (pair?.length !== 2) return undefined;
  const first = pair.find((x) => x.homeAway === 'home') ?? pair[0]!;
  const home = side(sport, first, c),
    away = side(sport, first === pair[0] ? pair[1]! : pair[0]!, c);
  if (!home || !away) return undefined;
  if (sport === 'rugby') halves(home, away);
  return { home, away };
}

/** A race's or a golf tournament's field in its order: a race's whole grid, golf's first ten. */
function fieldOf(sport: Sport, c: EspnCompetition): SportEvent['order'] {
  const list = (c.competitors ?? [])
    .filter((x) => x.order !== undefined && x.athlete)
    .sort((a, b) => a.order! - b.order!)
    .slice(0, sport === 'golf' ? 10 : 22)
    .map((x) => ({
      who: x.athlete!.shortName ?? x.athlete!.displayName ?? '',
      ...(sport === 'golf' && typeof x.score === 'string' ? has('score', x.score) : {}),
    }));
  return list.length ? list : undefined;
}

/** The singles worth a row: semi-finals, finals and the season finals' groups; in a big tournament (a Slam, or one that seeds more than eight)
 *  also from the fourth round, and any match of one of the first eight. The others are dozens a day. */
function tennisMatches(e: EspnEvent): { women: boolean; c: EspnCompetition }[] {
  return (e.groupings ?? []).flatMap((g) => {
    const slug = g.grouping?.slug ?? '';
    if (!/^(wo)?mens-singles$/.test(slug)) return [];
    const main = (g.competitions ?? []).filter((c) => !/^Qualifying/.test(c.round?.displayName ?? ''));
    const seeds = (c: EspnCompetition): number[] =>
      (c.competitors ?? []).flatMap((x) => (x.curatedRank?.current ? [x.curatedRank.current] : []));
    const big = e.major || main.some((c) => seeds(c).some((n) => n > 8));
    return main
      .filter(
        (c) =>
          /^(Group Stage|Semifinal|Final)$/.test(c.round?.displayName ?? '') ||
          (big && (/^(Round 4|Quarterfinal)$/.test(c.round?.displayName ?? '') || seeds(c).some((n) => n <= 8))),
      )
      .map((c) => ({ women: slug === 'womens-singles', c }));
  });
}

/** A scoreboard's events as rows: a game with two sides; a race weekend one row per session, a tennis tournament one
 *  per match that matters, each at its own time; a fight card its main event; a golf tournament once. */
export function readScoreboard(league: League, json: unknown): SportEvent[] {
  const events = (json as { events?: EspnEvent[] } | undefined)?.events;
  if (!Array.isArray(events)) return [];
  const { sport } = league;
  const out: SportEvent[] = [];
  const add = (id: string, e: EspnEvent, c: EspnCompetition, more: Partial<SportEvent> = {}): void => {
    // A card is on from its first fight, whatever its main event says.
    const status = sport === 'mma' ? (e.status ?? c.status) : (c.status ?? e.status);
    const off = offOf(status?.type?.name ?? '');
    // Put off or called off, it was not played: ESPN calls it ended.
    const unplayed = off === 'postponed' || off === 'canceled';
    const state = unplayed ? 'pre' : (status?.type?.state ?? '');
    const start = Date.parse(c.date ?? e.date ?? '');
    if (!STATES.has(state) || !(start > 0)) return;
    const sides = sport === 'motor' || sport === 'golf' ? undefined : sidesOf(sport, c);
    // Before it starts ESPN already gives it 0–0.
    if (sides && state === 'pre') for (const s of [sides.home, sides.away]) delete s.score;
    out.push({
      id,
      league,
      start,
      ...(c.timeValid === false ? { tbd: true } : {}),
      state: state as SportEvent['state'],
      ...has('off', off),
      ...(state === 'in' && sport !== 'mma' ? has('clock', status?.type?.shortDetail || status?.displayClock) : {}),
      ...(state === 'post' ? has('how', howOf(status)) : {}),
      name: e.name ?? e.shortName ?? league.name,
      ...sides,
      ...has('venue', sport === 'tennis' ? undefined : c.venue?.fullName),
      ...more,
    });
  };
  for (const e of events) {
    if (!e?.id || !e.date) continue;
    const id = `${league.id}/${e.id}`;
    const cs = e.competitions ?? [];
    const main = cs[cs.length - 1];
    if (sport === 'tennis')
      // The men's and the women's answers share a combined tournament: one id for a match, whichever holds it.
      for (const { women, c } of tennisMatches(e)) {
        const of = LEAGUES.find((l) => l.id === (women ? 'tennis/wta' : 'tennis/atp')) ?? league;
        const n = out.length;
        add(`tennis/${e.id}/${c.id}`, e, c, {
          league: of,
          ...has('meeting', e.name),
          ...has('round', c.round?.displayName),
          ...(e.major ? { major: true } : {}),
        });
        // Not drawn yet: no names, no row.
        if (out.length > n && !out[n]!.home) out.pop();
      }
    else if (sport === 'motor')
      cs.forEach((c, i) =>
        add(`${id}/${i}`, e, c, {
          part: c.type?.abbreviation ?? c.type?.text ?? (cs.length === 1 ? 'Race' : String(i + 1)),
          ...has('meeting', e.name),
          ...(c.status?.type?.state === 'pre' ? {} : has('order', fieldOf(sport, c))),
        }),
      );
    else if (sport === 'mma' && main)
      add(id, e, main, {
        from: Date.parse(e.date),
        bouts: cs.flatMap((c) => sidesOf(sport, c) ?? []),
      });
    else if (sport === 'golf') {
      const end = Date.parse(e.endDate ?? '');
      // A team cup comes as its matches: none of them is the tournament.
      const one = cs.length === 1 ? main : undefined;
      add(id, e, one ?? {}, {
        ...(end > Date.parse(e.date) ? { end } : {}),
        ...(one && one.status?.type?.state !== 'pre' ? has('order', fieldOf(sport, one)) : {}),
      });
    } else add(id, e, main ?? {});
  }
  return out;
}

/** The competitions of an answer that holds all of football, by id, those asked for only. */
export function readFootball(json: unknown): Map<string, SportEvent[]> {
  const out = new Map<string, SportEvent[]>();
  for (const e of (json as { events?: EspnEvent[] } | undefined)?.events ?? []) {
    const n = /~l:(\d+)/.exec(e?.uid ?? '')?.[1];
    const league = n ? LEAGUES.find((l) => l.espn === n) : undefined;
    if (!league) continue;
    const list = out.get(league.id) ?? [];
    list.push(...readScoreboard(league, { events: [e] }));
    out.set(league.id, list);
  }
  return out;
}

/** A football team's next game in the competitions asked for, from its calendar. */
export function readNext(json: unknown, now: number): SportEvent | undefined {
  for (const e of (json as { events?: EspnEvent[] } | undefined)?.events ?? []) {
    const league = LEAGUES.find((l) => l.id === `soccer/${e?.league?.slug}`);
    const [game] = league ? readScoreboard(league, { events: [e] }) : [];
    if (game?.state === 'pre' && !game.off && game.start > now) return game;
  }
  return undefined;
}

// ── One game: line-ups, what happened, the numbers (ESPN's summary) ──

export interface Player {
  name: string;
  /** "S. Beukema". */
  short?: string;
  jersey?: string;
  /** ESPN's abbreviation: "G", "CD-L", "CM-R", "LM", "CF-L", "F". */
  pos?: string;
  starter: boolean;
  /** Came on, went off. */
  on?: boolean;
  off?: boolean;
}

export interface Lineup {
  /** "4-3-3", the goalkeeper not counted. */
  formation?: string;
  players: Player[];
}

export interface TableRow {
  /** ESPN's team id (`Side.id`). */
  id: string;
  rank: number;
  name: string;
  logo?: string;
  /** Its numbers, as `Standings.kind` says. */
  cells: string[];
}

export interface Standings {
  /** What the numbers are: played, difference ("+25"), points; won, lost, share won (".578"); points alone. */
  kind: 'points' | 'wins' | 'championship';
  /** The edition: "2026-27", "2024"; only for football, where ESPN tells the right one. */
  season?: string;
  /** One, or a group, a conference, the drivers and the constructors: each with ESPN's name for it. */
  groups: { name: string; rows: TableRow[] }[];
}

export interface Moment {
  kind: 'goal' | 'penalty' | 'own-goal' | 'yellow' | 'red' | 'sub';
  /** "46'", "90'+3'". */
  clock: string;
  /** 1 and 2 the halves, 3 and 4 the extra time. */
  period: number;
  /** An own goal: the side that gains it. */
  side: 'home' | 'away';
  /** Who scored, was booked, came on: "R. Højlund". */
  who: string;
  /** Who made the assist (a goal), who went off (a substitution). */
  also?: string;
}

export type StatId =
  | 'possession'
  | 'shots'
  | 'onTarget'
  | 'corners'
  | 'fouls'
  | 'offsides'
  | 'saves'
  | 'yellow'
  | 'red';

export interface MatchStat {
  id: StatId;
  home: number;
  away: number;
}

export interface Match {
  lineups?: { home: Lineup; away: Lineup };
  moments: Moment[];
  stats: MatchStat[];
  /** The league's table, or the group the two sides are in: played, difference, points. */
  table?: TableRow[];
}

interface EspnRosterEntry {
  starter?: boolean;
  jersey?: string;
  subbedIn?: boolean;
  subbedOut?: boolean;
  athlete?: { id?: string; displayName?: string; shortName?: string };
  position?: { abbreviation?: string };
}
interface EspnSummary {
  header?: { competitions?: { competitors?: { homeAway?: string; team?: { id?: string } }[] }[] };
  rosters?: { homeAway?: string; formation?: string; roster?: EspnRosterEntry[] }[];
  keyEvents?: {
    type?: { type?: string; text?: string };
    scoringPlay?: boolean;
    clock?: { displayValue?: string };
    period?: { number?: number };
    team?: { id?: string };
    participants?: { athlete?: { id?: string; displayName?: string } }[];
  }[];
  standings?: {
    groups?: {
      standings?: {
        entries?: {
          id?: string;
          team?: string;
          logo?: { href?: string }[];
          stats?: { name?: string; value?: number; displayValue?: string }[];
        }[];
      };
    }[];
  };
  boxscore?: {
    teams?: { homeAway?: string; team?: { id?: string }; statistics?: { name?: string; displayValue?: string }[] }[];
  };
}

/** ESPN's statistic names, in the order shown. */
const STATS: readonly [StatId, string][] = [
  ['possession', 'possessionPct'],
  ['shots', 'totalShots'],
  ['onTarget', 'shotsOnTarget'],
  ['corners', 'wonCorners'],
  ['fouls', 'foulsCommitted'],
  ['offsides', 'offsides'],
  ['saves', 'saves'],
  ['yellow', 'yellowCards'],
  ['red', 'redCards'],
];

function momentKind(type: string, text: string, scoring: boolean): Moment['kind'] | undefined {
  if (scoring) return /own/i.test(text) ? 'own-goal' : /penalty/i.test(text) ? 'penalty' : 'goal';
  if (/red/.test(type)) return 'red';
  if (/yellow/.test(type)) return 'yellow';
  if (type === 'substitution') return 'sub';
  return undefined;
}

/** A game's summary read: the line-ups (when ESPN has them), the goals, cards and changes in order, the numbers, the
 *  table. */
export function readSummary(json: unknown): Match {
  const d = (json ?? {}) as EspnSummary;
  // Which team id is which side.
  const sideOf = new Map<string, 'home' | 'away'>();
  for (const c of d.header?.competitions?.[0]?.competitors ?? [])
    if (c.team?.id && (c.homeAway === 'home' || c.homeAway === 'away')) sideOf.set(c.team.id, c.homeAway);
  const lineup = (side: string): Lineup | undefined => {
    const r = d.rosters?.find((x) => x.homeAway === side);
    const players = (r?.roster ?? []).flatMap((p): Player[] => {
      const name = p.athlete?.displayName;
      if (!name) return [];
      return [
        {
          name,
          ...(p.athlete?.shortName ? { short: p.athlete.shortName } : {}),
          ...(p.jersey ? { jersey: p.jersey } : {}),
          ...(p.position?.abbreviation ? { pos: p.position.abbreviation } : {}),
          starter: !!p.starter,
          ...(p.subbedIn ? { on: true } : {}),
          ...(p.subbedOut ? { off: true } : {}),
        },
      ];
    });
    return players.some((p) => p.starter)
      ? { ...(r?.formation ? { formation: r.formation } : {}), players }
      : undefined;
  };
  const home = lineup('home'),
    away = lineup('away');
  // The moments name players in full, the line-ups also short, which tells the surname ("G. Di Lorenzo").
  const shorts = new Map<string, string>();
  for (const r of d.rosters ?? [])
    for (const p of r.roster ?? [])
      if (p.athlete?.id && p.athlete.shortName) shorts.set(p.athlete.id, p.athlete.shortName);
  const moments: Moment[] = [];
  for (const k of d.keyEvents ?? []) {
    const kind = momentKind(k.type?.type ?? '', k.type?.text ?? '', !!k.scoringPlay);
    const side = sideOf.get(k.team?.id ?? '');
    const named = (i: number): string | undefined => {
      const a = k.participants?.[i]?.athlete;
      return shorts.get(a?.id ?? '') ?? a?.displayName;
    };
    const who = named(0);
    if (!kind || !side || !who) continue;
    const also = kind === 'sub' || kind === 'goal' ? named(1) : undefined;
    moments.push({
      kind,
      clock: k.clock?.displayValue ?? '',
      period: k.period?.number ?? 1,
      side,
      who,
      ...has('also', also),
    });
  }
  const teams = d.boxscore?.teams ?? [];
  const statsOf = (side: 'home' | 'away'): Map<string, number> => {
    const t = teams.find((x) => x.homeAway === side || sideOf.get(x.team?.id ?? '') === side);
    return new Map((t?.statistics ?? []).map((s) => [s.name ?? '', Number(s.displayValue)]));
  };
  const hs = statsOf('home'),
    as = statsOf('away');
  const stats = STATS.flatMap(([id, name]): MatchStat[] => {
    const h = hs.get(name),
      a = as.get(name);
    return h !== undefined && a !== undefined && !isNaN(h) && !isNaN(a) ? [{ id, home: h, away: a }] : [];
  });
  const groups = (d.standings?.groups ?? []).map((g) => g.standings?.entries ?? []);
  const table = groups
    .find((g) => g.some((x) => sideOf.has(x.id ?? '')))
    ?.flatMap((x): TableRow[] => {
      const n = (name: string) => x.stats?.find((y) => y.name === name);
      const rank = n('rank')?.value;
      if (!x.id || !x.team || !rank) return [];
      return [
        {
          id: x.id,
          rank,
          name: x.team,
          ...has('logo', x.logo?.[0]?.href),
          cells: ['gamesPlayed', 'pointDifferential', 'points'].map((x) => {
            const s = n(x);
            return s?.displayValue ?? String(s?.value ?? '');
          }),
        },
      ];
    })
    .sort((a, b) => a.rank - b.rank);
  return {
    ...(home && away ? { lineups: { home, away } } : {}),
    moments,
    stats,
    ...(table?.length ? { table } : {}),
  };
}

interface EspnTable {
  name?: string;
  season?: { displayName?: string };
  children?: EspnTable[];
  standings?: {
    entries?: {
      team?: { id?: string; displayName?: string; logos?: { href?: string }[] };
      athlete?: { id?: string; displayName?: string; flag?: { href?: string } };
      stats?: { name?: string; displayValue?: string }[];
    }[];
  };
}

/** The numbers each kind of table shows, by ESPN's names (rugby and racing have some of their own). */
const CELLS: Readonly<Record<Standings['kind'], readonly RegExp[]>> = {
  points: [/^gamesPlayed$/, /^(pointDifferential|pointsDifference)$/, /^points$/],
  wins: [/^wins$/, /^losses$/, /^winPercent$/],
  championship: [/^(championshipPts|points)$/],
};
const WINS: ReadonlySet<Sport> = new Set<Sport>(['basketball', 'football', 'baseball']);

/** A competition's tables, each in its order (ESPN gives them in any); no group while it has none. */
export function readStandings(league: League, json: unknown): Standings {
  const kind = league.sport === 'motor' ? 'championship' : WINS.has(league.sport) ? 'wins' : 'points';
  const groups: Standings['groups'] = [];
  const read = (n: EspnTable): void => {
    const rows = (n.standings?.entries ?? []).flatMap((x): TableRow[] => {
      const stat = (name: RegExp): string => x.stats?.find((s) => name.test(s.name ?? ''))?.displayValue ?? '';
      const who = x.team ?? x.athlete;
      const rank = Number(stat(/^rank$/) || stat(/^playoffSeed$/));
      if (!who?.id || !who.displayName || !(rank > 0)) return [];
      const logo = x.team ? x.team.logos?.[0]?.href : x.athlete?.flag?.href;
      return [{ id: who.id, rank, name: who.displayName, ...has('logo', logo), cells: CELLS[kind].map(stat) }];
    });
    if (rows.length) groups.push({ name: n.name ?? '', rows: rows.sort((a, b) => a.rank - b.rank) });
    n.children?.forEach(read);
  };
  const top = (json ?? {}) as EspnTable;
  read(top);
  const season = league.sport === 'soccer' ? /^\d{4}(-\d\d)?/.exec(top.season?.displayName ?? '')?.[0] : undefined;
  return { kind, ...has('season', season), groups };
}

/** The first two of ESPN's days with games that end after `after` (ms), from a scoreboard's calendar; undefined where
 *  it lists something else (a cup's rounds, a season's races). */
export function readCalendar(json: unknown, after: number): EspnDay[] | undefined {
  const l = (json as { leagues?: { calendarType?: string; calendar?: unknown[] }[] } | undefined)?.leagues?.[0];
  if (l?.calendarType !== 'day' || !l.calendar?.length) return undefined;
  return (
    l.calendar
      // Each at about 3 in New York's morning ("2027-01-02T08:00Z").
      .filter((d): d is string => typeof d === 'string' && Date.parse(d) + 21 * 3600_000 > after)
      .slice(0, 2)
      .map((d) => d.slice(0, 10).replace(/-/g, ''))
  );
}

/** One of ESPN's days: "20261222". */
export type EspnDay = string;

export interface Sports {
  readonly leagues: readonly League[];
  /** A competition's day: fresh on every call, never cached. */
  scoreboard(league: League, day: EspnDay, signal: AbortSignal): Promise<SportEvent[]>;
  /** Every football competition's day in one answer, by competition id (those with no game are not in it). */
  football(day: EspnDay, signal: AbortSignal): Promise<Map<string, SportEvent[]>>;
  /** A football game's summary: fresh on every call. */
  match(event: SportEvent, signal: AbortSignal): Promise<Match>;
  /** A football team's next game (`Side.id`), if any is known. */
  next(team: string, signal: AbortSignal): Promise<SportEvent | undefined>;
  /** A competition's first start (ms) from `after` on, within about three months. */
  nextStart(league: League, after: number, signal: AbortSignal): Promise<number | undefined>;
  /** A competition's tables (one with `League.table`). */
  standings(league: League, signal: AbortSignal): Promise<Standings>;
}

const ESPN = 'https://site.api.espn.com/apis/';
const SITE = 'site/v2/sports/';

/** ESPN's scoreboards, `concurrency` requests at a time. */
export function createSports(concurrency = 4): Sports {
  const get: Get = createGet('ESPN', ESPN, '', concurrency);
  const scoreboard: Sports['scoreboard'] = async (league, day, signal) =>
    readScoreboard(league, await get(`${SITE}${league.id}/scoreboard?dates=${day}`, signal, false));
  return {
    leagues: LEAGUES,
    scoreboard,
    // Without a limit ESPN stops at 100 games, without saying so: a Saturday has more.
    football: async (day, signal) =>
      readFootball(await get(`${SITE}soccer/all/scoreboard?dates=${day}&limit=500`, signal, false)),
    match: async (e, signal) =>
      readSummary(
        await get(`${SITE}${e.league.id}/summary?event=${e.id.slice(e.league.id.length + 1)}`, signal, false),
      ),
    next: async (team, signal) =>
      readNext(await get(`${SITE}soccer/all/teams/${team}/schedule?fixture=true`, signal, false), Date.now()),
    nextStart: async (league, after, signal) => {
      const at = new Date(after);
      const today = at.toISOString().slice(0, 10).replace(/-/g, '');
      const calendar = await get(`${SITE}${league.id}/scoreboard?dates=${today}&limit=1`, signal, false);
      // Without a list of days, this month and three more: a whole month is the only range ESPN takes.
      const months = [0, 1, 2, 3].map((i) =>
        new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + i)).toISOString().slice(0, 7).replace('-', ''),
      );
      for (const dates of readCalendar(calendar, after) ?? months) {
        const events = await scoreboard(league, dates, signal);
        const starts = events.flatMap((e) => (e.start >= after && !e.off ? [e.start] : []));
        if (starts.length) return Math.min(...starts);
      }
      return undefined;
    },
    standings: async (league, signal) =>
      readStandings(league, await get(`v2/sports/${league.id}/standings`, signal, false)),
  };
}
