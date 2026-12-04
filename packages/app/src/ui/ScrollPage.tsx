// A vertical page that brings the control the remote focuses to its middle (a click never scrolls it). It keeps room
// for the focus ring (and a focused control's lift) on every side, which the scroll view would otherwise clip: a
// page's content is inset by at least that room, `fit` (a sheet, sized to its content up to the room it has) draws
// past its box by it.
import { useCallback, useRef, type ReactElement, type ReactNode } from 'react';
import {
  ScrollView,
  StyleSheet,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { RevealContext, type Measurable } from './press';
import { useUi, type Ui } from './theme';

/** The room a focused control needs around it: its ring, the ring's gap and its lift. */
export const ringRoom = (u: Ui): number => u.ring + u.ringGap + u.lift + 2;
/** That room above a list's first item and below its last (a list's header and footer). */
export function RingSpace(): ReactElement {
  return <View style={{ height: ringRoom(useUi()) }} />;
}

export function ScrollPage({
  children,
  contentStyle,
  style,
  fit,
  testID,
}: {
  children: ReactNode;
  contentStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  fit?: boolean;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const pad = ringRoom(u);
  const scroll = useRef<ScrollViewInstance>(null);
  const body = useRef<HostInstance>(null);
  const height = useRef(0);
  /** A control focused before the page knew its height (the first focus of a page): revealed on the first layout. */
  const pending = useRef<Measurable | undefined>(undefined);
  const reveal = useCallback((node: Measurable) => {
    if (!height.current || !body.current) {
      pending.current = node;
      return;
    }
    node.measureLayout(
      body.current,
      (_x, top, _w, h) => {
        scroll.current?.scrollTo({ y: Math.max(0, top + h / 2 - height.current / 2), animated: false });
      },
      () => undefined,
    );
  }, []);
  return (
    <ScrollView
      ref={scroll}
      style={[fit ? { flexGrow: 0, flexShrink: 1, margin: -pad } : { flex: 1 }, style]}
      testID={testID}
      // A tap on a button while the keyboard is open presses it, instead of only closing the keyboard.
      keyboardShouldPersistTaps="handled"
      onLayout={(e) => {
        height.current = e.nativeEvent.layout.height;
        const node = pending.current;
        pending.current = undefined;
        if (node) reveal(node);
      }}
    >
      <RevealContext.Provider value={reveal}>
        <View ref={body} style={fit ? [{ padding: pad }, contentStyle] : inset(contentStyle, pad)}>
          {children}
        </View>
      </RevealContext.Provider>
    </ScrollView>
  );
}

/** `style` with each side's padding at least `pad`. */
function inset(style: StyleProp<ViewStyle>, pad: number): ViewStyle {
  const s = StyleSheet.flatten(style) ?? {};
  const side = (own: ViewStyle['padding']): number => Math.max(typeof own === 'number' ? own : 0, pad);
  return {
    ...s,
    paddingTop: side(s.paddingTop ?? s.paddingVertical ?? s.padding),
    paddingBottom: side(s.paddingBottom ?? s.paddingVertical ?? s.padding),
    paddingLeft: side(s.paddingLeft ?? s.paddingStart ?? s.paddingHorizontal ?? s.padding),
    paddingRight: side(s.paddingRight ?? s.paddingEnd ?? s.paddingHorizontal ?? s.padding),
  };
}
