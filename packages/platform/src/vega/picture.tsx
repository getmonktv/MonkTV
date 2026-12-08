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
import { LINEAR_ENDS, imageFailed, noteImageFailed } from '../common';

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

const asked = new Set<string>();
/** Loaded by a Picture or prefetched in this session: in the image cache's memory. */
const seen = new Set<string | number>();
const see = (u: string | number): void => {
  if (seen.size > 2000) seen.clear();
  seen.add(u);
};
export const imageCached = (u: string): boolean => seen.has(u);
/** Into the image cache a Picture of the same URL reads. */
export function prefetchImages(urls: readonly string[]): void {
  const fresh = urls.filter((u) => !!u && !asked.has(u) && !imageFailed(u));
  if (!fresh.length) return;
  if (asked.size > 1000) asked.clear();
  for (const u of fresh) {
    asked.add(u);
    Image.prefetch(u).then(
      (ok) => (ok ? see(u) : noteImageFailed(u)),
      () => noteImageFailed(u),
    );
  }
}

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
