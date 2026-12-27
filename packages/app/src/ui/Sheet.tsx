// Overlays that hold the remote: a Sheet (bottom on phones, right side on wide screens) and a centered Dialog. Both
// render in the layer (over the tabs and the video), are focus boundaries, take the focus when they open and give it
// back to what had it when they close. They are modal: Back closes them, every other key stays with them (`pass` lets
// some go on to the screen below). On touch a sheet has a close button; on a phone that has sheets of its own (iOS,
// Android) it also has a grabber that drags it down to close, or closes it on a tap. They are drawn in the device's
// shapes and material (the surface with its line edge; the system's glass on iOS 26) over a cover that fades. A sheet
// slides in from below the screen (wide screens: from the right edge) and slides off it as it closes; a dialog zooms in
// and fades out (docs/motion.md › Sheets and dialogs; none with animations off or on slow devices). Every panel stays
// inside the safe area, clear of the notch, the Dynamic Island, the home indicator and a cutout or navigation bar on
// either side (a phone over the landscape player): the cover lays it out in a SafeAreaView, and a phone's sheet, whose
// surface runs to the screen's edges, keeps its content in one.
import { useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { SafeAreaView, useSafeAreaInsets, type Edges } from 'react-native-safe-area-context';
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
import { LeavingContext, useKey, useLatest } from '../nav/keys';
import { shellStrings } from '../shell/strings';
import { Icon, type IconName } from './Icon';
import { IconButton } from './IconButton';
import { Mark, type Mood } from './Mark';
import { Portal } from './Layer';
import { MotionView, sheetAt, sheetDrop, sheetEnd, useFrom, useTo } from './motion';
import { Pressable, leavingFocus } from './press';
import { color, motion, pe, scheme, themed, useChrome, useUi } from './theme';
import { Text } from './Text';
import { ScrollPage } from './ScrollPage';

const NO_HIT = { pointerEvents: 'none' as const };
const DIALOG_ROOM = { justifyContent: 'center' as const };
/** The cover's room: a dialog and a side sheet keep inside every edge of the safe area; a phone's sheet only below its
 *  top (its surface runs to the other edges, SHEET_CONTENT keeps what is on it inside). */
const ALL: Edges = ['top', 'right', 'bottom', 'left'];
const TOP: Edges = ['top'];
/** A phone's sheet content: its own 20 or the inset, whichever is wider, on the sides (landscape over the player:
 *  the Dynamic Island, a cutout, a navigation bar), and clear of the home indicator below. */
const SHEET_CONTENT: Edges = { left: 'maximum', right: 'maximum', bottom: 'additive' };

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
  bottom: { flexShrink: 1, borderTopWidth: 1, borderTopColor: color.hairline },
  dialog: {
    alignSelf: 'center' as const,
    marginTop: 'auto' as const,
    marginBottom: 'auto' as const,
    width: u.stacked ? ('88%' as const) : u.px(860),
    maxWidth: u.stacked ? 480 : undefined,
  },
  title: { marginBottom: u.size(12, 24) },
  actions: { marginTop: u.size(12, 24) },
  head: { flexDirection: 'row' as const, alignItems: 'center' as const, marginBottom: u.size(12, 24) },
}));

export interface OverlayProps {
  title?: string;
  /** Under the title, what it acts on when that is one thing ("For S2 E5 · Pilot", the title a list adds). */
  subtitle?: string;
  children: ReactNode;
  onClose(): void;
  /** Focus key of the overlay. */
  focusKey: string;
  /** The child that takes the focus when it opens; else the first. */
  initialFocus?: string;
  /** Keys that go on to the screen below (CH± over the account dialog). Every other key stays here. */
  pass?: readonly Key[];
  /** The overlay over the screen; a sheet's panel is `<testID>-panel`. */
  testID?: string;
}

interface DialogProps extends OverlayProps {
  /** Wide screens: room for a form beside a list (the profile dialog). */
  wide?: boolean;
  /** The monk in its head, centred over a centred title (the app speaking: the account in use, leaving). */
  mark?: { mood: Mood; size: number };
  /** The dialog's buttons, under its content and outside its scroll: the main one stays in view above the keyboard
   *  however long the content is. */
  actions?: ReactNode;
  /** Its content is rows this tall (with their gap): too many to fit are cut through the middle of the last one shown
   *  (ScrollPage's `peek`). */
  peek?: number;
}

interface SheetProps extends OverlayProps {
  /** 'full': from the status bar to the bottom on phones (a long list with a filter at the top); the side sheet
   *  elsewhere. Default: as tall as its content. */
  size?: 'auto' | 'full';
  /** A page inside the sheet (a language's subtitles): Back, and on touch an arrow before its title, do this; ✕, the
   *  cover and a drag still close the sheet. */
  onBack?(): void;
  /** Over the playing video: on wide screens and TVs, where the panel is opaque, the cover stays clear so the picture
   *  shows what a choice does (its fit, the subtitles' look). It still closes the sheet when pressed. */
  overVideo?: boolean;
  /** The icon of the button that opens it, before the title. */
  icon?: IconName;
}

