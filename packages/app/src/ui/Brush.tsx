// The texture (docs/design.md › Texture). The brush marks: static shapes from docs/design/brush/, stretched to the size
// given and tinted with one colour: `rule` under page titles (phones and desktop), `word` under a word switch's chosen
// word, `cap` at the end of a progress fill, `tab` under the current dock or Android bar tab, `rail` beside the current
// rail icon. Never animated or filtered (a word switch moves the views that hold one).
import { memo, type ReactElement } from 'react';
import Svg, { Path } from 'react-native-svg';

const BRUSH = {
  rule: {
    box: '0 0 420 12',
    d: [
      'M2 6.2C14 2.6 60 3.1 160 3.6S360 4.2 392 4.6C396 4.8 399 5.6 399 6.3C399 7 396 7.6 391 7.8C350 8.3 260 8.6 160 8.5S20 8.8 8 8.6C3 8.5 1 7.4 2 6.2Z',
    ],
    faint: 'M380 4.4L420 4.9 420 5.3 380 5.2ZM378 6.8L414 7 414 7.4 378 7.4Z',
  },
  word: {
    box: '0 0 100 10',
    d: [
      'M1.2 5.4C3 3.2 12 2.6 30 2.7S70 2.2 88 2.6C94 2.8 98.6 3.4 99.2 4.4C99.6 5.2 97 5.9 92 6.3C78 7.3 58 7.2 40 7.4S12 8.4 5 8C2 7.8.4 6.6 1.2 5.4Z',
    ],
    faint: 'M84 7.2L99 6.3 99.4 6.8 85 7.9Z',
  },
  cap: { box: '0 0 12 10', d: ['M0 0L12 3.5L8.4 5L12 6.8L0 10Z'], faint: undefined },
  tab: {
    box: '0 0 40 6',
    d: [
      'M1 3.1C4 1.4 12 1.6 24 1.8S36 2.1 39 2.4C40 2.6 40 3.6 39 3.8C34 4.3 24 4.4 16 4.3S4 4.5 2 4.3C.6 4.2.4 3.5 1 3.1Z',
    ],
    faint: undefined,
  },
  rail: { box: '0 0 12 40', d: ['M6 0C9 6 9 34 6 40C3 34 3 6 6 0Z'], faint: undefined },
} as const;

export const Brush = memo(function Brush({
  kind,
  width,
  height,
  color,
}: {
  kind: keyof typeof BRUSH;
  /** '100%': as wide as what holds it (the rule under a page title). */
  width: number | '100%';
  height: number;
  color: string;
}): ReactElement {
  const b = BRUSH[kind];
  return (
    <Svg width={width} height={height} viewBox={b.box} preserveAspectRatio="none">
      {b.d.map((d) => (
        <Path key={d} d={d} fill={color} />
      ))}
      {b.faint ? <Path d={b.faint} fill={color} opacity={0.5} /> : null}
    </Svg>
  );
});
