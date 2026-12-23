// Bringing a focused item into view, in lists and the guide: nothing moves while the item is in view; one that
// is cut off comes in by the part that is cut off (and a little more, so the next one peeks), gliding unless a key is
// held, animations are off or the device is slow. Only the first placement centres it.
import type { LegendListRef } from '@legendapp/list/react-native';
import { keyRest } from './keyRest';
import { moves } from './motion';

/** Whether a scroll the focus asks for glides now. */
export const glides = (): boolean => moves() && !keyRest.getState().held;

/** The offset that shows [start, start + size) in a viewport at `scroll` of `length`, with `margin` around it; the same
 *  offset when it is already in view. */
export function offsetToShow(scroll: number, length: number, start: number, size: number, margin: number): number {
  if (start - margin < scroll) return Math.max(0, start - margin);
  if (start + size + margin > scroll + length) return start + size + margin - length;
  return scroll;
}

/** Brings item `index` of a vertical list into view, clear of its last `end` points (under a phone's dock); `first`:
 *  the list's first placement (centred at 40 %). */
export function revealIndex(list: LegendListRef | null, index: number, first: boolean, end = 0): void {
  if (!list) return;
  const s = first ? undefined : list.getState();
  const start = s?.positionAtIndex(index);
  const size = s?.sizeAtIndex(index);
  if (!s || typeof start !== 'number' || !isFinite(start) || !size || !s.scrollLength) {
    void list.scrollToIndex({ index, animated: false, viewPosition: 0.4 });
    return;
  }
  const to = offsetToShow(s.scroll, s.scrollLength - end, start, size, size / 2);
  if (Math.abs(to - s.scroll) < 1) return;
  void list.scrollToOffset({ offset: to, animated: glides() });
}
