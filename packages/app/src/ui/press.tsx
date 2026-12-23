// One press/focus model for the remote, the mouse and touch. The remote's focus belongs to norigin; Pressables never take
// the system focus (focusable={false}), so one OK can never press a button twice. A held OK counts once.
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  Pressable as RNPressable,
  StyleSheet,
  View,
  type PressableProps,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import {
  FocusContext,
  SpatialNavigation,
  doesFocusableExist,
  getCurrentFocusKey,
  navigateByDirection,
  setFocus,
  useFocusable,
  type KeyPressDetails,
  type UseFocusableConfig,
  type UseFocusableResult,
} from '@noriginmedia/norigin-spatial-navigation';
import { animation, platform } from '../platform';
import { LeavingContext, useLatest } from '../nav/keys';
import {
  focusScrolls,
  keyRest,
  noteHover,
  pointerLeft,
  pointerMoves,
  pointerOver,
  underPointer,
  useShowFocus,
} from './keyRest';
import { MotionView, heldTo, moves, useFrom, useLift } from './motion';
import { BRAND, color, motion, pe, usePalette, useUi, type Ui } from './theme';

export { FocusContext, doesFocusableExist, getCurrentFocusKey, navigateByDirection, setFocus, useFocusable };

export interface RowFocusConfig {
  focusKey: string;
  onFocus?(): void;
  onBlur?(): void;
  /** True lets the focus move on. */
  onArrowPress?(direction: string, details: KeyPressDetails): boolean;
  onEnterPress?(details: KeyPressDetails): void;
  onEnterRelease?(): void;
}

const noop = (): void => undefined;
const NO_KEYS: KeyPressDetails = { pressedKeys: {} };

/** useFocusable for a recycled cell (ui/RowList.tsx), which shows another position as the list scrolls: norigin's hook
 *  registers a component once under its first key, so here the registration follows `focusKey`. The handlers are read
 *  when called (no registration per render). */
export function useRowFocusable(cfg: RowFocusConfig): Pick<UseFocusableResult, 'ref' | 'focused'> {
  const ref: UseFocusableResult['ref'] = useRef(null);
  const parentFocusKey = useContext(FocusContext);
  const [focused, setFocused] = useState(false);
  const h = useLatest(cfg);
  const { focusKey } = cfg;
  useEffect(() => {
    SpatialNavigation.addFocusable({
      focusKey,
      node: ref.current,
      parentFocusKey,
      onEnterPress: (d) => h.current.onEnterPress?.(d ?? NO_KEYS),
      onEnterRelease: () => h.current.onEnterRelease?.(),
      onArrowPress: (dir, d) => h.current.onArrowPress?.(dir, d) ?? true,
      onArrowRelease: noop,
      onFocus: () => h.current.onFocus?.(),
      onBlur: () => h.current.onBlur?.(),
      onUpdateFocus: (on = false) => setFocused(on),
      onUpdateHasFocusedChild: noop,
      saveLastFocusedChild: true,
      trackChildren: false,
      autoRestoreFocus: true,
      forceFocus: false,
      focusable: true,
      isFocusBoundary: false,
    });
    return () => {
      SpatialNavigation.removeFocusable({ focusKey });
      setFocused(false);
    };
  }, [focusKey, parentFocusKey]);
  return { ref, focused };
}

/** Focus keys of controls in a page or an overlay that is fading out: nothing gives the focus back to them. */
export const leavingFocus = new Set<string>();

/** A host node (React Native's measure API). */
export interface Measurable {
  measureLayout(
    relativeTo: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void,
  ): void;
}
/** Brings a focused node into view; `at`: where its middle goes, as a share of the view's height (default the middle;
 *  a TV's text field goes higher, above the on-screen keyboard). */
export const RevealContext = createContext<((node: Measurable, at?: number) => void) | undefined>(undefined);

/** Moves focus to `key` unless something that still exists has it (the menu, or what the user reached meanwhile). */
export function focusIfLost(key: string, container?: string): void {
  const cur = getCurrentFocusKey();
  if (!cur || cur === container || !doesFocusableExist(cur)) void setFocus(key);
}

