// Pure parts of the Library: what its Filters make of a list of titles.
import type { Title } from '@monktv/catalog';

/** Recently added (the list's own order: the Watchlist's newest first), Title A–Z, Highest rated, Newest release,
 *  Oldest release (by year: the saved snapshot has no release date). */
export type LibrarySort = 'added' | 'title' | 'rating' | 'newest' | 'oldest';
export type LibraryKind = 'all' | 'movie' | 'series';
export const KINDS: readonly LibraryKind[] = ['all', 'movie', 'series'];
export const SORTS: readonly LibrarySort[] = ['added', 'title', 'rating', 'newest', 'oldest'];

export interface LibraryView {
  sort: LibrarySort;
  kind: LibraryKind;
}
export const DEFAULT_VIEW: LibraryView = { sort: 'added', kind: 'all' };
export const isDefault = (v: LibraryView): boolean => v.sort === DEFAULT_VIEW.sort && v.kind === DEFAULT_VIEW.kind;

/** The titles the view shows, in its order. Titles without a rating or a year go last; ties keep the list's order. */
export function viewTitles(titles: readonly Title[], v: LibraryView, lang: string): Title[] {
  const kept = titles.filter((t) => v.kind === 'all' || t.type === v.kind);
  if (v.sort === 'added') return kept;
  const at = new Map(kept.map((t, i) => [t, i]));
  const num = (x: number | undefined, desc: boolean): number => (x === undefined || !x ? Infinity : desc ? -x : x);
  const key = (t: Title): number =>
    v.sort === 'rating' ? num(t.rating, true) : v.sort === 'newest' ? num(t.year, true) : num(t.year, false);
  const collator = new Intl.Collator(lang, { sensitivity: 'base', numeric: true });
  return kept.slice().sort((a, b) => {
    // Two without a value give NaN: the list's order decides.
    const d = v.sort === 'title' ? collator.compare(a.name, b.name) : key(a) - key(b);
    return d || at.get(a)! - at.get(b)!;
  });
}
