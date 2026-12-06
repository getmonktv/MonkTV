// A page's actions as ARVIO's details draw them. With keys (TVs, a keyboard and mouse): ActionButton, an icon alone at
// rest that fills with the accent and shows its name beside the icon while it has the focus or the mouse; it grows, and
// has no ring. With touch: ActionPill (the two main actions side by side) and ActionTile (a round icon over a two-line
// caption, filled when the action is on).
import { Fragment, memo, useCallback, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { animation, platform } from '../platform';
import { Icon, type IconName } from './Icon';
import { keyRest } from './keyRest';
import { MotionView, useFrom, useLift, useTo } from './motion';
import { MotionPressable, Ring, setFocus, usePress } from './press';
import { accentFill, motion, themed, usePalette, useUi, veil } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  // Keys: 20 dp icons, 12 dp apart at rest; focused, a 36 dp tall rounded rectangle (12 dp corners) with 12 dp sides
  // and the label 8 dp after the icon (ARVIO's PremiumActionButton; 1 dp = 2 token px).
  key: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    height: u.px(72),
    marginRight: u.px(24),
  },
  keyOpen: { paddingHorizontal: u.px(24) },
  keyFill: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: u.px(24),
  },
  keyIcon: u.px(40),
  keyLabel: {
    marginLeft: u.px(16),
    fontSize: u.px(24),
    lineHeight: u.px(32),
    fontWeight: '600' as const,
    letterSpacing: u.px(0.6),
  },
  // Touch (pt): MobileDetailsActions.
  pill: {
    flex: 1,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    height: 52,
    borderRadius: 26,
    paddingHorizontal: 12,
  },
  pillIcon: 22,
  pillLabel: { flexShrink: 1, marginHorizontal: 8, fontSize: 16, lineHeight: 20, textAlign: 'center' as const },
  tile: {
    flex: 1,
    minHeight: 72,
    alignItems: 'center' as const,
    paddingHorizontal: 4,
    paddingVertical: 6,
    borderRadius: 12,
  },
  disc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center' as const, justifyContent: 'center' as const },
  tileIcon: 22,
  tileLabel: { marginTop: 6, minHeight: 32, fontSize: 12, lineHeight: 16, textAlign: 'center' as const },
  // The block: at most 560 wide and centred (tablets); the pills 10 apart, the tiles 10 below and 4 apart, what
  // follows 18 below.
  rows: { width: '100%' as const, maxWidth: 560, alignSelf: 'center' as const, marginBottom: 18 },
  row: { flexDirection: 'row' as const },
  pillGap: { width: 10 },
  tiles: { flexDirection: 'row' as const, marginTop: 10 },
  tileGap: { width: 4 },
}));

export interface ActionProps {
  icon: IconName;
  label: string;
  onPress(): void;
  focusKey: string;
  testID: string;
  /** A toggle that is on (Watched, Watchlist): the caller passes its "on" icon and label. */
  on?: boolean;
  /** Nothing to do here (no trailer): faded, still focusable, a press does nothing. */
  off?: boolean;
}

/** The label's entrance: it slides in from the icon as it fades in. */
function Slide({ children }: { children: ReactElement }): ReactElement {
  const u = useUi();
  return <MotionView style={useFrom({ opacity: 0, x: -u.px(12) }, motion.fastMs) as object}>{children}</MotionView>;
}

/** Keys: the icon alone; with the focus (or a mouse over it) the accent fill, the label and a 5 % growth. The width
 *  changes at once; the fill and the label fade in. Tests find the focused one by the fill (test id "ring"). */
