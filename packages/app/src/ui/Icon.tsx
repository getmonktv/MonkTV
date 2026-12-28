// The icon set: 24-unit grid, 2-unit round strokes, no fills except the transport glyphs, dots and the `-on` states.
import { memo, type ReactElement } from 'react';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { View } from 'react-native';
import { usePalette } from './theme';

export type IconName =
  | 'home'
  | 'movies'
  | 'browse'
  | 'series'
  | 'live'
  | 'guide'
  /** A day still to come: an episode's air date. */
  | 'calendar'
  | 'search'
  | 'settings'
  | 'gear'
  | 'play'
  /** The Play glyph (docs/design/mark/seal-glyph.svg): every action that starts watching, in the accent. */
  | 'seal'
  | 'back'
  | 'plus'
  | 'minus'
  | 'check'
  | 'info'
  | 'tip'
  | 'episodes'
  | 'sources'
  | 'pause'
  | 'next'
  | 'previous'
  | 'rewind'
  | 'forward'
  | 'tracks'
  | 'bookmark'
  | 'bookmark-on'
  | 'star'
  | 'star-on'
  | 'refresh'
  | 'edit'
  | 'restart'
  | 'close'
  | 'chevron-down'
  | 'chevron-left'
  | 'chevron-right'
  | 'chevron-up'
  | 'expand'
  | 'collapse'
  | 'recall'
  | 'eye'
  | 'eye-off'
  | 'mic'
  | 'lock'
  | 'unlock'
  | 'brightness'
  | 'language'
  | 'arrow-back'
  | 'appearance'
  | 'list'
  | 'list-add'
  | 'trailer'
  | 'sound'
  | 'sound-off'
  | 'link'
  | 'copy'
  | 'addon'
  | 'phone'
  | 'profile'
  | 'sport'
  /** The other sports, by the catalog's names (`sport` is football). */
  | 'basketball'
  | 'football'
  | 'hockey'
  | 'baseball'
  | 'motor'
  | 'mma'
  | 'tennis'
  | 'golf'
  | 'rugby'
  | 'cricket'
  | 'upload'
  | 'download'
  | 'pip'
  /** Speed: a dial. */
  | 'speed'
  /** Live: the playing bars (a channel that plays, Back to live), in the accent (accentOnSolid on a solid fill). */
  | 'playing';

