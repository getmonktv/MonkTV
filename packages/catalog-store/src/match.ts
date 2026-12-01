// Library movies that match public titles. Exact title equality after the shared cleaner, never a similarity score:
// "Rocky 2" must not match "Rocky 3". No index: one scan of the tmdb column for all the wanted ids and, for `deep`, one
// scan of the folded haystack per query; only the rows those find are cleaned and compared.
import { cleanTitle, foldAscii } from '@monktv/source-core';
import type { SectionImpl } from './section';
import type { TitleQuery } from './types';

/** Distinct titles of one query that are compared (the localized and original ones come first). */
const MAX_TITLES = 100;
/** Rows one deep query may clean per source: a one-word title can occur in many names. */
const MAX_CANDIDATES = 5000;
/** Matches returned per query. */
export const MAX_MATCHES = 50;

/** What cleanTitle drops from a folded title although it tells titles apart: letters that do not fold to ASCII ("Рокки 2"
 *  and "Матрица 2" both clean to "2") and superscript digits ("Alien³" cleans to "alien"). */
const LOST_RE = /[\u00b2\u00b3\u00b9\u00c0-\u00d6\u00d8-\u00f6\u00f8-\u02af\u0370-\u1fff\u2070-\u2079\u2c00-\u2dff\u3040-\ud7ff\ud840-\udbff\uf900-\ufdff\ufe70-\ufefc]/;

/** A title as it is compared; '' = it cannot be compared, and equals nothing. */
export function comparableTitle(raw: string): { title: string; year?: number } {
  const c = cleanTitle(raw);
  return { title: LOST_RE.test(foldAscii(raw)) ? '' : c.title, ...(c.year ? { year: c.year } : {}) };
}

/** A query ready for matchRule: its cleaned titles. */
export interface TitleWanted { tmdb: number; titles: ReadonlySet<string>; year: number }

export function wantedOf(q: TitleQuery): TitleWanted {
  const titles = new Set<string>();
  for (const t of q.titles) {
    const c = comparableTitle(t).title;
    if (c) titles.add(c);
    if (titles.size >= MAX_TITLES) break;
  }
  return { tmdb: q.tmdb || 0, titles, year: q.year || 0 };
}

/** The match rule for one row (0 = unknown id or year; `title` from comparableTitle): its steps, in this order.
 *  - Years that differ by more than 1 are never sure; equal ids then are a possible match (providers mis-tag both).
 *  - Equal ids: sure with an equal title, else possible.
 *  - Another id: never sure; possible when the title and the year are both equal.
 *  - An id missing on either side: an equal title is sure with the same year, possible when a year is missing or off by 1. */
export function matchRule(q: TitleWanted, row: { tmdb: number; title: string; year: number }): 'sure' | 'possible' | undefined {
  const bothIds = q.tmdb > 0 && row.tmdb > 0;
  const sameId = bothIds && q.tmdb === row.tmdb;
  const sameTitle = !!row.title && q.titles.has(row.title);
  const gap = q.year && row.year ? Math.abs(q.year - row.year) : undefined;
  if (gap !== undefined && gap > 1) return sameId ? 'possible' : undefined;
  if (sameId) return sameTitle ? 'sure' : 'possible';
  if (!sameTitle) return undefined;
  if (bothIds) return gap === 0 ? 'possible' : undefined;
  return gap === 0 ? 'sure' : 'possible';
}

/** Matches a folded name that may clean to one of `titles`: it has a title's longest word as a whole word. cleanTitle only
 *  removes text around words and apostrophes inside them, so no equal title is missed. undefined = nothing to look for. */
function wordFilter(titles: ReadonlySet<string>): RegExp | undefined {
  const words = new Set<string>();
  titles.forEach((t) => {
    if (t.length < 2) return;
    const w = t.split(' ').reduce((a, b) => (b.length > a.length ? b : a));
    words.add(w.split('').map((c) => (c === '+' ? '\\+' : c)).join("['’`´]*"));
  });
  return words.size ? new RegExp(`(?:^|[^a-z0-9])(?:${Array.from(words).join('|')})(?![a-z0-9])`) : undefined;
}

/** Matches of every query in one movie section, in provider order. `allow`: rows that may be shown. `hay` (its folded
 *  names) only for a deep search. */
export function matchSection(s: SectionImpl, wanted: readonly TitleWanted[], allow: (i: number) => boolean,
  hay: readonly string[] | undefined): { idx: number; sure: boolean }[][] {
  const out = wanted.map((): { idx: number; sure: boolean }[] => []);
  const tmdb = s.tmdb, years = s.year;
  const check = (qi: number, i: number): void => {
    const c = comparableTitle(s.rawName(i));
    const r = matchRule(wanted[qi]!, { tmdb: tmdb ? tmdb[i]! : 0, title: c.title, year: c.year || (years ? years[i]! : 0) });
    if (r) out[qi]!.push({ idx: i, sure: r === 'sure' });
  };
  const byId = new Map<number, number[]>();
  wanted.forEach((w, qi) => {
    if (!w.tmdb) return;
    const l = byId.get(w.tmdb);
    if (l) l.push(qi); else byId.set(w.tmdb, [qi]);
  });
  if (tmdb && byId.size) {
    for (let i = 0; i < s.count; i++) {
      const id = tmdb[i]!;
      const qs = id ? byId.get(id) : undefined;
      if (qs && allow(i)) for (const qi of qs) check(qi, i);
    }
  }
  if (hay) {
    wanted.forEach((w, qi) => {
      const re = wordFilter(w.titles);
      if (!re) return;
      let left = MAX_CANDIDATES;
      for (let i = 0; i < s.count && left > 0; i++) {
        if (w.tmdb && tmdb && tmdb[i] === w.tmdb) continue; // found by its id above
        if (!re.test(hay[i]!) || !allow(i)) continue;
        left--;
        check(qi, i);
      }
      out[qi]!.sort((a, b) => a.idx - b.idx);
    });
  }
  return out;
}
