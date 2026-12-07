// A profile avatar's drawing (ui/avatars): its ground, the tinted disc and the brush subject, as static vector paths
// in a square of side `size`. It draws only from its id: the same id gives the same pixels on every device and theme.
// Its holder clips it to the tile's shape (a rounded square, or a circle in the menu).
import { memo, type ReactElement } from 'react';
import Svg, { Path, Rect } from 'react-native-svg';
import { avatarArt, avatarFill } from './avatars';

export const AvatarArt = memo(function AvatarArt({ id, size }: { id: string; size: number }): ReactElement | null {
  const a = avatarArt(id);
  if (!a) return null;
  return (
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Rect x={0} y={0} width={100} height={100} fill={a.ground} />
      {a.layers.map(([fill, d], i) => (
        <Path key={i} fill={avatarFill(a, fill)} d={d} />
      ))}
    </Svg>
  );
});
