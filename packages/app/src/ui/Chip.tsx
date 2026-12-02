// A small pill of text. `plain` on stone surfaces, `outline` for tags, `strong` for what stands out among tags (last
// used), `ember` for Live and errors.
import { memo, type ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { ON_EMBER, usePalette, useUi, veil } from './theme';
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
  const line = tone === 'outline' || tone === 'strong';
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
          borderRadius: u.radius.pill,
          backgroundColor: tone === 'ember' ? p.emberFill : line ? 'transparent' : veil(0.1, p),
          borderWidth: line ? 1 : 0,
          borderColor: tone === 'strong' ? p.bone : veil(0.3, p),
        },
        style,
      ]}
    >
      <Text
        variant="caption"
        numberOfLines={1}
        tone={tone === 'outline' ? 'ash' : 'bone'}
        style={[{ lineHeight: u.chip - 2 }, tone === 'ember' ? { color: ON_EMBER } : null]}
      >
        {label}
      </Text>
    </View>
  );
});
