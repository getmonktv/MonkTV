// Per-screen UI store of the Live screen (DESIGN §5.4, §5.7): one focused index per list, so a key press re-renders the two
// cells whose `focused === index` selector flips, never the list. Also: rail focus with the 200 ms rest debounce, the held-key
// state that defers logos, number entry and the now/next cache filled for mounted (visible) rows only.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import type { EpgWindow } from '../../contracts';
import { nowNextAt, programmesAt, type Programme } from '../../data/epg-window';

/** The current programme of one row (or the first one to come) and the next; `null` = there is no guide for it. */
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
  /** Row that is playing. */
  playing: number | undefined;
  favorites: ReadonlySet<number>;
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
  /** A refresh: the same entries in the new section, whose rows and guide are not known yet. */
  moved(railId: string, railFocus: number, idOf: (id: string) => string): void;
  noteKey(at: number): void;
  setEpg(idx: readonly number[], w: EpgWindow): void;
  dispose(): void;
}
export type LiveStore = UseBoundStore<StoreApi<LiveState & LiveActions>>;

export function createLiveStore(init: { railId: string; railFocus: number }): LiveStore {
  let railTimer: ReturnType<typeof setTimeout> | undefined;
  let railNext = init.railId;
  let fastTimer: ReturnType<typeof setTimeout> | undefined;
  let lastKeyAt = -Infinity;
  return create<LiveState & LiveActions>((set, get) => ({
    focused: 0, railFocus: init.railFocus, railId: init.railId, pane: 'list', fast: false, digits: '', overlay: 'none',
    expanded: new Set(), epg: {}, playing: undefined, favorites: new Set(),
    focusRail(pos, id) {
      if (get().railFocus !== pos) set({ railFocus: pos });
      if (railTimer) clearTimeout(railTimer);
      railNext = id;
      railTimer = setTimeout(() => { railTimer = undefined; get().commitRail(railNext); }, RAIL_REST_MS);
    },
    moved(railId, railFocus, idOf) {
      railNext = idOf(railNext);
      set({ railId, railFocus, epg: {}, playing: undefined, favorites: new Set() });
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
        const nn = k === undefined ? {} : nowNextAt(w, k);
        next[i] = nn.now ? nn : null;
      }
      set({ epg: next });
    },
    dispose() {
      if (railTimer) clearTimeout(railTimer);
      if (fastTimer) clearTimeout(fastTimer);
    },
  }));
}

const NO_GUIDE: EpgWindow = { ch: new Uint32Array(0), start: new Uint32Array(0), stop: new Uint32Array(0), title: [], offsets: new Uint32Array(1) };
/** How much of the stored guide is read when a programme ends. */
const STORED_SEC = 12 * 3600;

export interface EpgReads {
  /** data.epg.nowNext: for a missing guide the worker may ask the provider (short EPG, throttled). */
  nowNext(idx: number[]): Promise<EpgWindow>;
  /** data.epg.window: the stored guide only. */
  stored(idx: number[], from: number, to: number): Promise<EpgWindow>;
}

/**
 * Collects the indexes of mounted rows and asks nowNext for them after EPG_BATCH_MS of rest, so only visible rows
 * are fetched and a held key does not fire one request per step. When a row's programme ends, the next one takes its
 * place and the stored guide is read again, once for each ended programme: an idle screen never asks the provider.
 */
export function createEpgBatcher(read: EpgReads, store: LiveStore, isSkipped: (i: number) => boolean) {
  const pending = new Set<number>(), ended = new Set<number>();
  const inflight = new Set<number>();
  /** Rows whose known programmes are over: as a row without an entry, they are asked again when they mount. */
  const spent = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined, endTimer: ReturnType<typeof setTimeout> | undefined;
  let endedAt = 0;
  let disposed = false;
  const put = (i: number, nn: NowNext): void => { store.setState({ epg: { ...store.getState().epg, [i]: nn } }); };
  const flush = () => {
    timer = undefined;
    const epg = store.getState().epg;
    const idx = [...pending].filter((i) => !inflight.has(i) && (!(i in epg) || spent.has(i)));
    pending.clear();
    if (!idx.length) return;
    const ask = idx.filter((i) => !isSkipped(i));
    const skipped = idx.filter((i) => isSkipped(i));
    if (skipped.length) store.getState().setEpg(skipped, NO_GUIDE);
    if (!ask.length) return;
    for (const i of ask) { inflight.add(i); spent.delete(i); }
    read.nowNext(ask).then((w) => { if (!disposed) store.getState().setEpg(ask, w); }, () => { /* leave uncached: retried on next mount */ })
      .finally(() => { for (const i of ask) inflight.delete(i); });
  };
  const renew = () => {
    endTimer = undefined;
    const idx = [...ended], at = endedAt;
    ended.clear();
    const known = store.getState().epg;
    read.stored(idx, at, at + STORED_SEC).then((w) => {
      if (disposed) return;
      const epg = { ...store.getState().epg };
      idx.forEach((i, k) => {
        if (epg[i] !== known[i]) return;                  // asked again meanwhile (a new category)
        const ps = programmesAt(w, k).filter((p) => p.stop > at);
        if (ps[0]) { epg[i] = { now: ps[0], ...(ps[1] ? { next: ps[1] } : {}) }; spent.delete(i); }
        else if (!epg[i]?.now) epg[i] = null;
      });
      store.setState({ epg });
    }, () => { /* what is known stays */ });
  };
  return {
    want(i: number) {
      pending.add(i);
      if (timer) clearTimeout(timer);
      timer = setTimeout(flush, EPG_BATCH_MS);
    },
    /** The row's programme is over. */
    expire(i: number, nowSec: number) {
      const nn = store.getState().epg[i];
      if (!nn?.now || nn.now.stop > nowSec) return;
      const next = nn.next && nn.next.stop > nowSec ? nn.next : undefined;
      put(i, next ? { now: next } : {});
      if (!next) spent.add(i);
      ended.add(i);
      endedAt = Math.max(endedAt, nowSec);
      if (!endTimer) endTimer = setTimeout(renew, EPG_BATCH_MS);
    },
    dispose() { disposed = true; if (timer) clearTimeout(timer); if (endTimer) clearTimeout(endTimer); },
  };
}
export type EpgBatcher = ReturnType<typeof createEpgBatcher>;