/** The line under an overlay's title. */
function Subtitle({ text, testID }: { text: string; testID?: string }): ReactElement {
  const u = useUi();
  return (
    <Text
      variant="body"
      tone="ash"
      numberOfLines={2}
      style={{ marginTop: u.size(-6, -12), marginBottom: u.size(12, 24) }}
      testID={testID ? `${testID}-subtitle` : undefined}
    >
      {text}
    </Text>
  );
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
  const close = useLatest(p.onClose);
  const back = useLatest(p.onBack ?? p.onClose);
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

/** The overlay's frame over the screen, on the dimmed page, which fades in (the panel enters on its own). The panel is
 *  laid out in its room, the screen less the safe area's `edges` (react-native-safe-area-context's SafeAreaView, which
 *  follows a rotation in the same layout pass) and the room's own padding. `fades`: it also fades out as the overlay
 *  leaves (a sheet's own exit; the layer fades a dialog whole). A tap or click on it closes the overlay (`onPress`), as
 *  every phone's and desktop's do; the remote's Back does the same on a TV. */
function Cover({
  children,
  testID,
  edges,
  room,
  fades,
  clear,
  onPress,
}: {
  children: ReactNode;
  testID?: string;
  edges: Edges;
  room: object;
  fades?: boolean;
  clear?: boolean;
  onPress(): void;
}): ReactElement {
  const enter = useFrom({ opacity: 0 }, motion.fadeMs);
  const leaving = useContext(LeavingContext);
  const leave = useTo({ opacity: fades && leaving ? 0 : 1 }, motion.exitMs);
  const t = useStrings(shellStrings);
  return (
    <View style={StyleSheet.absoluteFill} testID={testID}>
      <MotionView style={[StyleSheet.absoluteFill, NO_HIT, leave as object]}>
        {clear ? null : (
          <MotionView style={[StyleSheet.absoluteFill, { backgroundColor: color.cover }, enter as object]} />
        )}
      </MotionView>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onPress}
        accessibilityLabel={t.close}
        focusable={false}
        testID="cover-close"
      />
      <SafeAreaView edges={edges} style={[StyleSheet.absoluteFill, pe.boxNone, room]}>
        {children}
      </SafeAreaView>
    </View>
  );
}

