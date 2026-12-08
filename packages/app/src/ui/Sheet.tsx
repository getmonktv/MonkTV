// Overlays that hold the remote: a Sheet (bottom on phones, right side on wide screens) and a centered Dialog. Both
// render in the layer (over the tabs and the video), are focus boundaries, take the focus when they open and give it
// back to what had it when they close. They are modal: Back closes them, every other key stays with them (`pass` lets
// some go on to the screen below). On touch a sheet has a close button; on a phone that has sheets of its own (iOS,
// Android) it also has a grabber that drags it down to close, or closes it on a tap. They are drawn in the device's
// shapes and material (the surface with its line edge; the system's glass on iOS 26), enter with a short slide or zoom over a cover that fades (none on slow devices)
// and leave at once.
import { useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  FocusContext,
  getCurrentFocusKey,
  doesFocusableExist,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import type { Key } from '@monktv/platform/types';
import { animation, Surface } from '../platform';
import { useStrings } from '../i18n';
import { LeavingContext, useKey } from '../nav/keys';
import { shellStrings } from '../shell/strings';
import { IconButton } from './IconButton';
import { Mark, type Mood } from './Mark';
import { Portal } from './Layer';
import { MotionView, sheetEnd, useFrom } from './motion';
import { Pressable, leavingFocus } from './press';
import { color, motion, scheme, themed, useChrome, useUi } from './theme';
import { Text } from './Text';
import { ScrollPage } from './ScrollPage';

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0 };

/** Wide screens: the side sheet floats this far inside the screen. */
const sideInset = (u: { px(n: number): number }): number => u.px(24);

const styles = themed((u) => ({
  // A flat surface with its line edge (on a black page it would have no edge otherwise).
  side: {
    flex: 1,
    borderWidth: 1,
    borderColor: color.hairline,
    paddingHorizontal: u.px(48),
    paddingVertical: u.px(48),
  },
  bottom: { flexShrink: 1, borderTopWidth: 1, borderTopColor: color.hairline, padding: 20 },
  dialog: {
    alignSelf: 'center' as const,
    marginTop: 'auto' as const,
    marginBottom: 'auto' as const,
    width: u.stacked ? ('88%' as const) : u.px(860),
  },
  title: { marginBottom: u.size(12, 24) },
  actions: { marginTop: u.size(12, 24) },
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: u.size(12, 24) },
}));

interface OverlayProps {
  title?: string;
  children: ReactNode;
  onClose(): void;
  /** Focus key of the overlay. */
  focusKey: string;
  /** The child that takes the focus when it opens; else the first. */
  initialFocus?: string;
  /** Keys that go on to the screen below (CH± over the account dialog). Every other key stays here. */
  pass?: readonly Key[];
  testID?: string;
}

interface DialogProps extends OverlayProps {
  /** Wide screens: room for a form beside a list (the profile dialog, as ARVIO's). */
  wide?: boolean;
  /** The monk in its head, centred over a centred title (the app speaking: the account in use, leaving). */
  mark?: { mood: Mood; size: number };
  /** The dialog's buttons, under its content and outside its scroll: the main one stays in view above the keyboard
   *  however long the content is. */
  actions?: ReactNode;
}

interface SheetProps extends OverlayProps {
  /** 'full': from the status bar to the bottom on phones (a long list with a filter at the top); the side sheet
   *  elsewhere. Default: as tall as its content. */
  size?: 'auto' | 'full';
  /** A page inside the sheet (a language's subtitles): Back, and on touch an arrow before its title, do this; ✕, the
   *  cover and a drag still close the sheet. */
  onBack?(): void;
}

/** Where a closing overlay is giving the focus back, until the next frame. */
let handedTo: string | undefined;

