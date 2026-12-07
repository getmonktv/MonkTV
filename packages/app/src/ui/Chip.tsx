// A small tag (docs/design.md › Components): `plain` a wash pill (raised on TV), `outline` a quality or certification
// chip (line2 edge, text2 caption), `strong` what stands out among tags ("Last used": solid, onSolid), `live` the LIVE
// or NOW stamp (the accent, Night label, 700, tilted −2°) and `behind` the LIVE stamp behind the live edge (Night fill,
// an accent frame, Paper label). Only the stamps are red.
import { memo, type ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { font, media, usePalette, useUi } from './theme';
import { Text } from './Text';

export type ChipTone = 'plain' | 'outline' | 'strong' | 'live' | 'behind';

export const Chip = memo(function Chip({
  label,
  tone = 'plain',
  style,
  testID,
}: {
  label: string;
  tone?: ChipTone;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const p = usePalette();
  const stamp = tone === 'live' || tone === 'behind';
  const size = u.type.label.fontSize as number;
  const fill = {
    plain: u.tv ? p.card : p.wash,
    outline: 'transparent',
    strong: p.solid,
    live: p.accent,
    behind: media.ink,
  }[tone];
  const edge = {
    plain: u.tv ? p.hairline : 'transparent',
    outline: p.line2,
    strong: p.solid,
    live: p.accent,
    behind: p.accent,
  }[tone];
  const fg = { plain: p.bone, outline: p.ash, strong: p.onSolid, live: p.onAccent, behind: media.bone }[tone];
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
              paddingHorizontal: u.stacked ? 8 : u.px(14),
              borderRadius: u.radius.chip,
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
