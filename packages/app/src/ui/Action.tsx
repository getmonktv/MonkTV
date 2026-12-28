// A page's actions (docs/design.md › Title page action). With keys (TVs, a keyboard and mouse): ActionButton, an icon
// alone at rest (what plays: a raised fill with its name and the Play glyph) that fills and shows its name beside the
// icon while it has the focus or the mouse, Seal for what plays and solid for the rest, with the ring and ×1.05. With
// touch: ActionPill (the two main actions side by side: Play solid with the Play glyph, the other the surface with a
// line2 edge) and ActionTile (a wash disc over a caption, solid when on).
import { Fragment, memo, useCallback, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { platform } from '../platform';
import { Icon, type IconName } from './Icon';
import { MotionView, moves, useFrom, useLift, useTo } from './motion';
import { MotionPressable, Ring, usePress } from './press';
import { buttonLook } from './Button';
import { ProgressRing } from './Progress';
import { font, motion, themed, usePalette, useUi } from './theme';
import { Text } from './Text';

const styles = themed((u) => ({
  // Keys: 20 dp icons, 12 dp apart at rest; focused, a 36 dp tall rounded rectangle (12 dp corners) with 12 dp sides
  // and the label 8 dp after the icon (1 dp = 2 token px).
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
  keyGlyph: { alignItems: 'center' as const, justifyContent: 'center' as const },
  keyRing: u.px(64),
  keyLabel: {
    marginLeft: u.px(16),
    fontSize: u.px(24),
    lineHeight: u.px(32),
    ...font('600'),
  },
  // Touch (pt): MobileDetailsActions.
  pill: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    height: 52,
    borderRadius: Math.round(0.22 * 52),
    paddingHorizontal: 12,
    borderWidth: 1,
  },
  // Half the row, more when its words need it; the other takes the rest.
  pillMain: { minWidth: '48.6%' as const, maxWidth: '60%' as const },
  pillOther: { flex: 1 },
  pillIcon: 22,
  pillLabel: { flexShrink: 1, marginHorizontal: 8, fontSize: 16, lineHeight: 20, textAlign: 'center' as const },
  tile: {
    flex: 1,
    minHeight: 72,
    alignItems: 'center' as const,
    paddingVertical: 6,
    borderRadius: 12,
  },
  disc: { width: 44, height: 44, borderRadius: 22, alignItems: 'center' as const, justifyContent: 'center' as const },
  tileIcon: 22,
  // Wider than the tile, over its gaps: "ダウンロード" stays on one line.
  tileLabel: {
    marginTop: 6,
    width: '112%' as const,
    maxWidth: '112%' as const,
    fontSize: 12,
    lineHeight: 16,
    textAlign: 'center' as const,
  },
  // The block: at most 560 wide, from the left as the text over it (tablets); the pills 10 apart, the tiles 10 below and 4 apart, what
  // follows 18 below.
  rows: { width: '100%' as const, maxWidth: 560, marginBottom: 18 },
  row: { flexDirection: 'row' as const },
  pillGap: { width: 10 },
  tiles: { flexDirection: 'row' as const, marginTop: 10 },
  tileGap: { width: 4 },
}));

