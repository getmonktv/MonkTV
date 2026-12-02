// A poster as a grid shows it: 2:3 art on stone with the name as a fallback, an optional rank, no shadow, radius 6, the
// ring and a slight lift when focused. The grid cell around it is the focusable; this only shows. `children` go under
// the art (captions).
import { memo, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Img } from './Image';
import { MotionView, useLift } from './motion';
import { Ring } from './press';
import { OnMedia, color, scrim, useUi } from './theme';
import { Text } from './Text';

/** A title's poster: what a grid of titles prefetches (PosterGrid's `imageOf`). */
export const posterOf = (t: { poster?: string }): string | undefined => t.poster;

export interface PosterProps {
  name: string;
  image: string | undefined;
  width: number;
  height: number;
  focused: boolean;
  /** 1-based rank of a Top 10 list; 0 or undefined for none. */
  rank?: number;
  children?: ReactNode;
}

export const Poster = memo(function Poster({
  name,
  image,
  width,
  height,
  focused,
  rank,
  children,
}: PosterProps): ReactElement {
  const u = useUi();
  const pad = u.stacked ? 6 : u.px(12);
  const moved = useLift(u, focused, false);
  return (
    <MotionView style={moved as object} accessibilityLabel={name}>
      <View style={{ width, height }}>
        <View
          style={{
            width,
            height,
            borderRadius: u.radius.poster,
            backgroundColor: color.stone,
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text
            variant="caption"
            tone="ash"
            numberOfLines={4}
            style={{ position: 'absolute', left: pad, right: pad, textAlign: 'center' }}
          >
            {name}
          </Text>
          <Img uri={image} width={width} height={height} />
          {rank ? (
            <OnMedia.Provider value={true}>
              <View
                style={{
                  position: 'absolute',
                  top: pad,
                  left: pad,
                  minWidth: u.chip,
                  height: u.chip,
                  paddingHorizontal: pad * 0.7,
                  borderRadius: u.radius.pill,
                  backgroundColor: scrim(0.85),
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Text variant="caption" style={{ lineHeight: u.chip }}>
                  {String(rank)}
                </Text>
              </View>
            </OnMedia.Provider>
          ) : null}
        </View>
        <Ring u={u} radius={u.radius.poster} on={focused} />
      </View>
      {children}
    </MotionView>
  );
});
