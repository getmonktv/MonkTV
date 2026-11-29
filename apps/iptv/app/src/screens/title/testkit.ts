// Test-only: a ContentService the tests drive (no network). Never imported by screen code.
import type { ContentCard, ContentListId, ContentService, MetaId, MetaRecord } from '../../contracts';
import { displayName } from './library';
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
  listOf: (id: ContentListId) => Promise<ContentCard[]> = () => Promise.resolve([]);
  titleOf: (id: MetaId) => Promise<Partial<MetaRecord> | undefined> = () => Promise.resolve(undefined);
  searchOf: (q: string) => Promise<ContentCard[]> = () => Promise.resolve([]);
  notice: string | undefined;
  readonly searches: string[] = [];
  private subs = new Set<() => void>();
  provider(): 'tmdb' | undefined { return this.on_ ? 'tmdb' : undefined; }
  lists(): readonly ContentListId[] { return this.ids; }
  list(id: ContentListId): Promise<ContentCard[]> { return this.listOf(id); }
  search(q: string): Promise<ContentCard[]> { this.searches.push(q); return this.searchOf(q); }
  card(id: MetaId): ContentCard | undefined { return this.cards.get(id); }
  title(id: MetaId): Promise<Partial<MetaRecord> | undefined> { return this.titleOf(id); }
  attribution(): string | undefined { return this.notice; }
  on(cb: () => void): () => void { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  change(): void { this.subs.forEach((cb) => cb()); }
}

export const cardOf = (n: number, title = `Public movie ${n}`, more: Partial<ContentCard> = {}): ContentCard =>
  ({ id: `tmdb:movie:${n}`, kind: 'movie', title, tmdb: n, year: 2020, ...more });

export function withContent(h: Harness): FakeContent {
  const content = new FakeContent();
  h.services.content = content;
  return content;
}
export const nameOf = (h: Harness, idx: number): string => displayName(h.data.section(h.data.activeSource()!, 'movie')!.name(idx)).title;
