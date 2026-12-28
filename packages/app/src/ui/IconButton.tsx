// A round button with one icon (docs/design.md › Components): at rest a surface disc with a line edge (raised on a
// TV), a scrim disc over video; focused, a solid disc with the ring; `on`, a text glyph on washHi; held, the pressed
// fill. Dimmed: raised with a text2 glyph, still focusable.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { buttonLook } from './Button';
import { Icon, type IconName } from './Icon';
import { useLift } from './motion';
import { ProgressRing } from './Progress';
import { MotionPressable, Ring, usePress } from './press';
import { usePalette, useUi, media } from './theme';
import { Text } from './Text';

export interface IconButtonProps {
  icon: IconName;
  label: string;
  onPress(): void;
  focusKey?: string;
  testID?: string;
  /** A toggle that is on. */
  on?: boolean;
  /** 0..1: what it started goes on (a download): a ring at its edge. */
  progress?: number;
  /** Nothing happens on press (the first row's Up); still focusable. */
  dim?: boolean;
  overVideo?: boolean;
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
  progress,
  dim,
  overVideo,
  size,
  hint,
  focusable,
  onArrow,
}: IconButtonProps): ReactElement {
  const u = useUi();
  const page = usePalette();
  // Over a picture: the media palette in every theme (a Paper glyph on the scrim).
  const p = overVideo ? media : page;
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress,
    focusKey,
    focusable,
    onArrow,
    holds: !u.tv || on !== undefined,
  });
  const d = size ?? u.button;
  const held = pressed && !dim;
  const lit = focused && u.tv && !dim;
  // The button's state table (its edge is its own); at rest over video, the scrim.
  const look = buttonLook(u.tv, p, { selected: on, disabled: dim, focused, pressed: held });
  const bg = overVideo && !lit && !held && !on && !dim ? p.scrim : look.bg;
  const moved = useLift(u, focused && !dim, held);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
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
          borderColor: overVideo && !lit && !held ? 'transparent' : p.hairline,
        },
        moved as object,
      ]}
    >
      {progress === undefined ? null : <ProgressRing value={progress} size={d} color={look.fg} />}
      <View>
        <Icon name={icon} size={Math.round(d * 0.46)} color={look.fg} />
      </View>
      <Ring u={u} radius={d / 2} on={focused} />
      {hint && focused ? (
        // In a box of its own: a one-line Text is never wider than its parent on the web, and the button cut it.
        <View style={{ position: 'absolute', top: d + u.px(12), right: 0, width: u.px(320), alignItems: 'flex-end' }}>
          <Text variant="caption" numberOfLines={1}>
            {label}
          </Text>
        </View>
      ) : null}
    </MotionPressable>
  );
});
