// Picture, Gradient and Surface on Vega: React Native's Image (Vega's own cache) and react-native-linear-gradient's
// Vega port. No glass.
import { memo, type ReactNode } from 'react';
import { Image, View } from 'react-native';
import LinearGradient from '@amazon-devices/react-linear-gradient';
import type {
  GradientComponent,
  GradientProps,
  PictureComponent,
  PictureProps,
  SurfaceComponent,
  SurfaceProps,
} from '../types';
import { LINEAR_ENDS, imageMemory } from '../common';

export const Gradient: GradientComponent = function Gradient(props: GradientProps): ReactNode {
  // The pages' soft glows: Amazon's gradient port draws no radial one.
  if (props.direction === 'radial') return null;
  const [start, end] = LINEAR_ENDS[props.direction];
  const c = props.colors;
  // Two colors at least.
  const colors = c.length > 1 ? [...c] : [c[0] ?? 'transparent', c[0] ?? 'transparent'];
  return <LinearGradient colors={colors} start={start} end={end} pointerEvents="none" style={props.style as never} />;
};

/** No fade and no placement inside the box: React Native's Image has neither. The stone box around it is the
 *  placeholder. */
export const Picture: PictureComponent = memo(function Picture(p: PictureProps): ReactNode {
  return (
    <Image
      source={typeof p.uri === 'number' ? p.uri : { uri: p.uri }}
      style={{ width: p.width, height: p.height }}
      resizeMode={p.fit}
      onLoad={() => {
        see(p.uri);
        p.onLoad?.();
      }}
      {...(p.onError ? { onError: p.onError } : {})}
    />
  );
});

/** Into the image cache a Picture of the same URL reads. */
const { see, imageCached, prefetchImages } = imageMemory((u) => Image.prefetch(u));
export { imageCached, prefetchImages };

export const Surface: SurfaceComponent = function Surface(p: SurfaceProps): ReactNode {
  return (
    <View
      style={[p.style as never, { backgroundColor: p.fill }]}
      {...(p.testID ? { testID: p.testID } : {})}
      {...(p.pointerEvents ? { pointerEvents: p.pointerEvents } : {})}
    >
      {p.children}
    </View>
  );
};
