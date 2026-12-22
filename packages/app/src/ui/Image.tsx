// Images: the platform's Picture (cached by the device, faded in only from the network), given a source only while the
// keys rest, and a URL that failed lately is not asked again. Plus a backdrop that crossfades, and the grain
// (docs/design.md › Texture): one pre-rendered tile (scripts/icons.ts) repeated under a page on the Paper ground.
import { memo, useReducer, useState, type ReactElement } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { useStore } from 'zustand';
import { Picture, animation, platform } from '../platform';
import grain from './grain.png';
import { keyRest } from './keyRest';
import { color, pe, useUi } from './theme';

export interface ImgProps {
  uri: string | undefined;
  width: number;
  height: number;
  /** False keeps the source back (outside the window of images). */
  ready?: boolean;
  fit?: 'cover' | 'contain';
  position?: 'center' | 'bottom left' | 'bottom center';
  /** False: no fade (a logo, which fades in as a whole). Default: a fade while animations are on. */
  fade?: boolean;
  /** A new source dissolves in over the old one, which stays meanwhile (also while the new one waits for key rest). */
  crossfade?: boolean;
  priority?: 'low' | 'normal' | 'high';
  onLoad?(): void;
  /** It failed (not asked again for a while). */
  onError?(): void;
}

/** A source (a new one, or one that became `ready`) is given only while the keys rest: a held key never starts a
 *  request. Nothing renders without one, so the parent's stone and text show through. */
export const Img = memo(function Img(p: ImgProps): ReactElement | null {
  // One the device has in memory starts no request: it shows at once, also out of the window and while a key is held
  // (art that was seen passes by, not grey cards).
  const cached = !!p.uri && platform.imageCached(p.uri);
  const want = (p.ready !== false || cached) && p.uri && !platform.imageFailed(p.uri) ? p.uri : undefined;
  const [shown, setShown] = useState(() => (keyRest.getState().resting || cached ? want : undefined));
  // Only an image that waits listens to the keys. Taken in this render (not in an effect): a source that may show now
  // costs no second commit.
  const go = useStore(keyRest, (s) => want !== shown && (s.resting || cached));
  if (go) setShown(want);
  const [, failedNow] = useReducer((n: number) => n + 1, 0);
  if (!shown || (shown !== want && !p.crossfade)) return null;
  return (
    <Picture
      uri={shown}
      width={p.width}
      height={p.height}
      fit={p.fit ?? 'cover'}
      position={p.position ?? 'center'}
      fade={p.fade !== false && animation.on}
      crossfade={p.crossfade}
      priority={p.priority}
      onLoad={p.onLoad}
      onError={() => {
        platform.noteImageFailed(shown);
        failedNow();
        p.onError?.();
      }}
    />
  );
});

/** Full-bleed art behind a screen. A new image dissolves in over the last one shown, which stays until then (a cut
 *  when animations are off). */
export const Backdrop = memo(function Backdrop({
  uri,
  width,
  height,
}: {
  uri: string | undefined;
  width: number;
  height: number;
}): ReactElement {
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, width, height, overflow: 'hidden', pointerEvents: 'none' }}>
      <Img uri={uri} width={width} height={height} priority="high" crossfade />
    </View>
  );
});

/** The page has its grain: what fades into the page ends in the grained colour. */
export function useGrained(): boolean {
  const u = useUi();
  return !u.tv && !u.low && !color.dark;
}

/** grain.png's side. */
const GRAIN_TILE = 240;

/** The grain under a page (the first child of a page's wrapper, never inside a scroll view): on the Paper ground of
 *  phones, tablets, web and desktop; none on a TV, on a slow device or by night. */
export function Grain(): ReactElement | null {
  const u = useUi();
  if (!useGrained()) return null;
  // The web repeats it as a background. Natively each tile is an image: they share one small bitmap, where Android's
  // resizeMode="repeat" would paint one as large as the page, for every page kept.
  const source = grain;
  if (typeof source !== 'number')
    return <Image source={{ uri: source }} resizeMode="repeat" style={[StyleSheet.absoluteFill, pe.none]} />;
  const cols = Math.ceil(u.width / GRAIN_TILE);
  const tiles = cols * Math.ceil(u.height / GRAIN_TILE);
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }, pe.none]}>
      {Array.from({ length: tiles }, (_, i) => (
        <Image
          key={i}
          source={source}
          style={{
            position: 'absolute',
            left: (i % cols) * GRAIN_TILE,
            top: Math.floor(i / cols) * GRAIN_TILE,
            width: GRAIN_TILE,
            height: GRAIN_TILE,
          }}
        />
      ))}
    </View>
  );
}
