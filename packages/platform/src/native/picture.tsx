// Picture, Gradient and Surface of the Android and iOS builds: expo-image, expo-linear-gradient and Liquid Glass.
import { memo, useRef, type ReactNode } from 'react';
import { Platform as RN, View } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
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
  // React Native draws CSS radial gradients itself (backgroundImage); expo-linear-gradient has no radial one.
  if (props.direction === 'radial')
    return (
      <View
        pointerEvents="none"
        style={[{ backgroundImage: `radial-gradient(closest-side, ${props.colors.join(', ')})` }, props.style as never]}
      />
    );
  const [start, end] = LINEAR_ENDS[props.direction];
  const c = props.colors;
  // LinearGradient needs two colors at least.
  const colors = (c.length > 1 ? c : [c[0] ?? 'transparent', c[0] ?? 'transparent']) as unknown as readonly [
    string,
    string,
    ...string[],
  ];
  return <LinearGradient colors={colors} start={start} end={end} pointerEvents="none" style={props.style as never} />;
};

/** Only network loads fade: a disk or memory hit (a poster seen before, a prefetched one) shows at once. */
const FADE = { duration: 150, effect: 'cross-dissolve', timing: 'ease-out', skipOnCacheHit: 'all' } as const;
/** The hero: the old image dissolves into the new one, cached or not. */
const CROSSFADE = { duration: 300, effect: 'cross-dissolve', timing: 'ease-out' } as const;
/** The hero's first image (nothing to dissolve from): a cached one shows at once, as on the web. */
const FIRST = { ...CROSSFADE, skipOnCacheHit: 'all' } as const;

/** expo-image: memory and disk cache (SDWebImage on iOS, Glide on Android). The stone box around it is the placeholder. */
export const Picture: PictureComponent = memo(function Picture(p: PictureProps): ReactNode {
  const shown = useRef(false);
  return (
    <Image
      source={p.uri}
      style={{ width: p.width, height: p.height }}
      contentFit={p.fit}
      contentPosition={p.position ?? 'center'}
      cachePolicy="memory-disk"
      // iOS: no redraw to the view's size. expo-image does it on the main thread at every load, cached or not (a row
      // of posters mounting stalled a scroll); the catalog's sizes are close to the views', the GPU scales. Android's
      // Glide downsamples while it decodes, off the main thread: kept.
      allowDownscaling={RN.OS !== 'ios'}
      // Cards keep their slot when a row's items change: the old poster must not show while the new one loads. A
      // crossfade keeps it on purpose, until the new one dissolves in.
      {...(p.crossfade ? {} : { recyclingKey: String(p.uri) })}
      priority={p.priority ?? 'normal'}
      transition={p.fade ? (p.crossfade ? (shown.current ? CROSSFADE : FIRST) : FADE) : null}
      onLoad={() => {
        shown.current = true;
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
/** Into expo-image's memory and disk cache, the same key (the URL) a Picture reads. */
export function prefetchImages(urls: readonly string[]): void {
  const fresh = urls.filter((u) => !!u && !asked.has(u) && !imageFailed(u));
  if (!fresh.length) return;
  if (asked.size > 1000) asked.clear();
  for (const u of fresh) asked.add(u);
  // One by one: a URL that fails (a logo that 404s) is known, and not asked again by a Picture.
  for (const u of fresh)
    Image.prefetch(u, 'memory-disk').then(
      (ok) => (ok ? see(u) : noteImageFailed(u)),
      () => noteImageFailed(u),
    );
}

declare const process: { env: { EXPO_PUBLIC_TV?: string } };
declare const require: (id: string) => unknown;
/** Never on a TV: TV builds (EXPO_PUBLIC_TV) leave the module out (Apple TV does not link it). */
const G =
  process.env.EXPO_PUBLIC_TV === '1' ? undefined : (require('expo-glass-effect') as typeof import('expo-glass-effect'));
const GlassView = G?.GlassView;

/** iOS 26 Liquid Glass (and an Xcode 26 build); computed once. Never on a TV. */
export const glass = ((): boolean => {
  try {
    return !!G && !RN.isTV && RN.OS === 'ios' && G.isLiquidGlassAvailable() && G.isGlassEffectAPIAvailable();
  } catch (_e) {
    return false;
  }
})();

/** The chrome's material: the system's glass where there is one (Reduce Transparency makes it frosted by itself), the
 *  app's colour elsewhere. */
export const Surface: SurfaceComponent = function Surface(p: SurfaceProps): ReactNode {
  const common = {
    ...(p.testID ? { testID: p.testID } : {}),
    ...(p.pointerEvents ? { pointerEvents: p.pointerEvents } : {}),
  };
  if (glass && GlassView)
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={p.scheme}
        isInteractive={!!p.interactive}
        {...(p.tint ? { tintColor: p.tint } : {})}
        style={p.style as never}
        {...common}
      >
        {p.children}
      </GlassView>
    );
  return (
    <View style={[p.style as never, { backgroundColor: p.fill }]} {...common}>
      {p.children}
    </View>
  );
};
