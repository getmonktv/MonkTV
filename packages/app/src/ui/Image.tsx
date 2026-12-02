// Images: the platform's Picture (cached by the device, faded in only from the network), given a source only while the
// keys rest, and a URL that failed lately is not asked again. Plus a backdrop that crossfades.
import { memo, useEffect, useReducer, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { Picture, platform } from '../platform';
import { keyRest } from './keyRest';

const FAILED_MS = 10 * 60_000; // as ARVIO: a failed URL (a logo that 404s, a dead logo host) waits 10 minutes
const failed = new Map<string, number>();
/** A URL that failed lately: not asked again. */
export function failedLately(uri: string): boolean {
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
  /** False: no fade (a logo replacing a name). Default: a fade unless the device is slow. */
  fade?: boolean;
  priority?: 'low' | 'normal' | 'high';
  onLoad?(): void;
}

/** A source (a new one, or one that became `ready`) is given only while the keys rest: a held key never starts a
 *  request. Nothing renders without one, so the parent's stone and text show through. */
export const Img = memo(function Img(p: ImgProps): ReactElement | null {
  const want = p.ready !== false && p.uri && !failedLately(p.uri) ? p.uri : undefined;
  const [shown, setShown] = useState(() => (keyRest.getState().resting ? want : undefined));
  // Only an image that waits listens to the keys.
  const go = useStore(keyRest, (s) => want !== shown && s.resting);
  useEffect(() => {
    if (go) setShown(want);
  }, [go, want]);
  const [, failedNow] = useReducer((n: number) => n + 1, 0);
  if (!shown || shown !== want) return null;
  return (
    <Picture
      uri={shown}
      width={p.width}
      height={p.height}
      fit={p.fit ?? 'cover'}
      position={p.position ?? 'center'}
      fade={p.fade !== false && !platform.lowEnd}
      {...(p.priority ? { priority: p.priority } : {})}
      {...(p.onLoad ? { onLoad: p.onLoad } : {})}
      onError={() => {
        noteFailed(shown);
        failedNow();
      }}
    />
  );
});

/** Full-bleed art behind a screen. The newest image fades in over the last one that loaded, which stays until then
 *  (a cut on slow devices). */
export const Backdrop = memo(function Backdrop({
  uri,
  width,
  height,
}: {
  uri: string | undefined;
  width: number;
  height: number;
}): ReactElement {
  const [under, setUnder] = useState<string | undefined>();
  const layers = [under, uri].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, width, height, overflow: 'hidden', pointerEvents: 'none' }}>
      {layers.map((x) => (
        <View key={x} style={{ position: 'absolute', top: 0, left: 0, width, height }}>
          <Img
            uri={x}
            width={width}
            height={height}
            priority="high"
            onLoad={() => {
              if (x === uri) setUnder(x);
            }}
          />
        </View>
      ))}
    </View>
  );
});
