// Line icons of the player buttons (24x24 grid), drawn with DOM svg. A native build replaces this file.
import { memo, type ReactElement } from 'react';

const PATHS = {
  back: 'M15 5l-7 7 7 7',
  close: 'M6 6l12 12M18 6L6 18',
  channels: 'M9 6h12M9 12h12M9 18h12M4 6h.5M4 12h.5M4 18h.5',
  guide: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18M3 15h18M9 10v10M15 4v6',
  start: 'M3.5 12a8.5 8.5 0 1 0 2.6-6.1M3 3.5v4.5h4.5',
  recent: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7.5V12l3 2',
  audio: 'M4 9v6h4l5 4V5L8 9zM16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12',
  text: 'M5 5h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM7 11h4M13 11h4M7 15h7M16.5 15h.5',
  favorite: 'M12 20s-7-4.4-9-9a5 5 0 0 1 9-3 5 5 0 0 1 9 3c-2 4.6-9 9-9 9z',
  play: 'M8 5l11 7-11 7z',
  pause: 'M8 5v14M16 5v14',
  rw: 'M11 6l-7 6 7 6zM20 6l-7 6 7 6z',
  ff: 'M13 6l7 6-7 6zM4 6l7 6-7 6z',
} as const;
export type IconName = keyof typeof PATHS;

export const Icon = memo(function Icon(p: { name: IconName; size: number; color: string; filled?: boolean }): ReactElement {
  return (
    <svg width={p.size} height={p.size} viewBox="0 0 24 24" aria-hidden="true" focusable="false" fill={p.filled ? p.color : 'none'}
      stroke={p.color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', flexShrink: 0 }}>
      <path d={PATHS[p.name]} />
    </svg>
  );
});