function SheetBody(p: SheetProps): ReactElement {
  const u = useUi();
  const c = useChrome();
  const st = styles(u);
  const insets = useSafeAreaInsets();
  const t = useStrings(shellStrings);
  const { ref, focusKey, close } = useOverlayFocus(p);
  const leaving = useContext(LeavingContext);
  const full = p.size === 'full';
  // Only phones that have sheets of their own drag them (iOS, Android); elsewhere ✕ and the cover close it.
  const drag = u.stacked && c.idiom !== 'plain';
  // Where the panel sits on the screen (phones), once laid out: its top and height.
  const [at, setAt] = useState({ top: 0, height: 0 });
  const pan = animation.usePan({
    axis: 'y',
    size: at.height || u.height,
    decide: sheetEnd,
    done: () => close.current(),
  });
  const r = c.sheetRadius;
  const inset = sideInset(u);
  // It slides in from fully off the screen, below it (a screen's height: it is not measured yet) or past the right
  // edge, taken once as it opens: on the web a keyboard or a resized window changes the screen's size, and a new start
  // would play the slide-in again. It leaves fully off (sheetDrop; wide screens: past the right edge). No fade on the
  // panel as it enters: UIKit never draws a glass effect laid out inside a transparent view, so a sheet that faded in
  // from 0 stayed clear glass on iOS 26. A drag that closed it has already taken it off (the view the finger moves), so
  // its slide goes on from there.
  const [from] = useState(() => (u.stacked ? { y: u.height } : { x: u.px(720) + inset + insets.right }));
  const away = u.stacked ? sheetDrop(at.top, at.height, u.height) : u.px(720) + inset + insets.right;
  const enter = useFrom(from, motion.enterMs);
  const leave = useTo(sheetAt(u.stacked, away, leaving, animation.reduced), motion.exitMs, 'exit');
  // Phones (stacked): on the left, right and bottom edges, rounded only at the top, its content in the safe area
  // (glass too: no floating sheet); 'full' from the status bar down, else at most up to 24 below it (the room's top,
  // which a keyboard pushes down too). Wide screens (tablets included) and TVs: a panel inside the right edge, inside
  // the safe area.
  const room = u.stacked
    ? { justifyContent: 'flex-end' as const, paddingTop: full ? 0 : 24 }
    : { alignItems: 'flex-end' as const, padding: inset };
  // On a tablet held upright it is no wider than a line of text reads well, in the middle.
  const frame = u.stacked
    ? {
        ...(full ? { flex: 1 } : { flexShrink: 1 }),
        width: '100%' as const,
        maxWidth: 640,
        alignSelf: 'center' as const,
      }
    : { flex: 1, width: u.px(720) };
  const box = !u.stacked
    ? [st.side, c.glass ? { borderWidth: 0 } : null, { borderRadius: r }]
    : [
        st.bottom,
        full ? { flex: 1 } : null,
        c.glass ? { borderTopWidth: 0 } : null,
        { borderTopLeftRadius: r, borderTopRightRadius: r },
      ];
  const mark =
    p.icon && !p.onBack ? (
      <View style={{ marginRight: u.size(12, 20) }}>
        <Icon name={p.icon} size={u.size(24, 40)} color={color.bone} />
      </View>
    ) : null;
  const head = u.tv ? (
    p.title ? (
      <View style={[st.head, st.title]}>
        {mark}
        <Text variant="title" style={{ flex: 1 }}>
          {p.title}
        </Text>
      </View>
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
      {mark}
      <Text variant="title" numberOfLines={2} style={{ flex: 1 }}>
        {p.title ?? ''}
      </Text>
      <IconButton icon="close" label={t.close} onPress={p.onClose} testID="sheet-close" size={44} focusable={false} />
    </View>
  );
  const sub = p.subtitle ? <Subtitle text={p.subtitle} testID={p.testID} /> : null;
  const g = c.grabber;
  const grow = [{ flexShrink: 1 }, full || !u.stacked ? { flex: 1 } : null];
  const content = (
    <>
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
          {sub}
        </View>
      ) : (
        <>
          {head}
          {sub}
        </>
      )}
      {p.children}
    </>
  );
  return (
    <Cover
      testID={p.testID}
      edges={u.stacked ? TOP : ALL}
      room={room}
      onPress={p.onClose}
      fades
      clear={p.overVideo && !u.stacked && !c.glass}
    >
      <FocusContext.Provider value={focusKey}>
        <MotionView
          ref={ref}
          style={[frame, enter as object]}
          accessibilityRole="none"
          testID={p.testID ? `${p.testID}-panel` : undefined}
          onLayout={
            u.stacked
              ? (e: LayoutChangeEvent) => setAt({ top: e.nativeEvent.layout.y, height: e.nativeEvent.layout.height })
              : undefined
          }
        >
          {/* The view that leaves (the one above enters) and the view the finger moves. */}
          <MotionView style={[grow, leave as object]}>
            <MotionView
              style={[grow, drag ? (pan.style as object) : null]}
              pointerEvents={pan.busy ? 'none' : undefined}
            >
              <Surface fill={color.stone} scheme={scheme()} tint={c.sheetTint} style={box}>
                {u.stacked ? (
                  <SafeAreaView edges={SHEET_CONTENT} style={[grow, { padding: 20 }, drag ? { paddingTop: 0 } : null]}>
                    {content}
                  </SafeAreaView>
                ) : (
                  content
                )}
              </Surface>
            </MotionView>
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
  const { ref, focusKey } = useOverlayFocus(p);
  // Zoom only, as the sheet: a glass panel must never start transparent.
  const enter = useFrom({ scale: 0.96 }, 200);
  return (
    // Centred in the safe area: clear of the notch, the Dynamic Island, the home indicator, a cutout on either side
    // and (the layer's padding) the keyboard.
    <Cover edges={ALL} room={DIALOG_ROOM} testID={p.testID} onPress={p.onClose}>
      <FocusContext.Provider value={focusKey}>
        {/* At most the room it has (above the keyboard too): what does not fit scrolls, never under the keyboard. */}
        <MotionView
          ref={ref}
          style={[
            st.dialog,
            p.wide && !u.stacked ? { width: u.px(1250) } : null,
            { flexShrink: 1, maxHeight: '100%' },
            enter as object,
          ]}
        >
          <Surface
            fill={color.stone}
            scheme={scheme()}
            tint={c.sheetTint}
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
            {p.subtitle ? <Subtitle text={p.subtitle} testID={p.testID} /> : null}
            <ScrollPage fit peek={p.peek}>
              {p.children}
            </ScrollPage>
            {p.actions ? <View style={st.actions}>{p.actions}</View> : null}
          </Surface>
        </MotionView>
      </FocusContext.Provider>
    </Cover>
  );
}

// In the layer: the bodies' focus belongs to it. A sheet plays its own exit (it slides off); the layer fades a dialog.
export const Sheet = (p: SheetProps): ReactElement => (
  <Portal exitMs={motion.exitMs}>
    <SheetBody {...p} />
  </Portal>
);
export const Dialog = (p: DialogProps): ReactElement => (
  <Portal>
    <DialogBody {...p} />
  </Portal>
);
/** A menu or a choice: a sheet on phones (stacked), a centred dialog elsewhere (docs/design.md › Card menus). */
