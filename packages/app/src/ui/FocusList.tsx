// A focusable single-column list (LegendList, fixed item height). One focused position per list lives in a ListFocus
// store and each cell selects `focused === pos`, so a key press re-renders two cells, never the list. Focus keys are
// `<prefix>-<pos>`, stable by position. Rows re-render when `items` change at the same positions (extraData), and the
// list can open at a far position (initialIndex). A long list of positions of one height (`rows`: channels) is drawn by
// RowList, which keeps nothing per row; its cells re-render when `renderCell` changes.
import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useStore } from 'zustand';
import { setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { focusScrolls, useShowFocus } from './keyRest';
import { platform } from '../platform';
import { Pressable, useHeldOk, useRowFocusable } from './press';
import { RingSpace, ringRoom } from './ScrollPage';
import { RowList, type RowListRef } from './RowList';
import { motion, useUi } from './theme';
import { revealIndex } from './reveal';
import type { ListFocus } from './PosterGrid';

interface BaseProps<T> {
  /** Fixed height of each item, spacing and its heading included: one for all, or each item's (`items` only). */
  itemHeight: number | ((item: T) => number);
  /** Drawn above an item's cell, outside its pressable, within its height: a section's heading. */
  renderAbove?(item: T, pos: number): ReactNode;
  focus: ListFocus & { prefix: string };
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
  /** Horizontal padding. */
  inset?: number;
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

interface Ctx<T> {
  focus: ListFocus & { prefix: string };
  count: number;
  renderCell: BaseProps<T>['renderCell'];
  onPress(item: T, pos: number): void;
  onLongPress?(item: T, pos: number): void;
  onFocusItem?(item: T, pos: number): void;
  onExit?: BaseProps<T>['onExit'];
}

function CellImpl<T>({ item, pos, ctx }: { item: T; pos: number; ctx: Ctx<T> }): ReactElement {
  const show = useShowFocus();
  const focused = useStore(ctx.focus, (s) => s.focused === pos) && show;
  const onFocus = useCallback(() => {
    ctx.focus.setState({ focused: pos });
    // Only a focus the user moves scrolls (a TV, a key): on touch or a TV's pointer, a cell scrolled out of the drawn
    // rows unmounts, norigin gives its focus to another row, and following it would pull the list back under the finger.
    if (focusScrolls()) ctx.focus.reveal.current?.(pos);
    ctx.onFocusItem?.(item, pos);
  }, [ctx, pos, item]);
  const onBlur = useCallback(() => {
    if (ctx.focus.getState().focused === pos) ctx.focus.setState({ focused: -1 });
  }, [ctx, pos]);
  const onArrowPress = useCallback(
    (dir: string) => {
      const edge =
        dir === 'left' || dir === 'right' || (dir === 'up' && pos === 0) || (dir === 'down' && pos === ctx.count - 1);
      if (edge) return ctx.onExit ? !ctx.onExit(dir as 'up', pos) : true;
      // Up and Down go to the next position (it is mounted: the list draws around the focus).
      void setFocus(`${ctx.focus.prefix}-${dir === 'up' ? pos - 1 : pos + 1}`);
      return false;
    },
    [ctx, pos],
  );
  const ok = useHeldOk(() => ctx.onPress(item, pos), ctx.onLongPress ? () => ctx.onLongPress?.(item, pos) : undefined);
  // A RowList recycles the cell for another position: the focus key follows it.
  const { ref } = useRowFocusable({
    focusKey: `${ctx.focus.prefix}-${pos}`,
    onFocus,
    onBlur: () => {
      ok.cancel();
      onBlur();
    },
    onArrowPress,
    onEnterPress: (d) => ok.onEnterPress(NONE_PROPS, d),
    onEnterRelease: ok.onEnterRelease,
  });
  useEffect(() => {
    ctx.focus.mounted(pos);
  }, [ctx.focus, pos]);
  return (
    <Pressable
      ref={ref}
      onPress={() => ctx.onPress(item, pos)}
      {...(ctx.onLongPress
        ? { onLongPress: () => ctx.onLongPress?.(item, pos), delayLongPress: motion.longPressMs }
        : {})}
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
    initialIndex,
    inset = 0,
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
      if (pos === last.current) return;
      const first = last.current < 0;
      last.current = pos;
      if (rows) rowList.current?.reveal(pos, first);
      else revealIndex(list.current, pos, first);
    };
    focus.reveal.current = show;
    return () => {
      if (focus.reveal.current === show) focus.reveal.current = undefined;
    };
  }, [focus, rows]);
  const count = p.rows ?? items.length;
  const ctx = useMemo<Ctx<T>>(
    () => ({
      focus,
      count,
      renderCell,
      onPress,
      ...(onLongPress ? { onLongPress } : {}),
      ...(onFocusItem ? { onFocusItem } : {}),
      ...(onExit ? { onExit } : {}),
    }),
    [focus, count, renderCell, onPress, onLongPress, onFocusItem, onExit],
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
  const fixed = useCallback((item: T) => heightOf(item), [heightOf]);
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
          style={{ flex: 1 }}
          scrollProps={p.scroll ? { ...platform.listScroll, ...p.scroll } : platform.listScroll}
          {...(p.onAhead ? { onAhead: p.onAhead } : null)}
        />
      ) : (
        <LegendList
          ref={list}
          data={items}
          renderItem={renderItem}
          keyExtractor={posKey}
          getFixedItemSize={fixed}
          estimatedItemSize={base}
          recycleItems={false}
          drawDistance={base * 2}
          extraData={items}
          style={{ flex: 1 }}
          // Room for the first and the last cell's ring, which the scroll view would clip.
          ListHeaderComponent={RingSpace}
          ListFooterComponent={
            p.footer ? (
              <View style={{ paddingHorizontal: inset }}>
                {p.footer}
                <RingSpace />
              </View>
            ) : (
              RingSpace
            )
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
const posKey = (_item: unknown, index: number): string => String(index);
const NONE: readonly never[] = [];
const NONE_PROPS = {};
