// The icon set: 24-unit grid, 2-unit round strokes, no fills except the transport glyphs, dots and the `-on` states.
import { memo, type ReactElement } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';

export type IconName =
  | 'home'
  | 'movies'
  | 'series'
  | 'live'
  | 'guide'
  | 'search'
  | 'settings'
  | 'play'
  | 'back'
  | 'plus'
  | 'check'
  | 'info'
  | 'episodes'
  | 'sources'
  | 'pause'
  | 'next'
  | 'rewind'
  | 'forward'
  | 'tracks'
  | 'heart'
  | 'heart-on'
  | 'star'
  | 'star-on'
  | 'refresh'
  | 'edit'
  | 'restart';

const HEART = 'M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.3a4.3 4.3 0 0 1 7.5 2.5C19.5 15.4 12 20 12 20z';
const STAR = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z';

function shapes(name: IconName, c: string): ReactElement {
  switch (name) {
    case 'home':
      return (
        <>
          <Path d="M3.5 10.5 12 3.5l8.5 7" />
          <Path d="M5.5 9v11h4.5v-6h4v6h4.5V9" />
        </>
      );
    case 'movies':
      return (
        <>
          <Rect x={3} y={4} width={18} height={16} rx={2} />
          <Path d="M7.5 4v16M16.5 4v16M3 9h4.5M3 15h4.5M16.5 9H21M16.5 15H21" />
        </>
      );
    case 'series':
      return (
        <>
          <Rect x={3} y={7} width={18} height={13} rx={2} />
          <Path d="M8 3l4 4 4-4" />
        </>
      );
    case 'live':
      return (
        <>
          <Circle cx={12} cy={12} r={1.6} fill={c} />
          <Path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6M15.8 8.2a5.4 5.4 0 0 1 0 7.6M5.3 5.3a9.5 9.5 0 0 0 0 13.4M18.7 5.3a9.5 9.5 0 0 1 0 13.4" />
        </>
      );
    case 'guide':
      return (
        <>
          <Rect x={3} y={4} width={18} height={16} rx={2} />
          <Path d="M3 9.5h18M3 14.75h18M9 9.5V20" />
        </>
      );
    case 'search':
      return (
        <>
          <Circle cx={10.5} cy={10.5} r={6.5} />
          <Path d="M15.5 15.5 20.5 20.5" />
        </>
      );
    case 'settings':
      return (
        <>
          <Path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1" />
          <Circle cx={15} cy={6} r={2} />
          <Circle cx={9} cy={12} r={2} />
          <Circle cx={17} cy={18} r={2} />
        </>
      );
    case 'play':
      return <Path d="M7.5 5v14l11-7z" fill={c} />;
    case 'back':
      return <Path d="M15 5l-7 7 7 7" />;
    case 'plus':
      return <Path d="M12 5v14M5 12h14" />;
    case 'check':
      return <Path d="M5 12.5l4.5 4.5L19 7.5" />;
    case 'info':
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 11v5.5" />
          <Circle cx={12} cy={7.75} r={0.6} fill={c} />
        </>
      );
    case 'episodes':
      return (
        <>
          <Path d="M4 6h16M4 12h9M4 18h9" />
          <Path d="M16.5 13.5v7l5-3.5z" fill={c} />
        </>
      );
    case 'sources':
      return (
        <>
          <Rect x={3} y={4} width={18} height={5} rx={1.5} />
          <Rect x={3} y={15} width={18} height={5} rx={1.5} />
          <Path d="M7 9v6M17 9v6" />
        </>
      );
    case 'pause':
      return (
        <>
          <Rect x={6} y={5} width={4} height={14} rx={1} fill={c} />
          <Rect x={14} y={5} width={4} height={14} rx={1} fill={c} />
        </>
      );
    case 'next':
      return (
        <>
          <Path d="M5.5 5v14l10-7z" fill={c} />
          <Path d="M18.5 5v14" />
        </>
      );
    case 'rewind':
      return <Path d="M11.5 6v12L3.5 12zM20.5 6v12l-8-6z" fill={c} />;
    case 'forward':
      return <Path d="M12.5 6v12l8-6zM3.5 6v12l8-6z" fill={c} />;
    case 'tracks':
      return (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} />
          <Path d="M7 12.5h3M13 12.5h4M7 15.5h6M15.5 15.5h1.5" />
        </>
      );
    case 'heart':
      return <Path d={HEART} />;
    case 'heart-on':
      return <Path d={HEART} fill={c} />;
    case 'star':
      return <Path d={STAR} />;
    case 'star-on':
      return <Path d={STAR} fill={c} />;
    case 'refresh':
      return (
        <>
          <Path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
          <Path d="M19.5 4v4.5H15" />
        </>
      );
    case 'edit':
      return (
        <>
          <Path d="M4 20h4L19 9l-4-4L4 16z" />
          <Path d="M13.5 6.5l4 4" />
        </>
      );
    case 'restart':
      return (
        <>
          <Path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3" />
          <Path d="M4.5 4v4.5H9" />
          <Path d="M10.5 9v6l4.5-3z" fill={c} />
        </>
      );
  }
}

export const Icon = memo(function Icon({
  name,
  size,
  color,
}: {
  name: IconName;
  size: number;
  color: string;
}): ReactElement {
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {shapes(name, color)}
    </Svg>
  );
});
