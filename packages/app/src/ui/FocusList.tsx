// A focusable single-column list (LegendList, fixed item height). One focused position per list lives in a ListFocus
// store and each cell selects `focused === pos`, so a key press re-renders two cells, never the list. Focus keys are
// `<prefix>-<pos>`, stable by position. Rows re-render when `items` change at the same positions (extraData), and the
// list can open at a far position (initialIndex).
import { memo, useCallback, useEffect, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { useStore } from 'zustand';
import { setFocus, useFocusable, type KeyPressDetails } from '@noriginmedia/norigin-spatial-navigation';
import { useShowFocus } from './keyRest';
import { platform } from '../platform';
import { Pressable } from './press';
import { RingSpace } from './ScrollPage';
import { motion } from './theme';
import { revealIndex } from './reveal';
import type { ListFocus } from './PosterGrid';

export interface FocusListProps<T> {
  items: readonly T[];
  /** Fixed height of each item, spacing included. */
  itemHeight: number;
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
  testID?: string;
}

interface Ctx<T> {
  focus: ListFocus & { prefix: string };
  count: number;
  renderCell: FocusListProps<T>['renderCell'];
  onPress(item: T, pos: number): void;
  onLongPress?(item: T, pos: number): void;
  onFocusItem?(item: T, pos: number): void;
  onExit?: FocusListProps<T>['onExit'];
}

function CellImpl<T>({ item, pos, ctx }: { item: T; pos: number; ctx: Ctx<T> }): ReactElement {
  const show = useShowFocus();
  const focused = useStore(ctx.focus, (s) => s.focused === pos) && show;
  const onFocus = useCallback(() => {
    ctx.focus.setState({ focused: pos });
    ctx.focus.reveal.current?.(pos);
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
  // With a long press, OK down starts the hold: its release presses, or the hold ends as a long press.
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unhold = useCallback((): boolean => {
    if (hold.current === undefined) return false;
    clearTimeout(hold.current);
    hold.current = undefined;
    return true;
  }, []);
  useEffect(() => () => void unhold(), [unhold]);
  const onEnterPress = useCallback(
    (_p: object, d: KeyPressDetails) => {
      // A held OK repeats: only its first press counts.
      if (((d?.pressedKeys as Record<string, number> | undefined)?.enter ?? 1) > 1) return;
      if (!ctx.onLongPress) {
        ctx.onPress(item, pos);
        return;
      }
      unhold();
      hold.current = setTimeout(() => {
        hold.current = undefined;
        ctx.onLongPress?.(item, pos);
      }, motion.longPressMs);
    },
    [ctx, item, pos, unhold],
  );
  const onEnterRelease = useCallback(() => {
    if (unhold()) ctx.onPress(item, pos);
  }, [ctx, item, pos, unhold]);
  const { ref } = useFocusable({
    focusKey: `${ctx.focus.prefix}-${pos}`,
    onFocus,
    onBlur: () => {
      unhold();
      onBlur();
    },
    onArrowPress,
    onEnterPress,
    onEnterRelease,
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
    items,
    itemHeight,
    focus,
    renderCell,
    renderAside,
    onPress,
    onLongPress,
    onFocusItem,
    onExit,
    initialIndex,
    inset = 0,
    testID,
  } = p;
  const list = useRef<LegendListRef>(null);
  const last = useRef(-1);
  useEffect(() => {
    // Once per position change: in view nothing moves, a cut-off row comes in (reveal.ts).
    const show = (pos: number): void => {
      if (pos === last.current) return;
      const first = last.current < 0;
      last.current = pos;
      revealIndex(list.current, pos, first);
    };
    focus.reveal.current = show;
    return () => {
      if (focus.reveal.current === show) focus.reveal.current = undefined;
    };
  }, [focus]);
  const ctx = useMemo<Ctx<T>>(
    () => ({
      focus,
      count: items.length,
      renderCell,
      onPress,
      ...(onLongPress ? { onLongPress } : {}),
      ...(onFocusItem ? { onFocusItem } : {}),
      ...(onExit ? { onExit } : {}),
    }),
    [focus, items.length, renderCell, onPress, onLongPress, onFocusItem, onExit],
  );
  const renderItem = useCallback(
    ({ item, index }: { item: T; index: number }) => (
      <View
        style={{
          height: itemHeight,
          paddingLeft: inset,
          paddingRight: inset,
          flexDirection: 'row',
          alignItems: 'center',
        }}
      >
        <View style={{ flex: 1 }}>
          <Cell item={item} pos={index} ctx={ctx} />
        </View>
        {renderAside ? renderAside(item, index) : null}
      </View>
    ),
    [ctx, itemHeight, inset, renderAside],
  );
  const fixed = useCallback(() => itemHeight, [itemHeight]);
  const start = initialIndex && initialIndex > 0 && initialIndex < items.length ? initialIndex : 0;
  return (
    <View style={{ flex: 1 }} testID={testID}>
      <LegendList
        ref={list}
        data={items}
        renderItem={renderItem}
        keyExtractor={posKey}
        getFixedItemSize={fixed}
        estimatedItemSize={itemHeight}
        recycleItems={false}
        drawDistance={itemHeight * 2}
        extraData={items}
        style={{ flex: 1 }}
        // Room for the first and the last cell's ring, which the scroll view would clip.
        ListHeaderComponent={RingSpace}
        ListFooterComponent={RingSpace}
        // A tap on a row while a filter's keyboard is open presses it, instead of only closing the keyboard.
        {...platform.listScroll}
        {...(start ? { initialScrollIndex: { index: start, viewPosition: 0.4 } } : {})}
      />
    </View>
  );
}
const posKey = (_item: unknown, index: number): string => String(index);