/** A click focuses even a tabindex=-1 element in a browser: give the focus back at once, so the browser draws no ring of
 *  its own and OK (Enter) keeps going to norigin instead of pressing the clicked element again. */
const dropFocus = (e: { target?: unknown }): void => {
  const el = e.target as { blur?: () => void } | null | undefined;
  if (el && typeof el.blur === 'function') el.blur();
};

/** Android phones draw the system's ripple under a finger (Material); presses by remote never do. */
const RIPPLE = platform.look.idiom === 'material' && !platform.isTV;
/** iPhone and iPad: what a finger holds for its options sinks first, as under iOS's context menus (heldTo). */
export const SINKS = platform.look.idiom === 'apple' && !platform.isTV;

interface AppPressableProps extends PressableProps {
  ref?: unknown;
  /** Where the device has one, the system's ripple: inside the box, or a circle around it (icons, tabs). With
   *  `onLongPress`, bounded unless set. */
  ripple?: 'bounded' | 'borderless';
  /** False: the caller draws a held press itself, on this same view (Focusable). */
  sink?: boolean;
  /** False: a mouse shows no wash (a card, which grows and has its caption outside its art). 'over': the wash goes over
   *  the content (a list's row with a fill of its own, which would hide it). */
  wash?: boolean | 'over';
}

type PressEvent = Parameters<NonNullable<PressableProps['onPress']>>[0];

/** Never takes the system focus: remote focus is norigin's. Not a tab stop either (react-native-web gives a pressable
 *  tabindex 0 unless told otherwise). A long press (a finger held `motion.longPressMs`) is what the device's own apps
 *  do: the system's haptic tap as it fires (iOS's context menu, Android's long press), on iOS after the held view sank
 *  (`sink`), on Android under the ripple. A mouse's right click is the long press too (a browser). */
export function Pressable({ ripple, sink = true, wash = true, ...props }: AppPressableProps): ReactElement {
  const long = props.onLongPress;
  const rippled = ripple ?? (long ? 'bounded' : undefined);
  const own = {
    ...(rippled && RIPPLE
      ? { android_ripple: { color: color.cardFocus, borderless: rippled === 'borderless', foreground: true } }
      : {}),
    ...(long
      ? {
          onLongPress: (e: PressEvent) => {
            platform.haptic?.('impact');
            long(e);
          },
          delayLongPress: props.delayLongPress ?? motion.longPressMs,
          // react-native-web: a touch's context menu is the long press already (it prevents the menu).
          onContextMenu: (e: { defaultPrevented?: boolean; preventDefault?: () => void }) => {
            if (e.defaultPrevented) return;
            e.preventDefault?.();
            long(e as unknown as PressEvent);
          },
        }
      : {}),
    focusable: false,
    tabIndex: -1 as const,
    onFocus: dropFocus,
    ...(HOVERS && wash && !props.disabled ? { children: hovered(props, wash === 'over') } : {}),
  };
  if (long && sink && SINKS && typeof props.style !== 'function') return <Sinking {...props} {...own} />;
  return <RNPressable {...(props as PressableProps)} {...own} />;
}

/** A mouse over a pressable shows a wash under its content (or `over` it), in its corners (docs/design.md ›
 *  Components: never a ring). */
const HOVERS = !!platform.mouse;
function hovered(props: PressableProps, over: boolean): PressableProps['children'] {
  const kids = props.children;
  const style = typeof props.style === 'function' ? undefined : StyleSheet.flatten(props.style);
  // Its corners, one by one too (a row of a Group has only its ends').
  const corners = style && {
    borderRadius: style.borderRadius,
    borderTopLeftRadius: style.borderTopLeftRadius,
    borderTopRightRadius: style.borderTopRightRadius,
    borderBottomLeftRadius: style.borderBottomLeftRadius,
    borderBottomRightRadius: style.borderBottomRightRadius,
  };
  return (s) => {
    const wash = (s as { hovered?: boolean }).hovered ? (
      <View style={[StyleSheet.absoluteFill, pe.none, { backgroundColor: color.wash }, corners]} testID="hover" />
    ) : null;
    return (
      <>
        {over ? null : wash}
        {typeof kids === 'function' ? kids(s) : kids}
        {over ? wash : null}
      </>
    );
  };
}

const AnimatedPressable = animation.animatable(RNPressable);

