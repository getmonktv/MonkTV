// Search controller (DESIGN §2.5, §5.3): debounce (150 ms on TV), prev-token reuse when the query extends the previous one,
// out-of-order responses dropped, results grouped Live / Movies / Series with the focused section first, ≤ 50 each.
import { RowFlag, type DataClient, type MediaKind, type SearchHit, type SearchResult, type SearchToken, type SectionView, type SourceId } from '../../contracts';

export const DEBOUNCE_TV_MS = 150;
export const DEBOUNCE_MS = 60;
export const PER_SECTION = 50;
export const KINDS: readonly MediaKind[] = ['live', 'movie', 'series'];

/** Section order: the focused section first, then the default order. */
export function kindOrder(focus: MediaKind | undefined): MediaKind[] {
  return focus ? [focus, ...KINDS.filter((k) => k !== focus)] : KINDS.slice();
}

export interface SearchRunnerOptions {
  search: DataClient['search'];
  source: SourceId | undefined;
  /** The PIN was entered. A runner is for one lock state: its tokens hold the rows that were visible then. */
  unlocked?: boolean;
  delayMs: number;
  focus(): MediaKind | undefined;
  onResult(q: string, r: SearchResult | undefined): void;
  onError?(e: unknown): void;
}

export interface SearchRunner { input(q: string): void; dispose(): void }

export function createSearchRunner(o: SearchRunnerOptions): SearchRunner {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let seq = 0;
  let last: { q: string; token: SearchToken } | undefined;
  const run = (q: string) => {
    const my = ++seq;
    const focus = o.focus();
    const prev = last && last.q && q.startsWith(last.q) ? last.token : undefined;
    o.search(q, { kinds: kindOrder(focus), limit: PER_SECTION, ...(o.source ? { source: o.source } : {}), ...(focus ? { focus } : {}), ...(prev ? { prev } : {}), ...(o.unlocked ? { unlocked: true } : {}) })
      .then((r) => {
        if (my !== seq) return;           // a newer query is in flight or done
        last = { q, token: r.token };
        o.onResult(q, r);
      }, (e: unknown) => { if (my === seq) o.onError?.(e); });
  };
  return {
    input(raw: string) {
      if (timer !== undefined) clearTimeout(timer);
      timer = undefined;
      const q = raw.trim();
      if (!q) { seq++; last = undefined; o.onResult('', undefined); return; }
      timer = setTimeout(() => { timer = undefined; run(q); }, o.delayMs);
    },
    dispose() { if (timer !== undefined) clearTimeout(timer); seq++; },
  };
}

export type ResultItem = { t: 'h'; kind: MediaKind; count: number } | { t: 'hit'; kind: MediaKind; idx: number };

const isAdult = (_kind: MediaKind, idx: number, sec: SectionView): boolean => !!((sec.flags[idx] ?? 0) & RowFlag.adult);
/** Flattened, grouped result list. Hidden and separator rows are dropped here as well (the store leaves them out, but these
 *  results may be older than the lock). */
export function groupResults(r: SearchResult | undefined, focus: MediaKind | undefined,
  sectionOf: (k: MediaKind) => SectionView | undefined, isHidden = isAdult): ResultItem[] {
  if (!r) return [];
  const by = new Map<MediaKind, SearchHit[]>();
  for (const h of r.hits) {
    const sec = sectionOf(h.kind);
    if (!sec) continue;
    if (((sec.flags[h.idx] ?? 0) & RowFlag.separator) || isHidden(h.kind, h.idx, sec)) continue;
    let l = by.get(h.kind);
    if (!l) { l = []; by.set(h.kind, l); }
    if (l.length < PER_SECTION) l.push(h);
  }
  const out: ResultItem[] = [];
  for (const kind of kindOrder(focus)) {
    const l = by.get(kind);
    if (!l?.length) continue;
    out.push({ t: 'h', kind, count: l.length });
    for (const h of l) out.push({ t: 'hit', kind, idx: h.idx });
  }
  return out;
}
