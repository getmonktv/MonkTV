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
  /** Postponed or cancelled: it will not be played at `start`. */
  off?: boolean;
  /** While it plays: the clock as the sport words it ("67'", "Q3 4:12", "HT", "Lap 31/58"). */
  clock?: string;
  /** "Lazio at Frosinone", "Abu Dhabi Grand Prix". */
  name: string;
  /** A game's two sides; none for a race, a card or a tournament. */
  home?: Side;
  away?: Side;
  /** The part of an event this row is about: "Race", "FP1", a fight card's "Main Card". */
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
const OFF = /POSTPONED|CANCELED|CANCELLED|SUSPENDED|ABANDONED|DELAYED/;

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

/** A race weekend or a card: the part playing, else the next to come, else the last. */
function partOf(cs: EspnCompetition[]): EspnCompetition | undefined {
  return (
    cs.find((c) => c.status?.type?.state === 'in') ??
    cs.find((c) => c.status?.type?.state === 'pre') ??
    cs[cs.length - 1]
  );
}

/** A scoreboard's events as rows: a game with two sides; an event of many parts once, at its current part. */
export function readScoreboard(league: League, json: unknown): SportEvent[] {
  const events = (json as { events?: EspnEvent[] } | undefined)?.events;
  if (!Array.isArray(events)) return [];
  const out: SportEvent[] = [];
  for (const e of events) {
    if (!e?.id || !e.date) continue;
    const cs = e.competitions ?? [];
    // Racing: each session is a competition; a fight card: each fight. Tennis and golf: the tournament.
    const part = league.sport === 'motor' ? partOf(cs) : undefined;
    const game = !part && cs.length === 1 && !e.groupings?.length ? cs[0] : undefined;
    const pair = game?.competitors?.length === 2 ? game.competitors : undefined;
    const home = pair && side(pair.find((c) => c.homeAway === 'home') ?? pair[0]!);
    const away = pair && side(pair.find((c) => c.homeAway === 'away') ?? pair[1]!);
    const status = (part ?? game)?.status ?? e.status;
    const state = status?.type?.state ?? '';
    if (!STATES.has(state)) continue;
    const start = Date.parse((part ?? game)?.date ?? e.date);
    if (!(start > 0)) continue;
    const end = e.endDate ? Date.parse(e.endDate) : NaN;
    const clock = state === 'in' ? clockOf(league.sport, status) : undefined;
    out.push({
      id: `${league.id}/${e.id}`,
      league,
      start,
      ...(end > start ? { end } : {}),
      state: state as SportEvent['state'],
      ...(OFF.test(status?.type?.name ?? '') ? { off: true } : {}),
      ...(clock ? { clock } : {}),
      name: e.name ?? e.shortName ?? league.name,
      ...(home && away ? { home, away } : {}),
      ...(part?.type?.abbreviation || part?.type?.text ? { part: part.type.abbreviation ?? part.type.text } : {}),
    });
  }
  return out;
}

export interface Sports {
  readonly leagues: readonly League[];
  /** The competition's current day (ESPN's): fresh on every call, never cached. */
  scoreboard(league: League, signal: AbortSignal): Promise<SportEvent[]>;
}

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/';

/** ESPN's scoreboards, `concurrency` requests at a time. */
export function createSports(concurrency = 4): Sports {
  const get: Get = createGet('ESPN', ESPN, '', concurrency);
  return {
    leagues: LEAGUES,
    scoreboard: async (league, signal) => readScoreboard(league, await get(`${league.id}/scoreboard`, signal, false)),
  };
}
