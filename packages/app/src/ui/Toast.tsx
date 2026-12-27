// Short messages at the bottom of the screen (docs/design.md › Toast): a surface pill with its line edge. `toast(text,
// tone)` from anywhere; the shell renders them. A success carries the small monk Awake, an error One eye open with
// the Stone Play, `still` (nothing to play, not an error) Still with the red Play; an info toast carries no mark. A
// toast goes by itself and never takes a touch.
// A tip (docs/design.md › Told once) is a one-time hint a screen asks for while it is there (`wantTip`): one at a time,
// in the order asked, never while an overlay or the launch screen covers the app, under the toasts. It goes when
// closed (a tap or a swipe on it: it takes the touch, nothing under it gets it; a click; on a TV and with a keyboard the
// first key press, which still does its own job) or after TIP_S seconds on screen, its line draining to the left. Only
// then is it seen.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { SafeAreaView, type Edges } from 'react-native-safe-area-context';
import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import type { KeyEvent } from '@monktv/platform/types';
import { platform } from '../platform';
import { Icon } from './Icon';
import { useLayerOpen } from './Layer';
import { Mark, type Mood } from './Mark';
import { MotionView, useFrom, useTo } from './motion';
import { Pressable } from './press';
import { Progress } from './Progress';
import { color, pe, surface, themed, useUi, type Ui } from './theme';
import { Text } from './Text';

interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  /** Its time is up: fading out. */
  leaving?: boolean;
}
/** A message's exit, a tip's too. */
const EXIT_MS = 200;

/** `lift`: the height of a form's bar at the bottom of the screen, which messages stay above. */
const store = createStore<{ items: ToastItem[]; lift: number }>(() => ({ items: [], lift: 0 }));
export const liftToasts = (lift: number): void => store.setState({ lift });
let seq = 0;
const SHOW_MS = 4000;

export type ToastTone = 'info' | 'success' | 'error' | 'still';
const MOOD: Record<ToastTone, Mood | undefined> = {
  info: undefined,
  success: 'awake',
  error: 'one-eye-open',
  still: 'still',
};

export function toast(text: string, tone: ToastTone = 'info'): void {
  const id = ++seq;
  // The same message twice in a row shows once.
  const items = store.getState().items.filter((t) => t.text !== text);
  store.setState({ items: items.concat([{ id, text, tone }]).slice(-3) });
  setTimeout(() => {
    store.setState((s) => ({ items: s.items.map((t) => (t.id === id ? { ...t, leaving: true } : t)) }));
    setTimeout(() => store.setState((s) => ({ items: s.items.filter((t) => t.id !== id) })), EXIT_MS);
  }, SHOW_MS);
}

/** A one-time tip. */
export interface TipItem {
  /** One tip per id (the hint's). */
  id: string;
  text: string;
  /** For screen readers: what it is ("Tip") and what a press does ("Close"). */
  label: string;
  close: string;
  /** Closed, or its time on screen ran out: seen. */
  seen(): void;
}
interface Tips {
  /** Asked for, oldest first. */
  wanted: readonly TipItem[];
  /** Closed, fading out. */
  leaving?: TipItem;
}
export const tips = createStore<Tips>(() => ({ wanted: [] }));
/** A tip on screen goes by itself after this many seconds, counted while it shows: held under an
 *  overlay or withdrawn, it starts again in full the next time it shows. */
export const TIP_S = 8;
/** A key closes a tip only once it has shown this long: a press already on its way as the screen opened (a quick run
 *  of them) was no answer to it, and only does its own job. */
export const TIP_KEY_MS = 1000;

/** Asks for the tip `item` (the same id again: its new text, in its place). It shows after those asked before it and
 *  stays until closed. Returns the withdrawal, for when the screen that asked goes or no longer needs it: the tip goes
 *  at once, not seen, and shows the next time. */
export function wantTip(item: TipItem): () => void {
  const w = tips.getState().wanted;
  const at = w.findIndex((t) => t.id === item.id);
  tips.setState({ wanted: at < 0 ? w.concat([item]) : w.map((t, i) => (i === at ? item : t)) });
  return () => tips.setState((s) => ({ wanted: s.wanted.filter((t) => t !== item) }));
}

