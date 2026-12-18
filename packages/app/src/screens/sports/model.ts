// Sports, pure parts: which events the day shows and in what order, and the user's channels that air each one, found in
// their own TV guides (a programme whose title names both sides, or the competition, at the event's time). Nothing
// here opens a stream: OK on an event plays the channel found, as a tap in TV does.
import { foldText, type Programme } from '@monktv/sources';
import type { Lineup, Player, Side, Sport, SportEvent } from '@monktv/catalog';
import type { LiveIndex, SourceLive } from '../../live/model';
import { programmeHits, type ProgrammeResult } from '../search/model';

const HOUR = 3600;

/** The names a guide calls a side by that the results do not use: Italian names, short names. Folded. */
const ALIASES: Readonly<Record<string, readonly string[]>> = {
  internazionale: ['inter'],
  'ac milan': ['milan'],
  juventus: ['juve'],
  'as roma': ['roma'],
  'paris saint germain': ['psg', 'paris'],
  'bayern munich': ['bayern', 'bayern monaco'],
  'borussia dortmund': ['dortmund', 'borussia'],
  'bayer leverkusen': ['leverkusen'],
  'rb leipzig': ['lipsia', 'leipzig'],
  barcelona: ['barcellona'],
  sevilla: ['siviglia'],
  'atletico madrid': ['atletico'],
  'manchester united': ['man utd', 'manchester utd'],
  'manchester city': ['man city'],
  'tottenham hotspur': ['tottenham'],
  'olympique lyonnais': ['lione', 'lyon'],
  lyon: ['lione'],
  'olympique de marseille': ['marsiglia', 'marseille'],
  marseille: ['marsiglia'],
  'as monaco': ['monaco'],
  'sporting cp': ['sporting'],
  italy: ['italia'],
  germany: ['germania'],
  france: ['francia'],
  spain: ['spagna'],
  england: ['inghilterra'],
  netherlands: ['olanda', 'paesi bassi'],
  portugal: ['portogallo'],
  belgium: ['belgio'],
  croatia: ['croazia'],
  switzerland: ['svizzera'],
  brazil: ['brasile'],
  scotland: ['scozia'],
  wales: ['galles'],
  ireland: ['irlanda'],
  denmark: ['danimarca'],
  norway: ['norvegia'],
  sweden: ['svezia'],
  poland: ['polonia'],
  turkey: ['turchia'],
  turkiye: ['turchia'],
  greece: ['grecia'],
  ukraine: ['ucraina'],
  czechia: ['repubblica ceca'],
  hungary: ['ungheria'],
  mexico: ['messico'],
  'united states': ['usa', 'stati uniti'],
  japan: ['giappone'],
  morocco: ['marocco'],
  'south africa': ['sudafrica'],
  'new zealand': ['nuova zelanda'],
};

/** A guide's title for something that is not the game itself as it plays. */
const NOT_LIVE = /\b(replica|differita|highlights?|sintesi|rewind|repeat|replay|preview|anteprima|magazine)\b/;

/** Every name a guide may use for a side, folded, longest first (the most telling word wins the search). */
export function sideNames(s: Side): string[] {
  const base = [s.name, s.short].map(foldText);
  const all = base.concat(...base.map((n) => ALIASES[n] ?? []));
  return all.filter((n, i) => n.length >= 3 && all.indexOf(n) === i).sort((a, b) => b.length - a.length);
}

/** What to search the guides for, and what a title found must also name. */
export function eventQueries(e: SportEvent): { query: string; also: string[] }[] {
  if (e.home && e.away) {
    const away = sideNames(e.away);
    return sideNames(e.home)
      .slice(0, 3)
      .map((query) => ({ query, also: away }));
  }
  return (e.league.words ?? [e.league.name]).map((w) => ({ query: w, also: [] }));
}

/** Whether `p` is `e` as it airs: it covers the event's first minutes (a multi-day event: now), and is no replay. */
export function airs(e: SportEvent, p: Programme, now: number, also: readonly string[]): boolean {
  const title = ` ${foldText(p.title)} `;
  if (NOT_LIVE.test(title)) return false;
  if (also.length && !also.some((n) => title.indexOf(` ${n}`) >= 0)) return false;
  const start = Math.round(e.start / 1000);
  // A tournament on its days: what is on now; else the programme around its start (a pre-game show included).
  if (e.end && e.state === 'in') return p.start <= now && p.end > now;
  return p.start <= start + HOUR / 4 && p.end > start && p.start >= start - 2 * HOUR;
}

/** The guides' window searched: a whole hour, so every search of the hour reads the stored guides once. */
export function searchWindow(now: number): { from: number; to: number } {
  const from = Math.floor(now / HOUR) * HOUR - 6 * HOUR;
  return { from, to: from + 30 * HOUR };
}

