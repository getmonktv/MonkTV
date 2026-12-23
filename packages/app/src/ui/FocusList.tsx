// A focusable single-column list (LegendList, fixed item height). One focused position per list lives in a ListFocus
// store and each cell selects `focused === pos`, so a key press re-renders two cells, never the list. Focus keys are
// `<prefix>-<pos>`, stable by position. Rows re-render when `items` change at the same positions (extraData), and the
// list can open at a far position (initialIndex). A long list of positions of one height (`rows`: channels) is drawn by
// RowList, which keeps nothing per row; its cells re-render when `renderCell` changes.
import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useStore } from 'zustand';
import { FocusContext, doesFocusableExist, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { focusScrolls, useShowFocus } from './keyRest';
import { platform } from '../platform';
import { Pressable, RevealContext, cellPointer, firstOfTwin, useHeldOk, useRowFocusable } from './press';
import { RingSpace, ringRoom } from './ScrollPage';
import { RowList, type RowListRef } from './RowList';
import { motion, useUi } from './theme';
import { glides, revealIndex } from './reveal';
import type { ListFocus } from './PosterGrid';

interface BaseProps<T> {
  /** Fixed height of each item, spacing and its heading included: one for all, or each item's (`items` only). */
  itemHeight: number | ((item: T) => number);
  /** Drawn above an item's cell, outside its pressable, within its height: a section's heading. */
  renderAbove?(item: T, pos: number): ReactNode;
  focus: ListFocus;
  renderCell(args: { item: T; pos: number; focused: boolean }): ReactNode;
  /** Touch-only controls beside the cell (outside its pressable: a button never sits inside another). */
  renderAside?(item: T, pos: number): ReactNode;
  onPress(item: T, pos: number): void;
  /** A touch or an OK held `motion.longPressMs` (then OK presses on its release). */
  onLongPress?(item: T, pos: number): void;
  onFocusItem?(item: T, pos: number): void;
  /** Up from the first item, Down from the last, Left or Right: true when handled (the focus moved). */
  onExit?(direction: 'up' | 'down' | 'left' | 'right', pos: number): boolean;
  /** Scrolled to on mount (a position restored after Back). */
  initialIndex?: number;
  /** Rows drawn as boxes with a fill (a panel's Lines), not flat ones: their corners, where a mouse's wash goes. */
  radius?: number | undefined;
  /** Horizontal padding. */
  inset?: number;
  /** Room after the last row, for what covers the list's bottom: the rows run under a phone's dock, the last one rests
   *  above it. */
  end?: number;
  /** Handlers of the list's scroll view (a phone page's pull-down to Search, `usePullSearch`). */
  scroll?: object;
  /** Drawn after the last item, in the scroll (`items` only): controls that go with the list (a panel's delay). */
  footer?: ReactNode;
  testID?: string;
}
export type FocusListProps<T> = BaseProps<T> &
  (
    | { items: readonly T[]; rows?: undefined }
    /** Positions 0..rows-1 (each cell's item is its position); `onAhead` as RowList's. */
    | { rows: number; items?: undefined; onAhead?(pos: number): void }
  );

type Ctx<T> = Pick<
  BaseProps<T>,
  'focus' | 'renderCell' | 'onPress' | 'onLongPress' | 'onFocusItem' | 'onExit' | 'radius'
> & {
  count: number;
  /** The footer's focus key, when there is one. */
  footer?: string;
};

function CellImpl<T>({ item, pos, ctx }: { item: T; pos: number; ctx: Ctx<T> }): ReactElement {
  const show = useShowFocus();
  const focused = useStore(ctx.focus, (s) => s.focused === pos) && show;
  const key = `${ctx.focus.prefix}-${pos}`;
  const ok = useHeldOk(
    () => {
      if (firstOfTwin(key, 'key')) ctx.onPress(item, pos);
    },
    ctx.onLongPress ? () => ctx.onLongPress?.(item, pos) : undefined,
  );
  // A RowList recycles the cell for another position: the focus key follows it.
  const { ref } = useRowFocusable({
    focusKey: key,
    onFocus: () => {
      ctx.focus.setState({ focused: pos });
      // Only a focus the user moves scrolls (a TV, a key): on touch or a TV's pointer, a cell scrolled out of the drawn
      // rows unmounts, norigin gives its focus to another row, and following it would pull the list back under the
      // finger.
      if (focusScrolls()) ctx.focus.reveal.current?.(pos);
      ctx.onFocusItem?.(item, pos);
    },
    onBlur: () => {
      ok.cancel();
      if (ctx.focus.getState().focused === pos) ctx.focus.setState({ focused: -1 });
    },
    onArrowPress: (dir) => {
      const edge =
        dir === 'left' || dir === 'right' || (dir === 'up' && pos === 0) || (dir === 'down' && pos === ctx.count - 1);
      if (edge && ctx.onExit?.(dir as 'up', pos)) return false;
      // Down from the last row: the footer's first control, by position within it (norigin's geometry across the list
      // picked a farther one while a sheet slid in).
      if (edge && dir === 'down' && ctx.footer && doesFocusableExist(ctx.footer)) {
        void setFocus(ctx.footer);
        return false;
      }
      if (edge) return true;
      // Up and Down go to the next position (it is mounted: the list draws around the focus).
      void setFocus(`${ctx.focus.prefix}-${dir === 'up' ? pos - 1 : pos + 1}`);
      return false;
    },
    onEnterPress: (d) => ok.onEnterPress(NONE_PROPS, d),
    onEnterRelease: ok.onEnterRelease,
  });
  useEffect(() => {
    ctx.focus.mounted(pos);
  }, [ctx.focus, pos]);
  return (
    <Pressable
      ref={ref}
      {...cellPointer(key, () => ctx.onPress(item, pos))}
      {...(ctx.onLongPress
        ? { onLongPress: () => ctx.onLongPress?.(item, pos), delayLongPress: motion.longPressMs }
        : {})}
      {...(ctx.radius === undefined ? {} : { wash: 'over', style: { borderRadius: ctx.radius } })}
      accessibilityRole="button"
      testID={`${ctx.focus.prefix}-${pos}`}
    >
      {ctx.renderCell({ item, pos, focused })}
    </Pressable>
  );
}
const Cell = memo(CellImpl) as typeof CellImpl;

export function FocusList<T>(p: FocusListProps<T>): ReactElement {
  const {
    itemHeight,
    focus,
    renderCell,
    renderAbove,
    renderAside,
    onPress,
    onLongPress,
    onFocusItem,
    onExit,
    radius,
    initialIndex,
    inset = 0,
    end = 0,
    testID,
  } = p;
  const u = useUi();
  const rows = p.rows !== undefined;
  const items = p.items ?? NONE;
  const list = useRef<LegendListRef>(null);
  const rowList = useRef<RowListRef>(null);
  const last = useRef(-1);
  useEffect(() => {
    // Once per position change: in view nothing moves, a cut-off row comes in (reveal.ts).
    const show = (pos: number): void => {
      inFooter.current = false;
      if (pos === last.current) return;
      const first = last.current < 0;
      last.current = pos;
      if (rows) rowList.current?.reveal(pos, first);
      else revealIndex(list.current, pos, first, end);
    };
    focus.reveal.current = show;
    return () => {
      if (focus.reveal.current === show) focus.reveal.current = undefined;
    };
  }, [focus, rows, end]);
  // The footer's controls (a panel's Appearance, Delay, a switch) come into view when the remote reaches them (their
  // press reveals through RevealContext, only when the focus scrolls): the footer is the list's end. While the focus is
  // there, rows that come or go above it (a switch that filters them) keep it in view.
  const inFooter = useRef(false);
  const footerReveal = useCallback(() => {
    inFooter.current = true;
    void list.current?.scrollToEnd({ animated: glides() });
  }, []);
  useEffect(() => {
    if (!inFooter.current || !focusScrolls() || focus.getState().focused >= 0) return undefined;
    const raf = requestAnimationFrame(() => void list.current?.scrollToEnd({ animated: false }));
    return () => cancelAnimationFrame(raf);
  }, [items, focus]);
  const count = p.rows ?? items.length;
  const hasFooter = !!p.footer;
  const ctx = useMemo<Ctx<T>>(
    () => ({
      focus,
      count,
      renderCell,
      onPress,
      onLongPress,
      onFocusItem,
      onExit,
      radius,
      footer: hasFooter ? `${focus.prefix}-footer` : undefined,
    }),
    [focus, count, renderCell, onPress, onLongPress, onFocusItem, onExit, radius, hasFooter],
  );
  const heightOf = useCallback(
    (item: T) => (typeof itemHeight === 'number' ? itemHeight : itemHeight(item)),
    [itemHeight],
  );
  const renderAt = useCallback(
    (item: T, pos: number) => {
      const cell = (
        <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center' }}>
          <View style={{ flex: 1 }}>
            <Cell item={item} pos={pos} ctx={ctx} />
          </View>
          {renderAside ? renderAside(item, pos) : null}
        </View>
      );
      return (
        <View style={{ height: heightOf(item), paddingLeft: inset, paddingRight: inset }}>
          {renderAbove ? renderAbove(item, pos) : null}
          {cell}
        </View>
      );
    },
    [ctx, heightOf, inset, renderAbove, renderAside],
  );
  const renderItem = useCallback(({ item, index }: { item: T; index: number }) => renderAt(item, index), [renderAt]);
  // A list of positions: each cell's item is its position.
  const renderRow = useCallback((pos: number) => renderAt(pos as T, pos), [renderAt]);
  // A list of positions has one height; the first item's stands for the rest when drawing ahead.
  const base = typeof itemHeight === 'number' ? itemHeight : items.length ? itemHeight(items[0]!) : 0;
  const start = initialIndex && initialIndex > 0 && initialIndex < count ? initialIndex : 0;
  return (
    <View style={{ flex: 1 }} testID={testID}>
      {rows ? (
        <RowList
          ref={rowList}
          count={count}
          row={base}
          renderRow={renderRow}
          initialPos={start}
          pad={ringRoom(u)}
          end={end}
          style={{ flex: 1 }}
          scrollProps={p.scroll ? { ...platform.listScroll, ...p.scroll } : platform.listScroll}
          onAhead={p.onAhead}
        />
      ) : (
        <LegendList
          ref={list}
          data={items}
          renderItem={renderItem}
          keyExtractor={posKey}
          getFixedItemSize={heightOf}
          estimatedItemSize={base}
          recycleItems={false}
          drawDistance={base * 2}
          extraData={items}
          style={{ flex: 1 }}
          // Room for the first and the last cell's ring, which the scroll view would clip.
          ListHeaderComponent={RingSpace}
          ListFooterComponent={
            <View style={{ paddingHorizontal: inset, paddingBottom: end }}>
              {p.footer ? (
                <Footer focusKey={`${focus.prefix}-footer`} reveal={footerReveal}>
                  {p.footer}
                </Footer>
              ) : null}
              <RingSpace />
            </View>
          }
          // A tap on a row while a filter's keyboard is open presses it, instead of only closing the keyboard.
          {...platform.listScroll}
          {...p.scroll}
          {...(start ? { initialScrollIndex: { index: start, viewPosition: 0.4 } } : {})}
        />
      )}
    </View>
  );
}
/** The footer's controls in one focus container (Down from the last row enters it at its first), revealed as the
 *  list's end. */
function Footer({
  focusKey,
  reveal,
  children,
}: {
  focusKey: string;
  reveal(): void;
  children: ReactNode;
}): ReactElement {
  const { ref, focusKey: key } = useFocusable({ focusKey, saveLastFocusedChild: false });
  return (
    <FocusContext.Provider value={key}>
      <View ref={ref}>
        <RevealContext.Provider value={reveal}>{children}</RevealContext.Provider>
      </View>
    </FocusContext.Provider>
  );
}
const posKey = (_item: unknown, index: number): string => String(index);
const NONE: readonly never[] = [];
const NONE_PROPS = {};
