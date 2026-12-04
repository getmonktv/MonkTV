// A QR code (Type on your phone, an account's sign-in page): dark modules on white with a quiet zone whatever the
// theme, as phones read it best; one SVG path, cheap to draw on a slow TV.
import { useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { qrPath } from './qrPath';
import { useUi } from './theme';

/** `side`: the code's own side, the quiet zone is added around it. `label`: what a screen reader says. */
export function QrCode({
  text,
  side,
  label,
  testID,
}: {
  text: string;
  side: number;
  label?: string;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const qr = useMemo(() => qrPath(text), [text]);
  return (
    <View
      {...(testID ? { testID } : {})}
      {...(label ? { accessibilityLabel: label } : {})}
      style={{ backgroundColor: '#FFFFFF', padding: u.stacked ? 12 : u.px(20), borderRadius: u.radius.panel }}
    >
      <Svg width={side} height={side} viewBox={`0 0 ${qr.size} ${qr.size}`}>
        <Path d={qr.path} fill="#000000" />
      </Svg>
    </View>
  );
}
