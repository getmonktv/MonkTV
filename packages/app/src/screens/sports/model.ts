// Sports, pure parts: the days, which events each shows and in what sections, how a result reads, and the user's
// channels that air each one, found in their own TV guides (a programme whose title names both sides, or the
// competition, at the event's time). Nothing here opens a stream.
import { foldText, type Channel, type Programme } from '@monktv/sources';
import {
  LEAGUES,
  type Goal,
  type League,
  type Lineup,
  type Moment,
  type Player,
  type Side,
  type Sport,
  type SportEvent,
  type TableRow,
} from '@monktv/catalog';
import { kept } from '../../live/grid';
import { shows, type LiveIndex, type SourceLive } from '../../live/model';
import { programmeHits, type ProgrammeResult } from '../search/model';
import { loadLanguageNames } from '@monktv/player/types';
import { currentLang, type Lang } from '../../i18n';
import { localName } from './names';
import { strings } from './strings';

const HOUR = 3600;
const HOUR_MS = 3600_000;

// ── Days ──

/** A sport day starts at 6: a night game abroad belongs to the evening before it. In central Europe it is also
 *  exactly one of ESPN's days, so one request. */
const DAY_STARTS = 6;

/** Local midnight (ms) of the day `offset` days after `day`'s (DST-safe). */
export function dayAt(day: number, offset: number): number {
  const d = new Date(day);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + offset).getTime();
}
/** The sport day of `now` (ms), as its local midnight. */
export const sportDay = (now: number): number => dayAt(now, new Date(now).getHours() < DAY_STARTS ? -1 : 0);

/** From when to when (ms) a sport day goes. */
export function dayWindow(day: number): { from: number; to: number } {
  const at = (ms: number): number => new Date(ms).setHours(DAY_STARTS);
  return { from: at(day), to: at(dayAt(day, 1)) };
}

/** Whether `e` belongs to `day`: a tournament to each of its days. What plays shows on the current day, whenever it
 *  started. */
export function inDay(e: SportEvent, day: number, current: boolean): boolean {
  const { from, to } = dayWindow(day);
  if (e.end) return (current && e.state === 'in') || (e.start < to && e.end + 24 * HOUR_MS > from);
  if (e.state === 'in') return current;
  return e.start >= from && e.start < to;
}

/** ESPN's days (New York's, "20261222") that hold what starts in [from, to) (ms). New York is 4 or 5 hours behind UTC:
 *  the wider of the two at each end. */
export function espnDays(from: number, to: number): string[] {
  const name = (ms: number): string => new Date(ms).toISOString().slice(0, 10).replace(/-/g, '');
  const out: string[] = [];
  const last = name(to - 5 * HOUR_MS - 1);
  for (let t = from - 4 * HOUR_MS; ; t += 24 * HOUR_MS) {
    const d = name(t);
    if (d > last) break;
    out.push(d);
  }
  return out;
}

// ── Names ──

/** "G. Di Lorenzo" is "Di Lorenzo". */
export const surname = (name: string): string => name.replace(/^\S{1,3}\.\s+/, '');

/** The names a guide calls a side by, besides ESPN's and names.ts's: short ones, mostly. Folded. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  internazionale: ['inter'],
  'ac milan': ['milan'],
  juventus: ['juve'],
  'as roma': ['roma'],
  'paris saint germain': ['psg', 'paris'],
  'bayern munich': ['bayern'],
  'borussia dortmund': ['dortmund', 'borussia'],
  'bayer leverkusen': ['leverkusen'],
  'rb leipzig': ['leipzig'],
  'atletico madrid': ['atletico'],
  'manchester united': ['man utd', 'manchester utd'],
  'manchester city': ['man city'],
  'tottenham hotspur': ['tottenham'],
  'olympique lyonnais': ['lione', 'lyon'],
  'olympique de marseille': ['marsiglia', 'marseille'],
  'as monaco': ['monaco'],
  'sporting cp': ['sporting'],
  netherlands: ['paesi bassi'],
  'united states': ['usa'],
};

/** A guide's title for something that is not the game itself as it plays. */
const NOT_LIVE = /\b(replica|differita|highlights?|sintesi|rewind|repeat|replay|preview|anteprima|magazine)\b/;

