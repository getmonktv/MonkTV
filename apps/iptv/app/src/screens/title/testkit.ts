// Test-only: a ContentService the tests drive (no network). Never imported by screen code.
import type { ContentCard, ContentListId, ContentService, MetaId, MetaRecord } from '../../contracts';
import { displayName } from '../../features/library/library';
import type { Harness } from '../movies/testkit';

export interface Deferred<T> { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void }
export function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
}

export class FakeContent implements ContentService {
  on_ = true;
  cards = new Map<MetaId, ContentCard>();
  ids: ContentListId[] = ['popular', 'trending', 'top', 'now'];
  /** Series lists (none by default: a test about series sets them). */
  seriesIds: ContentListId[] = [];
  listOf: (id: ContentListId) => Promise<ContentCard[]> = () => Promise.resolve([]);
  seriesListOf: (id: ContentListId) => Promise<ContentCard[]> = () => Promise.resolve([]);
  titleOf: (id: MetaId) => Promise<Partial<MetaRecord> | undefined> = () => Promise.resolve(undefined);
  searchOf: (q: string) => Promise<ContentCard[]> = () => Promise.resolve([]);
  seriesSearchOf: (q: string) => Promise<ContentCard[]> = () => Promise.resolve([]);
  notice: string | undefined;
  readonly searches: string[] = [];
  readonly seriesSearches: string[] = [];
  /** Every request a provider would get. */
  readonly requests: string[] = [];
  private subs = new Set<() => void>();
  provider(): 'tmdb' | undefined { return this.on_ ? 'tmdb' : undefined; }
  lists(kind: ContentCard['kind'] = 'movie'): readonly ContentListId[] { return kind === 'series' ? this.seriesIds : this.ids; }
  list(id: ContentListId, kind: ContentCard['kind'] = 'movie'): Promise<ContentCard[]> {
    this.requests.push(`list ${kind} ${id}`);
    return kind === 'series' ? this.seriesListOf(id) : this.listOf(id);
  }
  search(q: string, kind: ContentCard['kind'] = 'movie'): Promise<ContentCard[]> {
    this.requests.push(`search ${kind} ${q}`);
    (kind === 'series' ? this.seriesSearches : this.searches).push(q);
    return kind === 'series' ? this.seriesSearchOf(q) : this.searchOf(q);
  }
  card(id: MetaId): ContentCard | undefined { return this.cards.get(id); }
  title(id: MetaId): Promise<Partial<MetaRecord> | undefined> { this.requests.push(`title ${id}`); return this.titleOf(id); }
  attribution(): string | undefined { return this.notice; }
  on(cb: () => void): () => void { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  change(): void { this.subs.forEach((cb) => cb()); }
}

export const cardOf = (n: number, title = `Public movie ${n}`, more: Partial<ContentCard> = {}): ContentCard =>
  ({ id: `tmdb:movie:${n}`, kind: 'movie', title, tmdb: n, year: 2020, ...more });

export const seriesCardOf = (n: number, title = `Public series ${n}`, more: Partial<ContentCard> = {}): ContentCard =>
  ({ id: `tmdb:tv:${n}`, kind: 'series', title, tmdb: n, year: 2020, ...more });

export function withContent(h: Harness): FakeContent {
  const content = new FakeContent();
  h.services.content = content;
  return content;
}
export const nameOf = (h: Harness, idx: number): string => displayName(h.data.section(h.data.activeSource()!, 'movie')!.name(idx)).title;