function useOverlayFocus(p: OverlayProps & { onBack?(): void }) {
  const leaving = useContext(LeavingContext);
  const { ref, focusKey, focusSelf } = useFocusable({
    focusKey: p.focusKey,
    focusable: !leaving,
    isFocusBoundary: true,
    saveLastFocusedChild: true,
    preferredChildFocusKey: p.initialFocus,
  });
  const before = useRef<string | undefined>(undefined);
  // The focus goes back where it was once, as the overlay closes (its exit runs after).
  const restore = useCallback(() => {
    const to = before.current;
    before.current = undefined;
    if (!to || !doesFocusableExist(to) || leavingFocus.has(to)) return;
    handedTo = to;
    requestAnimationFrame(() => {
      if (handedTo === to) handedTo = undefined;
    });
    void setFocus(to);
  }, []);
  const initial = useRef(p.initialFocus);
  useEffect(() => {
    // An overlay that opens as another closes (a menu's choice asks a PIN) gives the focus back where that one would:
    // the focus has not moved there yet.
    before.current = handedTo ?? getCurrentFocusKey();
    // The child asked for may mount a few frames late (a list's rows): the focus waits for it, rather than going to
    // whatever is there first (norigin would pick by position, later, over the row's own focus).
    const want = initial.current;
    let raf = 0,
      n = 0;
    const tick = (): void => {
      if (want && doesFocusableExist(want)) void setFocus(want);
      else if (want && ++n < 30) raf = requestAnimationFrame(tick);
      else focusSelf();
    };
    if (want && !doesFocusableExist(want)) raf = requestAnimationFrame(tick);
    else focusSelf();
    return () => {
      cancelAnimationFrame(raf);
      restore();
    };
  }, [focusSelf, restore]);
  useEffect(() => {
    if (leaving) restore();
  }, [leaving, restore]);
  const close = useRef(p.onClose);
  close.current = p.onClose;
  const back = useRef(p.onBack ?? p.onClose);
  back.current = p.onBack ?? p.onClose;
  // Modal: Back closes it (or goes back from a page inside), every other key goes to the focus system (or on, for
  // `pass`).
  useKey((e) => {
    if (e.key === 'back') {
      if (e.type === 'down' && !e.repeat) back.current();
      return true;
    }
    return p.pass && p.pass.indexOf(e.key) >= 0 ? false : 'focus';
  });
  return { ref, focusKey, close };
}

/** The overlay's frame over the screen, on a cover that fades in (the panel enters on its own). */
/** The dimmed page under an overlay. `onPress`: a tap or click on it closes the overlay (a dialog's menu or
 *  question, as every phone's and desktop's do); the remote's Back does the same on a TV. */
function Cover({
  children,
  testID,
  center,
  onPress,
}: {
  children: ReactNode;
  testID?: string;
  center?: object;
  onPress?(): void;
}): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fadeMs);
  const t = useStrings(shellStrings);
  return (
    <View style={[FILL, center]} testID={testID}>
      <MotionView style={[FILL, { backgroundColor: color.cover, pointerEvents: 'none' }, enter as object]} />
      {onPress ? (
        <Pressable style={FILL} onPress={onPress} accessibilityLabel={t.close} focusable={false} testID="cover-close" />
      ) : null}
      {children}
    </View>
  );
}

function SheetBody(p: SheetProps): ReactElement {
  const u = useUi();
  const c = useChrome();
  const st = styles(u);
  // No fade on the panel: UIKit never draws a glass effect laid out inside a transparent view, so a sheet that faded in
  // from 0 stayed clear glass on iOS 26 and the list showed through its text. The cover under it fades.
  const enter = useFrom(u.stacked ? { y: 48 } : { x: 48 }, motion.enterMs);
  const insets = useSafeAreaInsets();
  const t = useStrings(shellStrings);
  const { ref, focusKey, close } = useOverlayFocus(p);
  const full = p.size === 'full';
  // Only phones that have sheets of their own drag them (iOS, Android); elsewhere ✕ and the cover close it.
  const drag = u.stacked && c.idiom !== 'plain';
  // iOS 26: an auto-height sheet floats inside the screen, glass all round.
  const float = u.stacked && !full && c.sheetInset > 0;
  const [height, setHeight] = useState(0);
  const pan = animation.usePan({ axis: 'y', size: height || u.height, decide: sheetEnd, done: () => close.current() });
  const r = c.sheetRadius;
  const maxHeight = u.height - insets.top - 24;
  const inset = sideInset(u);
  const frame = !u.stacked
    ? { position: 'absolute' as const, top: inset, right: inset, bottom: inset, width: u.px(720) }
    : float
      ? {
          position: 'absolute' as const,
          left: c.sheetInset,
          right: c.sheetInset,
          bottom: Math.max(c.sheetInset, insets.bottom - 26),
          maxHeight,
        }
      : {
          position: 'absolute' as const,
          left: 0,
          right: 0,
          bottom: 0,
          ...(full ? { top: insets.top } : { maxHeight }),
        };
  const box = !u.stacked
    ? [st.side, c.glass ? { borderWidth: 0 } : null, { borderRadius: r }]
    : [
        st.bottom,
        full ? { flex: 1 } : null,
        c.glass ? { borderTopWidth: 0 } : null,
        float
          ? { borderRadius: r }
          : { borderTopLeftRadius: r, borderTopRightRadius: r, paddingBottom: 20 + insets.bottom },
        drag ? { paddingTop: 0 } : null,
      ];
  const head = u.tv ? (
    p.title ? (
      <Text variant="title" style={st.title}>
        {p.title}
      </Text>
    ) : null
  ) : (
    <View style={st.head}>
      {p.onBack ? (
        <View style={{ marginRight: 12 }}>
          <IconButton
            icon="chevron-left"
            label={t.back}
            onPress={p.onBack}
            testID="sheet-back"
            size={44}
            focusable={false}
          />
        </View>
      ) : null}
      <Text variant="title" numberOfLines={2} style={{ flex: 1 }}>
        {p.title ?? ''}
      </Text>
      <IconButton icon="close" label={t.close} onPress={p.onClose} testID="sheet-close" size={44} focusable={false} />
    </View>
  );
  const g = c.grabber;
  return (
    <Cover testID={p.testID}>
      <Pressable style={{ flex: 1 }} onPress={p.onClose} accessibilityLabel={t.close} />
      <FocusContext.Provider value={focusKey}>
        <MotionView
          ref={ref}
          style={[frame, enter as object]}
          accessibilityRole="none"
          onLayout={drag ? (e: LayoutChangeEvent) => setHeight(e.nativeEvent.layout.height) : undefined}
        >
          {/* The view the finger moves (the panel above enters on its own). */}
          <MotionView
            style={[{ flexShrink: 1 }, full || !u.stacked ? { flex: 1 } : null, drag ? (pan.style as object) : null]}
            pointerEvents={pan.busy ? 'none' : undefined}
          >
            <Surface fill={c.colors.sheet} scheme={scheme()} tint={c.colors.sheetTint} style={box}>
              {drag ? (
                // The grabber and the title row take the drag; the list below keeps its own scroll.
                <View {...(pan.handlers as object)}>
                  <Pressable
                    onPress={p.onClose}
                    accessibilityRole="button"
                    accessibilityLabel={t.close}
                    accessibilityHint={t.sheetHint}
                    testID="sheet-grabber"
                    style={{ height: g.top * 2 + g.height, alignItems: 'center', paddingTop: g.top }}
                  >
                    <View
                      style={{
                        width: g.width,
                        height: g.height,
                        borderRadius: g.height / 2,
                        backgroundColor: color.line2,
                      }}
                    />
                  </Pressable>
                  {head}
                </View>
              ) : (
                head
              )}
              {p.children}
            </Surface>
          </MotionView>
        </MotionView>
      </FocusContext.Provider>
    </Cover>
  );
}