/** Every name a guide may use for a side, folded, longest first (the most telling word wins the search): ESPN's, and
 *  the app's language's. Italian too, whatever the app's: many who use it in English have Italian guides. */
export function sideNames(s: Side, lang: Lang = currentLang()): string[] {
  const base = [s.name, s.short].map(foldText);
  const local = [localName(s.name, lang), localName(s.name, 'it')].filter((n) => !!n).map((n) => foldText(n!));
  const all = base.concat(local, ...base.map((n) => ALIASES[n] ?? []));
  return all.filter((n, i) => n.length >= 3 && all.indexOf(n) === i).sort((a, b) => b.length - a.length);
}

/** What to search the guides for, and what a title found must also name. */
export function eventQueries(e: SportEvent): { query: string; also: string[] }[] {
  const { sport } = e.league;
  // A guide names the two players, or only the tournament.
  if (sport === 'tennis' && e.home && e.away)
    return [
      { query: foldText(surname(e.home.short)), also: [foldText(surname(e.away.short))] },
      ...(e.meeting ? [{ query: e.meeting, also: [] }] : []),
    ];
  if (e.home && e.away && sport !== 'mma') {
    const away = sideNames(e.away);
    return sideNames(e.home)
      .slice(0, 3)
      .map((query) => ({ query, also: away }));
  }
  return (e.league.words ?? [e.league.name]).map((w) => ({ query: w, also: [] }));
}

/** Whether `p` is `e` as it airs: it covers the event's first minutes (a fight card's first fight or its main one; a
 *  tournament's days: now), and is no replay. */
export function airs(e: SportEvent, p: Programme, now: number, also: readonly string[]): boolean {
  const title = ` ${foldText(p.title)} `;
  if (NOT_LIVE.test(title)) return false;
  if (also.length && !also.some((n) => title.indexOf(` ${n}`) >= 0)) return false;
  // A tournament on its days: what is on now; else the programme around its start (a pre-game show included).
  if (e.end) return e.state === 'in' && p.start <= now && p.end > now;
  return [e.start, e.from ?? e.start].some((ms) => {
    const start = Math.round(ms / 1000);
    return p.start <= start + HOUR / 4 && p.end > start && p.start >= start - 2 * HOUR;
  });
}

/** The guides' window searched for a day's events: the same for all of them, so the stored guides are read once. */
export function searchWindow(day: number): { from: number; to: number } {
  const { from, to } = dayWindow(day);
  return { from: from / 1000 - 6 * HOUR, to: to / 1000 + 6 * HOUR };
}

/** The visible channels that air `e` (first the best), at most 5, among the programmes of `day`; for one that ended,
 *  those that still keep it (often one version of a channel has the archive, not the others). [] when no guide names
 *  it. */
export async function channelsFor(
  e: SportEvent,
  data: readonly SourceLive[],
  all: LiveIndex,
  day: number,
  now: number,
  signal: AbortSignal,
): Promise<ProgrammeResult[]> {
  // Countries as Italian guides write them (sideNames).
  await loadLanguageNames('it').catch(() => undefined);
  const out: ProgrammeResult[] = [];
  const seen = new Set<string>();
  for (const q of eventQueries(e)) {
    const keep = (p: Programme): boolean => airs(e, p, now, q.also);
    const window = {
      ...searchWindow(day),
      limit: 20,
      keep,
      ...(e.state === 'post' ? { on: (c: Channel, p: Programme) => kept(c, p, now) } : {}),
    };
    const hits = await programmeHits(data, all, q.query, now, window, signal);
    for (const h of hits) {
      if (seen.has(h.row.key)) continue;
      seen.add(h.row.key);
      out.push(h);
    }
    if (signal.aborted || out.length >= 5) break;
  }
  return out.slice(0, 5);
}

/** Those of `hits` whose channel is still in a category that shows. */
export const stillShown = (hits: readonly ProgrammeResult[], all: LiveIndex): readonly ProgrammeResult[] =>
  hits.filter((r) => shows(all, r.row.source.entry.id, r.row.pos));

