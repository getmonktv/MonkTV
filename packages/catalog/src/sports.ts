// Sports results: each competition's scoreboard from ESPN's public site API (no key; CORS open, so every build calls it
// from the device: no server of ours). A scoreboard is the competition's current day: its games, or its event (a race
// weekend, a fight card, a tournament). Only public names, times and scores; nothing about sources.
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
}

export interface Side {
  name: string;
  /** 'Inter' for 'Internazionale', 'Lakers'. */
  short: string;
  abbr?: string;
  logo?: string;
  score?: string;
  winner?: boolean;
}

export interface SportEvent {
  /** `${league.id}/${ESPN id}`. */
  id: string;
  league: League;
  /** Epoch ms. */
  start: number;
  /** A multi-day event's end (a tournament), epoch ms. */
  end?: number;
  state: 'pre' | 'in' | 'post';
  /** Why it is not played as planned: put off to another day, called off, stopped while it played, or late. */
  off?: 'postponed' | 'canceled' | 'suspended' | 'delayed';
  /** While it plays: the clock as the sport words it ("67'", "Q3 4:12", "HT", "Lap 31/58"). */
  clock?: string;
  /** "Lazio at Frosinone", "Abu Dhabi Grand Prix". */
  name: string;
  /** A game's two sides; none for a race, a card or a tournament. */
  home?: Side;
  away?: Side;
  /** The session of a race weekend this row is about, as ESPN abbreviates it: "Race", "Qual", "FP1", "Sprint". */
  part?: string;
}

const soccer = (id: string, name: string): League => ({ id: `soccer/${id}`, sport: 'soccer', name });

/** The competitions asked for, the most watched first in each sport. */
export const LEAGUES: readonly League[] = [
  soccer('ita.1', 'Serie A'),
  soccer('ita.2', 'Serie B'),
  soccer('ita.coppa_italia', 'Coppa Italia'),
  soccer('ita.super_cup', 'Supercoppa Italiana'),
  soccer('uefa.champions', 'Champions League'),
  soccer('uefa.europa', 'Europa League'),
  soccer('uefa.europa.conf', 'Conference League'),
  soccer('uefa.super_cup', 'UEFA Super Cup'),
  soccer('uefa.nations', 'Nations League'),
  soccer('uefa.euro', 'UEFA Euro'),
  soccer('fifa.world', 'FIFA World Cup'),
  soccer('fifa.worldq.uefa', 'World Cup Qualifying'),
  soccer('fifa.cwc', 'Club World Cup'),
  soccer('fifa.friendly', 'International Friendly'),
  soccer('uefa.wchampions', "Women's Champions League"),
  soccer('eng.1', 'Premier League'),
  soccer('eng.fa', 'FA Cup'),
  soccer('eng.league_cup', 'EFL Cup'),
  soccer('esp.1', 'LaLiga'),
  soccer('esp.copa_del_rey', 'Copa del Rey'),
  soccer('ger.1', 'Bundesliga'),
  soccer('ger.dfb_pokal', 'DFB-Pokal'),
  soccer('fra.1', 'Ligue 1'),
  soccer('por.1', 'Primeira Liga'),
  soccer('ned.1', 'Eredivisie'),
  soccer('bel.1', 'Belgian Pro League'),
  soccer('sco.1', 'Scottish Premiership'),
  soccer('tur.1', 'Süper Lig'),
  soccer('ksa.1', 'Saudi Pro League'),
  soccer('usa.1', 'MLS'),
  soccer('mex.1', 'Liga MX'),
  soccer('bra.1', 'Brasileirão'),
  soccer('arg.1', 'Liga Profesional'),
  soccer('conmebol.libertadores', 'Copa Libertadores'),
  { id: 'basketball/nba', sport: 'basketball', name: 'NBA' },
  { id: 'basketball/wnba', sport: 'basketball', name: 'WNBA' },
  { id: 'football/nfl', sport: 'football', name: 'NFL' },
  { id: 'hockey/nhl', sport: 'hockey', name: 'NHL' },
  { id: 'baseball/mlb', sport: 'baseball', name: 'MLB' },
  { id: 'racing/f1', sport: 'motor', name: 'Formula 1', words: ['formula 1', 'f1'] },
  { id: 'racing/irl', sport: 'motor', name: 'IndyCar', words: ['indycar'] },
  { id: 'racing/nascar-premier', sport: 'motor', name: 'NASCAR', words: ['nascar'] },
  { id: 'mma/ufc', sport: 'mma', name: 'UFC', words: ['ufc'] },
  { id: 'tennis/atp', sport: 'tennis', name: 'ATP', words: ['atp', 'tennis'] },
  { id: 'tennis/wta', sport: 'tennis', name: 'WTA', words: ['wta', 'tennis'] },
  { id: 'golf/pga', sport: 'golf', name: 'PGA Tour', words: ['pga', 'golf'] },
  { id: 'golf/lpga', sport: 'golf', name: 'LPGA Tour', words: ['lpga', 'golf'] },
  { id: 'rugby/180659', sport: 'rugby', name: 'Six Nations', words: ['sei nazioni', 'six nations', '6 nazioni'] },
  { id: 'rugby/164205', sport: 'rugby', name: 'Rugby World Cup' },
  { id: 'rugby/244293', sport: 'rugby', name: 'The Rugby Championship' },
  { id: 'rugby/270557', sport: 'rugby', name: 'United Rugby Championship' },
  { id: 'rugby/267979', sport: 'rugby', name: 'Premiership Rugby' },
];