/** A Pressable that sinks under a held finger (heldTo 'sink') and comes back once its long press fired. */
function Sinking({ style, onPressIn, onPressOut, onLongPress, ...props }: PressableProps & { ref?: unknown }) {
  const held = usePressed();
  const to = heldTo('sink', held.pressed, moves());
  const sunk = animation.useTo({ scale: to.scale }, to.ms);
  return (
    <AnimatedPressable
      {...(props as PressableProps)}
      onPressIn={(e) => {
        held.onPressIn();
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        held.onPressOut();
        onPressOut?.(e);
      }}
      onLongPress={(e) => {
        held.onPressOut();
        onLongPress?.(e);
      }}
      style={[style as StyleProp<ViewStyle>, sunk as ViewStyle]}
    />
  );
}

/** A Pressable that takes the kit's styles (the focus lift, the pressed scale). */
export const MotionPressable = animation.animatable(Pressable);

export interface PressOptions {
  onPress?(): void;
  /** A touch or an OK held `motion.longPressMs`. With it, OK presses on its release, as Android TV does: a held OK
   *  must not press first. */
  onLongPress?(): void;
  focusKey?: string;
  /** Remote focus (also after a click, which focuses through norigin too). */
  onFocus?(): void;
  onBlur?(): void;
  /** Return false to keep the focus here (a text field that uses the arrows, an explicit exit). */
  onArrow?(direction: string): boolean;
  focusable?: boolean;
  /** A held OK shows the pressed state until it is released (controls whose action stays on the page, or with a long
   *  press); a held touch always does. */
  holds?: boolean;
}

type Hold = ReturnType<typeof setTimeout> | undefined;
/** Ends a held OK's timer; whether one was running. */
function unhold(hold: { current: Hold }): boolean {
  if (hold.current === undefined) return false;
  clearTimeout(hold.current);
  hold.current = undefined;
  return true;
}

/** OK on a list's cell that may take a long press (PosterGrid, FocusList): without `longPress` OK presses at once;
 *  with it OK down starts the hold, its release presses, or the hold ends as a long press. A held OK repeats: only its
 *  first press counts. Spread the result into useFocusable, and call `cancel` on blur. */
export function useHeldOk(press: () => void, longPress: (() => void) | undefined) {
  const latest = useLatest({ press, longPress });
  const hold = useRef<Hold>(undefined);
  useEffect(
    () => () => {
      unhold(hold);
    },
    [],
  );
  const onEnterPress = useCallback((_p: object, d: KeyPressDetails) => {
    if ((d?.pressedKeys?.enter ?? 1) > 1) return;
    if (!latest.current.longPress) {
      latest.current.press();
      return;
    }
    unhold(hold);
    hold.current = setTimeout(() => {
      hold.current = undefined;
      latest.current.longPress?.();
    }, motion.longPressMs);
  }, []);
  const onEnterRelease = useCallback(() => {
    if (unhold(hold)) latest.current.press();
  }, []);
  const cancel = useCallback(() => void unhold(hold), []);
  return { onEnterPress, onEnterRelease, cancel };
}

