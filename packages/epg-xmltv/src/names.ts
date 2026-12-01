// EPG channel-name matcher (DESIGN §5.6; thresholds from OwnTV EpgMatcher: auto ≥ 0.92, suggest ≥ 0.74).
// Names go through source-core `normalizeChannelName` (folds to ASCII, drops country prefixes, [..]/(..) tags and
// quality tokens, keeps +1), then letter/digit runs are split ("Rai1" → "rai 1"), number words become digits
// ("Rai Tre" → "rai 3") and a country tag at either end is dropped when a word remains.
// The channel-number signature (every digit run, '+1' apart from '1') must be identical: a number mismatch never
// matches, so '+1' timeshift channels and 'Rai 1' / 'Rai 2' are never attached to each other, while quality variants
// (RAW/HEVC/FHD) normalize to their base name. Candidates come from a token map keyed by signature + the first three
// letters of each word, so a query only scores names with the same numbers that share a word start ("nat geo" still
// finds "national geographic", "discovery chanel" finds "discovery channel").
import { isSeparatorName, jaroWinkler, normalizeChannelName } from '@monktv/source-core';
import type { ChannelNameIndex, ChannelNameMatch } from './types';

const AUTO = 0.92, SUGGEST = 0.74;
const NUM_WORDS: Record<string, string> = {
  one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10',
  uno: '1', due: '2', tre: '3', quattro: '4', cinque: '5', sei: '6', sette: '7', otto: '8', nove: '9', dieci: '10',
};
const COUNTRY = new Set(('it ita uk gb us usa de ger at ch fr es pt nl be pl ro tr gr al ca au ie se no dk fi hu cz sk hr rs ' +
  'si bg ru ua br mx ar').split(' '));
const NUM_RE = /^\+?\d+$/;

interface Prepared { key: string; sig: string; words: string[]; compact: string }

function prep(raw: string): Prepared {
  const toks: string[] = [];
  // Before the shared normalizer: keep '+ 1' as '+1' and 'H.265' as one quality token (it would split them).
  const pre = raw.replace(/\+\s+(?=\d)/g, '+').replace(/\bh\.(26[45])\b/gi, 'h$1');
  for (const t of normalizeChannelName(pre).replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2').split(' ')) {
    if (t) toks.push(NUM_WORDS[t] || t);
  }
  const wordy = (skip: number): boolean => toks.some((t, k) => k !== skip && !NUM_RE.test(t));
  if (toks.length > 1 && COUNTRY.has(toks[0] as string) && wordy(0)) toks.shift();
  if (toks.length > 1 && COUNTRY.has(toks[toks.length - 1] as string) && wordy(toks.length - 1)) toks.pop();
  const nums: string[] = [], words: string[] = [];
  for (const t of toks) {
    if (NUM_RE.test(t)) nums.push(t.replace(/^(\+?)0+(?=\d)/, '$1'));
    else words.push(t);
  }
  nums.sort();
  return { key: toks.join(' '), sig: nums.join(','), words, compact: words.join('') };
}

/** Mean over `a`'s words of the best Jaro-Winkler against `b`'s words. */
function towards(a: readonly string[], b: readonly string[]): number {
  let s = 0;
  for (const x of a) {
    let best = 0;
    for (const y of b) { const v = x === y ? 1 : jaroWinkler(x, y); if (v > best) best = v; }
    s += best;
  }
  return s / a.length;
}

/** Similarity of two prepared names with the same signature: word alignment both ways, averaged. */
function score(q: Prepared, c: Prepared): number {
  if (q.key === c.key) return 1;
  if (!q.words.length || !c.words.length) return 0;
  if (q.compact === c.compact) return 0.98;
  return (towards(q.words, c.words) + towards(c.words, q.words)) / 2;
}

/** Builds the EPG name matcher over the source's channel names (DESIGN §5.6). `match()` returns the lowest index among
 *  equally good names, so a variant group answers with its first row. Separator rows are skipped. */
export function buildNameIndex(names: (i: number) => string, count: number): ChannelNameIndex {
  const entries: Prepared[] = [];
  const firstIdx: number[] = [];
  const byKey = new Map<string, number>();       // key → entry
  const post = new Map<string, number[]>();      // sig '|' word prefix → entries
  for (let i = 0; i < count; i++) {
    const n = names(i);
    if (!n || isSeparatorName(n)) continue;
    const p = prep(n);
    if (!p.key || byKey.has(p.key)) continue;
    const e = entries.length;
    entries.push(p);
    firstIdx.push(i);
    byKey.set(p.key, e);
    for (const w of p.words) {
      const k = `${p.sig}|${w.slice(0, 3)}`;
      const list = post.get(k);
      if (list) { if (list[list.length - 1] !== e) list.push(e); } else post.set(k, [e]);
    }
  }
  const stamp = new Uint32Array(entries.length);
  let gen = 0;
  return {
    match(xmltvNames: readonly string[]): ChannelNameMatch | undefined {
      let best = 0, bestE = -1;
      for (const raw of xmltvNames) {
        const q = prep(raw);
        if (!q.key) continue;
        const ex = byKey.get(q.key);
        if (ex !== undefined) return { idx: firstIdx[ex] as number, score: 1, kind: 'auto' };
        if (++gen === 0xffffffff) { stamp.fill(0); gen = 1; }
        for (const w of q.words) {
          const list = post.get(`${q.sig}|${w.slice(0, 3)}`);
          if (!list) continue;
          for (const e of list) {
            if (stamp[e] === gen) continue;
            stamp[e] = gen;
            const s = score(q, entries[e] as Prepared);
            if (s > best || (s === best && e < bestE)) { best = s; bestE = e; }
          }
        }
      }
      if (bestE < 0 || best < SUGGEST) return undefined;
      return { idx: firstIdx[bestE] as number, score: best, kind: best >= AUTO ? 'auto' : 'suggest' };
    },
  };
}