export interface ActionProps {
  icon: IconName;
  label: string;
  /** What a screen reader says, where the label is short ("Lists", "S2 E5" beside the Play glyph). */
  a11y?: string;
  onPress(): void;
  focusKey: string;
  testID: string;
  /** A toggle that is on (Watched, Watchlist): the caller passes its "on" icon and label. */
  on?: boolean;
  /** 0..1: what it started goes on (a download): a ring around its icon. */
  progress?: number;
  /** Nothing to do here (no trailer, an episode still to air): text2, still focusable, a press does nothing. */
  off?: boolean;
  /** It starts watching (Play, Resume): the Play glyph, a Seal fill under the focus. An icon 'play' implies it. */
  play?: boolean;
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
  a11y,
  onPress,
  focusKey,
  testID,
  on,
  progress,
  off,
  play,
}: ActionProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const run = useCallback(() => {
    if (!off) onPress();
  }, [off, onPress]);
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress: run,
    focusKey,
  });
  const [hovered, setHovered] = useState(false);
  const watch = play || icon === 'play';
  // What plays always shows its name; the others only while focused.
  const open = focused || hovered || watch;
  const lit = focused || hovered;
  const fill = useTo({ opacity: lit || watch ? 1 : 0 }, motion.fastMs);
  const grow = useTo({ scale: lit && moves() && !off ? 1.05 : 1 }, motion.fastMs);
  // A TV's pointer moves the remote's focus (docs/platforms.md); a computer's mouse only shows where it is.
  const hoverIn = useCallback(() => {
    if (!platform.isTV) setHovered(true);
    else onHoverIn();
  }, [onHoverIn]);
  const hoverOut = useCallback(() => {
    setHovered(false);
    onHoverOut();
  }, [onHoverOut]);
  const look = buttonLook(true, p, {
    play: watch,
    disabled: off,
    focused: lit,
    pressed: pressed && !off,
  });
  const fg = lit || watch ? look.fg : off ? p.ash : p.bone;
  const glyph = lit || watch ? look.glyph : fg;
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onHoverIn={hoverIn}
      onHoverOut={hoverOut}
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      aria-pressed={on}
      aria-disabled={off}
      testID={testID}
      style={[st.key, open ? st.keyOpen : null, grow as object]}
    >
      <MotionView
        style={[
          st.keyFill,
          { backgroundColor: look.bg, borderWidth: 1, borderColor: look.edge, pointerEvents: 'none' },
          fill as object,
        ]}
      />
      {/* A view of its own: a bare svg paints under the fill on the DOM. */}
      <View style={st.keyGlyph}>
        {progress === undefined ? null : <ProgressRing value={progress} size={st.keyRing} color={fg} />}
        <Icon name={watch && !off ? 'seal' : icon} size={st.keyIcon} color={glyph} />
      </View>
      {open ? (
        <Slide>
          <Text variant="caption" numberOfLines={1} style={[st.keyLabel, { color: fg }]}>
            {label}
          </Text>
        </Slide>
      ) : null}
      <Ring u={u} radius={u.px(24)} on={focused} />
    </MotionPressable>
  );
});

/** Touch: one of the two main actions, half the row each unless Play needs more. `primary` is Play (solid with the Play glyph); the other is
 *  the surface with a line2 edge and a chevron (Sources, which opens a list). Held: the pressed fill. */
export const ActionPill = memo(function ActionPill({
  icon,
  label,
  a11y,
  onPress,
  focusKey,
  testID,
  off,
  primary,
}: Omit<ActionProps, 'on'> & { primary?: boolean }): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress: () => {
      if (!off) onPress();
    },
    focusKey,
    holds: true,
  });
  const moved = useLift(u, focused, pressed && !off);
  const look = buttonLook(u.tv, p, { play: primary, disabled: off, focused, pressed });
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      aria-disabled={off}
      testID={testID}
      style={[
        st.pill,
        primary ? st.pillMain : st.pillOther,
        { backgroundColor: look.bg, borderColor: look.edge },
        moved as object,
      ]}
    >
      <Icon name={primary && !off ? 'seal' : icon} size={st.pillIcon} color={look.glyph} />
      <Text variant="button" numberOfLines={2} style={[st.pillLabel, { color: look.fg }]}>
        {label}
      </Text>
      {primary ? null : <Icon name="chevron-down" size={16} color={pressed ? look.fg : p.ash} />}
      <Ring u={u} radius={st.pill.borderRadius} on={focused} />
    </MotionPressable>
  );
});

/** Touch: a secondary action, an equal share of its row. */
export const ActionTile = memo(function ActionTile({
  icon,
  label,
  a11y,
  onPress,
  focusKey,
  testID,
  on,
  progress,
  off,
}: ActionProps): ReactElement {
  const u = useUi();
  const p = usePalette();
  const st = styles(u);
  const run = useCallback(() => {
    if (!off) onPress();
  }, [off, onPress]);
  const { ref, focused, pressed, onPressIn, onPressOut, press, onHoverIn, onHoverOut } = usePress({
    onPress: run,
    focusKey,
  });
  const moved = useLift(u, focused, pressed);
  return (
    <MotionPressable
      ref={ref}
      onPress={press}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      ripple="bounded"
      accessibilityRole="button"
      accessibilityLabel={a11y ?? label}
      aria-pressed={on}
      aria-disabled={off}
      testID={testID}
      style={[st.tile, moved as object]}
    >
      <View style={[st.disc, { backgroundColor: off ? p.card : on ? p.solid : p.wash }]}>
        {progress === undefined ? null : <ProgressRing value={progress} size={st.disc.width} color={p.bone} />}
        <Icon name={icon} size={st.tileIcon} color={off ? p.ash : on ? p.onSolid : p.bone} />
      </View>
      <Text variant="caption" tone={on && !off ? 'bone' : 'ash'} numberOfLines={2} style={st.tileLabel}>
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
