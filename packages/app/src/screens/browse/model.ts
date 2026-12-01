// Pure parts of Movies / Series: how many posters fit a row, and how a loaded page joins a list.
import type { Title } from '@monktv/catalog';

/** Pages a list may load (20 titles each). */
export const MAX_PAGES = 30;

export interface ListData {
  titles: readonly Title[];
  /** Last page loaded. */
  page: number;
  /** No more pages. */
  done: boolean;
  /** Page 1 did not load: choosing the list again loads it again. */
  failed?: boolean;
}

/** Columns of at least `min` px in `area` px with `gap` between them, and the width that fills the area. */
export function gridFit(area: number, min: number, gap: number): { cols: number; cell: number } {
  const cols = Math.max(1, Math.floor((area + gap) / (min + gap)));
  return { cols, cell: Math.floor((area - gap * (cols - 1)) / cols) };
}

/** `old` with page `page` added. Titles already in the list are skipped; a page with nothing new ends it. A ranked list
 *  (`single`) has one page. */
export function addPage(old: ListData | undefined, titles: readonly Title[], page: number, single: boolean): ListData {
  const seen = new Set(old ? old.titles.map((x) => x.id) : []);
  const add = titles.filter((x) => !seen.has(x.id) && (seen.add(x.id), true));
  return {
    titles: old && old.titles.length ? old.titles.concat(add) : add,
    page,
    done: single || !add.length || page >= MAX_PAGES,
  };
}

/** A page that did not load: a list with titles keeps them and stops; an empty one is marked failed. */
export function failPage(old: ListData | undefined, page: number): ListData {
  return old && old.titles.length ? { ...old, done: true } : { titles: [], page, done: true, failed: true };
}
