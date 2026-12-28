// A progress line, 0..1 (docs/design.md › Progress): a text-coloured fill on a line2 track, its end cut like a dry brush
// leaving the paper (`brush/cap.svg`, a static shape 3 × as wide as the bar is tall). `onArt` sits on an image: Paper
// on the scrim. ProgressRing is the same around a round button's icon.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { Brush } from './Brush';
import { media, usePalette, useUi } from './theme';

export const Progress = memo(function Progress({
  value,
  height,
  onArt,
}: {
  value: number;
  height?: number;
  onArt?: boolean;
}): ReactElement {
  const u = useUi();
  const p = usePalette();
  const h = height ?? (u.stacked ? 3 : Math.max(3, u.px(5)));
  const v = Math.max(0, Math.min(1, value));
  const fill = onArt ? media.bone : p.bone;
  return (
    <View
      style={{
        height: h,
        borderRadius: h,
        backgroundColor: onArt ? media.scrim : p.line2,
        overflow: 'hidden',
        flexDirection: 'row',
      }}
    >
      <View style={{ height: h, width: `${Math.round(v * 1000) / 10}%`, backgroundColor: fill }} />
      {v > 0 && v < 1 ? <Brush kind="cap" width={3 * h} height={h} color={fill} /> : null}
    </View>
  );
});

/** How far what a round button started is (a download), around its icon: `size` across, from the top, clockwise. */
export const ProgressRing = memo(function ProgressRing({
  value,
  size,
  color,
}: {
  value: number;
  size: number;
  /** The button's glyph colour; the track is the same, faint. */
  color: string;
}): ReactElement {
  const w = Math.max(2, Math.round(size / 18));
  const r = (size - w) / 2;
  const round = 2 * Math.PI * r;
  const ring = { cx: size / 2, cy: size / 2, r, stroke: color, strokeWidth: w, fill: 'none' };
  return (
    <View style={{ position: 'absolute', pointerEvents: 'none' }} testID="progress-ring">
      <Svg width={size} height={size}>
        <Circle {...ring} strokeOpacity={0.24} />
        {value > 0 ? (
          <Circle
            {...ring}
            strokeLinecap="round"
            strokeDasharray={`${Math.min(1, value) * round} ${round}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </Svg>
    </View>
  );
});
