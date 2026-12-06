// The wide backdrop behind Home's billboard: art on the right, fading into the page to the left and below, so text on
// the left stays readable. Only fades, no decorative gradients.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { Backdrop } from './Image';
import { fade } from './theme';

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
    <View
      style={{
        position: 'absolute',
        top: 0,
        right: 0,
        width,
        height,
        pointerEvents: 'none',
      }}
    >
      {/* The page under the text is the art's own fade colour: the page's glow would show only left of the art, with
          a seam where the art begins. */}
      {width > w ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: width - w,
            backgroundColor: fade(1),
          }}
        />
      ) : null}
      <View style={{ position: 'absolute', top: 0, right: 0, width: w, height }}>
        <Backdrop uri={uri} width={w} height={height} />
        <Gradient
          colors={[fade(1), fade(0.85), fade(0.4), fade(0)]}
          direction="right"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: w * 0.6,
          }}
        />
      </View>
      <Gradient
        colors={[fade(1), fade(0.75), fade(0)]}
        direction="up"
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: height * 0.5,
        }}
      />
    </View>
  );
});