function DialogBody(p: DialogProps): ReactElement {
  const u = useUi();
  const c = useChrome();
  const st = styles(u);
  const insets = useSafeAreaInsets();
  const { ref, focusKey } = useOverlayFocus(p);
  // Zoom only, as the sheet: a glass panel must never start transparent.
  const enter = useFrom({ scale: 0.96 }, 200);
  return (
    // Centred in the safe area: clear of the notch, the home indicator and (the layer's padding) the keyboard.
    <Cover
      center={{ justifyContent: 'center', paddingTop: insets.top, paddingBottom: insets.bottom }}
      testID={p.testID}
      onPress={p.onClose}
    >
      <FocusContext.Provider value={focusKey}>
        {/* At most the room it has (above the keyboard too): what does not fit scrolls, never under the keyboard. */}
        <MotionView
          ref={ref}
          style={[
            st.dialog,
            p.wide && !u.stacked ? { width: u.px(1400) } : null,
            { flexShrink: 1, maxHeight: '100%' },
            enter as object,
          ]}
        >
          <Surface
            fill={c.colors.sheet}
            scheme={scheme()}
            tint={c.colors.sheetTint}
            style={[
              {
                flexShrink: 1,
                borderRadius: c.dialogRadius,
                padding: c.idiom === 'material' ? 24 : u.size(20, 48),
              },
              c.glass ? null : { borderWidth: 1, borderColor: color.hairline },
            ]}
          >
            {p.mark ? (
              <View style={{ alignItems: 'center', marginBottom: u.size(12, 24) }}>
                <Mark mood={p.mark.mood} size={p.mark.size} />
              </View>
            ) : null}
            {p.title ? (
              <Text variant="title" style={[st.title, p.mark ? { textAlign: 'center' } : null]}>
                {p.title}
              </Text>
            ) : null}
            <ScrollPage fit>{p.children}</ScrollPage>
            {p.actions ? <View style={st.actions}>{p.actions}</View> : null}
          </Surface>
        </MotionView>
      </FocusContext.Provider>
    </Cover>
  );
}

// In the layer: the bodies' focus belongs to it.
export const Sheet = (p: SheetProps): ReactElement => (
  <Portal>
    <SheetBody {...p} />
  </Portal>
);
export const Dialog = (p: DialogProps): ReactElement => (
  <Portal>
    <DialogBody {...p} />
  </Portal>
);
