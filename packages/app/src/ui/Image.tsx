// Images that load only after key rest, with an explicit size, and a crossfading backdrop.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { Image as RNImage, View, type ImageStyle, type StyleProp } from 'react-native';
import { useStore } from 'zustand';
import { keyRest } from './keyRest';
import { motion, transition, useUi } from './theme';

export interface ImgProps {
  uri: string | undefined;
  width: number;
  height: number;
  /** False keeps the source back (outside the row's image window). */
  ready?: boolean;
  fit?: 'cover' | 'contain';
  style?: StyleProp<ImageStyle>;
  onLoad?(): void;
  testID?: string;
}

/** A source (a new one, or one that just became `ready`) is given to the image only while the keys rest: a held key never
 *  starts a request. Nothing renders without one, so the parent's own background and text show through. */
export const Img = memo(function Img({
  uri,
  width,
  height,
  ready = true,
  fit = 'cover',
  style,
  onLoad,
  testID,
}: ImgProps): ReactElement | null {
  const want = ready ? uri : undefined;
  const [shown, setShown] = useState(() => (keyRest.getState().resting ? want : undefined));
  // Only an image that waits listens to the keys.
  const go = useStore(keyRest, (s) => want !== shown && s.resting);
  useEffect(() => {
    if (go) setShown(want);
  }, [go, want]);
  const [broken, setBroken] = useState<string | undefined>();
  if (!shown || shown !== want || shown === broken) return null;
  return (
    <RNImage
      source={{ uri: shown, width, height }}
      resizeMode={fit}
      style={[{ width, height }, style]}
      testID={testID}
      onError={() => setBroken(shown)}
      {...(onLoad ? { onLoad } : {})}
    />
  );
});

/** Full-bleed art behind a screen. The new image shows once it has loaded (a short fade, a cut on slow devices); the old
 *  one stays until then. */
export const Backdrop = memo(function Backdrop({
  uri,
  width,
  height,
}: {
  uri: string | undefined;
  width: number;
  height: number;
}): ReactElement {
  const u = useUi();
  const [shown, setShown] = useState<string | undefined>();
  const layers = [shown, uri].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  return (
    <View style={{ position: 'absolute', top: 0, right: 0, width, height, overflow: 'hidden', pointerEvents: 'none' }}>
      {layers.map((x) => (
        <View
          key={x}
          style={[
            { position: 'absolute', top: 0, left: 0, width, height, opacity: x === shown ? 1 : 0 },
            transition(u, 'opacity', motion.fastMs * 2),
          ]}
        >
          <Img
            uri={x}
            width={width}
            height={height}
            onLoad={() => {
              if (x === uri) setShown(x);
            }}
          />
        </View>
      ))}
    </View>
  );
});
