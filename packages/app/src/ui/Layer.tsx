// Overlays render here, above the screen, the menu and the video: a sheet or a dialog covers the tab bar and takes
// every touch. A screen mounts <Portal> where it wants the overlay; the shell mounts <LayerHost> once. The layer pads its
// bottom by the keyboard (KeyboardRoom), so a dialog re-centres above it and a bottom sheet sits on it. An
// overlay that closes fades out for EXIT_MS, or plays its own exit (a sheet slides off), taking no key, touch or focus
// meanwhile; nothing waits for it.
import { useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KeyboardAvoidingView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { LayerContext, LeavingContext, useLatest } from '../nav/keys';
import { animation, platform } from '../platform';
import { MotionView, useTo } from './motion';
import { createStore } from 'zustand/vanilla';

interface Item {
  id: number;
  node: ReactNode;
  /** Closed: leaving, then gone. */
  leaving?: boolean;
  /** It plays its own exit (LeavingContext) instead of the layer's fade. */
  own: boolean;
}
/** How long an overlay's exit takes (a sheet or menu closing). */
const EXIT_MS = 150;
const layer = createStore<{ items: readonly Item[] }>(() => ({ items: [] }));
let lastId = 0;

/** Renders `children` in the layer, above everything, in mount order (the newest on top). React context does not cross
 *  it: what the overlay needs (its focus container, a scroll page's reveal) it provides itself. Its key handlers come
 *  before every screen's (nav/keys.ts). Once it unmounts the layer fades it out for EXIT_MS; with `exitMs` the overlay
 *  plays its own exit for that long instead, told by LeavingContext (a sheet slides off). */
export function Portal({ children, exitMs }: { children: ReactNode; exitMs?: number }): null {
  const [id] = useState(() => ++lastId);
  const own = exitMs !== undefined;
  useLayoutEffect(() => {
    const items = layer.getState().items;
    const i = items.findIndex((x) => x.id === id);
    const item = { id, node: children, own };
    layer.setState({ items: i < 0 ? items.concat([item]) : items.map((x) => (x.id === id ? item : x)) });
  }, [id, children, own]);
  const ms = useLatest(exitMs ?? EXIT_MS);
  useLayoutEffect(
    () => () => {
      const drop = (): void => layer.setState({ items: layer.getState().items.filter((x) => x.id !== id) });
      if (!animation.on) return drop();
      layer.setState({ items: layer.getState().items.map((x) => (x.id === id ? { ...x, leaving: true } : x)) });
      setTimeout(drop, ms.current);
    },
    [id],
  );
  return null;
}

/** Whether a sheet, a dialog or another overlay is open. */
export function useLayerOpen(): boolean {
  return useStore(layer, (s) => s.items.some((x) => !x.leaving));
}

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 30 } as const;
const NO_HIT = { pointerEvents: 'box-none' } as const;
const NONE = { pointerEvents: 'none' } as const;

/** One overlay; the same element while it shows and while it leaves, so its state stays. */
function LayerItem({ item }: { item: Item }): ReactElement {
  const leaving = !!item.leaving;
  // 1 from its mount (nothing animates), eased to 0 once it leaves, unless it plays its own exit.
  const fade = useTo({ opacity: leaving && !item.own ? 0 : 1 }, EXIT_MS);
  return (
    <MotionView style={[StyleSheet.absoluteFill, leaving ? NONE : NO_HIT, fade as object]}>
      <LeavingContext.Provider value={leaving}>{item.node}</LeavingContext.Provider>
    </MotionView>
  );
}

/** The room the system keyboard leaves: padded at the bottom by the keyboard less the home-indicator strip, which the
 *  keyboard also covers, so what sits at its bottom keeps clear of that strip itself (KeyBar: 12 + insets.bottom) and
 *  lands on the keyboard, not 34 pt above it. Off where the keyboard is a window of its own (platform.keyboardOverlay). */
export function KeyboardRoom({
  style,
  testID,
  children,
}: {
  style?: StyleProp<ViewStyle>;
  testID?: string;
  children: ReactNode;
}): ReactElement {
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView
      enabled={!platform.keyboardOverlay}
      behavior="padding"
      keyboardVerticalOffset={-insets.bottom}
      style={style}
      testID={testID}
    >
      {children}
    </KeyboardAvoidingView>
  );
}

/** Once, in the shell, after the menu: nothing while no overlay is open. Its frame fills the screen (a KeyboardRoom),
 *  and every overlay keeps clear of the home indicator itself. */
export function LayerHost(): ReactElement | null {
  const items = useStore(layer, (s) => s.items);
  if (!items.length) return null;
  return (
    <KeyboardRoom style={[FILL, NO_HIT]}>
      {/* In flow, so the keyboard padding shrinks it; the overlays fill it. */}
      <View style={[{ flex: 1 }, NO_HIT]}>
        <LayerContext.Provider value={true}>
          {items.map((x) => (
            <LayerItem key={x.id} item={x} />
          ))}
        </LayerContext.Provider>
      </View>
    </KeyboardRoom>
  );
}
