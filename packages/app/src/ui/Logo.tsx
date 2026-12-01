// A title's logo. It keeps its aspect, so its size is known only once it loaded: nothing shows until then. If it fails
// the caller shows the name instead.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { Image, View } from 'react-native';
import { Img } from './Image';

export const Logo = memo(function Logo({
  uri,
  maxW,
  maxH,
  center,
  onFail,
}: {
  uri: string;
  maxW: number;
  maxH: number;
  center?: boolean;
  onFail(): void;
}): ReactElement | null {
  const [ar, setAr] = useState<number | undefined>();
  useEffect(() => {
    let alive = true;
    setAr(undefined);
    Image.getSize(
      uri,
      (w, h) => {
        if (alive && w > 0 && h > 0) setAr(w / h);
      },
      () => {
        if (alive) onFail();
      },
    );
    return () => {
      alive = false;
    };
  }, [uri]);
  if (!ar) return null;
  const w = Math.min(maxW, maxH * ar);
  return (
    <View style={{ alignSelf: center ? 'center' : 'flex-start' }}>
      <Img uri={uri} width={w} height={w / ar} fit="contain" />
    </View>
  );
});
