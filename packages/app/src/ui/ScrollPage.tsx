// A vertical page that brings the control the remote focuses to its middle (a click never scrolls it). It keeps room
// for the focus ring (and a focused control's lift) on every side, which the scroll view would otherwise clip: a
// page's content is inset by at least that room (a `bleed` page only at its top and bottom), `fit` (a sheet, sized to
// its content up to the room it has) draws past its box by it. A page with `keep` comes back where the finger left it
// when the shell remounts it (a theme change).
import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type StyleProp,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ViewStyle,
} from 'react-native';
import { EntryContext } from '../nav';
import { RevealContext, type Measurable } from './press';
import { useUi, type Ui } from './theme';
import { glides } from './reveal';

/** The room a focused control needs around it: its ring, the ring's gap and its lift. */
export const ringRoom = (u: Ui): number => u.focusRoom + 2;
/** That room above a list's first item and below its last (a list's header and footer). */
export function RingSpace(): ReactElement {
  return <View style={{ height: ringRoom(useUi()) }} />;
}

/** The page's own scroll, for a row dragged to its edge (touch only: a TV page does not track its offset). */
export interface PageScroll {
  /** Scrolls by `dy` px within the content; returns how far it went. */
  by(dy: number): number;
  /** The finger's scrolling off (`true`, while a row is carried: the finger moves the row alone) or back on; `by`
   *  scrolls either way. */
  lock(on: boolean): void;
}
export const PageScrollContext = createContext<PageScroll | undefined>(undefined);

/** Where the `keep` pages were, by nav entry and id. */
const offsets = new Map<string, number>();

export function ScrollPage({
  children,
  contentStyle,
  style,
  fit,
  keep,
  keepTop,
  bleed,
  peek,
  testID,
}: {
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  fit?: boolean;
  /** The page's id in its screen: its offset outlives a remount of the screen (the shell remounts every screen when
   *  the theme changes, as a switch on that very page does), not the screen's entry (a page opened again starts at
   *  the top). */
  keep?: string;
  /** The page stays at its top while the focused control fits in view there (a header with no control stays in
   *  view); else the control comes to the middle. */
  keepTop?: boolean;
  /** The content runs from edge to edge. Its blocks keep their own room for the ring at the sides (a row's inset, a
   *  block's gutter). Only the top and bottom are floored at the ring room. */
  bleed?: boolean;
  /** A `fit` list of rows this tall (with their gap): when they do not all fit, it is cut through the middle of its last
   *  row shown, so the remote's user sees there is more below before pressing Down. */
  peek?: number;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const entry = useContext(EntryContext);
  const id = keep === undefined ? undefined : `${entry}:${keep}`;
  const start = useRef(id ? (offsets.get(id) ?? 0) : 0).current;
  // contentOffset places it before the first frame on iOS and Android; the web has no such prop.
  useLayoutEffect(() => {
    if (start) scroll.current?.scrollTo({ y: start, animated: false });
  }, []);
  // Touch screens know where the page is (a dragged row scrolls it); a TV page sends no scroll events.
  const at = useRef(start);
  const content = useRef(0);
  const note =
    id || !u.tv
      ? (e: NativeSyntheticEvent<NativeScrollEvent>) => {
          at.current = e.nativeEvent.contentOffset.y;
          if (id) offsets.set(id, at.current);
        }
      : undefined;
  const pad = ringRoom(u);
  const scroll = useRef<ScrollViewInstance>(null);
  const body = useRef<HostInstance>(null);
  const height = useRef(0);
  /** A control focused before the page knew its height (the first focus of a page): revealed on the first layout. */
  const pending = useRef<Measurable | undefined>(undefined);
  const [locked, lock] = useState(false);
  const [cut, setCut] = useState<number>();
  // A new screen size (a rotation, a resized window) gives it another room: measured again uncut.
  const room = `${u.width}x${u.height}`;
  const [cutFor, setCutFor] = useState(room);
  if (cutFor !== room) {
    setCutFor(room);
    setCut(undefined);
  }
  /** Once both sizes are known: the room it was given, cut to whole rows and a half. */
  const fitCut = (): void => {
    if (!peek || cut !== undefined || !height.current || content.current <= height.current) return;
    const rows = Math.floor((height.current - pad - peek / 2) / peek);
    if (rows > 0) setCut(pad + rows * peek + peek / 2);
  };
  const pageScroll = useMemo<PageScroll>(
    () => ({
      by(dy) {
        const y = Math.max(0, Math.min(content.current - height.current, at.current + dy));
        const went = y - at.current;
        if (!went) return 0;
        at.current = y;
        scroll.current?.scrollTo({ y, animated: false });
        return went;
      },
      lock,
    }),
    [],
  );
  const reveal = useCallback(
    (node: Measurable, at = 0.5) => {
      if (!height.current || !body.current) {
        pending.current = node;
        return;
      }
      node.measureLayout(
        body.current,
        (_x, top, _w, h) => {
          const fits = keepTop && top + h + pad <= height.current;
          scroll.current?.scrollTo({
            y: fits ? 0 : Math.max(0, top + h / 2 - height.current * at),
            animated: glides(),
          });
        },
        () => undefined,
      );
    },
    [keepTop, pad],
  );
  return (
    <ScrollView
      ref={scroll}
      style={[fit ? { flexGrow: 0, flexShrink: 1, margin: -pad } : { flex: 1 }, cut ? { maxHeight: cut } : null, style]}
      testID={testID}
      onScroll={note}
      onScrollEndDrag={note}
      onMomentumScrollEnd={note}
      scrollEventThrottle={note ? 100 : undefined}
      // Only a kept page starts below its top.
      contentOffset={start ? { x: 0, y: start } : undefined}
      // A tap on a button while the keyboard is open presses it, instead of only closing the keyboard.
      keyboardShouldPersistTaps="handled"
      scrollEnabled={!locked}
      onContentSizeChange={(_w, h) => {
        content.current = h;
        fitCut();
      }}
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
        fitCut();
        const node = pending.current;
        pending.current = undefined;
        if (node) reveal(node);
      }}
    >
      <RevealContext.Provider value={reveal}>
        <PageScrollContext.Provider value={pageScroll}>
          <View ref={body} style={fit ? [{ padding: pad }, contentStyle] : inset(contentStyle, pad, bleed)}>
            {children}
          </View>
        </PageScrollContext.Provider>
      </RevealContext.Provider>
    </ScrollView>
  );
}

/** `style` with each side's padding at least `pad` (`bleed`: only the top and bottom). */
function inset(style: StyleProp<ViewStyle>, pad: number, bleed?: boolean): ViewStyle {
  const s = StyleSheet.flatten(style) ?? {};
  const side = (own: ViewStyle['padding']): number => Math.max(typeof own === 'number' ? own : 0, pad);
  const ends = {
    ...s,
    paddingTop: side(s.paddingTop ?? s.paddingVertical ?? s.padding),
    paddingBottom: side(s.paddingBottom ?? s.paddingVertical ?? s.padding),
  };
  if (bleed) return ends;
  return {
    ...ends,
    paddingLeft: side(s.paddingLeft ?? s.paddingStart ?? s.paddingHorizontal ?? s.padding),
    paddingRight: side(s.paddingRight ?? s.paddingEnd ?? s.paddingHorizontal ?? s.padding),
  };
}
