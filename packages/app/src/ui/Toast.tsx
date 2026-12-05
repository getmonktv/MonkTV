// Short messages at the bottom of the screen. `toast(text)` from anywhere; the shell renders them.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { MotionView, useFrom } from './motion';
import { color, themed, useUi, veil, type Ui } from './theme';
import { Text } from './Text';

export interface ToastItem {
  id: number;
  text: string;
  tone: 'info' | 'error';
}

const store = createStore<{ items: ToastItem[] }>(() => ({ items: [] }));
let seq = 0;
const SHOW_MS = 4000;

export function toast(text: string, tone: ToastItem['tone'] = 'info'): void {
  const id = ++seq;
  // The same message twice in a row shows once.
  const items = store.getState().items.filter((t) => t.text !== text);
  store.setState({ items: items.concat([{ id, text, tone }]).slice(-3) });
  setTimeout(() => store.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), SHOW_MS);
}

const styles = themed((u) => ({
  box: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    alignItems: 'center' as const,
    zIndex: 30,
    pointerEvents: 'none' as const,
  },
  toast: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    maxWidth: u.stacked ? ('92%' as const) : u.px(1100),
    marginTop: u.stacked ? 8 : u.px(12),
    paddingVertical: u.stacked ? 10 : u.px(18),
    paddingHorizontal: u.stacked ? 16 : u.px(32),
    borderRadius: u.radius.control,
    backgroundColor: color.stone,
    borderWidth: 1,
    borderColor: veil(0.12),
  },
  dot: {
    width: u.stacked ? 8 : u.px(12),
    height: u.stacked ? 8 : u.px(12),
    borderRadius: 999,
    backgroundColor: color.ember,
    marginRight: u.stacked ? 10 : u.px(16),
  },
}));

export const Toasts = memo(function Toasts({ bottom }: { bottom: number }): ReactElement | null {
  const u = useUi();
  const st = styles(u);
  const items = useStore(store, (s) => s.items);
  if (!items.length) return null;
  return (
    <View style={[st.box, { bottom: bottom + (u.stacked ? 12 : u.px(48)) }]} accessibilityLiveRegion="polite">
      {items.map((t) => (
        <Toast key={t.id} item={t} u={u} />
      ))}
    </View>
  );
});

/** One message: it rises 12 pt and fades in. */
function Toast({ item, u }: { item: ToastItem; u: Ui }): ReactElement {
  const st = styles(u);
  const enter = useFrom({ y: 12, opacity: 0 }, 200);
  return (
    <MotionView style={[st.toast, enter as object]}>
      {item.tone === 'error' ? <View style={st.dot} /> : null}
      <Text variant="body">{item.text}</Text>
    </MotionView>
  );
}
