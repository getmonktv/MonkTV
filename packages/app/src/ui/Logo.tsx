// A title's logo in a slot of fixed size, as ARVIO: the slot stays empty while the logo may still come (the detail that
// names it, the image itself), then shows the logo or the name (children), decided once and faded in: a name is never
// replaced by a logo. The logo is drawn 'contain' at the slot's bottom edge. The slot never changes size, whether the
// logo loads, fails or is absent. In Light the name always shows at once (most title logos are white): no logo can
// come, so the slot is only as tall as the name. Key it by the title.
import { memo, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Img, failedLately } from './Image';
import { Appear, MotionView, useFrom, useSettled } from './motion';
import { color, motion } from './theme';

export const Logo = memo(function Logo(p: {
  uri: string | undefined;
  /** The detail that may bring a logo is still on its way. */
  pending?: boolean;
  /** The slot. */
  width: number;
  height: number;
  /** The logo's box inside the slot, at its bottom edge. */
  logoWidth: number;
  center?: boolean;
  children: ReactNode;
}): ReactElement {
  const uri = color.dark && p.uri && !failedLately(p.uri) ? p.uri : undefined;
  // A logo may still come: the detail is on its way, or its image loads.
  const wait = color.dark && (!!p.pending || !!uri);
  const [pick, setPick] = useState<'logo' | 'name' | undefined>(wait ? undefined : 'name');
  const late = useRef(pick === undefined);
  // Waited long enough (a slow detail or image): the name, for good.
  const settled = useSettled(!wait);
  useEffect(() => {
    if (settled) setPick((x) => x ?? 'name');
  }, [settled]);
  return (
    <View
      style={{
        width: p.width,
        ...(color.dark ? { height: p.height } : null),
        justifyContent: 'flex-end',
        alignItems: p.center ? 'center' : 'flex-start',
      }}
    >
      {pick === 'name' ? <Appear after={late.current}>{p.children}</Appear> : null}
      {uri && pick !== 'name' ? (
        <LogoArt
          key={uri}
          uri={uri}
          on={pick === 'logo'}
          slot={p}
          onLoad={() => setPick((x) => x ?? 'logo')}
          onError={() => setPick((x) => x ?? 'name')}
        />
      ) : null}
    </View>
  );
});

/** The logo, invisible until it loaded, then faded in once. */
function LogoArt({
  uri,
  on,
  slot,
  onLoad,
  onError,
}: {
  uri: string;
  on: boolean;
  slot: { width: number; height: number; logoWidth: number; center?: boolean };
  onLoad(): void;
  onError(): void;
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
      testID={on ? 'title-logo' : undefined}
    >
      <Img
        uri={uri}
        width={slot.logoWidth}
        height={slot.height}
        fit="contain"
        fade={false}
        position={slot.center ? 'bottom center' : 'bottom left'}
        onLoad={onLoad}
        onError={onError}
      />
    </MotionView>
  );
}
