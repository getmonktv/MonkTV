// Pill buttons. The accent, lit from the top with a soft glow, only for the screen's main action; ember only for one
// that deletes; every other button is a translucent pill with a hairline edge (stone over video). Selected (a toggle
// that is on, the chosen filter) is tinted with the accent and its text is the accent.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useLift } from './motion';
import { MotionPressable, Ring, usePress, type PressOptions } from './press';
import { ON_EMBER, accentFill, color, glow, themed, tint, usePalette, useUi } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  pill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    height: u.button,
    paddingHorizontal: u.stacked ? 18 : u.px(32),
    borderRadius: u.radius.control,
    backgroundColor: color.card,
    borderWidth: 1,
    borderColor: color.hairline,
  },
  icon: { marginRight: u.stacked ? 8 : u.px(14) },
}));

export interface ButtonProps extends PressOptions {
  label: string;
  icon?: IconName;
  /** The main action of the screen: accent. At most one per screen. */
  primary?: boolean;
  /** Deletes something (Remove the source): ember with bone text. */
  danger?: boolean;
  /** Selected state of a toggle-like button (a season, a filter). */
  selected?: boolean;
  /** Does nothing now (a check that is running): faded, still focusable. */
  disabled?: boolean;
  testID?: string;
  onHoverIn?(): void;
}

export const Button = memo(function Button({
  label,
  icon,
  primary,
  danger,
  selected,
  disabled,
  testID,
  onHoverIn,
  ...press
}: ButtonProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const pal = usePalette();
  const {
    ref,
    focused,
    pressed,
    onPressIn,
    onPressOut,
    press: onPress,
  } = usePress({
    ...press,
    onPress: () => {
      if (!disabled) press.onPress?.();
    },
  });
  const fg = primary ? pal.onAccent : danger ? ON_EMBER : selected ? pal.accent : pal.bone;
  const moved = useLift(u, focused, pressed);
  const size = Math.round((u.type.heading.fontSize as number) * 1.05);
  return (
    <MotionPressable
      ref={ref}
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onHoverIn={onHoverIn}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      aria-selected={selected}
      aria-disabled={disabled}
      style={[
        st.pill,
        pal !== color ? { backgroundColor: pal.stone } : null,
        focused && pal === color && !primary && !danger && !selected ? { backgroundColor: pal.cardFocus } : null,
        primary
          ? [accentFill(pal), { borderColor: 'transparent' }, glow(u, focused ? 0.45 : 0.22, pal)]
          : danger
            ? { backgroundColor: pal.emberFill, borderColor: 'transparent' }
            : selected
              ? { backgroundColor: tint(0.16, pal), borderColor: tint(0.5, pal) }
              : null,
        moved as object,
        disabled ? { opacity: 0.5 } : null,
      ]}
    >
      {icon ? (
        <View style={st.icon}>
          <Icon name={icon} size={size} color={fg} />
        </View>
      ) : null}
      <Text variant="heading" numberOfLines={1} style={{ color: fg }}>
        {label}
      </Text>
      <Ring u={u} radius={u.radius.control} on={focused} />
    </MotionPressable>
  );
});
