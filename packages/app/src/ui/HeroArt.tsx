// The wide backdrop behind Home's billboard: art on the right, fading into the page to the left and below, so text on
// the left stays readable. Only fades, no decorative gradients (docs/design.md › Principles: a picture's own fades,
// which end in the page colour, and the player's scrims). HeroFades are the same fades over any art box (the title
// page's media box, its trailer included); Fade is one of them on any edge.
import { memo, type ReactElement } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Gradient } from '../platform';
import { Backdrop, useGrained } from './Image';
import { fade, media, scrim, useUi } from './theme';

const FROM = { top: 'down', bottom: 'up', left: 'right', right: 'left' } as const;
type Edge = keyof typeof FROM;
/** The stops from the edge in: art into the page; Night over video and stills, 88 % at the edge, so the text there
 *  sits on at least the scrim's 80 %; the status bar's, whose clock is at its middle. */
const STOPS = { page: [1, 0.75, 0], bar: [1, 0.9, 0], scrim: [0.88, 0.5, 0] } as const;

/** A fade from `edge`, `size` deep (the whole box without one): into the page (`page`, a picture's own fade) or Night
 *  (`scrim`, over video, a still or a preview, in every theme). Absolutely placed on its edge unless `style` places it;
 *  never takes a touch. */
export const Fade = memo(function Fade({
  edge,
  size,
  to = 'page',
  flat,
  style,
}: {
  edge: Edge;
  size?: number;
  to?: keyof typeof STOPS;
  /** Under a band filled with the plain page colour, which hides the grain. */
  flat?: boolean;
  style?: StyleProp<ViewStyle>;
}): ReactElement {
  const grained = useGrained() && !flat;
  const across = edge === 'top' || edge === 'bottom';
  const place = {
    position: 'absolute' as const,
    [edge]: 0,
    ...(size === undefined
      ? { top: 0, bottom: 0, left: 0, right: 0 }
      : across
        ? { left: 0, right: 0, height: size }
        : { top: 0, bottom: 0, width: size }),
    pointerEvents: 'none' as const,
  };
  return (
    <Gradient
      colors={STOPS[to].map((a) => (to === 'scrim' ? scrim(a, media) : fade(a, grained)))}
      direction={FROM[edge]}
      style={[place, style]}
    />
  );
});

/** Phones: under the status bar, over a page that scrolls to the screen's top, so the clock reads over what passes
 *  below it. Fixed: a sibling after the scroll view. */
export function StatusFade(): ReactElement | null {
  const u = useUi();
  const { top } = useSafeAreaInsets();
  return u.stacked && top ? <Fade edge="top" size={top + 12} to="bar" /> : null;
}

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
  const grained = useGrained();
  return (
    <>
      {left ? (
        <Gradient
          colors={[1, 0.85, 0.4, 0].map((a) => fade(a, grained))}
          direction="right"
          style={{ position: 'absolute', top: 0, bottom: 0, left: 0, width: width * 0.6, pointerEvents: 'none' }}
        />
      ) : null}
      {/* A pixel past the box: a fraction of one would leave the art's last row in sight. */}
      <Fade edge="bottom" size={height * 0.5} style={{ bottom: -1 }} />
    </>
  );
});

export const HeroArt = memo(function HeroArt({
  uri,
  width,
  height: h,
}: {
  uri: string | undefined;
  width: number;
  height: number;
}): ReactElement {
  const grained = useGrained();
  const height = Math.round(h);
  const w = Math.min(width, Math.round((height * 16) / 9));
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, width, height, pointerEvents: 'none' }}>
      {/* The page under the text is the art's own fade colour, so no seam shows where the art begins. */}
      {width > w ? (
        <View
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: width - w,
            backgroundColor: fade(1, grained),
          }}
        />
      ) : null}
      <View style={{ position: 'absolute', top: 0, right: 0, width: w, height }}>
        <Backdrop uri={uri} width={w} height={height} />
        <HeroFades width={w} height={height} />
      </View>
    </View>
  );
});
