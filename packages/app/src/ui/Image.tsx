// Images: the platform's Picture (cached by the device, faded in only from the network), given a source only while the
// keys rest, and a URL that failed lately is not asked again. Plus a backdrop that crossfades, and the grain
// (docs/design.md › Texture): one pre-rendered tile (scripts/icons.ts) repeated under a page on the Paper ground.
import { memo, useReducer, useState, type ReactElement } from 'react';
import { Image, View } from 'react-native';
import { useStore } from 'zustand';
import { Picture, animation, platform } from '../platform';
import grain from './grain.png';
import { keyRest } from './keyRest';
import { color, useUi } from './theme';

const FAILED_MS = 10 * 60_000; // as ARVIO: a failed URL (a logo that 404s, a dead logo host) waits 10 minutes
const failed = new Map<string, number>();
/** A URL that failed lately: not asked again. */
export function failedLately(uri: string): boolean {
  // A prefetch that failed (the title the user rested on: its logo) counts too.
  if (platform.imageFailed(uri)) return true;
  const at = failed.get(uri);
  if (at === undefined) return false;
  if (Date.now() - at < FAILED_MS) return true;
  failed.delete(uri);
  return false;
}
function noteFailed(uri: string): void {
  if (failed.size > 500) failed.clear();
  failed.set(uri, Date.now());
}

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
  // (as ARVIO's rows: art that was seen passes by, not grey cards).
  const cached = !!p.uri && platform.imageCached(p.uri);
  const want = (p.ready !== false || cached) && p.uri && !failedLately(p.uri) ? p.uri : undefined;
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
        noteFailed(shown);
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

const FILL = { position: 'absolute' as const, top: 0, left: 0, right: 0, bottom: 0, pointerEvents: 'none' as const };
/** The grain under a page (the first child of a page's wrapper, never inside a scroll view): on the Paper ground of
 *  phones, tablets, web and desktop; none on a TV, on a slow device or by night. */
export function Grain(): ReactElement | null {
  const u = useUi();
  if (u.tv || u.low || color.dark) return null;
  return <Image source={typeof grain === 'number' ? grain : { uri: grain }} resizeMode="repeat" style={FILL} />;
}