/** The tip `id` was closed or its time ran out: it is seen, and leaves for EXIT_MS before the next one comes. It leaves for that long
 *  with Animations off too (at once invisible): a browser's click after a tap, hit-tested once the finger is up, must
 *  still land on it, not on what is under it. */
export function closeTip(id: string): void {
  const s = tips.getState();
  const item = s.wanted.find((t) => t.id === id);
  if (!item) return;
  tips.setState({ wanted: s.wanted.filter((t) => t !== item), leaving: item });
  setTimeout(() => {
    if (tips.getState().leaving === item) tips.setState({ leaving: undefined });
  }, EXIT_MS);
  item.seen();
}

/** The tip on screen: the one leaving, else the first asked for, unless `held` (an overlay or the launch screen covers
 *  the app: it waits, and comes back with the app). */
export const tipShown = (s: Tips, held: boolean): TipItem | undefined => s.leaving ?? (held ? undefined : s.wanted[0]);

/** Closes the tip `id` at the first key press once it has shown TIP_KEY_MS (a held key's repeats aside); the key goes
 *  on to do its own job, Back included. Returns the unsubscribe. */
export function closeOnKey(
  id: string,
  watch: (w: (e: KeyEvent) => void) => () => void = (w) => platform.watchKeys(w),
  now: () => number = Date.now,
): () => void {
  const from = now() + TIP_KEY_MS;
  const off = watch((e) => {
    if (e.type !== 'down' || e.repeat || now() < from) return;
    off();
    closeTip(id);
  });
  return off;
}

/** The box keeps inside the safe area's sides, so the cards' widths are of the safe width (a phone in landscape over
 *  the player: the Dynamic Island, a cutout, a navigation bar). */
const SIDES: Edges = ['left', 'right'];

const styles = themed((u) => ({
  box: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    alignItems: 'center' as const,
    zIndex: 30,
  },
  /** A message's slot, a child of the box: its 92 % is of the safe width. On the card inside, a share of a parent that
   *  takes its own width from the card wrapped short messages ("Added · 1st in Play order") on two lines. */
  slot: { maxWidth: u.stacked ? ('92%' as const) : u.px(1100) },
  toast: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    marginTop: u.size(8, 12),
    paddingVertical: u.size(10, 18),
    paddingHorizontal: u.size(16, 32),
    borderRadius: u.radius.panel,
    ...surface(),
  },
  /** The tip's row of the box, the touch passing beside the card: the card is centred in it. */
  tipRow: { alignSelf: 'stretch' as const, alignItems: 'center' as const },
  tip: {
    justifyContent: 'center' as const,
    ...(u.stacked ? { width: '92%' as const, maxWidth: 480 } : { maxWidth: u.px(1100) }),
    marginTop: u.size(8, 12),
    minHeight: u.size(52, 88),
    paddingVertical: u.size(12, 20),
    paddingLeft: u.size(16, 28),
    paddingRight: u.size(14, 24),
    borderRadius: u.radius.panel,
    backgroundColor: color.stone,
    borderWidth: 1,
    borderColor: color.line2,
  },
  tipBody: { flexDirection: 'row' as const, alignItems: 'center' as const, alignSelf: 'stretch' as const },
  /** The draining line, inside the card's padding at its foot. */
  tipLine: { position: 'absolute' as const, left: u.size(16, 28), right: u.size(14, 24), bottom: u.size(6, 10) },
  tipText: { flexShrink: 1, flexGrow: 1, marginHorizontal: u.size(12, 20) },
  bulb: u.size(20, 30),
  x: u.size(18, 26),
  mark: u.size(29, 48),
  markGap: { marginRight: u.size(10, 16), marginLeft: u.stacked ? -6 : -u.px(12) },
}));