/** norigin focus + OK. A held OK repeats: only its first press counts. */
export function usePress(o: PressOptions) {
  const reveal = useContext(RevealContext);
  const latest = useLatest(o);
  const key = useRef('');
  // With a long press, OK down only starts the hold: its release presses, or the hold ends as a long press. A release
  // without a down here (OK held from the screen before) does nothing.
  const ok = useHeldOk(
    () => {
      if (firstOfTwin(key.current, 'key')) latest.current.onPress?.();
    },
    o.onLongPress && (() => latest.current.onLongPress?.()),
  );
  const held = usePressed();
  const holds = !!o.holds || !!o.onLongPress;
  const host = useRef<{ current: unknown } | null>(null);
  const focus = useCallback(() => {
    // First: it may scroll an inner list, and the page measures after that.
    latest.current.onFocus?.();
    const node = host.current?.current as Measurable | null | undefined;
    if (reveal && node && focusScrolls()) reveal(node);
  }, [reveal]);
  const { cancel } = ok;
  const { onKeyDown, onKeyUp } = held;
  const blur = useCallback(() => {
    cancel();
    onKeyUp();
    latest.current.onBlur?.();
  }, [cancel, onKeyUp]);
  const arrow = useCallback((dir: string) => (latest.current.onArrow ? latest.current.onArrow(dir) : true), []);
  const leaving = useContext(LeavingContext);
  const cfg: UseFocusableConfig = {
    focusable: o.focusable !== false && !leaving,
    onEnterPress: holds
      ? (p: object, d: KeyPressDetails) => {
          if ((d?.pressedKeys?.enter ?? 1) <= 1) onKeyDown();
          ok.onEnterPress(p, d);
        }
      : ok.onEnterPress,
    onEnterRelease: holds
      ? () => {
          onKeyUp();
          ok.onEnterRelease();
        }
      : ok.onEnterRelease,
    onFocus: focus,
    onBlur: blur,
    onArrowPress: arrow,
  };
  if (o.focusKey) cfg.focusKey = o.focusKey;
  const f = useFocusable(cfg);
  host.current = f.ref;
  key.current = f.focusKey;
  useEffect(() => {
    if (!leaving) return undefined;
    leavingFocus.add(f.focusKey);
    return () => void leavingFocus.delete(f.focusKey);
  }, [leaving, f.focusKey]);
  /** A click or a tap. It does not move the remote's focus: that would scroll its target away from the pointer. */
  const press = useCallback(() => {
    if (firstOfTwin(key.current, 'pointer')) latest.current.onPress?.();
  }, []);
  const focusable = o.focusable !== false;
  /** A TV's pointer over it: the remote's focus comes here (`hoverFocus`). Spread on its Pressable. */
  const onHoverIn = useCallback(() => {
    if (focusable) hoverFocus(key.current);
  }, [focusable]);
  const onHoverOut = useCallback(() => pointerLeft(key.current), []);
  const show = useShowFocus();
  const { pressed, onPressIn, onPressOut } = held;
  return {
    ref: f.ref,
    focused: f.focused && show,
    focusKey: f.focusKey,
    press,
    pressed,
    onPressIn,
    onPressOut,
    onHoverIn,
    onHoverOut,
  };
}

/** A Magic Remote's OK over the control the pointer focused sends the key and the click: both press the same control
 *  (`hoverFocus`), within a moment of each other. Only the first counts. */
const TWIN_MS = 600;
let lastPress: { key: string; via: 'key' | 'pointer'; at: number } | undefined;
/** Whether this press of the control with `key` is not the second half of one OK (a TV's key and its pointer's click). */
export function firstOfTwin(key: string, via: 'key' | 'pointer'): boolean {
  if (!platform.isTV) return true;
  const at = Date.now();
  const l = lastPress;
  lastPress = { key, via, at };
  return !(l && l.key === key && l.via !== via && at - l.at < TWIN_MS);
}

/** A touch held 80 ms shows "pressed" until it lifts; a fling or a quick tap never flashes it. Spread `onPressIn` and
 *  `onPressOut` on the Pressable. The key path: OK down (`onKeyDown`) shows it at once, its release (`onKeyUp`) clears
 *  it, with no minimum duration. */
export function usePressed(): {
  pressed: boolean;
  onPressIn(): void;
  onPressOut(): void;
  onKeyDown(): void;
  onKeyUp(): void;
} {
  const [pressed, setPressed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const onPressIn = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPressed(true), motion.pressDelayMs);
  }, []);
  const onPressOut = useCallback(() => {
    clearTimeout(timer.current);
    setPressed(false);
  }, []);
  const onKeyDown = useCallback(() => setPressed(true), []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { pressed, onPressIn, onPressOut, onKeyDown, onKeyUp: onPressOut };
}

/** A box's corner radius, or its top and bottom corners' (a row of a Group: only its ends are rounded). */
export type Corners = number | readonly [top: number, bottom: number];

/** The focus ring: `ring` wide in the ring colour (text), `ringGap` outside the element, its corners `radius` and the
 *  ring's own width and gap. A TV's pointer moves the focus, so the ring is on what the pointer is on (LG's own apps
 *  show the focus there too). It moves at once (never animated). Tests find the focused control as the parent of the
 *  view with testID "ring". */
