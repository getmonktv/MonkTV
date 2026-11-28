// Search (DESIGN §2.5): uFuzzy with intraMode 1 over the folded haystack (worker only). When the query extends the
// previous one, `uf.filter(haystack, needle, prevIdxs)` narrows the previous matches (documented typeahead use). The
// reuse is restricted to extensions that cannot widen uFuzzy's per-term error rules, so the results are identical to
// a full search: the previous last term must be ≥ 5 chars and contain a non-digit (shorter terms get stricter rules,
// digit-only terms match exactly), or the extension must start a new term.
import uFuzzy from '@leeoniya/ufuzzy';
import { foldAscii } from '@tuo/source-core';

export const MAX_PER_SECTION = 50;
/** Above this many filtered matches the ranking pass (uf.info/sort) is skipped and provider order is kept. */
const INFO_THRESH = 1000;
/** Prior idxs carried in the token only up to this count (they cross postMessage). */
export const TOKEN_IDXS_MAX = 20000;

let uf: uFuzzy | undefined;
function fuzzy(): uFuzzy {
  if (!uf) uf = new uFuzzy({ intraMode: 1 });
  return uf;
}

export function needleOf(q: string): string {
  return uFuzzy.latinize(foldAscii(q)).toLowerCase().replace(/\s+/g, ' ').trim();
}

export function canReuse(prev: string, next: string): boolean {
  if (!prev || next === prev || !next.startsWith(prev)) return next === prev && !!prev;
  if (/["-]/.test(next)) return false;               // exact phrases / negations: no reuse
  if (next.charAt(prev.length) === ' ' || prev.endsWith(' ')) return true;   // a new term starts
  const terms = prev.split(' ');
  const last = terms[terms.length - 1] ?? '';
  return last.length >= 5 && /[^\d]/.test(last);
}

export interface SectionSearch {
  /** Filtered (unranked) idxs, for the token. */
  idxs: number[];
  /** Ranked hits, at most `limit`. */
  ranked: number[];
}

export function searchHaystack(haystack: string[], needle: string, limit: number, prevIdxs: readonly number[] | undefined,
  allow: (i: number) => boolean): SectionSearch {
  const u = fuzzy();
  const idxs = (prevIdxs ? u.filter(haystack, needle, prevIdxs as number[]) : u.filter(haystack, needle)) ?? [];
  let ranked: number[];
  if (idxs.length && idxs.length <= INFO_THRESH) {
    const info = u.info(idxs, haystack, needle);
    const order = u.sort(info, haystack, needle);
    ranked = [];
    for (let k = 0; k < order.length && ranked.length < limit; k++) {
      const i = info.idx[order[k]!]!;
      if (allow(i)) ranked.push(i);
    }
  } else {
    ranked = [];
    for (let k = 0; k < idxs.length && ranked.length < limit; k++) if (allow(idxs[k]!)) ranked.push(idxs[k]!);
  }
  return { idxs, ranked };
}
