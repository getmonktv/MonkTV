// The one rule for the order and the names of the provider categories (Settings > Groups), for every menu that lists them.
// No imports but types: Live, in the startup chunk, can use it. Hidden and locked groups are the caller's business.
import type { Category, GroupPrefs } from '../../contracts';

export interface ListedCategory {
  c: Category;
  /** Its index in `section.categories`. */
  i: number;
  /** The user's name for it, else the provider's. */
  name: string;
}

/** The ids of `prefs.order` first (known ones, once each), then provider order; equal places keep the category index. */
export function categoryList(categories: readonly Category[], prefs?: Partial<Pick<GroupPrefs, 'order' | 'renamed'>>): ListedCategory[] {
  const order = prefs?.order ?? [];
  const rank = new Map<string, number>();
  order.forEach((rid, k) => { if (!rank.has(rid)) rank.set(rid, k); });
  const at = (c: Category): number => rank.get(c.rid) ?? order.length;
  return categories
    .map((c, i) => ({ c, i, name: prefs?.renamed?.[c.rid] || c.name }))
    .sort((a, b) => at(a.c) - at(b.c) || a.c.order - b.c.order || a.i - b.i);
}
