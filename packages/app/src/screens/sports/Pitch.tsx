// A football pitch with both line-ups on it: lengthways across a wide screen (home on the left attacking right),
// upright on a phone (home at the bottom attacking up). Markings in the line colour on the surface; each starter a disc
// with the shirt number (home filled, away outlined) and the surname under it; each team's name and formation at its
// goal. Nothing on it is focusable: the page around it scrolls.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import Svg, { Circle, G, Line, Rect } from 'react-native-svg';
import type { Lineup } from '@monktv/catalog';
import { Text, color, font, tabular, useUi } from '../../ui';
import { spots, surname } from './model';

/** A pitch's size in metres, as drawn: lengthways it is longer than a real one, so the names of two lines of players
 *  do not touch. */
const WIDE = 68;
const long = (along: boolean): number => (along ? 126 : 105);
/** How much wider than tall it is lengthways. */
export const PITCH_RATIO = long(true) / WIDE;

/** The markings, in metres, lengthways (x along the length). */
function Markings({ along }: { along: boolean }): ReactElement {
  const LONG = long(along);
  // Upright: x and y swap.
  const r = (x: number, y: number, w: number, h: number): ReactElement => (
    <Rect
      x={along ? x : y}
      y={along ? y : x}
      width={along ? w : h}
      height={along ? h : w}
      fill="none"
      stroke={color.line2}
      strokeWidth={0.3}
    />
  );
  const box = (end: number, w: number, h: number): ReactElement => r(end ? LONG - w : 0, (WIDE - h) / 2, w, h);
  const c = (x: number, y: number, radius: number, fill?: boolean): ReactElement => (
    <Circle
      cx={along ? x : y}
      cy={along ? y : x}
      r={radius}
      fill={fill ? color.line2 : 'none'}
      stroke={color.line2}
      strokeWidth={0.3}
    />
  );
  return (
    <Svg width="100%" height="100%" viewBox={along ? `0 0 ${LONG} ${WIDE}` : `0 0 ${WIDE} ${LONG}`}>
      {r(0, 0, LONG, WIDE)}
      <Line
        x1={along ? LONG / 2 : 0}
        y1={along ? 0 : LONG / 2}
        x2={along ? LONG / 2 : WIDE}
        y2={along ? WIDE : LONG / 2}
        stroke={color.line2}
        strokeWidth={0.3}
      />
      {c(LONG / 2, WIDE / 2, 9.15)}
      {c(LONG / 2, WIDE / 2, 0.5, true)}
      {[0, 1].map((end) => (
        <G key={end}>
          {box(end, 16.5, 40.3)}
          {box(end, 5.5, 18.3)}
          {c(end ? LONG - 11 : 11, WIDE / 2, 0.5, true)}
        </G>
      ))}
    </Svg>
  );
}

export const Pitch = memo(function Pitch({
  home,
  away,
  homeName,
  awayName,
  width,
}: {
  home: Lineup;
  away: Lineup;
  homeName: string;
  awayName: string;
  width: number;
}): ReactElement {
  const u = useUi();
  const along = !u.stacked;
  const w = width,
    h = Math.round(along ? width / PITCH_RATIO : (width * long(false)) / WIDE);
  const disc = u.size(26, 40);
  const label = u.size(70, 108);
  const teams: { lineup: Lineup; side: 'home' | 'away' }[] = [
    { lineup: home, side: 'home' },
    { lineup: away, side: 'away' },
  ];
  return (
    <View
      style={{ width: w, height: h, backgroundColor: color.stone, borderRadius: u.radius.poster, overflow: 'hidden' }}
      testID="match-pitch"
    >
      <View style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
        <Markings along={along} />
      </View>
      {teams.map(({ lineup, side }) =>
        spots(lineup).map(({ player, depth, across }) => {
          // Where the disc's centre goes: each team in its half, its left hand as it faces the other goal. Lengthways
          // the depths are spread between half a name's width from each end, so the keeper's name never has to be
          // pushed in off its spot onto the defenders'.
          const far = depth / 2;
          const x = along
            ? label / 2 + (side === 'home' ? far : 1 - far) * (w - label)
            : (side === 'home' ? across : 1 - across) * w;
          const y = along ? (side === 'home' ? across : 1 - across) * h : (side === 'home' ? 1 - far : far) * h;
          const filled = side === 'home';
          return (
            <View
              key={`${side}-${player.name}`}
              style={{
                position: 'absolute',
                left: Math.max(0, Math.min(w - label, x - label / 2)),
                top: y - disc / 2,
                width: label,
                alignItems: 'center',
              }}
              testID={`match-player-${side}`}
            >
              <View
                style={{
                  width: disc,
                  height: disc,
                  borderRadius: disc / 2,
                  alignItems: 'center',
                  justifyContent: 'center',
                  backgroundColor: filled ? color.bone : color.ink,
                  borderWidth: 2,
                  borderColor: color.bone,
                }}
              >
                <Text variant="caption" style={[font('700'), { color: filled ? color.ink : color.bone, ...tabular }]}>
                  {player.jersey ?? ''}
                </Text>
              </View>
              <Text variant="caption" numberOfLines={1} style={{ marginTop: 2, color: color.bone }}>
                {surname(player.short ?? player.name)}
              </Text>
            </View>
          );
        }),
      )}
      {/* Each team's name and formation at its own goal. */}
      {teams.map(({ lineup, side }) => (
        <Text
          key={side}
          variant="label"
          numberOfLines={1}
          style={[
            { position: 'absolute', color: color.bone, maxWidth: w / 2 - 16 },
            along
              ? side === 'home'
                ? { left: 12, top: 8 }
                : { right: 12, top: 8, textAlign: 'right' }
              : side === 'home'
                ? { left: 12, bottom: 8 }
                : { left: 12, top: 8 },
          ]}
        >
          {lineup.formation
            ? `${side === 'home' ? homeName : awayName} · ${lineup.formation}`
            : side === 'home'
              ? homeName
              : awayName}
        </Text>
      ))}
    </View>
  );
});
