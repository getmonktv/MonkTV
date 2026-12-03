// A title's logo in a slot of fixed size: the name (children) shows until the logo has loaded, then the logo fades in,
// drawn 'contain' at the slot's bottom edge. The slot never changes size, whether the logo loads, fails or is absent; a
// logo that fails leaves the name. In Light the name always shows (most title logos are white): no logo can come, so
// the slot is only as tall as the name.
import { memo, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Img } from './Image';
import { MotionView, useFrom } from './motion';
import { color, motion } from './theme';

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
  const uri = color.dark ? p.uri : undefined;
  const [shown, setShown] = useState<string | undefined>();
  const on = !!uri && shown === uri;
  return (
    <View
      style={{
        width: p.width,
        ...(color.dark ? { height: p.height } : null),
        justifyContent: 'flex-end',
        alignItems: p.center ? 'center' : 'flex-start',
      }}
    >
      {on ? null : p.children}
      {uri ? <LogoArt key={uri} uri={uri} on={on} slot={p} onLoad={() => setShown(uri)} /> : null}
    </View>
  );
});

/** The logo, invisible until it loaded, then faded in once. */
function LogoArt({
  uri,
  on,
  slot,
  onLoad,
}: {
  uri: string;
  on: boolean;
  slot: { width: number; height: number; logoWidth: number; center?: boolean };
  onLoad(): void;
}): ReactElement {
  const enter = useFrom(on ? { opacity: 0 } : undefined, motion.fadeMs);
  return (
    <MotionView
      style={[
        {
          position: 'absolute',
          bottom: 0,
          left: slot.center ? (slot.width - slot.logoWidth) / 2 : 0,
          width: slot.logoWidth,
          height: slot.height,
          opacity: on ? 1 : 0,
        },
        enter as object,
      ]}
    >
      <Img
        uri={uri}
        width={slot.logoWidth}
        height={slot.height}
        fit="contain"
        fade={false}
        position={slot.center ? 'bottom center' : 'bottom left'}
        onLoad={onLoad}
      />
    </MotionView>
  );
}
