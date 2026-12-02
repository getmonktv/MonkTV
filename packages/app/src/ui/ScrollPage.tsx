// A vertical page that brings the control the remote focuses to its middle (a click never scrolls it). `fit`: it sizes
// to its content up to the room it has (a sheet), and keeps room for the focus ring on every side, which a scroll view
// would otherwise clip.
import { useCallback, useRef, type ReactElement, type ReactNode } from 'react';
import {
  ScrollView,
  View,
  type HostInstance,
  type ScrollViewInstance,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { RevealContext, type Measurable } from './press';
import { useUi } from './theme';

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
  const pad = u.ring + u.ringGap + u.lift + 2;
  const scroll = useRef<ScrollViewInstance>(null);
  const body = useRef<HostInstance>(null);
  const height = useRef(0);
  const reveal = useCallback((node: Measurable) => {
    if (!body.current) return;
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
      }}
    >
      <RevealContext.Provider value={reveal}>
        <View ref={body} style={[fit ? { padding: pad } : null, contentStyle]}>
          {children}
        </View>
      </RevealContext.Provider>
    </ScrollView>
  );
}
