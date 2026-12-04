// A round button with one icon: a translucent disc with a hairline edge (stone over media), tinted with the accent when
// `on`, the lit accent when `primary`, a dark scrim over video (`overVideo`).
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useLift } from './motion';
import { MotionPressable, Ring, usePress } from './press';
import { accentFill, color, glow, scrim, tint, usePalette, useUi } from './theme';
import { Text } from './Text';

export interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress(): void;
  focusKey?: string;
  testID?: string;
  /** A toggle that is on. */
  on?: boolean;
  /** Nothing happens on press (the first row's Up); still focusable. */
  dim?: boolean;
  primary?: boolean;
  overVideo?: boolean;
  /** Rotates the icon (a chevron as up or down). */
  turn?: number;
  /** Diameter in layout px; the button height by default. */
  size?: number;
  /** Shows the label under the button while it has the remote's focus. */
  hint?: boolean;
  /** false: touch and mouse only, the remote never lands on it (a sheet's close button: Back closes it). */
  focusable?: boolean;
  /** An arrow on it: false keeps the focus system from moving (the handler moved it). */
  onArrow?(direction: string): boolean;
}

export const IconButton = memo(function IconButton({
  icon,
  label,
  onPress,
  focusKey,
  testID,
  on,
  dim,
  primary,
  overVideo,
  turn,
  size,
  hint,
  focusable,
  onArrow,
}: IconButtonProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({
    onPress,
    ...(focusKey ? { focusKey } : {}),
    ...(focusable === false ? { focusable } : {}),
    ...(onArrow ? { onArrow } : {}),
  });
  const d = size ?? u.button;
  const page = p === color && !overVideo;
  const bg = on ? tint(0.18, p) : overVideo ? scrim(0.55, p) : page ? (focused ? p.cardFocus : p.card) : p.stone;
  const fg = primary ? p.onAccent : on ? p.accent : p.bone;
  const moved = useLift(u, focused, pressed);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="borderless"
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      aria-disabled={dim}
      testID={testID ?? focusKey}
      style={[
        {
          width: d,
          height: d,
          borderRadius: d / 2,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: bg,
          borderWidth: 1,
          borderColor: on ? tint(0.5, p) : page ? p.hairline : 'transparent',
        },
        primary ? [accentFill(p), { borderColor: 'transparent' }, glow(u, 0.3, p)] : null,
        // Dimmed stays dimmed under a press.
        moved as object,
        dim ? { opacity: 0.4 } : null,
      ]}
    >
      <View style={turn ? { transform: [{ rotate: `${turn}deg` }] } : null}>
        <Icon name={icon} size={Math.round(d * 0.46)} color={fg} />
      </View>
      <Ring u={u} radius={d / 2} on={focused} />
      {hint && focused ? (
        <Text
          variant="caption"
          numberOfLines={1}
          style={{ position: 'absolute', top: d + u.px(12), right: 0, width: u.px(320), textAlign: 'right' }}
        >
          {label}
        </Text>
      ) : null}
    </MotionPressable>
  );
});