// ── ESPN's answer, the fields read ──

interface EspnStatus {
  displayClock?: string;
  type?: { name?: string; state?: string; shortDetail?: string };
}
interface EspnCompetitor {
  homeAway?: string;
  score?: string | { displayValue?: string };
  winner?: boolean;
  team?: { displayName?: string; shortDisplayName?: string; abbreviation?: string; logo?: string };
  athlete?: { displayName?: string; shortName?: string };
}
interface EspnCompetition {
  date?: string;
  type?: { abbreviation?: string; text?: string };
  status?: EspnStatus;
  competitors?: EspnCompetitor[];
}
interface EspnEvent {
  id?: string;
  date?: string;
  endDate?: string;
  name?: string;
  shortName?: string;
  status?: EspnStatus;
  competitions?: EspnCompetition[];
  groupings?: unknown[];
}

const STATES = new Set(['pre', 'in', 'post']);
const OFF: readonly [RegExp, NonNullable<SportEvent['off']>][] = [
  [/POSTPONED/, 'postponed'],
  [/CANCELL?ED/, 'canceled'],
  [/SUSPENDED|ABANDONED/, 'suspended'],
  [/DELAYED/, 'delayed'],
];
const offOf = (name: string): SportEvent['off'] => OFF.find(([re]) => re.test(name))?.[1];

function side(c: EspnCompetitor): Side | undefined {
  const t = c.team;
  const name = t?.displayName ?? c.athlete?.displayName;
  if (!name) return undefined;
  const score = typeof c.score === 'object' ? c.score.displayValue : c.score;
  return {
    name,
    short: t?.shortDisplayName ?? c.athlete?.shortName ?? name,
    ...(t?.abbreviation ? { abbr: t.abbreviation } : {}),
    ...(t?.logo ? { logo: t.logo } : {}),
    ...(score !== undefined && score !== '' ? { score } : {}),
    ...(c.winner ? { winner: true } : {}),
  };
}

/** The clock while it plays: a soccer game's minute, else the short detail ("Q3 - 4:12", "Lap 31/58"). */
function clockOf(sport: Sport, s: EspnStatus | undefined): string | undefined {
  const d = s?.type?.shortDetail;
  if (sport === 'soccer' && s?.displayClock && s.type?.name === 'STATUS_IN_PROGRESS') return s.displayClock;
  return d || undefined;
}

/** A scoreboard's events as rows: a game with two sides; a race weekend one row per session (each at its own time);
 *  any other event of many parts (a fight card, a tournament) once. */