/** Whether the channel shows `e` already: before that, playing it would open whatever else is on. */
export const onIt = (e: SportEvent, r: ProgrammeResult, now: number): boolean =>
  e.state === 'in' || (e.state === 'pre' && r.programme.start - HOUR / 4 <= now && r.programme.end > now);

/** A start as the row shows it: "10:30 PM" is "10:30" big and "PM" under it; "21:00" has nothing under it. */
export function startParts(time: string): { big: string; small?: string } {
  const m = /^(.*\d)\s*(\D+)$/.exec(time);
  return m ? { big: m[1]!, small: m[2]! } : { big: time };
}

const CLOCK = {
  top: /^Top (\S+)/,
  bottom: /^Bot(?:tom)? (\S+)/,
  middle: /^Mid (\S+)/,
  close: /^End (\d\S*)/,
  end: /^End of (\S+)/,
};
/** ESPN's clock in the app's language: "Halftime" and "HT" are "Intervallo", "End of 3rd" "Fine 3°", "Top 5th"
 *  "Alto 5°", "Lap 31/58" "Giro 31/58"; an inning ("End 5th") and a period ("End of 3rd") have their own words; a minute or a time stays. English as ESPN writes it. */
export function localClock(clock: string, lang: Lang): string {
  if (lang === 'en') return clock;
  const t = strings[lang].clock;
  if (/^(HT|Half ?time)$/i.test(clock)) return t.half;
  let out = clock.replace(/^Lap (\S+)/, (_, n: string) => t.lap.replace('{n}', n)).replace(/^OT\b/, t.ot);
  for (const k of ['top', 'bottom', 'middle', 'close', 'end'] as const)
    out = out.replace(CLOCK[k], (_, n: string) => t[k].replace('{n}', /^\d+/.exec(n)?.[0] ?? n));
  return out.replace(/(\d+)(st|nd|rd|th)\b/g, (_, n: string) => t.nth.replace('{n}', n));
}

const STATE = { in: 0, pre: 1, post: 2 } as const;
/** Playing, to come, ended; in each by start. */
const byTime = (a: SportEvent, b: SportEvent): number => STATE[a.state] - STATE[b.state] || a.start - b.start;

/** A side as the user follows it: football's team ids are the same in every competition. */
export const teamKey = (e: SportEvent, s: Side): string | undefined =>
  s.id && (e.league.sport === 'soccer' ? `soccer/${s.id}` : `${e.league.id}/${s.id}`);
export const isFollowed = (e: SportEvent, teams: ReadonlySet<string>): boolean =>
  [e.home, e.away].some((s) => !!s && teams.has(teamKey(e, s) ?? ''));

export interface SportSection {
  id: string;
  kind: 'yours' | 'league' | 'next';
  events: SportEvent[];
}

/** The day's list: the followed teams' games; then each competition once (a race weekend, a tennis tournament), its
 *  games playing, to come, ended. First the competitions followed, then those with a game on, then the others; in each
 *  those with a game on the user's channels, then in LEAGUES' order. Last, the next game of the followed teams with
 *  none that day. */
export function sections(
  events: readonly SportEvent[],
  opt: {
    teams: ReadonlySet<string>;
    leagues: ReadonlySet<string>;
    onYours(e: SportEvent): boolean;
    next?: readonly SportEvent[];
  },
): SportSection[] {
  const yours: SportEvent[] = [];
  const by = new Map<string, SportEvent[]>();
  for (const e of events) {
    if (isFollowed(e, opt.teams)) {
      yours.push(e);
      continue;
    }
    // A combined tournament is one, men and women.
    const id = e.league.sport === 'tennis' ? `tennis/${e.meeting}` : `${e.league.id}/${e.meeting ?? ''}`;
    const list = by.get(id);
    if (list) list.push(e);
    else by.set(id, [e]);
  }
  const rank = (s: SportSection): number =>
    (opt.leagues.has(s.events[0]!.league.id) ? 0 : 4) +
    (s.events.some((e) => e.state === 'in') ? 0 : 2) +
    (s.events.some(opt.onYours) ? 0 : 1);
  const place = new Map(LEAGUES.map((l, i) => [l.id, i]));
  const leagues = [...by]
    .map(([id, list]): SportSection => ({ id, kind: 'league', events: list.sort(byTime) }))
    .map((s) => ({ s, r: rank(s), at: place.get(s.events[0]!.league.id) ?? 0 }))
    .sort((a, b) => a.r - b.r || a.at - b.at || a.s.events[0]!.start - b.s.events[0]!.start)
    .map((x) => x.s);
  const next = opt.next ?? [];
  return [
    ...(yours.length ? [{ id: 'yours', kind: 'yours' as const, events: yours.sort(byTime) }] : []),
    ...leagues,
    ...(next.length ? [{ id: 'next', kind: 'next' as const, events: [...next].sort(byTime) }] : []),
  ];
}

