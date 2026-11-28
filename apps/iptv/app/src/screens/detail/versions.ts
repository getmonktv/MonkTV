// Version group of a movie on the UI thread (DESIGN §4.2 step 5). SectionView (§5.18) exposes reps(cat) and members(cat)
// but not the derive pass's `group` column, so the group is reconstructed from what it exposes: within each category
// that holds the row, the non-representative members whose cleaned title (and year) agree with the representative's,
// using the same `cleanTitle` / `titlesAgree` helpers derive uses. O(members of those categories), once per detail open.
import { cleanTitle, titlesAgree } from '@tuo/source-core';
import { Ext, type SectionView } from '../../contracts';

type Clean = ReturnType<typeof cleanTitle>;

export interface VersionInfo { idx: number; label: string }

const EXT_LABEL: Record<number, string> = { [Ext.ts]: 'TS', [Ext.m3u8]: 'HLS', [Ext.mp4]: 'MP4', [Ext.mkv]: 'MKV', [Ext.avi]: 'AVI' };
export const extLabel = (ext: number): string => EXT_LABEL[ext] ?? '';

/** Indices of the row's version group, the representative first, then provider order. A row without versions → [idx]. */
export function versionsOf(section: SectionView, idx: number): number[] {
  const memo = new Map<number, Clean>();
  const clean = (i: number): Clean => {
    let c = memo.get(i);
    if (!c) { c = cleanTitle(section.name(i)); memo.set(i, c); }
    return c;
  };
  const agree = (a: number, b: number): boolean => {
    const ca = clean(a), cb = clean(b);
    if (ca.year !== undefined && cb.year !== undefined && ca.year !== cb.year) return false;
    return titlesAgree(ca.title, cb.title);
  };
  let anchor = -1;
  const found = new Set<number>();
  for (let c = 0; c < section.categories.length; c++) {
    const members = section.members(c);
    if (members.indexOf(idx) < 0) continue;
    const reps = section.reps(c);
    const isRep = new Set<number>();
    for (let k = 0; k < reps.length; k++) isRep.add(reps[k]!);
    let a = idx;
    if (!isRep.has(idx)) {
      for (let k = 0; k < reps.length; k++) if (agree(reps[k]!, idx)) { a = reps[k]!; break; }
    }
    if (anchor < 0) anchor = a;
    found.add(a);
    for (let k = 0; k < members.length; k++) {
      const j = members[k]!;
      if (j === a || isRep.has(j)) continue;
      if (agree(j, a)) found.add(j);
    }
  }
  if (anchor < 0) return [idx];
  found.add(idx);
  found.delete(anchor);
  return [anchor, ...Array.from(found).sort((x, y) => x - y)];
}

/** Picker label: the release tags the cleaner removed (4K, FHD, SUB ITA …) plus the container. */
export function versionLabel(section: SectionView, idx: number): string {
  const tags = cleanTitle(section.name(idx)).tags;
  const ext = extLabel(section.ext[idx] ?? 0);
  return [tags.join(' '), ext].filter(Boolean).join(' · ') || section.name(idx);
}
