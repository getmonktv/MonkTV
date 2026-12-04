// Overlays render here, above the screen, the menu and the video: a sheet or a dialog covers the tab bar and takes
// every touch. A screen mounts <Portal> where it wants the overlay; the shell mounts <LayerHost> once. The layer pads its
// bottom by the keyboard (KeyboardAvoidingView), so a dialog re-centres above it and a bottom sheet sits on it.
import { Fragment, useLayoutEffect, useState, type ReactElement, type ReactNode } from 'react';
import { KeyboardAvoidingView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from 'zustand';
import { LayerContext } from '../nav/keys';
import { platform } from '../platform';
import { createStore } from 'zustand/vanilla';

interface Item {
  id: number;
  node: ReactNode;
}
const layer = createStore<{ items: readonly Item[] }>(() => ({ items: [] }));
let lastId = 0;

/** Renders `children` in the layer, above everything, in mount order (the newest on top). React context does not cross
 *  it: what the overlay needs (its focus container, a scroll page's reveal) it provides itself. Its key handlers come
 *  before every screen's (nav/keys.ts). */
export function Portal({ children }: { children: ReactNode }): null {
  const [id] = useState(() => ++lastId);
  useLayoutEffect(() => {
    const items = layer.getState().items;
    const i = items.findIndex((x) => x.id === id);
    const item = { id, node: children };
    layer.setState({ items: i < 0 ? items.concat([item]) : items.map((x) => (x.id === id ? item : x)) });
  }, [id, children]);
  useLayoutEffect(
    () => () => {
      layer.setState({ items: layer.getState().items.filter((x) => x.id !== id) });
    },
    [id],
  );
  return null;
}

/** Whether a sheet, a dialog or another overlay is open. */
export function useLayerOpen(): boolean {
  return useStore(layer, (s) => s.items.length > 0);
}

const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 30 } as const;
const NO_HIT = { pointerEvents: 'box-none' } as const;

/** Once, in the shell, after the menu: nothing while no overlay is open. Its frame fills the screen, and every overlay
 *  keeps clear of the home indicator itself (insets.bottom). The keyboard covers that strip too, so the padding is the
 *  keyboard less the strip: a sheet's button sits on the keyboard, not 34 pt above it. */
export function LayerHost(): ReactElement | null {
  const items = useStore(layer, (s) => s.items);
  const insets = useSafeAreaInsets();
  if (!items.length) return null;
  return (
    <KeyboardAvoidingView
      enabled={!platform.keyboardOverlay}
      behavior="padding"
      keyboardVerticalOffset={-insets.bottom}
      style={[FILL, NO_HIT]}
    >
      {/* In flow, so the keyboard padding shrinks it; the overlays fill it. */}
      <View style={[{ flex: 1 }, NO_HIT]}>
        <LayerContext.Provider value={true}>
          {items.map((x) => (
            <Fragment key={x.id}>{x.node}</Fragment>
          ))}
        </LayerContext.Provider>
      </View>
    </KeyboardAvoidingView>
  );
}
