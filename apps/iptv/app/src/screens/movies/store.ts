// Per-list focus state (DESIGN §5.4) and the held-key detector (§4.5). One focused position per list lives here, so a
// key press re-renders the two cells whose `focused === pos` selector flips, never the list.
import { createStore, type StoreApi } from 'zustand/vanilla';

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
  dispose(): void;
}

export function createGridStore(): GridStore {
  const store = createStore<GridState>(() => ({ focused: -1, held: false }));
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const move = (pos: number, now: number = Date.now()) => {
    const fast = now - last < HELD_INTERVAL_MS;
    last = now;
    const s = store.getState();
    if (s.focused !== pos || (fast && !s.held)) store.setState({ focused: pos, ...(fast ? { held: true } : {}) });
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(() => { timer = undefined; if (store.getState().held) store.setState({ held: false }); }, HELD_REST_MS);
  };
  const leave = (pos: number) => { if (store.getState().focused === pos) store.setState({ focused: -1 }); };
  return Object.assign(store, { move, leave, reveal: { current: undefined }, dispose: () => { if (timer !== undefined) clearTimeout(timer); } });
}
