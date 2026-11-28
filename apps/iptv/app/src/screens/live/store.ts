// Per-screen UI store of the Live screen (DESIGN §5.4, §5.7): one focused index per list, so a key press re-renders the two
// cells whose `focused === index` selector flips, never the list. Also: rail focus with the 200 ms rest debounce, the held-key
// state that defers logos, number entry and the now/next cache filled for mounted (visible) rows only.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { EpgWindow } from '../../contracts';

export interface Programme { start: number; stop: number; title: string }
/** now/next of one row; `null` = fetched, no data ("No information"). */
export type NowNext = { now?: Programme; next?: Programme } | null;

export interface LiveState {
  /** Focused list position. */
  focused: number;
  /** Focused rail position (moves immediately). */
  railFocus: number;
  /** Rail entry the list shows (applied after 200 ms of focus rest). */
  railId: string;
  pane: 'rail' | 'list';
  /** A key repeats faster than 8 Hz: cells not yet showing their logo keep the placeholder. */
  fast: boolean;
  digits: string;
  overlay: 'none' | 'feed';
  expanded: ReadonlySet<string>;
  epg: Readonly<Record<number, NowNext>>;
}

export const RAIL_REST_MS = 200;
/** 8 Hz: presses closer than this are a held/repeating key. */
export const FAST_KEY_MS = 125;
export const LOGO_REST_MS = 120;
export const NUMBER_COMMIT_MS = 2000;
export const NUMBER_MAX_DIGITS = 6;
export const EPG_BATCH_MS = 60;

export interface LiveActions {
  focusRail(pos: number, id: string): void;
  commitRail(id: string): void;
  noteKey(at: number): void;
  setEpg(idx: readonly number[], w: EpgWindow): void;
  dispose(): void;
}
export type LiveStore = UseBoundStore<StoreApi<LiveState & LiveActions>>;

export function createLiveStore(init: { railId: string; railFocus: number }): LiveStore {
  let railTimer: ReturnType<typeof setTimeout> | undefined;
  let fastTimer: ReturnType<typeof setTimeout> | undefined;
  let lastKeyAt = -Infinity;
  return create<LiveState & LiveActions>((set, get) => ({
    focused: 0, railFocus: init.railFocus, railId: init.railId, pane: 'list', fast: false, digits: '', overlay: 'none',
    expanded: new Set(), epg: {},
    focusRail(pos, id) {
      if (get().railFocus !== pos) set({ railFocus: pos });
      if (railTimer) clearTimeout(railTimer);
      railTimer = setTimeout(() => { railTimer = undefined; get().commitRail(id); }, RAIL_REST_MS);
    },
    commitRail(id) {
      if (get().railId !== id) set({ railId: id, focused: 0, epg: {} });
    },
    noteKey(at) {
      const fast = at - lastKeyAt < FAST_KEY_MS;
      lastKeyAt = at;
      if (fast && !get().fast) set({ fast: true });
      if (fastTimer) clearTimeout(fastTimer);
      fastTimer = setTimeout(() => { fastTimer = undefined; if (get().fast) set({ fast: false }); }, LOGO_REST_MS);
    },
    setEpg(idx, w) {
      const next: Record<number, NowNext> = { ...get().epg };
      const pos = new Map<number, number>();
      for (let k = 0; k < w.ch.length; k++) pos.set(w.ch[k]!, k);
      for (const i of idx) {
        const k = pos.get(i);
        if (k === undefined) { next[i] = null; continue; }
        const a = w.offsets[k]!, b = w.offsets[k + 1]!;
        if (a === b) { next[i] = null; continue; }
        const p = (j: number): Programme => ({ start: w.start[j]!, stop: w.stop[j]!, title: w.title[j] ?? '' });
        next[i] = { now: p(a), ...(b - a > 1 ? { next: p(a + 1) } : {}) };
      }
      set({ epg: next });
    },
    dispose() {
      if (railTimer) clearTimeout(railTimer);
      if (fastTimer) clearTimeout(fastTimer);
    },
  }));
}

/**
 * Collects the indexes of mounted rows and asks data.epg.nowNext for them after EPG_BATCH_MS of rest, so only visible rows
 * are fetched and a held key does not fire one request per step.
 */
export function createEpgBatcher(fetch: (idx: number[]) => Promise<EpgWindow>, store: LiveStore, isSkipped: (i: number) => boolean) {
  const pending = new Set<number>();
  const inflight = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const flush = () => {
    timer = undefined;
    const epg = store.getState().epg;
    const idx = [...pending].filter((i) => !inflight.has(i) && !(i in epg));
    pending.clear();
    if (!idx.length) return;
    const ask = idx.filter((i) => !isSkipped(i));
    const skipped = idx.filter((i) => isSkipped(i));
    if (skipped.length) store.getState().setEpg(skipped, { ch: new Uint32Array(0), start: new Uint32Array(0), stop: new Uint32Array(0), title: [], offsets: new Uint32Array(1) });
    if (!ask.length) return;
    for (const i of ask) inflight.add(i);
    fetch(ask).then((w) => { if (!disposed) store.getState().setEpg(ask, w); }, () => { /* leave uncached: retried on next mount */ })
      .finally(() => { for (const i of ask) inflight.delete(i); });
  };
  return {
    want(i: number) {
      pending.add(i);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, EPG_BATCH_MS);
    },
    /** Drops a cached entry whose "now" ended so the row asks again. */
    expire(i: number) {
      const epg = store.getState().epg;
      if (i in epg) { const next = { ...epg }; delete next[i]; store.setState({ epg: next }); }
    },
    dispose() { disposed = true; if (timer) clearTimeout(timer); },
  };
}
export type EpgBatcher = ReturnType<typeof createEpgBatcher>;
