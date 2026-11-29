// State of the Guide grid: the time window, the focused row and time, and the stored programmes of the mounted rows.
// Programmes are kept by row index of the section (never by position), so a late answer cannot show on another channel;
// answers for another window, list or catalogue are dropped.
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { RowFlag, type DataClient, type EpgProgram, type EpgWindow, type SectionView, type SourceId } from '../../contracts';
import { channelSlots, programmeAt, programmesIn, TV_WIDTH_SEC } from './grid';

const BATCH_MS = 60;
/** Key presses closer than this are a held key; logos wait for this much rest after it. */
const FAST_KEY_MS = 125;
/** The XMLTV window keeps now − 2 h (§5.6); earlier than that is archive territory. */
export const XMLTV_BACK_SEC = 2 * 3600;

export interface RowData { w: EpgWindow; k: number }
export interface GuideState {
  start: number;
  focusPos: number;
  /** The focused programme of any row is the one at this time, so Up and Down keep the time. */
  focusTime: number;
  /** Stored programmes per row index for the current window start; `null` = read, none. */
  rows: Readonly<Record<number, RowData | null>>;
  /** Earlier programmes per row index (archive channels, loaded with OK). */
  archive: Readonly<Record<number, EpgWindow>>;
  /** Row index whose earlier programmes are being loaded, else -1. */
  loading: number;
  /** Row index of the live channel that is playing, else -1. */
  playing: number;
  /** A key is held: rows without their logo yet keep the name. */
  fast: boolean;
}
export type GuideStore = UseBoundStore<StoreApi<GuideState>>;

export const createGuideStore = (start: number, focusTime: number): GuideStore => create<GuideState>(() => ({
  start, focusPos: 0, focusTime, rows: {}, archive: {}, loading: -1, playing: -1, fast: false,
}));

export function programmesToWindow(i: number, ps: readonly Pick<EpgProgram, 'start' | 'stop' | 'title'>[]): EpgWindow {
  const sorted = ps.slice().sort((a, b) => a.start - b.start);
  return { ch: Uint32Array.of(i), start: Uint32Array.from(sorted, (p) => p.start), stop: Uint32Array.from(sorted, (p) => p.stop),
    title: sorted.map((p) => p.title), offsets: Uint32Array.of(0, sorted.length) };
}

/** Archive programmes objects of rowWindow(), one per EpgWindow: a selector must return the same object each time. */
const archiveRows = new WeakMap<EpgWindow, RowData>();
/** The data a row draws from: its archive programmes when the window is before the XMLTV range and they are loaded. */
export function rowWindow(st: GuideState, i: number, nowSec: number): RowData | null | undefined {
  const w = st.archive[i];
  if (!w || st.start >= nowSec - XMLTV_BACK_SEC) return st.rows[i];
  let rd = archiveRows.get(w);
  if (!rd) { rd = { w, k: 0 }; archiveRows.set(w, rd); }
  return rd;
}

/** OK on this row loads its earlier programmes: an archive channel, older than the stored guide, with nothing loaded. */
export const offersEarlier = (s: SectionView, i: number, start: number, rd: RowData | null | undefined, nowSec: number): boolean =>
  rd === null && start < nowSec - XMLTV_BACK_SEC && !!(s.flags[i]! & RowFlag.archive);

/** Programmes of a row in the window starting at `start`: [first, end) and the one at time `t` (-1: none). */
export function cellsOf(rd: RowData | null | undefined, start: number, t: number): { a: number; b: number; at: number } {
  if (!rd) return { a: 0, b: 0, at: -1 };
  const [a, b] = programmesIn(rd.w, rd.k, start, start + TV_WIDTH_SEC);
  return { a, b, at: programmeAt(rd.w, a, b, t) };
}

/** Collects the mounted rows that have no programmes yet and reads them from the stored guide in one request. */
export function createRowFetcher(data: DataClient, source: SourceId, store: GuideStore) {
  const pending = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let gen = 0;
  const flush = (): void => {
    timer = undefined;
    const st = store.getState();
    const idx = Array.from(pending).filter((i) => !(i in st.rows));
    pending.clear();
    if (!idx.length) return;
    const from = st.start, asked = gen;
    data.epg.window(source, idx, from, from + TV_WIDTH_SEC).then((w) => {
      if (asked !== gen || store.getState().start !== from) return;
      const slots = channelSlots(w);
      const rows: Record<number, RowData | null> = { ...store.getState().rows };
      for (const i of idx) {
        const k = slots.get(i);
        rows[i] = k === undefined || w.offsets[k] === w.offsets[k + 1] ? null : { w, k };
      }
      store.setState({ rows });
    }, () => {});
  };
  return {
    want(i: number): void { pending.add(i); if (timer) clearTimeout(timer); timer = setTimeout(flush, BATCH_MS); },
    /** Forgets what was asked: another list or catalogue (the mounted rows ask again), or the screen was left. */
    drop(): void { gen++; pending.clear(); if (timer) clearTimeout(timer); timer = undefined; },
  };
}
export type RowFetcher = ReturnType<typeof createRowFetcher>;

/** Sets `fast` while a key repeats. */
export function createKeyRate(store: GuideStore) {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    note(at: number): void {
      if (at - last < FAST_KEY_MS && !store.getState().fast) store.setState({ fast: true });
      last = at;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { if (store.getState().fast) store.setState({ fast: false }); }, FAST_KEY_MS);
    },
    dispose(): void { if (timer) clearTimeout(timer); },
  };
}

/** One 200 ms timer for the whole group list: only the group where the focus rests is applied. */
export function createRest(apply: (id: string) => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const cancel = (): void => { if (timer) clearTimeout(timer); timer = undefined; };
  return { on(id: string): void { cancel(); timer = setTimeout(() => apply(id), 200); }, cancel };
}