export function Ring(p: { u: Ui; radius: Corners; on?: boolean }): ReactElement | null {
  return p.on === false ? null : <RingOn u={p.u} radius={p.radius} />;
}

function RingOn({ u, radius }: { u: Ui; radius: Corners }): ReactElement {
  const p = usePalette();
  const out = u.ring + u.ringGap;
  const [top, bottom] = typeof radius === 'number' ? [radius, radius] : radius;
  return (
    <View
      testID="ring"
      style={{
        position: 'absolute',
        top: -out,
        left: -out,
        right: -out,
        bottom: -out,
        borderWidth: u.ring,
        borderColor: p.ring,
        borderTopLeftRadius: top + out,
        borderTopRightRadius: top + out,
        borderBottomLeftRadius: bottom + out,
        borderBottomRightRadius: bottom + out,
        pointerEvents: 'none',
      }}
    />
  );
}

/** `look.cardFocus` 'shadow' (tvOS): a focused card or poster grows with one soft Night shadow and no ring (buttons
 *  keep it). */
const SHADOWED = platform.look.cardFocus === 'shadow';
/** A card's or a poster's focus: the ring around its art, or the shadow (`CardFocus.shadow` on the art's box). */
export function CardFocus({ u, radius, on }: { u: Ui; radius: number; on: boolean }): ReactElement | null {
  return SHADOWED ? null : <Ring u={u} radius={radius} on={on} />;
}
CardFocus.shadow = (u: Ui, on: boolean): ViewStyle | null =>
  SHADOWED && on
    ? {
        shadowColor: BRAND.night,
        shadowOpacity: 0.6,
        shadowRadius: u.px(28),
        shadowOffset: { width: 0, height: u.px(16) },
      }
    : null;

/** Bleed (docs/motion.md): the focus fill of a remote's control appears at once at 0.94 and grows to 1 under the
 *  label. Mount it only while focused (unfocus is instant); first child, so the label sits above it. */
export function Bleed({ color: fill, radius }: { color: string; radius: number }): ReactElement {
  const grow = useFrom({ scale: 0.94 }, motion.fastMs, 0, 'move');
  return (
    <MotionView
      style={[StyleSheet.absoluteFill, pe.none, { backgroundColor: fill, borderRadius: radius }, grow as ViewStyle]}
    />
  );
}

export interface FocusableProps extends PressOptions {
  children: ReactNode | ((focused: boolean) => ReactNode);
  style?: StyleProp<ViewStyle>;
  /** Added to `style` while focused (a lighter card). */
  focusStyle?: StyleProp<ViewStyle>;
  /** Corner radius the ring follows; no ring when undefined. */
  ringRadius?: Corners;
  /** Rises when focused and presses in under a held touch (default true). */
  lift?: boolean;
  ripple?: 'bounded' | 'borderless';
  testID?: string;
  label?: string;
  role?: 'button' | 'tab' | 'link' | 'switch';
  /** A switch's state, for assistive technology. */
  checked?: boolean;
  /** A chosen option (a tick), for assistive technology. */
  selected?: boolean;
  /** Actions assistive technology offers on it (a row's Move up and Move down). */
  actions?: ReadonlyArray<{ name: string; label: string }>;
  onAction?(name: string): void;
}

/** A TV's pointer (LG's Magic Remote, a mouse): hovering moves the remote's focus there (docs/platforms.md) and counts
 *  as the user's move (keyRest's userMoves). Pair it with `pointerLeft` on the way out. */
export function hoverFocus(key: string): void {
  if (!platform.isTV) return;
  pointerOver(key);
  if (pointerMoves()) focusUnder(key);
}

function focusUnder(key: string): void {
  if (getCurrentFocusKey() === key || !doesFocusableExist(key)) return;
  noteHover();
  void setFocus(key);
}

// The pointer shows after the hover that brought it (the browser reports what is under it before the move, webOS its
// cursorStateChange later still): what it is on takes the focus then.
if (platform.isTV)
  keyRest.subscribe((s, was) => {
    const key = underPointer();
    if (s.pointer && !was.pointer && key) focusUnder(key);
  });

/** A list cell's pointer, for cells that register their focus themselves (FocusList, PosterGrid, the guide): hovering
 *  takes the focus, and a click presses unless it is the twin of the OK that already did. Spread on its Pressable. */
