// Match scoring (DESIGN §4.2 step 4): max(Jaro-Winkler, token Dice) of cleaned titles × 100, year +20 same / +8 ±1 /
// −25 otherwise (ARVIO IptvRepository findMovieCandidatesIndexed), accept ≥ 65 and ≥ 8 points ahead of the runner-up.
import { cleanTitle, jaroWinkler, tokenDice } from '@tuo/source-core';
import type { MetaMatch, MetaQuery } from './types';

export const MATCH_ACCEPT = 65;
export const MATCH_LEAD = 8;

/**
 * Score of a candidate against a query. The candidate title is raw (cleaned here); its year falls back to a year found
 * in the title. The result is floored at 0 and reaches 120 for an exact title with the same year.
 */
export function scoreMatch(candidate: { title: string; year?: number }, query: MetaQuery): number {
  const c = cleanTitle(candidate.title);
  const a = c.title, b = query.title.title;
  if (!a || !b) return 0;
  let s = Math.max(jaroWinkler(a, b), tokenDice(a, b)) * 100;
  const cy = candidate.year || c.year, qy = query.year || query.title.year;
  if (cy && qy) {
    const d = Math.abs(cy - qy);
    s += d === 0 ? 20 : d === 1 ? 8 : -25;
  }
  return Math.max(0, Math.round(s * 10) / 10);
}

/**
 * The accepted match of a candidate list, or null: id-based candidates win outright; title-year candidates need
 * ≥ MATCH_ACCEPT and a lead of ≥ MATCH_LEAD over the best other id. Duplicate ids keep their best score.
 */
export function pickMatch(cands: readonly MetaMatch[]): MetaMatch | null {
  const best = new Map<string, MetaMatch>();
  for (const c of cands) {
    if (c.via !== 'title-year') return c;
    const prev = best.get(c.id);
    if (!prev || c.score > prev.score) best.set(c.id, c);
  }
  let top: MetaMatch | undefined, second = -Infinity;
  best.forEach((c) => {
    if (!top || c.score > top.score) { if (top) second = top.score; top = c; }
    else if (c.score > second) second = c.score;
  });
  if (!top || top.score < MATCH_ACCEPT || top.score - second < MATCH_LEAD) return null;
  return top;
}
