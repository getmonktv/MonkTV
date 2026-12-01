// Per-list focus state (DESIGN §5.4) and the held-key detector (§4.5). One focused position per list lives here, so a
// key press re-renders the two cells whose `focused === pos` selector flips, never the list.
import { createStore, type StoreApi } from 'zustand/vanilla';
import { doesFocusableExist, setFocus } from '../../focus';
import type { ItemRef, SectionView, SortKey } from '../../contracts';

/** Where the user was in a grid when a title was opened; the next mount of the grid restores it. */
export interface GridPlace {
  /** The category's rid, or one of the model's own ids (ALL). */
  cat: string | number;
  sort: SortKey;
  /** The title: a row of `section`, and its ref (once known) for another section. */
  section: SectionView; idx: number; ref?: ItemRef;
  /** Scroll offset, counted from the title's row. */
  top: number;
}
/** By "source|kind". */
export const gridPlaces = new Map<string, GridPlace>();

/** A key repeating faster than 8 Hz counts as held. */
export const HELD_INTERVAL_MS = 125;
/** Image `src` is set only after this much rest. */
export const HELD_REST_MS = 120;

export interface GridState {
  /** Focused position in the index view (-1 = none). */
  focused: number;
  /** True while focus moves faster than 8 Hz and until 120 ms of rest. */
  held: boolean;
}

export interface GridStore extends StoreApi<GridState> {
  /** Records a focus move at `now` (ms) and updates `held`. */
  move(pos: number, now?: number): void;
  /** The remote left `pos`: it has no ring any more, unless another cell took the focus. */
  leave(pos: number): void;
  /** Set by the mounted grid: brings a position into view. */
  readonly reveal: { current: ((pos: number) => void) | undefined };
  /** Set by the mounted grid: its scroll offset. */
  readonly scroll: { current: (() => number) | undefined };
  /** Focuses the cell `key` now, or when it mounts (`mounted`). Any other focus in the grid cancels it. */
  want(key: string | undefined): void;
  mounted(key: string): void;
  dispose(): void;
}

export function createGridStore(): GridStore {
  const store = createStore<GridState>(() => ({ focused: -1, held: false }));
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let wanted: string | undefined;
  const want = (key: string | undefined) => {
    wanted = key;
    if (key !== undefined && doesFocusableExist(key)) mounted(key);
  };
  const mounted = (key: string) => {
    if (wanted !== key) return;
    wanted = undefined;
    void setFocus(key);
  };
  const move = (pos: number, now: number = Date.now()) => {
    wanted = undefined;
    const fast = now - last < HELD_INTERVAL_MS;
    last = now;
    const s = store.getState();
    if (s.focused !== pos || (fast && !s.held)) store.setState({ focused: pos, ...(fast ? { held: true } : {}) });
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => { timer = undefined; if (store.getState().held) store.setState({ held: false }); }, HELD_REST_MS);
  };
  const leave = (pos: number) => { if (store.getState().focused === pos) store.setState({ focused: -1 }); };
  return Object.assign(store, { move, leave, want, mounted, reveal: { current: undefined }, scroll: { current: undefined }, dispose: () => { if (timer !== undefined) clearTimeout(timer); } });
}
