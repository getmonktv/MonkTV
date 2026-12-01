// The wide backdrop behind Home's billboard and the title page's header: art on the right, ink scrims to the left and
// below, so text on the left stays readable. Only scrims, no decorative gradients.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { Backdrop } from './Image';
import { scrim } from './theme';

export const HeroArt = memo(function HeroArt({
  uri,
  width,
  height,
}: {
  uri: string | undefined;
  width: number;
  height: number;
}): ReactElement {
  const w = Math.min(width, Math.round((height * 16) / 9));
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, width: w, height, pointerEvents: 'none' }}>
      <Backdrop uri={uri} width={w} height={height} />
      <Gradient
        colors={[scrim(1), scrim(0.85), scrim(0.4), scrim(0)]}
        direction="right"
        style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: w * 0.6 }}
      />
      <Gradient
        colors={[scrim(1), scrim(0.75), scrim(0)]}
        direction="up"
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * 0.5 }}
      />
    </View>
  );
});
