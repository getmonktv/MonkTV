// A virtual list of rows of one height (channels: the guide grid, the phone list, the player's list). Row i sits at
// pad + i × row in a content as tall as every row, and only the rows in view (with a margin, the focused row, and more
// ahead of a fling) are drawn (ui/rowWindow.ts). As ARVIO's LazyColumn (one contentType, compositions reused) and
// RecyclerView, cells are recycled: a fixed pool keyed by position % pool, so a scroll gives drawn cells other positions
// (only what changed renders) instead of mounting and unmounting rows; and the rows ahead of a scroll are drawn in idle
// time, the scroll frame drawing only rows in view that are not drawn yet. Nothing is kept per row, so memory stays the same wherever the list is,
// 300k channels or 30, and a jump to any row is one scroll. (LegendList keeps a key, a position and sizes for every item
// it has been given: 300k channels held ~45 MB; ARVIO's growing prefix still grew with every row passed.)
import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ScrollView,
  View,
  type ScrollViewInstance,
  type LayoutChangeEvent,
  type NativeScrollEvent,
  type ScrollViewProps,
  type NativeSyntheticEvent,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { glides, offsetToShow } from './reveal';
import { GLIDE_ROWS, aheadOf, cover, holds, offsetOf, poolOf, spanOf, type Span } from './rowWindow';
import { useUi } from './theme';

export interface RowListRef {
  /** Brings row `pos` into view as reveal.ts does (`first`: centred at 40 %), and draws it now. */
  reveal(pos: number, first: boolean): void;
}

export interface RowListProps {
  count: number;
  /** Every row's height, spacing included. */
  row: number;
  renderRow(pos: number): ReactNode;
  /** Shown at 40 % when the list opens (a position restored after Back). */
  initialPos?: number;
  /** Room above the first row and below the last (for the focus ring). */
  pad?: number;
  style?: StyleProp<ViewStyle>;
  scrollEnabled?: boolean;
  /** During a scroll, the row it heads for (rowWindow's aheadOf: up to a second ahead, at most 200 rows): a list read
   *  by pages reads that row's page before the view reaches it, as ARVIO asks for its next channels near the edge. */
  onAhead?(pos: number): void;
  /** Platform scroll props (`platform.listScroll`) and a page's own (a phone page's pull-down to Search,
   *  `usePullSearch`): an `onScroll` among them is called after the list's. */
  scrollProps?: ScrollViewProps;
  testID?: string;
}

const Slot = memo(function Slot({
  pos,
  top,
  height,
  render,
}: {
  pos: number;
  top: number;
  height: number;
  render(pos: number): ReactNode;
}): ReactElement {
  return <View style={{ position: 'absolute', left: 0, right: 0, top, height }}>{render(pos)}</View>;
});