export function readScoreboard(league: League, json: unknown): SportEvent[] {
  const events = (json as { events?: EspnEvent[] } | undefined)?.events;
  if (!Array.isArray(events)) return [];
  const out: SportEvent[] = [];
  const add = (e: EspnEvent, id: string, c: EspnCompetition | undefined, part?: string): void => {
    const pair = !part && c?.competitors?.length === 2 ? c.competitors : undefined;
    const home = pair && side(pair.find((x) => x.homeAway === 'home') ?? pair[0]!);
    const away = pair && side(pair.find((x) => x.homeAway === 'away') ?? pair[1]!);
    const status = c?.status ?? e.status;
    const state = status?.type?.state ?? '';
    if (!STATES.has(state)) return;
    const start = Date.parse(c?.date ?? e.date ?? '');
    if (!(start > 0)) return;
    // A tournament's days (golf's one competition holds the whole field), never a game's or a session's.
    const end = !pair && !part && e.endDate ? Date.parse(e.endDate) : NaN;
    const clock = state === 'in' ? clockOf(league.sport, status) : undefined;
    const off = offOf(status?.type?.name ?? '');
    out.push({
      id,
      league,
      start,
      ...(end > start ? { end } : {}),
      state: state as SportEvent['state'],
      ...(off ? { off } : {}),
      ...(clock ? { clock } : {}),
      name: e.name ?? e.shortName ?? league.name,
      ...(home && away ? { home, away } : {}),
      ...(part ? { part } : {}),
    });
  };
  for (const e of events) {
    if (!e?.id || !e.date) continue;
    const id = `${league.id}/${e.id}`;
    const cs = e.competitions ?? [];
    // Racing: each session is a competition; a fight card: each fight. Tennis and golf: the tournament.
    if (league.sport === 'motor' && cs.length)
      cs.forEach((c, i) => add(e, `${id}/${i}`, c, c.type?.abbreviation ?? c.type?.text ?? String(i + 1)));
    else add(e, id, cs.length === 1 && !e.groupings?.length ? cs[0] : undefined);
  }
  return out;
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

export interface Moment {
  kind: 'goal' | 'penalty' | 'own-goal' | 'yellow' | 'red' | 'sub';
  /** "46'", "90'+3'". */
  clock: string;
  side: 'home' | 'away';
  /** Who scored, was booked, came on. */
  who: string;
  /** Who went off (a substitution). */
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
}

interface EspnRosterEntry {
  starter?: boolean;
  jersey?: string;
  subbedIn?: boolean;
  subbedOut?: boolean;
  athlete?: { displayName?: string; shortName?: string };
  position?: { abbreviation?: string };
}
interface EspnSummary {
  header?: { competitions?: { competitors?: { homeAway?: string; team?: { id?: string } }[] }[] };
  rosters?: { homeAway?: string; formation?: string; roster?: EspnRosterEntry[] }[];
  keyEvents?: {
    type?: { type?: string; text?: string };
    scoringPlay?: boolean;
    clock?: { displayValue?: string };
    team?: { id?: string };
    participants?: { athlete?: { displayName?: string } }[];
  }[];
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

/** A game's summary read: the line-ups (when ESPN has them), the goals, cards and changes in order, the numbers. */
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
  const moments: Moment[] = [];
  for (const k of d.keyEvents ?? []) {
    const kind = momentKind(k.type?.type ?? '', k.type?.text ?? '', !!k.scoringPlay);
    const side = sideOf.get(k.team?.id ?? '');
    const who = k.participants?.[0]?.athlete?.displayName;
    if (!kind || !side || !who) continue;
    const also = kind === 'sub' ? k.participants?.[1]?.athlete?.displayName : undefined;
    moments.push({ kind, clock: k.clock?.displayValue ?? '', side, who, ...(also ? { also } : {}) });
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
  return { ...(home && away ? { lineups: { home, away } } : {}), moments, stats };
}

export interface Sports {
  readonly leagues: readonly League[];
  /** The competition's current day (ESPN's): fresh on every call, never cached. */
  scoreboard(league: League, signal: AbortSignal): Promise<SportEvent[]>;
  /** One event's summary (`SportEvent.id`): fresh on every call. */
  match(event: SportEvent, signal: AbortSignal): Promise<Match>;
}

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';

/** ESPN's scoreboards, `concurrency` requests at a time. */
export function createSports(concurrency = 4): Sports {
  const get: Get = createGet('ESPN', ESPN, '', concurrency);
  return {
    leagues: LEAGUES,
    scoreboard: async (league, signal) => readScoreboard(league, await get(`${league.id}/scoreboard`, signal, false)),
    match: async (e, signal) => {
      const espnId = e.id.slice(e.league.id.length + 1).split('/')[0];
      return readSummary(await get(`${e.league.id}/summary?event=${espnId}`, signal, false));
    },
  };
}
