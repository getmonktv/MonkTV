// A sideways list's arrows for a TV's pointer (LG's Magic Remote, a mouse): the wheel scrolls the page, and hovering
// never scrolls, so the items past the edge are out of reach by pointer alone. While the pointer shows, each end has an
// arrow that turns the list, dimmed where the list ends (docs/platforms.md › MonkTV must). Not focusable: the remote's
// arrows move along the list themselves.
import { useCallback, useRef, useState, type ReactElement, type RefObject } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { useStore } from 'zustand';
import { useStrings } from '../i18n';
import { shellStrings } from '../shell/strings';
import { Icon } from './Icon';
import { keyRest, pointerOver } from './keyRest';
import { glides } from './reveal';
import { Pressable } from './press';
import { color, pe, useUi } from './theme';

export interface SideArrowsState {
  /** Show the arrows: a TV's pointer is out and the list is longer than its view. */
  shown: boolean;
  ends: { start: boolean; end: boolean };
  /** Where the list is and how far it goes. */
  view: { x: number; width: number; content: number };
  /** Spread on the ScrollView (call them from its own handlers where it has some). */
  onScroll(e: { nativeEvent: { contentOffset: { x: number } } }): void;
  onLayout(e: { nativeEvent: { layout: { width: number } } }): void;
  onContentSizeChange(width: number): void;
  /** Turns the list by most of its view; `to` places it exactly instead. */
  turn(dir: -1 | 1, to?: number): void;
}

export function useSideArrows(scroll: RefObject<ScrollViewInstance | null>): SideArrowsState {
  const u = useUi();
  const pointer = useStore(keyRest, (s) => u.tv && s.pointer);
  const view = useRef({ x: 0, width: 0, content: 0 });
  const [ends, setEnds] = useState({ start: true, end: false });
  const measure = useCallback(() => {
    const v = view.current;
    const next = { start: v.x <= 1, end: v.x + v.width >= v.content - 1 };
    setEnds((e) => (e.start === next.start && e.end === next.end ? e : next));
  }, []);
  const latest = useRef(pointer);
  latest.current = pointer;
  return {
    shown: pointer && !(ends.start && ends.end),
    ends,
    view: view.current,
    onScroll: useCallback(
      (e) => {
        view.current.x = e.nativeEvent.contentOffset.x;
        if (latest.current) measure();
      },
      [measure],
    ),
    onLayout: useCallback(
      (e) => {
        view.current.width = e.nativeEvent.layout.width;
        measure();
      },
      [measure],
    ),
    onContentSizeChange: useCallback(
      (w: number) => {
        view.current.content = w;
        measure();
      },
      [measure],
    ),
    turn: useCallback(
      (dir: -1 | 1, to?: number) => {
        const v = view.current;
        const max = Math.max(0, v.content - v.width);
        const x = Math.max(0, Math.min(max, to ?? v.x + dir * v.width * 0.8));
        scroll.current?.scrollTo({ x, animated: glides() });
      },
      [scroll],
    ),
  };
}

/** The two arrows over a sideways list, in a box that covers it. `top`: the middle of the items (default the box's
 *  middle); `inset`: the room before the first item, where the start arrow sits. */
export function SideArrows({
  state,
  onTurn,
  top,
  inset = 0,
}: {
  state: SideArrowsState;
  onTurn?(dir: -1 | 1): void;
  top?: number;
  inset?: number;
}): ReactElement | null {
  const u = useUi();
  const t = useStrings(shellStrings);
  if (!state.shown) return null;
  const d = u.px(64);
  const arrow = (dir: -1 | 1, at: boolean) => (
    <Pressable
      onPress={() => (onTurn ? onTurn(dir) : state.turn(dir))}
      disabled={at}
      // Over an arrow OK presses nothing focused: the arrow's own click turns the list.
      onHoverIn={() => pointerOver(undefined)}
      accessibilityRole="button"
      accessibilityLabel={dir < 0 ? t.rowBack : t.rowOn}
      testID={dir < 0 ? 'row-arrow-left' : 'row-arrow-right'}
      style={{
        position: 'absolute',
        top: top === undefined ? '50%' : top - d / 2,
        marginTop: top === undefined ? -d / 2 : 0,
        [dir < 0 ? 'left' : 'right']: dir < 0 ? Math.max(0, (inset - d) / 2) : u.px(16),
        width: d,
        height: d,
        borderRadius: d / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: color.scrim,
        opacity: at ? 0.35 : 1,
      }}
    >
      <Icon name={dir < 0 ? 'chevron-left' : 'chevron-right'} size={u.px(36)} color={color.bone} />
    </Pressable>
  );
  return (
    <View style={[{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }, pe.boxNone]}>
      {arrow(-1, state.ends.start)}
      {arrow(1, state.ends.end)}
    </View>
  );
}
