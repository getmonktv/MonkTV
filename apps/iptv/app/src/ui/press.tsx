// Focusable building blocks of design A: one press/focus hook for the remote, mouse and touch, and the pill button.
import { createContext, memo, useCallback, useContext, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { doesFocusableExist, getCurrentFocusKey, setFocus, useFocusable } from '../focus';
import { useServices } from '../services';
import { color, motion, themed, useUi, type Ui } from './theme';
import { Pressable } from './Pressable';

/** A host node (React Native's measure API). */
export interface Measurable { measureLayout(relativeTo: unknown, onSuccess: (x: number, y: number, width: number, height: number) => void, onFail?: () => void): void }
/** A scrolling page that brings the node with remote focus into view. */
export const RevealContext = createContext<((node: Measurable) => void) | undefined>(undefined);

/** Moves focus to `key` (a button, or a container's first one) unless something else has it: the menu, or a button the
 *  user reached meanwhile. A container that was still empty when the remote reached it passes it on. */
export function focusIfLost(key: string, container?: string): void {
  const cur = getCurrentFocusKey();
  if (!cur || cur === container || !doesFocusableExist(cur)) void setFocus(key);
}

export interface PressOptions {
  onPress(): void;
  focusKey?: string;
  /** Remote focus only: a click must not scroll its target away. */
  onFocus?(): void;
  /** The mouse is over it. */
  onHover?(): void;
  /** False keeps the focus here (a text field that uses the arrows). */
  onArrow?(direction: string): boolean;
  focusable?: boolean;
}
export function usePress({ onPress, focusKey, onFocus, onHover, onArrow, focusable = true }: PressOptions) {
  const reveal = useContext(RevealContext);
  const [hovered, setHovered] = useState(false);
  // A held OK repeats: only its first press counts, so it cannot also confirm what the first one asked.
  const enter = useCallback((_p: object, d: { pressedKeys?: Record<string, number> }) => {
    if ((d?.pressedKeys?.enter ?? 1) <= 1) onPress();
  }, [onPress]);
  const node = useRef<Measurable | null>(null);
  const focus = useCallback(() => {
    // First: it may scroll an inner list, and the page measures after that.
    onFocus?.();
    if (reveal && node.current) reveal(node.current);
  }, [reveal, onFocus]);
  const { ref, focused } = useFocusable({ focusable, onEnterPress: enter, onFocus: focus, ...(onArrow ? { onArrowPress: onArrow } : {}), ...(focusKey ? { focusKey } : {}) });
  useEffect(() => { node.current = ref.current as Measurable | null; }, [ref]);
  const hoverIn = useCallback(() => { setHovered(true); onHover?.(); }, [onHover]);
  const hoverOut = useCallback(() => setHovered(false), []);
  return { ref, focused, hovered, hoverIn, hoverOut };
}

/** Scale of the focused element: only `transform` animates, and nothing scales on tv-low. */
export const focusScale = (u: Ui, focused: boolean, scale = 1.05): ViewStyle => (u.low ? {} : {
  transitionProperty: 'transform', transitionDuration: `${motion.fastMs}ms`, transform: [{ scale: focused ? scale : 1 }],
});

const styles = themed((u) => StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', minHeight: u.button, paddingHorizontal: u.stacked ? 18 : u.px(34), paddingVertical: u.stacked ? 8 : u.px(12),
    marginRight: u.stacked ? 10 : u.px(16), marginBottom: u.stacked ? 10 : u.px(16), borderRadius: 999, backgroundColor: color.pill, maxWidth: '100%',
  },
  hover: { backgroundColor: color.pillHover },
  active: { boxShadow: `inset 0 0 0 ${Math.max(2, u.px(3))}px ${color.accent}` },
  focused: { backgroundColor: color.focus },
  label: { ...u.type.title, color: color.text },
  labelFocused: { color: color.onFocus },
  play: {
    width: 0, height: 0, marginRight: u.stacked ? 10 : u.px(18), borderStyle: 'solid', borderTopWidth: u.type.title.fontSize * 0.42, borderBottomWidth: u.type.title.fontSize * 0.42,
    borderLeftWidth: u.type.title.fontSize * 0.7, borderRightWidth: 0, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderRightColor: 'transparent',
    borderLeftColor: color.text,
  },
  playFocused: { borderLeftColor: color.onFocus },
}));

export interface PillButtonProps extends PressOptions {
  label: string;
  testID?: string;
  /** Play: the only kind with an icon. White stays the colour of focus. */
  primary?: boolean;
  /** Selected (version, season). */
  active?: boolean;
  children?: ReactNode | ((focused: boolean) => ReactNode);
}
export const PillButton = memo(function PillButton({ label, testID, primary, active, children, ...press }: PillButtonProps): ReactElement {
  const u = useUi(useServices().target.deviceClass);
  const st = styles(u);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress(press);
  return (
    <Pressable ref={ref} testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={press.onPress} onHoverIn={hoverIn} onHoverOut={hoverOut}
      dataSet={{ active: active ? 1 : 0 }}
      style={[st.pill, hovered ? st.hover : null, active ? st.active : null, focused ? st.focused : null, focusScale(u, focused)]}>
      {primary ? <View style={[st.play, focused ? st.playFocused : null]} /> : null}
      <View style={{ flexShrink: 1 }}>
        <Text style={[st.label, focused ? st.labelFocused : null]}>{label}</Text>
        {typeof children === 'function' ? children(focused) : children}
      </View>
    </Pressable>
  );
});