export function cellPointer(
  key: string,
  press: () => void,
): { onPress(): void; onHoverIn(): void; onHoverOut(): void } {
  return {
    onPress: () => {
      if (firstOfTwin(key, 'pointer')) press();
    },
    onHoverIn: () => hoverFocus(key),
    onHoverOut: () => pointerLeft(key),
  };
}

/** A pressable, remote-focusable box with the focus signature: the accent ring and a slight growth. */
export function Focusable({
  children,
  style,
  focusStyle,
  ringRadius,
  lift = true,
  testID,
  label,
  role = 'button',
  checked,
  selected,
  ripple,
  actions,
  onAction,
  ...press
}: FocusableProps): ReactElement {
  const u = useUi();
  const { ref, focused, pressed, press: onPress, onPressIn, onPressOut, onHoverIn, onHoverOut } = usePress(press);
  const long = press.onLongPress;
  // It sinks itself: the Pressable must not animate the view this one does.
  const sinks = SINKS && !!long;
  const moved = useLift(u, lift && focused, (lift || sinks) && pressed, false, sinks) as ViewStyle;
  return (
    <MotionPressable
      ref={ref}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      sink={false}
      // A held touch is the held OK's twin; a sunk view comes back as it fires.
      onLongPress={
        long &&
        (() => {
          onPressOut();
          long();
        })
      }
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      accessibilityRole={role}
      accessibilityLabel={label}
      testID={testID}
      ripple={ripple}
      aria-checked={checked}
      aria-selected={selected}
      accessibilityActions={actions?.slice()}
      onAccessibilityAction={actions && ((e) => onAction?.(e.nativeEvent.actionName))}
      // The lift first: a caller's style wins over it.
      style={[moved, style, focused ? focusStyle : null]}
    >
      {typeof children === 'function' ? children(focused) : children}
      {ringRadius !== undefined ? <Ring u={u} radius={ringRadius} on={focused} /> : null}
    </MotionPressable>
  );
}

/** Picks the child that an arrow goes to from `from` (a child's focus key), by order rather than by geometry: undefined
 *  passes the arrow on to the parent. */
type NextChild = (direction: string, from: string) => string | undefined;

/** norigin options for a container whose children navigate by `next` (the latest one): they are never measured. */
export function useNextChild(
  next: NextChild | undefined,
): Pick<UseFocusableConfig, 'nextFocusResolver' | 'measureChildrenLayout'> {
  const latest = useLatest(next);
  const on = !!next;
  return useMemo(
    () =>
      on
        ? {
            measureChildrenLayout: false,
            nextFocusResolver: (direction, from, siblings) => {
              const key = latest.current?.(direction, from);
              return (key !== undefined && siblings.find((c) => c.focusKey === key)) || null;
            },
          }
        : {},
    [on],
  );
}

/** A focus container: its children navigate inside it and the last focused child comes back. `next` picks the child
 *  an arrow goes to (no geometry search). */
export function FocusGroup({
  children,
  focusKey,
  style,
  boundary,
  testID,
  preferred,
  next,
  onInside,
}: {
  children: ReactNode;
  focusKey?: string;
  style?: StyleProp<ViewStyle>;
  boundary?: boolean;
  testID?: string;
  preferred?: string;
  next?: NextChild;
  /** Told when the remote's focus enters or leaves the group (norigin tracks its children only then). */
  onInside?(inside: boolean): void;
}): ReactElement {
  const cfg: UseFocusableConfig = {
    saveLastFocusedChild: true,
    trackChildren: !!onInside,
    isFocusBoundary: !!boundary,
    ...useNextChild(next),
  };
  if (focusKey) cfg.focusKey = focusKey;
  if (preferred) cfg.preferredChildFocusKey = preferred;
  const { ref, focusKey: key, hasFocusedChild } = useFocusable(cfg);
  const told = useLatest(onInside);
  useEffect(() => {
    told.current?.(hasFocusedChild);
  }, [hasFocusedChild]);
  return (
    <FocusContext.Provider value={key}>
      <View ref={ref} style={style} testID={testID}>
        {children}
      </View>
    </FocusContext.Provider>
  );
}