/** Once, in the shell, above the layer. `hold`: the launch screen covers the app (a tip waits for it). */
export const Toasts = memo(function Toasts({ bottom, hold }: { bottom: number; hold: boolean }): ReactElement | null {
  const u = useUi();
  const st = styles(u);
  const items = useStore(store, (s) => s.items);
  const lift = useStore(store, (s) => s.lift);
  const covered = useLayerOpen();
  const t = useStore(tips);
  const tip = tipShown(t, hold || covered);
  const leaving = !!tip && tip === t.leaving;
  // Keys close it where the remote or a keyboard moves the focus: a TV, the web and the desktop.
  const keys = u.tv || !!platform.mouse;
  const open = tip && !leaving ? tip.id : undefined;
  useEffect(() => (open && keys ? closeOnKey(open) : undefined), [open, keys]);
  if (!items.length && !tip) return null;
  return (
    <SafeAreaView
      edges={SIDES}
      style={[pe.boxNone, st.box, { bottom: Math.max(bottom, lift) + u.size(12, 48) }]}
      accessibilityLiveRegion="polite"
    >
      {items.map((x) => (
        <Toast key={x.id} item={x} u={u} />
      ))}
      {tip ? <Tip key={tip.id} item={tip} leaving={leaving} u={u} /> : null}
    </SafeAreaView>
  );
});

/** One message: it rises 12 pt and fades in. */
function Toast({ item, u }: { item: ToastItem; u: Ui }): ReactElement {
  const st = styles(u);
  const enter = useFrom({ y: 12, opacity: 0 }, 200);
  const exit = useTo({ opacity: item.leaving ? 0 : 1 }, EXIT_MS);
  return (
    <MotionView style={[pe.none, st.slot, exit as object]}>
      <MotionView style={[st.toast, enter as object]}>
        {MOOD[item.tone] ? (
          <View style={st.markGap}>
            <Mark mood={MOOD[item.tone]!} size={st.mark} />
          </View>
        ) : null}
        <Text variant="body" style={{ flexShrink: 1 }}>
          {item.text}
        </Text>
      </MotionView>
    </MotionView>
  );
}

/** Seconds left of a tip on screen, from TIP_S, down once a second while `on`; at 0 `done` runs once. */
export function useTipTime(on: boolean, done: () => void): number {
  const [left, setLeft] = useState(TIP_S);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setLeft((n) => Math.max(0, n - 1)), 1000);
    return () => clearInterval(id);
  }, [on]);
  useEffect(() => {
    if (on && left === 0) done();
  }, [on, left, done]);
  return left;
}

/** A tip: a card with the bulb, the text and the ✕, its line draining to the left as its time runs out. All of it is
 *  the button that closes it, at the finger's release wherever it went (a swipe down). It rises as a toast does and
 *  leaves sliding 12 pt down as it fades; leaving, it still takes the touch, so a tap's late click (the web) reaches
 *  nothing under it. */
function Tip({ item, leaving, u }: { item: TipItem; leaving: boolean; u: Ui }): ReactElement {
  const st = styles(u);
  const enter = useFrom({ y: 12, opacity: 0 }, 200);
  const exit = useTo({ y: leaving ? 12 : 0, opacity: leaving ? 0 : 1 }, EXIT_MS);
  const close = (): void => closeTip(item.id);
  const left = useTipTime(!leaving, close);
  return (
    <MotionView style={[pe.boxNone, st.tipRow, exit as object]}>
      <MotionView style={[pe.boxNone, st.tipRow, enter as object]}>
        <Pressable
          onPress={close}
          onPressOut={close}
          accessibilityRole="button"
          accessibilityLabel={`${item.label}. ${item.text}`}
          accessibilityHint={item.close}
          testID="toast-tip"
          style={st.tip}
        >
          <View style={st.tipBody}>
            <Icon name="tip" size={st.bulb} color={color.bone} />
            <Text variant="body" style={st.tipText}>
              {item.text}
            </Text>
            <Icon name="close" size={st.x} color={color.ash} />
          </View>
          <View style={[pe.none, st.tipLine]} testID="toast-tip-time">
            <Progress value={left / TIP_S} height={2} />
          </View>
        </Pressable>
      </MotionView>
    </MotionView>
  );
}
