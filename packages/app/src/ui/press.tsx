// One press/focus model for the remote, the mouse and touch. The remote's focus belongs to norigin; Pressables never take
// the system focus (focusable={false}), so one OK can never press a button twice. A held OK counts once.
import { createContext, useCallback, useContext, useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { Pressable as RNPressable, View, type PressableProps, type StyleProp, type ViewStyle } from 'react-native';
import {
  FocusContext,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  useFocusable,
  type KeyPressDetails,
  type UseFocusableConfig,
} from '@noriginmedia/norigin-spatial-navigation';
import { useShowFocus } from './keyRest';
import { color, lifted, useUi, type Ui } from './theme';

export { FocusContext, doesFocusableExist, getCurrentFocusKey, setFocus, useFocusable };

/** A host node (React Native's measure API). */
export interface Measurable {
  measureLayout(
    relativeTo: unknown,
    onSuccess: (x: number, y: number, width: number, height: number) => void,
    onFail?: () => void,
  ): void;
}
/** A scrolling page that brings the node the remote focuses into view (ScrollPage provides it). */
export const RevealContext = createContext<((node: Measurable) => void) | undefined>(undefined);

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

/** Never takes the system focus: remote focus is norigin's. Not a tab stop either (react-native-web gives a pressable
 *  tabindex 0 unless told otherwise). */
export function Pressable(props: PressableProps & { ref?: unknown }): ReactElement {
  return <RNPressable {...(props as PressableProps)} focusable={false} tabIndex={-1} onFocus={dropFocus} />;
}

export interface PressOptions {
  onPress?(): void;
  focusKey?: string;
  /** Remote focus (also after a click, which focuses through norigin too). */
  onFocus?(): void;
  onBlur?(): void;
  /** Return false to keep the focus here (a text field that uses the arrows, an explicit exit). */
  onArrow?(direction: string): boolean;
  focusable?: boolean;
}

/** norigin focus + OK. A held OK repeats: only its first press counts. */
export function usePress(o: PressOptions) {
  const reveal = useContext(RevealContext);
  const latest = useRef(o);
  latest.current = o;
  const enter = useCallback((_p: object, d: KeyPressDetails) => {
    if ((d?.pressedKeys?.enter ?? 1) <= 1) latest.current.onPress?.();
  }, []);
  const host = useRef<{ current: unknown } | null>(null);
  const focus = useCallback(() => {
    // First: it may scroll an inner list, and the page measures after that.
    latest.current.onFocus?.();
    const node = host.current?.current as Measurable | null | undefined;
    if (reveal && node) reveal(node);
  }, [reveal]);
  const blur = useCallback(() => latest.current.onBlur?.(), []);
  const arrow = useCallback((dir: string) => (latest.current.onArrow ? latest.current.onArrow(dir) : true), []);
  const cfg: UseFocusableConfig = {
    focusable: o.focusable !== false,
    onEnterPress: enter,
    onFocus: focus,
    onBlur: blur,
    onArrowPress: arrow,
  };
  if (o.focusKey) cfg.focusKey = o.focusKey;
  const f = useFocusable(cfg);
  host.current = f.ref;
  /** A click or a tap. It does not move the remote's focus: that would scroll its target away from the pointer. */
  const press = useCallback(() => latest.current.onPress?.(), []);
  const show = useShowFocus();
  return { ref: f.ref, focused: f.focused && show, focusKey: f.focusKey, focusSelf: f.focusSelf, press };
}

/** The saffron ring around a focused element, `ringGap` outside it. */
export function Ring({ u, radius, on = true }: { u: Ui; radius: number; on?: boolean }): ReactElement | null {
  if (!on) return null;
  const out = u.ring + u.ringGap;
  return (
    <View
      style={{
        position: 'absolute',
        top: -out,
        left: -out,
        right: -out,
        bottom: -out,
        borderWidth: u.ring,
        borderColor: color.saffron,
        borderRadius: radius + out,
        pointerEvents: 'none',
      }}
    />
  );
}

export interface FocusableProps extends PressOptions {
  children: ReactNode | ((focused: boolean) => ReactNode);
  style?: StyleProp<ViewStyle>;
  /** Corner radius the ring follows; no ring when undefined. */
  ringRadius?: number;
  /** Rises when focused (default true). */
  lift?: boolean;
  testID?: string;
  label?: string;
  role?: 'button' | 'tab' | 'link' | 'switch';
  /** A switch's state, for assistive technology. */
  checked?: boolean;
  onHoverIn?(): void;
}

/** A pressable, remote-focusable box with the focus signature: saffron ring and a slight lift. */
export function Focusable({
  children,
  style,
  ringRadius,
  lift = true,
  testID,
  label,
  role = 'button',
  checked,
  onHoverIn,
  ...press
}: FocusableProps): ReactElement {
  const u = useUi();
  const { ref, focused, press: onPress } = usePress(press);
  return (
    <Pressable
      ref={ref}
      onPress={onPress}
      onHoverIn={onHoverIn}
      accessibilityRole={role}
      accessibilityLabel={label}
      testID={testID}
      {...(checked !== undefined ? { 'aria-checked': checked } : {})}
      style={[style, lift ? lifted(u, focused) : null]}
    >
      {typeof children === 'function' ? children(focused) : children}
      {ringRadius !== undefined ? <Ring u={u} radius={ringRadius} on={focused} /> : null}
    </Pressable>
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
}: {
  children: ReactNode;
  focusKey?: string;
  style?: StyleProp<ViewStyle>;
  boundary?: boolean;
  testID?: string;
  preferred?: string;
  next?: NextChild;
}): ReactElement {
  const cfg: UseFocusableConfig = {
    saveLastFocusedChild: true,
    trackChildren: false,
    isFocusBoundary: !!boundary,
    ...useNextChild(next),
  };
  if (focusKey) cfg.focusKey = focusKey;
  if (preferred) cfg.preferredChildFocusKey = preferred;
  const { ref, focusKey: key } = useFocusable(cfg);
  return (
    <FocusContext.Provider value={key}>
      <View ref={ref} style={style} testID={testID}>
        {children}
      </View>
    </FocusContext.Provider>
  );
}
