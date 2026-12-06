// The wide backdrop behind Home's billboard: art on the right, fading into the page to the left and below, so text on
// the left stays readable. Only fades, no decorative gradients. HeroFades are the same fades over any art box (the
// title page's media box, its trailer included).
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import { Gradient } from '../platform';
import { Backdrop } from './Image';
import { fade } from './theme';

/** Fades over an art box of `width`×`height` into the page: from its left edge (`left`) and up from its bottom. */
export const HeroFades = memo(function HeroFades({
  width,
  height,
  left = true,
}: {
  width: number;
  height: number;
  left?: boolean;
}): ReactElement {
  return (
    <>
      {left ? (
        <Gradient
          colors={[fade(1), fade(0.85), fade(0.4), fade(0)]}
          direction="right"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: width * 0.6, pointerEvents: 'none' }}
        />
      ) : null}
      <Gradient
        colors={[fade(1), fade(0.75), fade(0)]}
        direction="up"
        style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: height * 0.5, pointerEvents: 'none' }}
      />
    </>
  );
});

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
    <View style={{ position: 'absolute', top: 0, right: 0, width, height, pointerEvents: 'none' }}>
      {/* The page under the text is the art's own fade colour: the page's glow would show only left of the art, with
          a seam where the art begins. */}
      {width > w ? (
        <View
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: width - w, backgroundColor: fade(1) }}
        />
      ) : null}
      <View style={{ position: 'absolute', top: 0, right: 0, width: w, height }}>
        <Backdrop uri={uri} width={w} height={height} />
        <HeroFades width={w} height={height} />
      </View>
    </View>
  );
});
