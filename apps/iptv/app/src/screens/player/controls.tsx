// Buttons of the player: round ones with an icon (HUD) and large pills (error screen). `focused` is the remote's focus,
// which the screen owns; the mouse and touch press them directly.
import { useRef, useState, type ReactElement } from 'react';
import { Text, View, type GestureResponderEvent } from 'react-native';
import { focusScale } from '../../ui/press';
import { color, type Ui } from '../../ui/theme';
import { Icon, type IconName } from './Icon';
import type { Action } from './state';
import { iconSize, styles } from './styles';
import { Pressable } from '../../ui/Pressable';

export interface RoundAction extends Action {
  icon: IconName;
  /** The remote key that does the same ("Red"), shown on a TV. */
  hint?: string | undefined;
  filled?: boolean;
}

export function RoundButton({ u, action, focused, bare }: { u: Ui; action: RoundAction; focused?: boolean; /** Without the label. */ bare?: boolean }): ReactElement {
  const st = styles(u);
  const [hovered, setHovered] = useState(false);
  return (
    <View style={bare ? null : st.cell}>
      <Pressable testID={action.id} accessibilityRole="button" accessibilityLabel={action.label} dataSet={{ focused: focused ? 1 : 0 }}
        onPress={action.press} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
        style={[st.round, hovered ? st.hover : null, focused ? st.focused : null, focusScale(u, !!focused, 1.12)]}>
        <Icon name={action.icon} size={iconSize(u)} color={focused ? color.onFocus : color.text} filled={!!action.filled} />
      </Pressable>
      {!bare && (focused || hovered) ? (
        <Text style={st.label}>
          {action.label}{u.tv && action.hint ? <Text style={st.hint}>{` · ${action.hint}`}</Text> : null}
        </Text>
      ) : null}
    </View>
  );
}

export function Pill({ u, action, focused }: { u: Ui; action: Action; focused: boolean }): ReactElement {
  const st = styles(u);
  const [hovered, setHovered] = useState(false);
  return (
    <Pressable testID={action.id} accessibilityRole="button" accessibilityLabel={action.label} dataSet={{ focused: focused ? 1 : 0 }}
      onPress={action.press} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
      style={[st.pill, hovered ? st.pillHover : null, focused ? st.focused : null, focusScale(u, focused)]}>
      <Text style={[st.pillText, focused ? st.textFocused : null]}>{action.label}</Text>
    </Pressable>
  );
}

/** Progress of a programme or a file, 0..1: lighter than the lists' bar, to stand out on the gradient. */
export function Bar({ u, value }: { u: Ui; value: number }): ReactElement {
  const st = styles(u);
  const at = `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`;
  return (
    <View style={st.bar}>
      <View style={st.track}><View style={[st.fill, { width: at }]} /></View>
      <View style={[st.knob, { left: at }]} />
    </View>
  );
}

/** The bar of a film, for a finger or the mouse: `onDrag` follows it (0..1; undefined when the system takes the touch
 *  away), `onSeek` is called once, where it is let go. The remote seeks with its keys. */
export function SeekBar({ u, value, label, onDrag, onSeek }: {
  u: Ui; value: number; label: string; onDrag(at: number | undefined): void; onSeek(at: number): void;
}): ReactElement {
  const st = styles(u);
  const view = useRef<View>(null);
  const box = useRef({ x: 0, width: 0 });
  const at = (e: GestureResponderEvent): number | undefined => {
    const { x, width } = box.current, { pageX } = e.nativeEvent;
    return width > 0 && pageX !== undefined ? Math.min(1, Math.max(0, (pageX - x) / width)) : undefined;
  };
  // Measured at every layout: the touch is in window coordinates, whatever it landed on.
  const measure = (): void => { view.current?.measureInWindow((x, _y, width) => { box.current = { x, width }; }); };
  return (
    <View ref={view} testID="player-seekbar" style={st.seek} onLayout={measure}
      accessibilityRole="adjustable" accessibilityLabel={label}
      onStartShouldSetResponder={() => true} onMoveShouldSetResponder={() => true} onResponderTerminationRequest={() => false}
      onResponderGrant={(e) => { onDrag(at(e)); measure(); }} onResponderMove={(e) => onDrag(at(e))}
      onResponderRelease={(e) => { const to = at(e); if (to === undefined) onDrag(undefined); else onSeek(to); }}
      onResponderTerminate={() => onDrag(undefined)}>
      <View pointerEvents="none"><Bar u={u} value={value} /></View>
    </View>
  );
}

export function Chip({ u, label }: { u: Ui; label: string }): ReactElement {
  const st = styles(u);
  return <View style={st.chip}><Text style={st.chipText}>{label}</Text></View>;
}