// ── How a result reads ──

/** The side that lost, when the score shown (or its penalties) says so. In a second leg ESPN's winner is who goes
 *  through, whoever won the game: then neither. */
export function loser(e: SportEvent): 'home' | 'away' | undefined {
  const { home, away } = e;
  if (e.state !== 'post' || !home || !away || !home.winner === !away.winner) return undefined;
  const [w, l] = home.winner ? [home, away] : [away, home];
  if (home.agg !== undefined && e.how !== 'pens') return undefined;
  // A fight has a winner and no score; who retires may be ahead.
  if (e.how !== 'pens' && e.how !== 'ret' && w.score !== undefined && !(Number(w.score) > Number(l.score)))
    return undefined;
  return home.winner ? 'away' : 'home';
}

/** A side's scorers, one player's goals together: "Højlund 15', 60'", "Kessié 40' (pen.)". */
export function scorers(list: readonly Goal[], marks: Readonly<Record<'penalty' | 'own-goal', string>>): string[] {
  const by = new Map<string, string[]>();
  for (const g of list) {
    const who = g.who ? surname(g.who) : '';
    const at = g.kind ? `${g.clock} ${marks[g.kind]}` : g.clock;
    by.set(who, [...(by.get(who) ?? []), at]);
  }
  return [...by].map(([who, at]) => [who, at.join(', ')].filter(Boolean).join(' '));
}

/** A table's rows for a game: up to twenty whole; a longer one, two either side of each team, undefined where rows are
 *  left out. */
export function tableRows(
  table: readonly TableRow[],
  teams: readonly (string | undefined)[],
): (TableRow | undefined)[] {
  if (table.length <= 20) return table.slice();
  const near = table.map((_, i) => table.some((r, j) => teams.includes(r.id) && Math.abs(i - j) <= 2));
  return table
    .flatMap((r, i) => (near[i] ? [r] : i > 0 && near[i - 1] ? [undefined] : []))
    .filter((r, i, all) => r || i < all.length - 1);
}

/** The moments by period, each goal with the score it makes. */
export function timeline(moments: readonly Moment[]): { m: Moment; score?: string }[][] {
  const out: { m: Moment; score?: string }[][] = [];
  const goals = { home: 0, away: 0 };
  let period: number | undefined;
  for (const m of moments) {
    const goal = m.kind === 'goal' || m.kind === 'penalty' || m.kind === 'own-goal';
    if (goal) goals[m.side]++;
    if (m.period !== period) out.push([]);
    period = m.period;
    out[out.length - 1]!.push({ m, ...(goal ? { score: `${goals.home}–${goals.away}` } : {}) });
  }
  return out;
}

/** ESPN's clock in two parts, as a row shows it: "Q3 - 4:12" is "Q3" and "4:12". */
export function clockParts(clock: string): { big: string; small?: string } {
  const [big = '', small] = clock.split(' - ');
  return small ? { big, small } : { big };
}

/** The sports that have events, in the competitions' order. */
export const sportsOf = (events: readonly SportEvent[]): Sport[] => {
  const some = new Set(events.map((e) => e.league.sport));
  return LEAGUES.map((l) => l.sport).filter((s, i, a) => some.has(s) && a.indexOf(s) === i);
};