/** The visible channels that air `e` (first the best), at most 5. [] when no guide names it. */
export async function channelsFor(
  e: SportEvent,
  data: readonly SourceLive[],
  all: LiveIndex,
  now: number,
  signal: AbortSignal,
): Promise<ProgrammeResult[]> {
  const out: ProgrammeResult[] = [];
  const seen = new Set<string>();
  for (const q of eventQueries(e)) {
    const keep = (p: Programme): boolean => airs(e, p, now, q.also);
    const hits = await programmeHits(data, all, q.query, now, { ...searchWindow(now), limit: 20, keep }, signal);
    for (const h of hits) {
      if (seen.has(h.row.key)) continue;
      seen.add(h.row.key);
      out.push(h);
    }
    if (signal.aborted || out.length >= 5) break;
  }
  return out.slice(0, 5);
}

/** A start as the row shows it: "10:30 PM" is "10:30" big and "PM" under it; "21:00" has nothing under it. */
export function startParts(time: string): { big: string; small?: string } {
  const m = /^(.*\d)\s*(\D+)$/.exec(time);
  return m ? { big: m[1]!, small: m[2]! } : { big: time };
}

/** ESPN's clock in Italian: "Halftime" and "HT" are "Intervallo", "End of 3rd" "Fine 3°", "Top 5th" "Alto 5°",
 *  "Lap 31/58" "Giro 31/58"; a minute or a time stays. English as ESPN writes it. */
export function localClock(clock: string, lang: string): string {
  if (lang !== 'it') return clock;
  if (/^(HT|Halftime)$/i.test(clock)) return 'Intervallo';
  return clock
    .replace(/^Top\b/, 'Alto')
    .replace(/^Bot(tom)?\b/, 'Basso')
    .replace(/^Mid\b/, 'Metà')
    .replace(/^End( of)?\b/, 'Fine')
    .replace(/^Lap\b/, 'Giro')
    .replace(/^OT\b/, 'Suppl.')
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, '$1°');
}

/** Whether `e` belongs to the day shown at `now` (ms): it plays, or it starts from today's midnight to 6 the next
 *  morning (a night game abroad), or it ended today. */
export function today(e: SportEvent, now: number): boolean {
  if (e.state === 'in') return true;
  const d = new Date(now);
  const midnight = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  return e.start >= midnight && e.start < midnight + 30 * HOUR * 1000;
}

const STATE = { in: 0, pre: 1, post: 2 } as const;

/** The day's order: playing, to come, ended; in each, those on the user's channels first, then by start (ended: the
 *  latest first). */
export function dayOrder(events: readonly SportEvent[], onYours: (e: SportEvent) => boolean): SportEvent[] {
  const yours = new Map(events.map((e) => [e.id, onYours(e) ? 0 : 1]));
  return events.slice().sort((a, b) => {
    const s = STATE[a.state] - STATE[b.state];
    if (s) return s;
    const y = yours.get(a.id)! - yours.get(b.id)!;
    if (y) return y;
    return a.state === 'post' ? b.start - a.start : a.start - b.start;
  });
}

/** The sports that have events, in the competitions' order. */
export function sportsOf(events: readonly SportEvent[]): Sport[] {
  const out: Sport[] = [];
  for (const e of events) if (out.indexOf(e.league.sport) < 0) out.push(e.league.sport);
  return out;
}

// ── The pitch ──

/** How far up the pitch a position plays (ESPN's abbreviations): keeper, defence, wing-backs, holding, midfield,
 *  attacking midfield, wide forwards, second strikers, strikers. */
function depthOf(pos = ''): number {
  const p = pos.toUpperCase();
  if (p === 'G' || p === 'GK') return 0;
  if (/WB/.test(p)) return 1.5;
  if (/^(CD|CB|SW|LB|RB|D)/.test(p)) return 1;
  if (/^DM/.test(p)) return 2;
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

export interface Spot {
  player: Player;
  /** 0 the team's own goal line, 1 the halfway line. */
  depth: number;
  /** 0 the team's left touchline, 1 its right. */
  across: number;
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
  const out: Spot[] = keeper ? [{ player: keeper, depth: 0.06, across: 0.5 }] : [];
  lines.forEach((line, k) => {
    const depth = lines.length === 1 ? 0.55 : 0.24 + (k / (lines.length - 1)) * (0.9 - 0.24);
    line
      .slice()
      .sort((a, b) => sideOf(a.p.pos) - sideOf(b.p.pos) || a.i - b.i)
      .forEach((f, j) => out.push({ player: f.p, depth, across: (j + 1) / (line.length + 1) }));
  });
  return out;
}
