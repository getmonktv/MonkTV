// Short messages at the bottom of the screen (docs/design.md › Toast): a surface pill with its line edge. `toast(text,
// tone)` from anywhere; the shell renders them. A success carries the small monk Awake, an error One eye open with
// the Stone Play, `still` (nothing to play, not an error) Still with the red Play; an info toast carries no mark. `tip`
// is a one-time hint: labelled as one, and a line under it empties until it goes.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { Icon } from './Icon';
import { Mark, type Mood } from './Mark';
import { MotionView, useFrom, useTo } from './motion';
import { color, themed, useUi, type Ui } from './theme';
import { Text } from './Text';

export interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone | 'tip';
  /** A tip's label ("Tip"). */
  label?: string;
  /** How long it stays. */
  ms: number;
  /** Its time is up: fading out. */
  leaving?: boolean;
}
/** A message's exit. */
const EXIT_MS = 200;

const store = createStore<{ items: ToastItem[] }>(() => ({ items: [] }));
let seq = 0;
const SHOW_MS = 4000;
/** A tip's line moves this often. */
const STEP_MS = 300;

export type ToastTone = 'info' | 'success' | 'error' | 'still';
const MOOD: Record<ToastTone, Mood | undefined> = {
  info: undefined,
  success: 'awake',
  error: 'one-eye-open',
  still: 'still',
};

export function toast(text: string, tone: ToastTone = 'info'): void {
  show({ text, tone, ms: SHOW_MS });
}

/** A one-time hint, read rather than glanced at: it stays `ms`. */
export function tip(label: string, text: string, ms: number): void {
  show({ text, tone: 'tip', label, ms });
}

function show(item: Omit<ToastItem, 'id'>): void {
  const id = ++seq;
  // The same message twice in a row shows once.
  const items = store.getState().items.filter((t) => t.text !== item.text);
  store.setState({ items: items.concat([{ ...item, id }]).slice(-3) });
  setTimeout(() => {
    store.setState((s) => ({ items: s.items.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
    setTimeout(() => store.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), EXIT_MS);
  }, item.ms);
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
    borderRadius: u.radius.panel,
    backgroundColor: color.stone,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  tip: {
    flexDirection: 'column' as const,
    alignItems: 'stretch' as const,
    borderColor: color.line2,
  },
  tipHead: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: u.stacked ? 4 : u.px(6) },
  tipLabel: { marginLeft: u.stacked ? 6 : u.px(10) },
  track: {
    height: u.stacked ? 3 : u.px(5),
    marginTop: u.stacked ? 10 : u.px(16),
    borderRadius: 99,
    overflow: 'hidden' as const,
    backgroundColor: color.line2,
  },
  bar: { flex: 1, backgroundColor: color.bone },
  mark: u.stacked ? 29 : u.px(48),
  markGap: { marginRight: u.stacked ? 10 : u.px(16), marginLeft: u.stacked ? -6 : -u.px(12) },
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
  const exit = useTo({ opacity: item.leaving ? 0 : 1 }, EXIT_MS);
  return (
    <MotionView style={exit as object}>
      {item.tone === 'tip' ? (
        <Tip item={item} u={u} enter={enter} />
      ) : (
        <MotionView style={[st.toast, enter as object]}>
          {MOOD[item.tone] ? (
            <View style={st.markGap}>
              <Mark mood={MOOD[item.tone]!} size={st.mark} small />
            </View>
          ) : null}
          <Text variant="body" style={{ flexShrink: 1 }}>
            {item.text}
          </Text>
        </MotionView>
      )}
    </MotionView>
  );
}

/** A tip: the bulb and its label over the text, and under it a line that empties until it goes. */
function Tip({ item, u, enter }: { item: ToastItem; u: Ui; enter: unknown }): ReactElement {
  const st = styles(u);
  const [width, setWidth] = useState(0);
  // The kit's moves last at most 300 ms: the line slides out to the left in steps of that length, the tip's time over.
  const [gone, setGone] = useState(0);
  useEffect(() => {
    const start = Date.now();
    const t = setInterval(() => setGone(Math.min(1, (Date.now() - start) / item.ms)), STEP_MS);
    return () => clearInterval(t);
  }, []);
  const drain = useTo({ x: -width * gone }, STEP_MS);
  return (
    <MotionView style={[st.toast, st.tip, enter as object]} testID="toast-tip">
      <View style={st.tipHead}>
        <Icon name="tip" size={u.stacked ? 16 : u.px(24)} color={color.bone} />
        <Text variant="label" style={st.tipLabel}>
          {item.label}
        </Text>
      </View>
      <Text variant="body">{item.text}</Text>
      <View style={st.track} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <MotionView style={[st.bar, drain as object]} />
      </View>
    </MotionView>
  );
}
