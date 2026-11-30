// The player's icons as DOM svg. Native builds replace this file (Icon.native.tsx).
import { memo, type ReactElement } from 'react';
import { PATHS, type IconName } from './icon-paths';

export type { IconName };

export const Icon = memo(function Icon(p: { name: IconName; size: number; color: string; filled?: boolean }): ReactElement {
  return (
    <svg width={p.size} height={p.size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={p.filled ? p.color : 'none'}
      stroke={p.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
      <path d={PATHS[p.name]} />
    </svg>
  );
});
