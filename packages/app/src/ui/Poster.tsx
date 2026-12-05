// A poster as a grid shows it: 2:3 art on stone with the name as a fallback, an optional rank, no shadow, radius 6, the
// ring and a slight lift when focused. The grid cell around it is the focusable; this only shows. `children` go under
// the art (captions).
import { memo, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { Icon } from './Icon';
import { Img } from './Image';
import { MotionView, useLift } from './motion';
import { Ring } from './press';
import { OnMedia, color, scrim, useUi, type Ui } from './theme';
import { Text } from './Text';

/** A watched title's mark, as ARVIO's: a small accent tick at the art's bottom right. Inside the art's box. */
export const Watched = memo(function Watched({ u }: { u: Ui }): ReactElement {
  const s = u.stacked ? 20 : u.px(36);
  const pad = u.stacked ? 6 : u.px(12);
  return (
    <View
      style={{
        position: 'absolute',
        right: pad,
        bottom: pad,
        width: s,
        height: s,
        borderRadius: s / 2,
        backgroundColor: color.accent,
        alignItems: 'center',
        justifyContent: 'center',
      }}
      accessibilityLabel="✓"
      testID="watched"
    >
      <Icon name="check" size={s * 0.7} color={color.ink} />
    </View>
  );
});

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
  /** Watched: a tick on the art. */
  watched?: boolean;
  children?: ReactNode;
}

export const Poster = memo(function Poster({
  name,
  image,
  width,
  height,
  focused,
  rank,
  watched,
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
          {watched ? <Watched u={u} /> : null}
        </View>
        <Ring u={u} radius={u.radius.poster} on={focused} />
      </View>
      {children}
    </MotionView>
  );
});
