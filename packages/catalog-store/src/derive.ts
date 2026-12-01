// Derive pass, gen x.1 (DESIGN §2.7, §4.2 step 5): cleanTitle, version / variant groups, per-category representatives,
// the folded ASCII search haystack and the 'name' order (plain '<' on the folded key, never localeCompare).
import { cleanTitle, foldAscii, titlesAgree, variantKey } from '@monktv/source-core';
import type { ColValue } from './columns';
import type { SectionImpl } from './section';
import { eachRow, sortRows, type Breathe } from './slices';

export interface Derived { cols: Map<string, ColValue>; haystack: string[] }

/** Folded search haystack: ASCII-folded, lowercased, whitespace collapsed. */
export function haystackOf(sec: SectionImpl): string[] {
  const out = new Array<string>(sec.count);
  for (let i = 0; i < sec.count; i++) out[i] = foldKey(sec.rawName(i));
  return out;
}
/** The same, with pauses. */
export async function buildHaystack(sec: SectionImpl, breathe?: Breathe): Promise<string[]> {
  const out = new Array<string>(sec.count);
  await eachRow(sec.count, (i) => { out[i] = foldKey(sec.rawName(i)); }, breathe);
  return out;
}
export function foldKey(s: string): string {
  return foldAscii(s).toLowerCase().replace(/\s+/g, ' ').trim();
}

export async function deriveSection(sec: SectionImpl, breathe?: Breathe): Promise<Derived> {
  const n = sec.count;
  const haystack = await buildHaystack(sec, breathe);
  const group = new Uint32Array(n);
  const keys = new Array<string>(n);
  if (sec.kind === 'live') {
    const byKey = new Map<string, number>();
    await eachRow(n, (i) => {
      const name = sec.rawName(i);
      const k = variantKey(name);
      keys[i] = haystack[i]!;
      if (!k) { group[i] = i; return; }
      const g = byKey.get(k);
      if (g === undefined) { byKey.set(k, i); group[i] = i; } else group[i] = g;
    }, breathe);
  } else {
    // Movies: same provider TMDB id AND titlesAgree, or identical cleaned title + year without a TMDB id.
    // A mis-tagged TMDB id therefore stays its own group. Series are not version-grouped (group = self).
    const byTmdb = new Map<number, { rep: number; title: string }[]>();
    const byTitle = new Map<string, number>();
    const tmdb = sec.tmdb, year = sec.year;
    await eachRow(n, (i) => {
      const ct = cleanTitle(sec.rawName(i));
      keys[i] = ct.title;
      if (sec.kind !== 'movie') { group[i] = i; return; }
      const id = tmdb ? tmdb[i]! : 0;
      if (id) {
        let list = byTmdb.get(id);
        if (!list) { list = []; byTmdb.set(id, list); }
        let g = -1;
        for (const c of list) if (c.title === ct.title || titlesAgree(c.title, ct.title)) { g = c.rep; break; }
        if (g < 0) { list.push({ rep: i, title: ct.title }); g = i; }
        group[i] = g;
      } else {
        const y = ct.year ?? (year && year[i] ? year[i] : '');
        const k = `${ct.title}|${y}`;
        const g = byTitle.get(k);
        if (g === undefined) { byTitle.set(k, i); group[i] = i; } else group[i] = g;
      }
    }, breathe);
  }
  // reps: per category, the first member of each group in provider order.
  const C = sec.categories.length;
  const stamp = new Uint32Array(n);
  const repsO = new Uint32Array(C + 1);
  const tmp: number[] = [];
  await eachRow(C, (c) => {
    repsO[c] = tmp.length;
    const m = sec.members(c);
    for (let k = 0; k < m.length; k++) {
      const g = group[m[k]!]!;
      if (stamp[g] === c + 1) continue;
      stamp[g] = c + 1;
      tmp.push(m[k]!);
    }
  }, breathe);
  repsO[C] = tmp.length;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  await sortRows(idx, (a, b) => { const x = keys[a]!, y = keys[b]!; return x < y ? -1 : x > y ? 1 : a - b; }, breathe);
  const cols = new Map<string, ColValue>();
  cols.set('group', group);
  cols.set('reps.o', repsO);
  cols.set('reps.m', Uint32Array.from(tmp));
  cols.set('ord.name', idx);
  return { cols, haystack };
}
