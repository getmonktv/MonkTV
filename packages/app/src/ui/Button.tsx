// The one button (docs/design.md › Components), drawn from its props, the tokens and the input only. Variants: `play`
// (what starts watching: the Play glyph in the accent), `primary` (one per view), secondary (the default), `selected`
// (a season pill: as a selected chip) and `disabled` (readable and focusable; OK does nothing).
// Touch and mouse: play and primary solid, secondary the surface with a line2 edge; held past pressDelay the pressed
// fill (Seal-deep) with onPressed. Keyboard: the same, with a 2 px ring. Remote: raised with a line edge at rest; the
// focus flips the fill to solid (Seal on play) with the ring and ×1.03, the fill bleeding in; pressed only on `stays`.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Icon, type IconName } from './Icon';
import { useLift } from './motion';
import { Bleed, MotionPressable, Ring, usePress, type PressOptions } from './press';
import { themed, usePalette, useUi, type Palette } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  pill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    height: u.button,
    paddingHorizontal: u.size(18, 32),
    borderRadius: u.radius.control,
    borderWidth: 1,
  },
  icon: { marginRight: u.size(8, 12) },
  iconSize: u.size(18, 28),
}));

export interface ButtonProps extends PressOptions {
  label: string;
  /** What a screen reader says, where the label is short ("S2 E5" beside the Play glyph). */
  a11y?: string;
  icon?: IconName;
  /** Starts watching (Play, Resume, Play now): the Play glyph in the accent; Seal-filled under the remote's focus. */
  play?: boolean;
  /** The main action of the view: solid. At most one per view. */
  primary?: boolean;
  /** A toggle-like button that is chosen (a season): the selected chip's look. */
  selected?: boolean;
  /** Does nothing now (a check that is running): raised, text2, still focusable; OK visibly does nothing. */
  disabled?: boolean;
  /** Its action stays on the page (a toggle, a dialog opener): a held OK shows the pressed fill. */
  stays?: boolean;
  testID?: string;
}

interface Look {
  bg: string;
  edge: string;
  edgeWidth?: number;
  fg: string;
  glyph: string;
}

/** The fill, edge and label colours of a state (docs/design.md › Components, per input). `remote`: the remote's look. */
export function buttonLook(
  remote: boolean,
  p: Palette,
  s: { play?: boolean; primary?: boolean; selected?: boolean; disabled?: boolean; focused: boolean; pressed: boolean },
): Look {
  const glyphAtRest = s.play ? p.accent : undefined;
  if (s.disabled) return { bg: p.card, edge: remote ? p.hairline : p.card, fg: p.ash, glyph: p.ash };
  if (s.pressed) return { bg: p.accentHi, edge: p.accentHi, fg: p.onPressed, glyph: p.onPressed };
  if (remote) {
    if (s.focused && s.play) return { bg: p.accent, edge: p.accent, fg: p.onAccent, glyph: p.onAccent };
    if (s.focused) return { bg: p.solid, edge: p.solid, fg: p.onSolid, glyph: p.onSolid };
    if (s.selected) return { bg: p.cardFocus, edge: p.bone, edgeWidth: 1.5, fg: p.bone, glyph: p.bone };
    return { bg: p.card, edge: s.primary ? p.line2 : p.hairline, fg: p.bone, glyph: glyphAtRest ?? p.bone };
  }
  if (s.play || s.primary) return { bg: p.solid, edge: p.solid, fg: p.onSolid, glyph: glyphAtRest ?? p.onSolid };
  if (s.selected) return { bg: p.cardFocus, edge: p.bone, edgeWidth: 1.5, fg: p.bone, glyph: p.bone };
  return { bg: p.stone, edge: p.line2, fg: p.bone, glyph: p.bone };
}

export const Button = memo(function Button({
  label,
  a11y,
  icon,
  play,
  primary,
  selected,
  disabled,
  stays,
  testID,
  ...press
}: ButtonProps): ReactElement {
  const u = useUi();
  const st = styles(u);
  const p = usePalette();
  const {
    ref,
    focused,
    pressed,
    onPressIn,
    onPressOut,
    press: onPress,
    onHoverIn,
    onHoverOut,
  } = usePress({
    ...press,
    holds: !u.tv || stays,
    onPress: () => {
      if (!disabled) press.onPress?.();
    },
  });
  const held = pressed && !disabled;
  // Every action that starts watching carries the Play glyph; the transport's play/pause is an IconButton.
  const watch = play || icon === 'play';
  const glyph = watch ? 'seal' : icon;
  const look = buttonLook(u.tv, p, { play: watch, primary, selected, disabled, focused, pressed: held });
  const moved = useLift(u, focused && !disabled, held);
  return (
    <MotionPressable
      ref={ref}
      onPress={onPress}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      testID={testID}
      aria-selected={selected}
      aria-disabled={disabled}
      style={[
        st.pill,
        { backgroundColor: u.tv && focused && !held && !disabled ? p.card : look.bg, borderColor: look.edge },
        look.edgeWidth ? { borderWidth: look.edgeWidth } : null,
        moved as object,
      ]}
    >
      {u.tv && focused && !held && !disabled ? <Bleed color={look.bg} radius={u.radius.control} /> : null}
      {glyph ? (
        <View style={st.icon}>
          <Icon name={glyph} size={st.iconSize} color={look.glyph} />
        </View>
      ) : null}
      <Text variant="button" numberOfLines={1} style={{ color: look.fg, flexShrink: 1 }}>
        {label}
      </Text>
      <Ring u={u} radius={u.radius.control} on={focused} />
    </MotionPressable>
  );
});
