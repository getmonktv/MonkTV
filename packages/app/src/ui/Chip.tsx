// A small pill of text. `plain` on surfaces, `outline` for tags (a hairline), `strong` for what stands out among tags
// (last used: tinted with the accent at 15 %, accent text), `ember` for Live and errors.
import { memo, type ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { ON_EMBER, tint, usePalette, useUi, veil } from './theme';
import { Text } from './Text';

export type ChipTone = 'plain' | 'outline' | 'strong' | 'ember';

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
  const strong = tone === 'strong';
  return (
    <View
      testID={testID}
      style={[
        {
          height: u.chip,
          justifyContent: 'center',
          alignSelf: 'flex-start',
          flexShrink: 0,
          paddingHorizontal: u.stacked ? 8 : u.px(14),
          borderRadius: u.radius.control,
          backgroundColor:
            tone === 'ember'
              ? p.emberFill
              : strong
                ? tint(0.15, p)
                : tone === 'outline'
                  ? 'transparent'
                  : veil(0.08, p),
          borderWidth: tone === 'ember' ? 0 : 1,
          borderColor: strong ? tint(0.4, p) : tone === 'outline' ? veil(0.22, p) : veil(0.08, p),
        },
        style,
      ]}
    >
      <Text
        variant="caption"
        numberOfLines={1}
        tone={tone === 'outline' ? 'ash' : 'bone'}
        style={[
          { lineHeight: u.chip - 2, fontWeight: '600' },
          tone === 'ember' ? { color: ON_EMBER } : strong ? { color: p.accent } : null,
        ]}
      >
        {label}
      </Text>
    </View>
  );
});
