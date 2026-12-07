// Which rows a list of same-height rows draws (ui/RowList.tsx): the rows in view, a margin around them, the focused
// row, and more on the side a fling is heading to (drawn when the app is idle). Positions are arithmetic (row i at
// pad + i × height), so nothing is kept per row: memory is the rows drawn, wherever the list is.

export interface Span {
  /** The first row drawn. */
  readonly from: number;
  /** One past the last. */
  readonly to: number;
}

/** Rows drawn beyond the view on each side. */
export const MARGIN = 2;
/** The drawn span moves by blocks of rows, so a scroll re-renders the list once per block, not per frame. */
export const BLOCK = 8;
/** A reveal glides at most this many rows (reveal.ts); farther, it jumps. */
export const GLIDE_ROWS = 3;
/** How far ahead of a fling rows are drawn: what it covers in this time at its speed, at most a viewport. */
export const AHEAD_MS = 150;
/** How far ahead of a scroll a list read by pages reads the next one (RowList's `onAhead`): what it covers in this
 *  time, at most READ_AHEAD_ROWS (far less than a page of 1000, so it never pushes out the page in view). */
export const READ_AHEAD_MS = 1000;
export const READ_AHEAD_ROWS = 200;

export interface View {
  /** Scroll offset and viewport height, in points. */
  readonly y: number;
  readonly height: number;
  /** Speed in points per ms (positive: down). */
  readonly speed: number;
}

/** The rows to draw for `view` and the row with the focus (-1: none). */
export function spanOf(count: number, row: number, pad: number, view: View, focus: number): Span {
  if (count <= 0 || row <= 0) return { from: 0, to: 0 };
  const ahead = Math.max(-view.height, Math.min(view.height, view.speed * AHEAD_MS));
  const top = view.y - pad + Math.min(0, ahead);
  const bottom = view.y - pad + view.height + Math.max(0, ahead);
  let from = Math.floor(Math.floor(top / row - MARGIN) / BLOCK) * BLOCK;
  let to = Math.ceil(Math.ceil(bottom / row + MARGIN) / BLOCK) * BLOCK;
  // The focused row and its neighbours (the next key's row), when the view is near it (a glide on its way).
  if (focus >= from - BLOCK && focus < to + BLOCK) {
    from = Math.min(from, focus - 1);
    to = Math.max(to, focus + 2);
  }
  from = Math.max(0, Math.min(count, from));
  to = Math.max(from, Math.min(count, to));
  return { from, to };
}

/** The row a scroll heads for: past the edge of the view it moves to by what it covers in READ_AHEAD_MS, at most
 *  READ_AHEAD_ROWS; -1 at rest. */
export function aheadOf(count: number, row: number, pad: number, view: View): number {
  if (count <= 0 || row <= 0 || !view.speed) return -1;
  const ahead = Math.max(-READ_AHEAD_ROWS, Math.min(READ_AHEAD_ROWS, (view.speed * READ_AHEAD_MS) / row));
  const edge = (view.y - pad + (view.speed > 0 ? view.height : 0)) / row;
  return Math.max(0, Math.min(count - 1, Math.floor(edge + ahead)));
}

/** The offset that puts row `pos` at `at` (0 top, 1 bottom) of the view, kept in the list's range. */
export function offsetOf(count: number, row: number, pad: number, height: number, pos: number, at: number): number {
  const max = Math.max(0, count * row + 2 * pad - height);
  return Math.max(0, Math.min(max, pad + pos * row - (height - row) * at));
}

/** Cells a list recycles (as Compose's LazyColumn and RecyclerView reuse rows): enough for any span it draws in a view
 *  `height` tall, so a cell is keyed by position % pool and a scroll gives cells other positions. */
export function poolOf(row: number, height: number): number {
  return Math.ceil((2 * height) / row) + 2 * MARGIN + 3 * BLOCK + 4;
}

/** What a scroll frame draws when the rows in view (`need`) are not all drawn: those, keeping the rows already drawn
 *  ahead on the side it moves to (drawn in idle time), within `pool` rows. */
export function cover(cur: Span, need: Span, down: boolean, pool: number): Span {
  if (down) return { from: need.from, to: Math.max(need.to, Math.min(cur.to, need.from + pool)) };
  return { from: Math.min(need.from, Math.max(cur.from, need.to - pool)), to: need.to };
}

/** Whether `a` holds every row of `b`. */
export const holds = (a: Span, b: Span): boolean => b.from >= a.from && b.to <= a.to;
