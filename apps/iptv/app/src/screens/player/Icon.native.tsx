// The player's icons with react-native-svg.
import { memo, type ReactElement } from 'react';
import Svg, { Path } from 'react-native-svg';
import { PATHS, type IconName } from './icon-paths';

export type { IconName };

export const Icon = memo(function Icon(p: { name: IconName; size: number; color: string; filled?: boolean }): ReactElement {
  return (
    <Svg width={p.size} height={p.size} viewBox="0 0 24 24" fill={p.filled ? p.color : 'none'} stroke={p.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={PATHS[p.name]} />
    </Svg>
  );
});