export const RowList = forwardRef<RowListRef, RowListProps>(function RowList(p, ref): ReactElement {
  const { count, row, pad = 0, renderRow } = p;
  const u = useUi();
  const scroll = useRef<ScrollViewInstance>(null);
  // Before its first layout the list opens on `initialPos` from an estimated height, hidden until it is placed.
  const initialPos = useRef(p.initialPos ?? 0).current;
  const placing = initialPos > 0;
  const view = useRef({
    y: placing ? offsetOf(count, row, pad, u.height, initialPos, 0.4) : 0,
    height: 0,
    speed: 0,
    t: 0,
    focus: placing ? initialPos : -1,
    /** A reveal asked before the first layout. */
    pending: undefined as { pos: number; first: boolean } | undefined,
  });
  const latest = useRef({ count, row, pad, onAhead: p.onAhead, also: p.scrollProps?.onScroll });
  latest.current = { count, row, pad, onAhead: p.onAhead, also: p.scrollProps?.onScroll };
  const [span, setSpan] = useState<Span>(() =>
    spanOf(count, row, pad, { y: view.current.y, height: u.height, speed: 0 }, view.current.focus),
  );
  const [shown, setShown] = useState(!placing);
  // The pool never shrinks (a new size would remount every cell); a span longer than it (never, by poolOf) grows it.
  const pool = useRef(0);
  pool.current = Math.max(pool.current, poolOf(row, Math.max(u.height, view.current.height)), span.to - span.from);
  const drawn = useRef(span);
  drawn.current = span;
  const draw = useCallback((next: Span) => {
    const s = drawn.current;
    if (s.from === next.from && s.to === next.to) return;
    drawn.current = next;
    setSpan(next);
  }, []);
  const idle = useRef<number | undefined>(undefined);
  useEffect(() => () => cancelIdle(idle.current), []);
  /** Everything the view asks for, ahead of a scroll included: now. */
  const update = useCallback(() => {
    const v = view.current;
    const { count: n, row: h, pad: top } = latest.current;
    draw(spanOf(n, h, top, v, v.focus));
  }, [draw]);
  /** During a scroll: the rows in view now if one is missing, the rows ahead once the app is idle. */
  const follow = useCallback(() => {
    const v = view.current;
    const { count: n, row: h, pad: top } = latest.current;
    const need = spanOf(n, h, top, { ...v, speed: 0 }, v.focus);
    const cur = drawn.current;
    if (!holds(cur, need)) draw(cover(cur, need, v.speed >= 0, pool.current));
    cancelIdle(idle.current);
    idle.current = whenIdle(() => {
      idle.current = undefined;
      update();
    });
  }, [draw, update]);
  // A new count or row height (another list): draw what it shows.
  const seen = useRef({ count, row });
  if (seen.current.count !== count || seen.current.row !== row) {
    seen.current = { count, row };
    const v = view.current;
    const next = spanOf(count, row, pad, v.height ? v : { ...v, height: u.height }, v.focus);
    if (next.from !== span.from || next.to !== span.to) setSpan(next);
  }

  const go = useCallback(
    (pos: number, first: boolean) => {
      const v = view.current;
      const { count: n, row: h, pad: top } = latest.current;
      if (pos < 0 || pos >= n) return;
      if (!v.height) {
        v.pending = { pos, first };
        v.focus = pos;
        return;
      }
      v.focus = pos;
      const to = first ? offsetOf(n, h, top, v.height, pos, 0.4) : offsetToShow(v.y, v.height, top + pos * h, h, h / 2);
      if (Math.abs(to - v.y) >= 1) {
        const animated = !first && glides() && Math.abs(to - v.y) <= GLIDE_ROWS * h;
        scroll.current?.scrollTo({ y: to, animated });
        // Drawn now where it lands (a glide draws the rows between as it scrolls).
        if (!animated) v.y = to;
      }
      update();
    },
    [update],
  );
  useImperativeHandle(ref, () => ({ reveal: go }), [go]);

  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const v = view.current;
      const first = !v.height;
      v.height = e.nativeEvent.layout.height;
      if (first && (v.pending || placing)) {
        const want = v.pending ?? { pos: initialPos, first: true };
        v.pending = undefined;
        v.y = -1;
        go(want.pos, want.first);
        setShown(true);
      } else update();
    },
    [go, update, placing, initialPos],
  );
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const v = view.current;
      const y = e.nativeEvent.contentOffset.y;
      const t = Date.now();
      const dt = t - v.t;
      // Points per ms, smoothed; none after a pause.
      v.speed = dt > 0 && dt < 100 ? 0.5 * v.speed + (0.5 * (y - v.y)) / dt : 0;
      v.y = y;
      v.t = t;
      v.height = e.nativeEvent.layoutMeasurement.height || v.height;
      const { count: n, row: h, pad: top, onAhead, also } = latest.current;
      const ahead = onAhead ? aheadOf(n, h, top, v) : -1;
      if (ahead >= 0) onAhead!(ahead);
      follow();
      also?.(e);
    },
    [follow],
  );

  const slots: ReactElement[] = [];
  for (let pos = span.from; pos < span.to; pos++)
    slots.push(<Slot key={pos % pool.current} pos={pos} top={pad + pos * row} height={row} render={renderRow} />);
  return (
    <ScrollView
      ref={scroll}
      style={[p.style, shown ? null : { opacity: 0 }]}
      contentContainerStyle={{ height: count * row + 2 * pad }}
      scrollEventThrottle={16}
      onLayout={onLayout}
      testID={p.testID}
      {...(p.scrollEnabled === undefined ? null : { scrollEnabled: p.scrollEnabled })}
      {...p.scrollProps}
      onScroll={onScroll}
    >
      {slots}
    </ScrollView>
  );
});

type Idle = (cb: () => void, o?: { timeout: number }) => number;
const ric = (globalThis as { requestIdleCallback?: Idle }).requestIdleCallback;
const cic = (globalThis as { cancelIdleCallback?: (h: number) => void }).cancelIdleCallback;
/** After the frame, when the app is idle (at most 100 ms later); a timer where the platform has no idle callback. */
function whenIdle(cb: () => void): number {
  return ric ? ric(cb, { timeout: 100 }) : (setTimeout(cb, 16) as unknown as number);
}
function cancelIdle(h: number | undefined): void {
  if (h === undefined) return;
  if (cic) cic(h);
  else clearTimeout(h as unknown as ReturnType<typeof setTimeout>);
}