export const ActionButton = memo(function ActionButton({
  icon,
  label,
  onPress,
  focusKey,
  testID,
  on,
  off,
}: ActionProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const run = useCallback(() => {
    if (!off) onPress();
  }, [off, onPress]);
  const { ref, focused, pressed, onPressIn, onPressOut, press, focusKey: key } = usePress({ onPress: run, focusKey });
  const [hovered, setHovered] = useState(false);
  const open = focused || hovered;
  const fill = useTo({ opacity: open ? 1 : 0 }, motion.fastMs);
  const grow = useTo({ scale: pressed ? 0.97 : open && animation.on && !animation.reduced ? 1.05 : 1 }, motion.fastMs);
  // A TV's pointer moves the remote's focus (docs/platforms.md); a computer's mouse only shows where it is.
  const hoverIn = useCallback(() => {
    if (!platform.isTV) setHovered(true);
    else if (keyRest.getState().pointer) void setFocus(key);
  }, [key]);
  const hoverOut = useCallback(() => setHovered(false), []);
  const fg = open ? p.onAccent : p.bone;
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onHoverIn={hoverIn}
      onHoverOut={hoverOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      aria-disabled={off}
      testID={testID}
      style={[st.key, open ? st.keyOpen : null, grow as object, off ? { opacity: 0.4 } : null]}
    >
      <MotionView
        {...(focused ? { testID: 'ring' } : {})}
        style={[st.keyFill, accentFill(p), { pointerEvents: 'none' }, fill as object]}
      />
      {/* A view of its own: a bare svg paints under the fill on the DOM. */}
      <View>
        <Icon name={icon} size={st.keyIcon} color={fg} />
      </View>
      {open ? (
        <Slide>
          <Text variant="caption" numberOfLines={1} style={[st.keyLabel, { color: fg }]}>
            {label}
          </Text>
        </Slide>
      ) : null}
    </MotionPressable>
  );
});

/** Touch: one of the two main actions, half the row each. `primary` is the accent (Play); the other is a dark pill
 *  with a hairline edge and a chevron (Sources, which opens a list). */
export const ActionPill = memo(function ActionPill({
  icon,
  label,
  onPress,
  focusKey,
  testID,
  primary,
}: Omit<ActionProps, 'on' | 'off'> & { primary?: boolean }): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({ onPress, focusKey });
  const moved = useLift(u, focused, pressed);
  const fg = primary ? p.onAccent : p.bone;
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      style={[
        st.pill,
        primary ? accentFill(p) : { backgroundColor: p.stone, borderWidth: 1, borderColor: veil(0.1, p) },
        moved as object,
      ]}
    >
      <Icon name={icon} size={st.pillIcon} color={fg} />
      <Text
        variant="heading"
        numberOfLines={2}
        style={[st.pillLabel, { color: fg, fontWeight: primary ? '600' : '500' }]}
      >
        {label}
      </Text>
      {primary ? null : <Icon name="chevron-down" size={16} color={p.ash} />}
      <Ring u={u} radius={st.pill.borderRadius} on={focused} />
    </MotionPressable>
  );
});

/** Touch: a secondary action, an equal share of its row. */
export const ActionTile = memo(function ActionTile({
  icon,
  label,
  onPress,
  focusKey,
  testID,
  on,
  off,
}: ActionProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const run = useCallback(() => {
    if (!off) onPress();
  }, [off, onPress]);
  const { ref, focused, pressed, onPressIn, onPressOut, press } = usePress({ onPress: run, focusKey });
  const moved = useLift(u, focused, pressed);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-pressed={on}
      aria-disabled={off}
      testID={testID}
      style={[st.tile, moved as object, off ? { opacity: 0.4 } : null]}
    >
      <View style={[st.disc, { backgroundColor: on ? p.bone : veil(0.09, p) }]}>
        <Icon name={icon} size={st.tileIcon} color={on ? p.ink : p.bone} />
      </View>
      {/* Two lines always: the row keeps its height however the labels wrap. */}
      <Text variant="caption" tone={on ? 'bone' : 'ash'} numberOfLines={2} style={st.tileLabel}>
        {label}
      </Text>
      <Ring u={u} radius={st.tile.borderRadius} on={focused} />
    </MotionPressable>
  );
});

/** Touch: the pills on one row, the tiles on the next. */
export function ActionRows({ pills, tiles }: { pills: ReactElement[]; tiles: ReactElement[] }): ReactElement {
  const st = styles(useUi());
  const spaced = (list: ReactElement[], gap: object): ReactElement[] =>
    list.map((x, i) => (
      <Fragment key={i}>
        {i ? <View style={gap} /> : null}
        {x}
      </Fragment>
    ));
  return (
    <View style={st.rows}>
      <View style={st.row}>{spaced(pills, st.pillGap)}</View>
      <View style={st.tiles}>{spaced(tiles, st.tileGap)}</View>
    </View>
  );
}