/** The competitions of `events` and how many each has, those `followed` first (with none too, when `all` holds them). */
export function leaguesOf(
  events: readonly SportEvent[],
  followed: ReadonlySet<string>,
  all: (l: League) => boolean = () => false,
): { league: League; count: number }[] {
  const n = new Map<string, number>();
  for (const e of events) n.set(e.league.id, (n.get(e.league.id) ?? 0) + 1);
  const some = LEAGUES.filter((l) => n.has(l.id) || (followed.has(l.id) && all(l)));
  return [...some.filter((l) => followed.has(l.id)), ...some.filter((l) => !followed.has(l.id))].map((league) => ({
    league,
    count: n.get(league.id) ?? 0,
  }));
}

// ── The pitch ──

/** How far up the pitch a position plays (ESPN's abbreviations): keeper, defence, wing-backs, holding, midfield,
 *  attacking midfield, wide forwards, second strikers, strikers. */
function depthOf(pos = ''): number {
  const p = pos.toUpperCase();
  if (p === 'G' || p === 'GK') return 0;
  if (/WB/.test(p)) return 1.5;
  // A lone "SW" stands before the defence, never in it.
  if (p === 'SW') return 1.75;
  if (/^DM/.test(p)) return 2;
  if (/^(CD|CB|LB|RB|D)/.test(p)) return 1;
  if (/^AM/.test(p)) return 3;
  if (/^(LW|RW|W|LF|RF)/.test(p)) return 3.5;
  if (/^CF-/.test(p)) return 3.6;
  if (/^(F|CF|ST|S$)/.test(p)) return 4;
  return 2.5;
}

/** Left to right as the team faces: wide left, left, centre, right, wide right. */
function sideOf(pos = ''): number {
  const p = pos.toUpperCase();
  if (/-L$/.test(p)) return 1;
  if (/-R$/.test(p)) return 3;
  if (/^L/.test(p)) return 0;
  if (/^R/.test(p)) return 4;
  return 2;
}

/** "Postponed", "Cancelled"…: what an event with no result is, in the words for a game or for a race. */
export const offOf = (
  e: SportEvent,
  t: Record<'off' | 'offAlone', Record<NonNullable<SportEvent['off']>, string>>,
): string | undefined => e.off && (e.home ? t.off : t.offAlone)[e.off];

export interface Spot {
  player: Player;
  /** 0 the team's own goal line, 1 the halfway line. */
  depth: number;
  /** 0 the team's left touchline, 1 its right. */
  across: number;
  /** The share of the pitch's width between it and the next in its line. */
  room: number;
}

/** Where each starter stands in the team's half: the keeper at its goal, the others in the formation's lines
 *  ("3-4-2-1": 3, 4, 2, 1 from the back), each line ordered left to right by position. Without a formation that fits,
 *  lines by position. */
export function spots(l: Lineup): Spot[] {
  const starters = l.players.filter((p) => p.starter);
  const keeper = starters.find((p) => depthOf(p.pos) === 0);
  const field = starters
    .filter((p) => p !== keeper)
    .map((p, i) => ({ p, d: depthOf(p.pos), i }))
    .sort((a, b) => a.d - b.d || a.i - b.i);
  const counts = (l.formation ?? '').split('-').map(Number);
  let lines: (typeof field)[];
  if (counts.every((n) => n > 0) && counts.reduce((a, n) => a + n, 0) === field.length) {
    let at = 0;
    lines = counts.map((n) => field.slice(at, (at += n)));
  } else {
    lines = [];
    for (const f of field) {
      const last = lines[lines.length - 1];
      if (last && last[0]!.d === f.d) last.push(f);
      else lines.push([f]);
    }
  }
  const out: Spot[] = keeper ? [{ player: keeper, depth: 0.06, across: 0.5, room: 0.5 }] : [];
  lines.forEach((line, k) => {
    const depth = lines.length === 1 ? 0.55 : 0.28 + (k / (lines.length - 1)) * (0.87 - 0.28);
    const room = 1 / line.length;
    line
      .slice()
      .sort((a, b) => sideOf(a.p.pos) - sideOf(b.p.pos) || a.i - b.i)
      .forEach((f, j) => out.push({ player: f.p, depth, across: (j + 0.5) * room, room }));
  });
  return out;
}
