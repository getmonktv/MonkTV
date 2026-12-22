// A small tag (docs/design.md › Components): `outline` a quality or certification chip (line2 edge, text2 caption),
// `strong` what stands out among tags ("Last used": solid, onSolid), `live` the LIVE or NOW stamp (the accent, Night
// label, 700, tilted −2°) and `behind` the LIVE stamp behind the live edge (Night fill, an accent frame, Paper label);
// `note` says something over a picture (a scrim pill, Paper caption: a card's date, the preview's "Waiting"). Only the
// stamps are red.
import { memo, type ReactElement } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { Icon, type IconName } from './Icon';
import { Bleed, Focusable } from './press';
import { color, font, media, usePalette, useUi, type Ui } from './theme';
import { Text } from './Text';

export type ChipTone = 'outline' | 'strong' | 'live' | 'behind' | 'note';

export const Chip = memo(function Chip({
  label,
  tone,
  style,
  testID,
}: {
  label: string;
  tone: ChipTone;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const p = usePalette();
  const stamp = tone === 'live' || tone === 'behind';
  const size = u.type.label.fontSize as number;
  const fill = {
    outline: 'transparent',
    strong: p.solid,
    live: p.accent,
    behind: media.ink,
    note: media.scrim,
  }[tone];
  const edge = {
    outline: p.line2,
    strong: p.solid,
    live: p.accent,
    behind: p.accent,
    note: 'transparent',
  }[tone];
  const fg = {
    outline: p.ash,
    strong: p.onSolid,
    live: p.onAccent,
    behind: media.bone,
    note: media.bone,
  }[tone];
  return (
    <View
      testID={testID}
      style={[
        stamp
          ? {
              paddingVertical: Math.round(0.32 * size),
              paddingHorizontal: Math.round(0.45 * size),
              borderRadius: u.radius.stamp,
              borderWidth: tone === 'behind' ? Math.max(1, Math.round(0.12 * size)) : 0,
              transform: [{ rotate: '-2deg' }],
            }
          : {
              height: u.chip,
              justifyContent: 'center',
              paddingHorizontal: u.size(8, 14),
              borderRadius: tone === 'note' ? u.radius.pill : u.radius.chip,
              borderWidth: 1,
            },
        { alignSelf: 'flex-start', flexShrink: 0, backgroundColor: fill, borderColor: edge },
        style,
      ]}
    >
      <Text
        variant={stamp ? 'label' : 'caption'}
        numberOfLines={1}
        style={[
          { color: fg },
          stamp
            ? [font('700'), { letterSpacing: 0.08 * size, textTransform: 'uppercase', lineHeight: size + 2 }]
            : { lineHeight: u.chip - 2 },
        ]}
      >
        {label}
      </Text>
    </View>
  );
});

/** A chip row's chip (docs/design.md › Chip / filter): filters, recent searches, a search's scope. Rest: a wash (wide
 *  screens and TVs, where it may lie over art: raised with its line edge); focused: the ring (a remote's focus also fills it solid); set (`on`): its value as the label, a 1.5 px text edge
 *  on washHi. A chevron when it opens choices, a × when pressing it takes it away; faded (`dim`) when it does nothing
 *  here. */
export function FilterChip(p: {
  id: string;
  icon?: IconName;
  label: string;
  a11y?: string;
  on?: boolean;
  chevron?: boolean;
  close?: boolean;
  dim?: boolean;
  onPress(): void;
  /** Remote focus: a sideways row brings the chip into view. */
  onFocus?(): void;
}): ReactElement {
  const u = useUi();
  const on = !!p.on;
  const r = u.radius.chip;
  return (
    <Focusable
      focusKey={p.id}
      testID={p.id}
      label={p.a11y ?? p.label}
      selected={on}
      onPress={p.onPress}
      onFocus={p.onFocus}
      ringRadius={r}
      style={{
        height: chipHeight(u),
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.size(12, 14),
        marginRight: u.size(8, 10),
        marginBottom: u.size(0, 10),
        borderRadius: r,
        borderWidth: on ? 1.5 : 1,
        borderColor: on ? color.bone : u.stacked ? 'transparent' : color.hairline,
        backgroundColor: on && u.stacked ? color.cardFocus : u.stacked ? color.wash : color.card,
      }}
    >
      {(focused) => {
        // A remote's focus flips the fill; a keyboard's is the ring alone.
        const flip = focused && u.tv;
        const fg = flip ? color.onSolid : color.bone;
        // The words alone fade: the fill still covers what is under it.
        const opacity = p.dim ? 0.45 : 1;
        return (
          <>
            {on && !u.stacked ? (
              <View style={[StyleSheet.absoluteFill, { borderRadius: r, backgroundColor: color.cardFocus }]} />
            ) : null}
            {flip ? <Bleed color={color.solid} radius={r} /> : null}
            {p.icon ? (
              <View style={{ marginRight: u.size(6, 8), opacity }}>
                <Icon name={p.icon} size={u.size(16, 22)} color={fg} />
              </View>
            ) : null}
            <Text variant="button" numberOfLines={1} style={{ maxWidth: u.size(180, 320), color: fg, opacity }}>
              {p.label}
            </Text>
            {p.chevron || p.close ? (
              <View style={{ marginLeft: u.size(4, 6), opacity }}>
                <Icon name={p.close ? 'close' : 'chevron-down'} size={u.size(14, 20)} color={fg} />
              </View>
            ) : null}
          </>
        );
      }}
    </Focusable>
  );
}

/** A chip row's height: a touch target on phones. */
export const chipHeight = (u: Ui): number => (u.stacked ? u.button : u.px(56));
