// Where Search starts (its soft scope, docs/design.md "One search"): the section pulled down to open it (a phone's
// pull-down, `pull.tsx`), as a chip the user can remove; Search's button always searches everything (on a scoped
// Search too: the scope goes, `unscopeSearch`). Movies or
// Series (Browse's side shown, a Movies or Series page), Channels (TV, with the category open), My library (Library),
// everything from anywhere else. A screen publishes a scope finer than its default with `useSearchScope` (Browse's
// side, TV's category); the pull-down opens Search with the shown page's (`scopeHere`).
import { useContext, useEffect } from 'react';
import { EntryContext, nav, type NavEntry, type Params } from '../nav';

export type ScopeKind = 'all' | 'movie' | 'series' | 'channels' | 'library';

export interface Scope {
  kind: ScopeKind;
  /** Channels: the TV category open (its rail entry id: 'g:<source>:<group>', 'all:<source>', 'fav', 'recent'). */
  cat?: string;
  /** Its name, for the chip. */
  catName?: string;
}

export const ALL: Scope = { kind: 'all' };
/** The "Also in" row's order. */
const ALSO: readonly ScopeKind[] = ['movie', 'series', 'channels', 'library'];

/** Search's params for a scope (`scope`, `cat`, `catName`; none for everything). Never `type`: it names a stack. */
export function scopeParams(s: Scope): Params {
  if (s.kind === 'all') return {};
  return s.kind === 'channels' && s.cat ? { scope: s.kind, cat: s.cat, catName: s.catName ?? '' } : { scope: s.kind };
}

/** The scope Search's params name. */
export function scopeOf(p: Params): Scope {
  const k = p.scope;
  if (k !== 'movie' && k !== 'series' && k !== 'channels' && k !== 'library') return ALL;
  if (k === 'channels' && typeof p.cat === 'string' && p.cat)
    return { kind: k, cat: p.cat, catName: typeof p.catName === 'string' ? p.catName : '' };
  return { kind: k };
}

/** The scope of a page that published none: Library its titles, TV its channels, Movies and Series (the rail's
 *  sections, their grids, a phone's Browse) their type; any other page everything. */
export function entryScope(e: NavEntry): Scope {
  switch (e.screen) {
    case 'library':
      return { kind: 'library' };
    case 'tv':
      return { kind: 'channels' };
    case 'browse':
      return { kind: e.params.type === 'series' ? 'series' : 'movie' };
    default:
      return ALL;
  }
}

/** The scopes pages published, by nav entry key. */
const published = new Map<number, Scope>();

/** The scope this page gives Search while it is mounted (its default otherwise: `entryScope`). */
export function useSearchScope(scope: Scope | undefined): void {
  const key = useContext(EntryContext);
  const kind = scope?.kind;
  const cat = scope?.cat;
  const catName = scope?.catName;
  useEffect(() => {
    if (!kind) return undefined;
    const s: Scope = { kind, ...(cat ? { cat, catName: catName ?? '' } : {}) };
    published.set(key, s);
    return () => {
      if (published.get(key) === s) published.delete(key);
    };
  }, [key, kind, cat, catName]);
}

/** Search's own way back to everything, while it is shown (`useUnscope`). */
let unscope: (() => void) | undefined;
/** Search registers how its scope goes (the chip's ×), for its button pressed on Search itself (`unscopeSearch`). */
export function useUnscope(f: () => void): void {
  useEffect(() => {
    unscope = f;
    return () => {
      if (unscope === f) unscope = undefined;
    };
  }, [f]);
}
/** Search's button on Search: a scope goes, the query stays (the button always searches everything). */
export const unscopeSearch = (): void => unscope?.();

/** The scope of the page shown: the one it published, else its default. */
export function scopeHere(): Scope {
  const e = nav.top();
  return published.get(e.key) ?? entryScope(e);
}

/** "Also in": the other scopes that found something, in `ALSO` order. Nothing for everything. */
export function alsoIn(kind: ScopeKind, counts: Partial<Record<ScopeKind, number>>): { kind: ScopeKind; n: number }[] {
  if (kind === 'all') return [];
  return ALSO.filter((k) => k !== kind && (counts[k] ?? 0) > 0).map((k) => ({ kind: k, n: counts[k]! }));
}

/** Whether a channel (its source, its group) is in a TV category; undefined where membership is the user's (Favourites,
 *  Recent) or unknown. */
export function inCategory(cat: string): ((sourceId: string, group: string | undefined) => boolean) | undefined {
  if (cat.indexOf('g:') === 0) {
    const rest = cat.slice(2);
    const at = rest.indexOf(':');
    if (at < 0) return undefined;
    const sid = rest.slice(0, at);
    const group = rest.slice(at + 1);
    return (s, g) => s === sid && g === group;
  }
  if (cat.indexOf('all:') === 0) {
    const sid = cat.slice(4);
    return (s) => s === sid;
  }
  return undefined;
}

/** Channels found from a category: the channel whose number was typed first (rank 0), then the category's, then the
 *  rest; the order inside each kept. */
export function scopeChannels<T extends { rank: number }>(
  list: readonly T[],
  inCat: ((x: T) => boolean) | undefined,
): T[] {
  if (!inCat) return list.slice();
  const tier = (x: T): number => (x.rank === 0 ? 0 : inCat(x) ? 1 : 2);
  return list
    .map((x, i) => ({ x, i, k: tier(x) }))
    .sort((a, b) => a.k - b.k || a.i - b.i)
    .map((r) => r.x);
}

/** A scope's recent searches live under the profile's key with this suffix (everything: the key itself, as before). */
export const recentSuffix = (k: ScopeKind): string => (k === 'all' ? '' : `:${k}`);
