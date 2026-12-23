// A virtualized grid: a LegendList of rows of N cells with fixed sizes. One focused position per list lives in a small
// store, and each cell selects `focused === pos`, so a key press re-renders two cells, never the list.
import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { useLatest } from '../nav/keys';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import type { Title } from '@monktv/catalog';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { doesFocusableExist, setFocus, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { platform } from '../platform';
import { focusScrolls, useAtRest, useShowFocus } from './keyRest';
import { glides } from './reveal';
import { HeldCell, noteScroll, showInView } from './Poster';
import { Pressable, cellPointer, firstOfTwin, useHeldOk, usePressed } from './press';
import { useUi } from './theme';

export interface ListFocus extends StoreApi<{ focused: number }> {
  /** Makes the cells' focus keys: `<prefix>-<pos>`. */
  readonly prefix: string;
  /** Set by the mounted list: brings a position into view. */
  readonly reveal: { current: ((pos: number) => void) | undefined };
  /** Focuses `pos` now, or as soon as its cell mounts. */
  want(pos: number): void;
  /** A cell mounted (called by cells). */
  mounted(pos: number): void;
}

/** Per-list focus store. `prefix` makes the cells' focus keys: `<prefix>-<pos>`, stable by position. */
export function createListFocus(prefix: string): ListFocus {
  const store = createStore<{ focused: number }>(() => ({ focused: -1 }));
  let wanted = -1;
  const key = (pos: number): string => `${prefix}-${pos}`;
  return Object.assign(store, {
    prefix,
    reveal: { current: undefined as ((pos: number) => void) | undefined },
    want(pos: number) {
      wanted = pos;
      if (doesFocusableExist(key(pos))) {
        wanted = -1;
        void setFocus(key(pos));
      } else if (focusScrolls()) this.reveal.current?.(pos);
    },
    mounted(pos: number) {
      if (wanted !== pos) return;
      wanted = -1;
      void setFocus(key(pos));
    },
  });
}

export interface GridCellArgs<T> {
  item: T;
  pos: number;
  focused: boolean;
}

export interface PosterGridProps<T> {
  items: readonly T[];
  cols: number;
  cellWidth: number;
  /** Fixed row height (cell plus spacing). */
  rowHeight: number;
  focus: ListFocus;
  renderCell(args: GridCellArgs<T>): ReactNode;
  onPress(item: T, pos: number): void;
  /** A touch or an OK held `motion.longPressMs` (then OK presses on its release). */
  onLongPress?(item: T, pos: number): void;
  onFocusItem?(item: T, pos: number): void;
  /** Leaving the grid at an edge. Return true when handled (focus moved or kept). Unhandled, Left goes to geometry (the
   *  menu), Down to `footerKey` when it exists, and every other edge stays. */
  onExit?(direction: 'up' | 'left' | 'down' | 'right', pos: number): boolean;
  /** The footer's first focus key: Down from the last row goes there. */
  footerKey?: string;
  /** Called when the focus or the scroll gets near the end (load the next page). */
  onEndReached?(): void;
  /** The title a cell shows: those in view warm their page once the list rests (ui/Poster.tsx `showInView`). */
  titleOf?(item: T): Title | undefined;
  /** The image a cell shows: when the focus moves to another row, the row after the drawn one is prefetched at rest. */
  imageOf?(item: T): string | undefined;
  /** Horizontal padding of each row. */
  inset?: number;
  header?: ReactElement;
  /** After the last row (GridArea's Load more). */
  footer?: ReactElement;
  /** Room after that, for what covers the grid's bottom: the cards run under a phone's dock, the last row rests above
   *  it. */
  end?: number;
  /** Handlers of the list's scroll view (a phone page's pull-down to Search, `usePullSearch`). */
  scroll?: object;
  testID?: string;
}

interface CellProps<T> {
  pos: number;
  item: T;
  ctx: CellContext<T>;
}
type CellContext<T> = Pick<
  PosterGridProps<T>,
  'focus' | 'cols' | 'renderCell' | 'onPress' | 'onLongPress' | 'onFocusItem' | 'onExit' | 'footerKey'
> & {
  count: number;
  width: number;
  gap: number;
  nearEnd(pos: number): void;
  ahead(pos: number): void;
};

function CellImpl<T>({ pos, item, ctx }: CellProps<T>): ReactElement {
  const show = useShowFocus();
  const focused = useStore(ctx.focus, (s) => s.focused === pos) && show;
  const onFocus = useCallback(() => {
    ctx.focus.setState({ focused: pos });
    if (focusScrolls()) ctx.focus.reveal.current?.(pos);
    ctx.onFocusItem?.(item, pos);
    ctx.nearEnd(pos);
    ctx.ahead(pos);
  }, [ctx, pos, item]);
  const key = `${ctx.focus.prefix}-${pos}`;
  const ok = useHeldOk(
    () => {
      if (firstOfTwin(key, 'key')) ctx.onPress(item, pos);
    },
    ctx.onLongPress ? () => ctx.onLongPress?.(item, pos) : undefined,
  );
  const onBlur = useCallback(() => {
    ok.cancel();
    if (ctx.focus.getState().focused === pos) ctx.focus.setState({ focused: -1 });
  }, [ctx, pos, ok]);
  const onArrowPress = useCallback(
    (dir: string) => {
      const col = pos % ctx.cols;
      const edge =
        (dir === 'up' && pos < ctx.cols) ||
        (dir === 'left' && col === 0) ||
        (dir === 'right' && (col === ctx.cols - 1 || pos === ctx.count - 1)) ||
        (dir === 'down' &&
          pos + ctx.cols >= ctx.count &&
          Math.floor(pos / ctx.cols) === Math.floor((ctx.count - 1) / ctx.cols));
      if (edge) {
        if (ctx.onExit?.(dir as 'up', pos)) return false;
        if (dir === 'down' && ctx.footerKey && doesFocusableExist(ctx.footerKey)) {
          void setFocus(ctx.footerKey);
          return false;
        }
        return dir === 'left';
      }
      // Inside the grid the neighbour is known by position: no geometry search (norigin would measure every cell).
      // Down into a shorter last row: the last cell.
      const to =
        dir === 'left'
          ? pos - 1
          : dir === 'right'
            ? pos + 1
            : dir === 'up'
              ? pos - ctx.cols
              : dir === 'down'
                ? Math.min(pos + ctx.cols, ctx.count - 1)
                : -1;
      if (to < 0 || to >= ctx.count) return true;
      ctx.focus.want(to);
      return false;
    },
    [ctx, pos],
  );
  // A finger held on it (80 ms: never a fling): its title is rested on (Poster's HeldCell).
  const held = usePressed();
  const { ref } = useFocusable({
    focusKey: key,
    onFocus,
    onBlur,
    onArrowPress,
    onEnterPress: ok.onEnterPress,
    onEnterRelease: ok.onEnterRelease,
  });
  useEffect(() => {
    ctx.focus.mounted(pos);
  }, [ctx.focus, pos]);
  return (
    <Pressable
      ref={ref}
      {...cellPointer(key, () => ctx.onPress(item, pos))}
      onLongPress={ctx.onLongPress && (() => ctx.onLongPress?.(item, pos))}
      onPressIn={held.onPressIn}
      onPressOut={held.onPressOut}
      wash={false}
      style={{ width: ctx.width, marginRight: ctx.gap }}
      accessibilityRole="button"
      testID={`${ctx.focus.prefix}-${pos}`}
    >
      <HeldCell.Provider value={held.pressed}>{ctx.renderCell({ item, pos, focused })}</HeldCell.Provider>
    </Pressable>
  );
}
const Cell = memo(CellImpl) as typeof CellImpl;

export function PosterGrid<T>(p: PosterGridProps<T>): ReactElement {
  const {
    items,
    cols,
    cellWidth,
    rowHeight,
    focus,
    renderCell,
    onPress,
    onLongPress,
    onFocusItem,
    onExit,
    footerKey,
    onEndReached,
    header,
    footer,
    end = 0,
    testID,
  } = p;
  const u = useUi();
  const gap = u.gap;
  const inset = p.inset ?? u.gutter;
  const list = useRef<LegendListRef>(null);
  const rows = useMemo(() => {
    const out: number[] = [];
    for (let i = 0; i < items.length; i += cols) out.push(i);
    return out;
  }, [items.length, cols]);
  // Scroll once per row change (gliding unless a key is held, reveal.ts), by whole rows: the row above the focused one sits at the top, so the
  // list's edge never slices a row (and the row above stays mounted, so Up has a target).
  const lastRow = useRef(-1);
  useEffect(() => {
    const show = (pos: number): void => {
      const r = Math.floor(pos / cols);
      if (r === lastRow.current) return;
      const animated = glides() && lastRow.current >= 0 && Math.abs(r - lastRow.current) <= 2;
      lastRow.current = r;
      if (r <= 1) void list.current?.scrollToOffset({ offset: 0, animated });
      else void list.current?.scrollToIndex({ index: r - 1, animated, viewPosition: 0 });
    };
    focus.reveal.current = show;
    return () => {
      if (focus.reveal.current === show) focus.reveal.current = undefined;
    };
  }, [focus, cols]);
  const reached = useLatest(onEndReached);
  const askedAt = useRef(-1);
  const nearEnd = useCallback(
    (pos: number) => {
      if (pos >= items.length - cols * 2 && askedAt.current !== items.length) {
        askedAt.current = items.length;
        reached.current?.();
      }
    },
    [items.length, cols],
  );
  // The row after the drawn one (the list draws one row ahead on a TV), once the focus rests in a new row.
  const imageOf = useLatest(p.imageOf);
  const itemsNow = useLatest(items);
  const aheadRow = useRef(-1);
  const rest = useAtRest();
  const ahead = useCallback(
    (pos: number) => {
      const of = imageOf.current;
      const r = Math.floor(pos / cols) + 2;
      if (!of || r === aheadRow.current) return;
      aheadRow.current = r;
      rest(() =>
        platform.prefetchImages(
          itemsNow.current
            .slice(r * cols, (r + 1) * cols)
            .map(of)
            .filter((x): x is string => !!x),
        ),
      );
    },
    [cols],
  );
  // The titles in view (the first 8 of each row), as the list says what is in view: once it rests, their pages' logos
  // and backdrops start. Not on a TV (the focused card is warmed there).
  const titleOf = useLatest(p.titleOf);
  const warms = !!p.titleOf && !platform.isTV;
  const onViewable = useCallback(
    ({ viewableItems }: { viewableItems: { item: number }[] }) => {
      const of = titleOf.current;
      if (!of) return;
      const all = itemsNow.current;
      showInView(
        focus.prefix,
        viewableItems.flatMap((v) => all.slice(v.item, v.item + Math.min(cols, 8)).map(of)),
      );
    },
    [focus, cols],
  );
  useEffect(() => () => showInView(focus.prefix, undefined), [focus]);
  const scrollProps = p.scroll as { onScroll?(e: unknown): void } | undefined;
  const onScroll = useCallback(
    (e: unknown) => {
      noteScroll();
      scrollProps?.onScroll?.(e);
    },
    [scrollProps],
  );
  const ctx = useMemo<CellContext<T>>(
    () => ({
      focus,
      cols,
      count: items.length,
      width: cellWidth,
      gap,
      renderCell,
      onPress,
      nearEnd,
      ahead,
      onLongPress,
      onFocusItem,
      onExit,
      footerKey,
    }),
    // `items`, not only its length: an item changed in place (a list renamed) draws again.
    [
      focus,
      cols,
      items,
      cellWidth,
      gap,
      renderCell,
      onPress,
      onLongPress,
      onFocusItem,
      onExit,
      footerKey,
      nearEnd,
      ahead,
    ],
  );
  const renderItem = useCallback(
    ({ item: start }: { item: number }) => {
      const cells: ReactElement[] = [];
      for (let k = 0; k < cols && start + k < items.length; k++)
        cells.push(<Cell key={k} pos={start + k} item={items[start + k]!} ctx={ctx} />);
      return (
        <View
          style={{
            flexDirection: 'row',
            height: rowHeight,
            paddingLeft: inset,
            alignItems: 'flex-start',
            paddingTop: u.focusRoom,
          }}
        >
          {cells}
        </View>
      );
    },
    [cols, items, ctx, rowHeight, inset, u],
  );
  const fixed = useCallback(() => rowHeight, [rowHeight]);
  return (
    <View style={{ flex: 1 }} testID={testID}>
      <LegendList
        ref={list}
        data={rows}
        renderItem={renderItem}
        keyExtractor={rowKey}
        getFixedItemSize={fixed}
        estimatedItemSize={rowHeight}
        recycleItems={false}
        // Touch: three rows ahead mount during a fling and start their images; a TV draws one (cells mounted per step).
        drawDistance={platform.isTV ? rowHeight : rowHeight * 3}
        ListHeaderComponent={header}
        ListFooterComponent={end ? <View style={{ paddingBottom: end }}>{footer}</View> : footer}
        // Rows are keyed by their first position, which does not change when a page arrives: without this a drawn row
        // keeps its old cells and its old idea of the end (a shorter last row would never fill, Down would stop there).
        extraData={ctx}
        onEndReached={() => reached.current?.()}
        onEndReachedThreshold={1}
        style={{ flex: 1 }}
        // A tap on a card or on the header (Search's results on a phone) while the keyboard is open presses it.
        {...platform.listScroll}
        {...p.scroll}
        {...(warms ? { onViewableItemsChanged: onViewable, onScroll } : null)}
      />
    </View>
  );
}
const rowKey = (_row: number, index: number): string => String(index);
