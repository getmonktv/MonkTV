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
import { Pressable as RNPressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import {
  FocusContext,
  SpatialNavigation,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  useFocusable,
  type KeyPressDetails,
  type UseFocusableConfig,
  type UseFocusableResult,
} from '@noriginmedia/norigin-spatial-navigation';
import { animation, platform } from '../platform';
import { LeavingContext } from '../nav/keys';
import { focusScrolls, keyRest, noteHover, useShowFocus } from './keyRest';
import { heldTo, useLift } from './motion';
import { glow, motion, usePalette, useUi, veil, type Ui } from './theme';

export { FocusContext, doesFocusableExist, getCurrentFocusKey, setFocus, useFocusable };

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
  const h = useRef(cfg);
  h.current = cfg;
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
/** A scrolling page that brings the node the remote focuses into view (ScrollPage provides it). */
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

export interface AppPressableProps extends PressableProps {
  ref?: unknown;
  /** Where the device has one, the system's ripple: inside the box, or a circle around it (icons, tabs). With
   *  `onLongPress`, bounded unless set. */
  ripple?: 'bounded' | 'borderless';
  /** False: the caller draws a held press itself, on this same view (Focusable). */
  sink?: boolean;
}

type PressEvent = Parameters<NonNullable<PressableProps['onPress']>>[0];

/** Never takes the system focus: remote focus is norigin's. Not a tab stop either (react-native-web gives a pressable
 *  tabindex 0 unless told otherwise). A long press (a finger held `motion.longPressMs`) is what the device's own apps
 *  do: the system's haptic tap as it fires (iOS's context menu, Android's long press), on iOS after the held view sank
 *  (`sink`), on Android under the ripple. A mouse's right click is the long press too (a browser). */
export function Pressable({ ripple, sink = true, ...props }: AppPressableProps): ReactElement {
  const long = props.onLongPress;
  const rippled = ripple ?? (long ? 'bounded' : undefined);
  const own = {
    ...(rippled && RIPPLE
      ? { android_ripple: { color: veil(0.12), borderless: rippled === 'borderless', foreground: true } }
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
  };
  if (long && sink && SINKS && typeof props.style !== 'function') return <Sinking {...props} {...own} />;
  return <RNPressable {...(props as PressableProps)} {...own} />;
}

const AnimatedPressable = animation.animatable(RNPressable);

/** A Pressable that sinks under a held finger (heldTo 'sink') and comes back once its long press fired. */
function Sinking({ style, onPressIn, onPressOut, onLongPress, ...props }: PressableProps & { ref?: unknown }) {
  const held = usePressed();
  const to = heldTo('sink', held.pressed, animation.on && !animation.reduced);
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
  const latest = useRef({ press, longPress });
  latest.current = { press, longPress };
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
  const latest = useRef(o);
  latest.current = o;
  // With a long press, OK down only starts the hold: its release presses, or the hold ends as a long press. A release
  // without a down here (OK held from the screen before) does nothing.
  const hold = useRef<Hold>(undefined);
  useEffect(
    () => () => {
      unhold(hold);
    },
    [],
  );
  const enter = useCallback((_p: object, d: KeyPressDetails) => {
    if ((d?.pressedKeys?.enter ?? 1) > 1) return;
    if (!latest.current.onLongPress) {
      latest.current.onPress?.();
      return;
    }
    unhold(hold);
    hold.current = setTimeout(() => {
      hold.current = undefined;
      latest.current.onLongPress?.();
    }, motion.longPressMs);
  }, []);
  const release = useCallback(() => {
    if (unhold(hold)) latest.current.onPress?.();
  }, []);
  const host = useRef<{ current: unknown } | null>(null);
  const focus = useCallback(() => {
    // First: it may scroll an inner list, and the page measures after that.
    latest.current.onFocus?.();
    const node = host.current?.current as Measurable | null | undefined;
    if (reveal && node && focusScrolls()) reveal(node);
  }, [reveal]);
  const blur = useCallback(() => {
    unhold(hold);
    latest.current.onBlur?.();
  }, []);
  const arrow = useCallback((dir: string) => (latest.current.onArrow ? latest.current.onArrow(dir) : true), []);
  const leaving = useContext(LeavingContext);
  const cfg: UseFocusableConfig = {
    focusable: o.focusable !== false && !leaving,
    onEnterPress: enter,
    onEnterRelease: release,
    onFocus: focus,
    onBlur: blur,
    onArrowPress: arrow,
  };
  if (o.focusKey) cfg.focusKey = o.focusKey;
  const f = useFocusable(cfg);
  host.current = f.ref;
  useEffect(() => {
    if (!leaving) return undefined;
    leavingFocus.add(f.focusKey);
    return () => void leavingFocus.delete(f.focusKey);
  }, [leaving, f.focusKey]);
  /** A click or a tap. It does not move the remote's focus: that would scroll its target away from the pointer. */
  const press = useCallback(() => latest.current.onPress?.(), []);
  const show = useShowFocus();
  const { pressed, onPressIn, onPressOut } = usePressed();
  return {
    ref: f.ref,
    focused: f.focused && show,
    focusKey: f.focusKey,
    focusSelf: f.focusSelf,
    press,
    pressed,
    onPressIn,
    onPressOut,
  };
}

/** A touch held 80 ms shows "pressed" until it lifts; a fling or a quick tap never flashes it. Spread `onPressIn` and
 *  `onPressOut` on the Pressable. */
export function usePressed(): { pressed: boolean; onPressIn(): void; onPressOut(): void } {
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
  useEffect(() => () => clearTimeout(timer.current), []);
  return { pressed, onPressIn, onPressOut };
}

/** The focus: a thin accent line `ringGap` outside the element, with a soft glow of the accent (none on slow devices).
 *  It moves at once (never animated). Tests find the focused control as the parent of the view with testID "ring". */
export function Ring({ u, radius, on = true }: { u: Ui; radius: number; on?: boolean }): ReactElement | null {
  const p = usePalette();
  if (!on) return null;
  const out = u.ring + u.ringGap;
  return (
    <View
      testID="ring"
      style={[
        {
          position: 'absolute',
          top: -out,
          left: -out,
          right: -out,
          bottom: -out,
          borderWidth: u.ring,
          borderColor: p.accent,
          borderRadius: radius + out,
          pointerEvents: 'none',
        },
        glow(u, 0.35, p),
      ]}
    />
  );
}

export interface FocusableProps extends PressOptions {
  children: ReactNode | ((focused: boolean) => ReactNode);
  style?: StyleProp<ViewStyle>;
  /** Added to `style` while focused (a lighter card). */
  focusStyle?: StyleProp<ViewStyle>;
  /** Corner radius the ring follows; no ring when undefined. */
  ringRadius?: number;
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
  onHoverIn?(): void;
  /** Actions assistive technology offers on it (a row's Move up and Move down). */
  actions?: ReadonlyArray<{ name: string; label: string }>;
  onAction?(name: string): void;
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
  onHoverIn,
  ripple,
  actions,
  onAction,
  ...press
}: FocusableProps): ReactElement {
  const u = useUi();
  const { ref, focused, focusKey, pressed, press: onPress, onPressIn, onPressOut } = usePress(press);
  const long = press.onLongPress;
  // It sinks itself: the Pressable must not animate the view this one does.
  const sinks = SINKS && !!long;
  const moved = useLift(u, lift && focused, (lift || sinks) && pressed, false, sinks) as ViewStyle;
  // A TV's pointer (LG's Magic Remote, a mouse): hovering moves the remote's focus there (docs/platforms.md).
  const hover = useCallback(() => {
    onHoverIn?.();
    if (platform.isTV && keyRest.getState().pointer && press.focusable !== false) {
      noteHover();
      void setFocus(focusKey);
    }
  }, [onHoverIn, focusKey, press.focusable]);
  return (
    <MotionPressable
      ref={ref}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      sink={false}
      // A held touch is the held OK's twin; a sunk view comes back as it fires.
      {...(long
        ? {
            onLongPress: () => {
              onPressOut();
              long();
            },
          }
        : {})}
      onHoverIn={hover}
      accessibilityRole={role}
      accessibilityLabel={label}
      testID={testID}
      {...(ripple ? { ripple } : {})}
      {...(checked !== undefined ? { 'aria-checked': checked } : {})}
      {...(selected !== undefined ? { 'aria-selected': selected } : {})}
      {...(actions
        ? {
            accessibilityActions: actions.slice(),
            onAccessibilityAction: (e: { nativeEvent: { actionName: string } }) => onAction?.(e.nativeEvent.actionName),
          }
        : {})}
      // The lift first: a caller's opacity (a dimmed line) wins over the pressed one.
      style={[moved, style, focused ? focusStyle : null]}
    >
      {typeof children === 'function' ? children(focused) : children}
      {ringRadius !== undefined ? <Ring u={u} radius={ringRadius} on={focused} /> : null}
    </MotionPressable>
  );
}

/** Picks the child that an arrow goes to from `from` (a child's focus key), by order rather than by geometry: undefined
 *  passes the arrow on to the parent. */
export type NextChild = (direction: string, from: string) => string | undefined;

/** norigin options for a container whose children navigate by `next` (the latest one): they are never measured. */
export function useNextChild(
  next: NextChild | undefined,
): Pick<UseFocusableConfig, 'nextFocusResolver' | 'measureChildrenLayout'> {
  const latest = useRef(next);
  latest.current = next;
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
  const told = useRef(onInside);
  told.current = onInside;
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