const BOOKMARK = 'M7 3.5h10a1 1 0 0 1 1 1V20l-6-4.2L6 20V4.5a1 1 0 0 1 1-1z';
const STAR = 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z';
const EYE = 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z';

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
    case 'browse':
      return (
        <>
          <Rect x={3.5} y={3.5} width={7} height={7} rx={1.5} />
          <Rect x={13.5} y={3.5} width={7} height={7} rx={1.5} />
          <Rect x={3.5} y={13.5} width={7} height={7} rx={1.5} />
          <Rect x={13.5} y={13.5} width={7} height={7} rx={1.5} />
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
    case 'calendar':
      return (
        <>
          <Rect x={3} y={5} width={18} height={16} rx={2} />
          <Path d="M3 10.5h18M8 2.5V7M16 2.5V7" />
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
    case 'gear':
      return (
        <>
          <Path d="M10.14 5.05l.37-2.43h2.98l.37 2.43A7.2 7.2 0 0 1 15.6 5.76l1.98-1.45 2.11 2.11-1.45 1.98a7.2 7.2 0 0 1 .71 1.74l2.43.37v2.98l-2.43.37a7.2 7.2 0 0 1-.71 1.74l1.45 1.98-2.11 2.11-1.98-1.45a7.2 7.2 0 0 1-1.74.71l-.37 2.43h-2.98l-.37-2.43a7.2 7.2 0 0 1-1.74-.71l-1.98 1.45-2.11-2.11 1.45-1.98a7.2 7.2 0 0 1-.71-1.74l-2.43-.37v-2.98l2.43-.37a7.2 7.2 0 0 1 .71-1.74L4.31 6.42l2.11-2.11 1.98 1.45a7.2 7.2 0 0 1 1.74-.71z" />
          <Circle cx={12} cy={12} r={3} />
        </>
      );
    case 'play':
      return <Path d="M7.5 5v14l11-7z" fill={c} />;
    case 'seal':
      return (
        <Path
          d="M7.61 3.71L19.71 10.66A1.55 1.55 0 0 1 19.71 13.34L7.61 20.29A1.55 1.55 0 0 1 5.3 18.95L5.3 5.05A1.55 1.55 0 0 1 7.61 3.71Z"
          fill={c}
          stroke="none"
        />
      );
    case 'back':
      return <Path d="M15 5l-7 7 7 7" />;
    case 'plus':
      return <Path d="M12 5v14M5 12h14" />;
    case 'minus':
      return <Path d="M5 12h14" />;
    case 'check':
      return <Path d="M5 12.5l4.5 4.5L19 7.5" />;
    case 'upload':
      return <Path d="M12 15.5V4.5M7.5 9 12 4.5 16.5 9M5 15v4.5h14V15" />;
    case 'download':
      return <Path d="M12 4.5v11M7.5 11l4.5 4.5L16.5 11M5 15v4.5h14V15" />;
    case 'tip':
      return (
        <>
          <Path d="M9 16.5c0-1.6-.6-2.4-1.6-3.6A5.5 5.5 0 1 1 16.6 12.9c-1 1.2-1.6 2-1.6 3.6" />
          <Path d="M9.5 19.5h5M10.5 22h3" />
        </>
      );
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
    case 'playing':
      return (
        <>
          <Rect x={4.5} y={10} width={3.5} height={9} rx={0.8} fill={c} stroke="none" />
          <Rect x={10.25} y={5} width={3.5} height={14} rx={0.8} fill={c} stroke="none" />
          <Rect x={16} y={12} width={3.5} height={7} rx={0.8} fill={c} stroke="none" />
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
    case 'previous':
      return (
        <>
          <Path d="M18.5 5v14l-10-7z" fill={c} />
          <Path d="M5.5 5v14" />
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
    case 'bookmark':
      return <Path d={BOOKMARK} />;
    case 'bookmark-on':
      return <Path d={BOOKMARK} fill={c} />;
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
    case 'close':
      return <Path d="M6 6l12 12M18 6L6 18" />;
    case 'speed':
      return (
        <>
          <Path d="M4.5 17a7.5 7.5 0 1 1 15 0" />
          <Path d="M12 17l3.5-4.5" />
        </>
      );
    case 'pip':
      return (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} />
          <Rect x={12} y={12} width={6} height={4} rx={1} />
        </>
      );
    case 'chevron-down':
      return <Path d="M6 9l6 6 6-6" />;
    case 'chevron-left':
      return <Path d="M15 6l-6 6 6 6" />;
    case 'chevron-right':
      return <Path d="M9 6l6 6-6 6" />;
    case 'chevron-up':
      return <Path d="M6 15l6-6 6 6" />;
    case 'expand':
      return <Path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7" />;
    case 'collapse':
      return <Path d="M19 11h-6V5M13 11l7-7M5 13h6v6M11 13l-7 7" />;
    case 'recall':
      return (
        <>
          <Path d="M9 14.5 4.5 10 9 5.5" />
          <Path d="M4.5 10h10a5 5 0 0 1 0 10H11" />
        </>
      );
    case 'eye':
      return (
        <>
          <Path d={EYE} />
          <Circle cx={12} cy={12} r={3} />
        </>
      );
    case 'eye-off':
      return (
        <>
          <Path d={EYE} />
          <Circle cx={12} cy={12} r={3} />
          <Path d="M4 4l16 16" />
        </>
      );
    case 'mic':
      return (
        <>
          <Rect x={9} y={3} width={6} height={11} rx={3} />
          <Path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        </>
      );
    case 'lock':
      return (
        <>
          <Rect x={4.5} y={10.5} width={15} height={10} rx={2} />
          <Path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" />
        </>
      );
    case 'unlock':
      return (
        <>
          <Rect x={4.5} y={10.5} width={15} height={10} rx={2} />
          <Path d="M8 10.5V7.5a4 4 0 0 1 7.7-1.5" />
        </>
      );
    case 'brightness':
      return (
        <>
          <Circle cx={12} cy={12} r={4} />
          <Path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
        </>
      );
    case 'language':
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
        </>
      );
    case 'arrow-back':
      return <Path d="M20 12H4M10 6l-6 6 6 6" />;
    case 'appearance':
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 3a9 9 0 0 1 0 18z" fill={c} />
        </>
      );
    case 'list':
      return (
        <>
          <Path d="M9 6h11M9 12h11M9 18h11" />
          <Circle cx={4.5} cy={6} r={1} fill={c} />
          <Circle cx={4.5} cy={12} r={1} fill={c} />
          <Circle cx={4.5} cy={18} r={1} fill={c} />
        </>
      );
    case 'list-add':
      return <Path d="M4 6h15M4 12h15M4 18h8M18 14.5v7M14.5 18h7" />;
    case 'trailer':
      return (
        <>
          <Rect x={3} y={5} width={18} height={14} rx={2} />
          <Path d="M10 9.5v5l4.5-2.5z" fill={c} />
        </>
      );
    case 'sound':
      return (
        <>
          <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <Path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11" />
        </>
      );
    case 'sound-off':
      return (
        <>
          <Path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z" />
          <Path d="M16 10l5 5M21 10l-5 5" />
        </>
      );
    case 'link':
      return (
        <>
          <Path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" />
          <Path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" />
        </>
      );
    case 'copy':
      return (
        <>
          <Rect x={8.5} y={8.5} width={12} height={12} rx={2} />
          <Path d="M15.5 8.5v-3a2 2 0 0 0-2-2h-8a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h3" />
        </>
      );
    case 'addon':
      return <Path d="M4 6h5a2 2 0 1 1 4 0h5v5a2 2 0 1 1 0 4v5H4z" />;
    case 'phone':
      return (
        <>
          <Rect x={6.5} y={2.5} width={11} height={19} rx={2.5} />
          <Path d="M11 18.5h2" />
        </>
      );
    case 'profile':
      return (
        <>
          <Circle cx={12} cy={8} r={4} />
          <Path d="M4.5 20.5c0-4 3.4-6.5 7.5-6.5s7.5 2.5 7.5 6.5" />
        </>
      );
    case 'sport':
      // A ball: its centre panel and the seams to the edge.
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 8.3l3.5 2.6-1.3 4.1H9.8l-1.3-4.1zM12 8.3V3.4M15.5 10.9l4.7-1.5M14.2 15l2.9 4M9.8 15l-2.9 4M8.5 10.9l-4.7-1.5" />
        </>
      );
    case 'basketball':
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M12 3v18M3 12h18M5.8 5.6a9 9 0 0 1 0 12.8M18.2 5.6a9 9 0 0 0 0 12.8" />
        </>
      );
    case 'football':
      // A pointed ball with its laces.
      return (
        <Path d="M20.5 3.5c1.2 9.6-7.4 18.2-17 17C2.3 10.9 10.9 2.3 20.5 3.5zM9 15l6-6M9.7 11.5l2.8 2.8M11.9 9.3l2.8 2.8" />
      );
    case 'hockey':
      return <Path d="M19 3l-6.6 13.8a2.5 2.5 0 0 1-2.3 1.4H4.5v3h7a4.5 4.5 0 0 0 4-2.5M17 20.7h4" />;
    case 'baseball':
      return (
        <>
          <Circle cx={12} cy={12} r={9} />
          <Path d="M6 5.3c3.2 3.9 3.2 9.5 0 13.4M18 5.3c-3.2 3.9-3.2 9.5 0 13.4" />
        </>
      );
    case 'motor':
      // The chequered flag.
      return (
        <>
          <Path d="M5 21V4h15v11H5M12.5 4v11M5 9.5h15" />
          <Path d="M5 4h7.5v5.5H5zM12.5 9.5H20V15h-7.5z" fill={c} stroke="none" />
        </>
      );
    case 'mma':
      // A glove.
      return (
        <Path d="M7.5 16v-3.3A3 3 0 0 1 8 6.8h1.2A5.5 5.5 0 0 1 14 4c3.3 0 5.5 2.3 5.5 5.5 0 2.5-1 4.7-2.5 6.5zM7.5 20h9.5M12.5 12.7H7.5" />
      );
    case 'tennis':
      return (
        <>
          <Circle cx={9.5} cy={9.5} r={6.5} />
          <Path d="M14.2 14.2L21 21M7.3 3.5v12M11.7 3.5v12M3.5 7.3h12M3.5 11.7h12" strokeWidth={1.4} />
        </>
      );
    case 'golf':
      // The flag in its hole.
      return (
        <Path d="M11 18.5V3l7.5 3.7L11 10.5M7 16.5c-2.3.5-3.5 1.2-3.5 2 0 1.4 3.8 2.5 8.5 2.5s8.5-1.1 8.5-2.5c0-.9-1.7-1.7-4.5-2.1" />
      );
    case 'rugby':
      // A rounder ball, its two bands.
      return (
        <Path d="M19.1 4.9A10 6.3-45 0 1 4.9 19.1 10 6.3-45 0 1 19.1 4.9zM10.7 5.1q5.5 2.7 8.2 8.2M5.1 10.7q2.7 5.5 8.2 8.2" />
      );
    case 'cricket':
      return (
        <>
          <Path d="M20.5 3.5L16.5 7.5M14.5 6.5l3 3-9.6 9.6a1.5 1.5 0 0 1-2.1 0l-.9-.9a1.5 1.5 0 0 1 0-2.1z" />
          <Circle cx={18.5} cy={18.5} r={2} />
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
      {...({ 'data-icon': name } as object)}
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

/** The playing bars (docs/design.md › Live): the accent, accentOnSolid on an inverted row. */
export function LiveBars({ size, testID }: { size: number; testID?: string }): ReactElement {
  return (
    <View testID={testID}>
      <Icon name="playing" size={size} color={usePalette().accent} />
    </View>
  );
}
