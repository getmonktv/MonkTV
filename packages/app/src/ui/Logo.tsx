// A title's logo in a slot of fixed size: the name (children) shows until the logo has loaded, then the logo, drawn
// 'contain' at the slot's bottom edge. The slot never changes size, whether the logo loads, fails or is absent; a logo
// that fails leaves the name.
import { memo, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Img } from './Image';

export const Logo = memo(function Logo(p: {
  uri: string | undefined;
  /** The slot. */
  width: number;
  height: number;
  /** The logo's box inside the slot, at its bottom edge. */
  logoWidth: number;
  center?: boolean;
  children: ReactNode;
}): ReactElement {
  const [shown, setShown] = useState<string | undefined>();
  const on = !!p.uri && shown === p.uri;
  return (
    <View
      style={{
        width: p.width,
        height: p.height,
        justifyContent: 'flex-end',
        alignItems: p.center ? 'center' : 'flex-start',
      }}
    >
      {on ? null : p.children}
      {p.uri ? (
        <View
          style={{
            position: 'absolute',
            bottom: 0,
            left: p.center ? (p.width - p.logoWidth) / 2 : 0,
            width: p.logoWidth,
            height: p.height,
          }}
        >
          <Img
            uri={p.uri}
            width={p.logoWidth}
            height={p.height}
            fit="contain"
            fade={false}
            position={p.center ? 'bottom center' : 'bottom left'}
            onLoad={() => setShown(p.uri)}
          />
        </View>
      ) : null}
    </View>
  );
});
