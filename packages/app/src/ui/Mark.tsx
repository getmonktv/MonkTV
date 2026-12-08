// The monk (docs/design.md › The mark, docs/motion.md): one brush ensō, his eyes and the Play on his forehead. One
// drawing at every size, only scaled: it draws only from its props, the theme and the platform; the mood picks the
// layers, and the verbs only join two drawings. Every layer is a static Svg in its own View (no SVG attribute ever
// moves), stacked in the 200-unit box.
import { memo, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import Svg, { G, Path } from 'react-native-svg';
import { animation } from '../platform';
import { MARK_PATHS as paths, WORDMARK } from './markPaths';
import { MotionView, useFrom, useSpin, useSweep, useTo } from './motion';
import { BRAND, motion, usePalette } from './theme';

const WORD_BOX = WORDMARK.box.split(' ').map(Number) as [number, number, number, number];

/** Still: calm or working and asking nothing. Drawing: working (the ring turns). One eye open: something did not go
 *  right. Trying next: one eye open while the ring turns (the next source). Awake: ready, starting, done. */
export type Mood = 'still' | 'drawing' | 'one-eye-open' | 'trying-next' | 'awake';

export interface MarkProps {
  mood: Mood;
  /** Laid-out size (pt / dp, or px after `u.px`). */
  size: number;
  /** The ring alone, no face: the Busy loader (busy lists, buffering). */
  bare?: boolean;
  /** Ink colour: the text colour by default (Paper by night, Ink by day); `media`'s over video. */
  ink?: string;
  /** The ensō is wiped in once at mount (an empty state's first mount). */
  wipe?: boolean;
  /** The first run's frame (docs/design.md › Moods and states): the ensō drawn to this third (1 ⅓, 2 ⅔, 3 whole) over
   *  its 20 % ring, and no Play (you cannot watch yet; One eye open keeps its Stone one). A larger third is drawn
   *  (240 ms), a smaller one snaps. */
  drawn?: 1 | 2 | 3;
  /** Changes each time a source is tried: One eye open re-opens its eye. */
  blink?: number;
  /** Off (the launch's first frame, as the OS splash draws it): the ink at .4 and the Play Stone. Turning false lights
   *  him up (200 ms) and stamps the Seal Play over the Stone one (docs/motion.md › Launch). */
  off?: boolean;
  testID?: string;
}

/** % of the 200-unit box, for a static transformOrigin. */
const at = (x: number, y: number): string => `${x / 2}% ${y / 2}%`;
const FILL = { position: 'absolute' as const, top: 0, left: 0, width: '100%' as const, height: '100%' as const };
/** The wipe starts at the brush's first touch: 293° clockwise from 12 o'clock. */
const START = 293;

/** One layer: its paths, filled, in the 200-unit box. */
const Shape = memo(function Shape({ d, fill, size }: { d: readonly string[]; fill: string; size: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 200 200" style={FILL}>
      {d.map((p, i) => (
        <Path key={i} d={p} fill={fill} />
      ))}
    </Svg>
  );
});

export const Mark = memo(function Mark({
  mood,
  size,
  bare,
  ink,
  wipe,
  drawn,
  blink = 0,
  off,
  testID,
}: MarkProps): ReactElement {
  const p = usePalette();
  const fill = ink ?? p.bone;
  const working = mood === 'drawing' || mood === 'trying-next';
  // One loop for every ring turning: undefined when motion is off, reduced or the app hidden (the pose shows).
  const spin = useSpin(working);
  const centre = at(100, 100);
  // Off → on: he lights up and the Play is stamped (each time `off` turns false).
  const light = useTo({ opacity: off ? 0.4 : 1 }, animation.reduced ? 0 : 200, 'linear');
  const lit = useRef(0);
  const wasOff = useRef(off);
  if (wasOff.current && !off) lit.current += 1;
  wasOff.current = off;
  const one = mood === 'one-eye-open' || mood === 'trying-next';
  // The Play: Seal when you can watch, Stone with one eye open or off, absent while the ring turns and while the first
  // run's ring is on its way.
  const play: 'seal' | 'stone' | 'none' = bare
    ? 'none'
    : mood === 'drawing' || mood === 'trying-next'
      ? 'none'
      : one || off
        ? 'stone'
        : drawn
          ? 'none'
          : 'seal';
  const body = working ? (
    spin ? (
      <>
        <View style={[FILL, { opacity: 0.2 }]}>
          <Shape d={paths.enso} fill={fill} size={size} />
        </View>
        <MotionView style={[FILL, { transformOrigin: centre }, spin as ViewStyle]}>
          <Shape d={paths.arc} fill={fill} size={size} />
        </MotionView>
      </>
    ) : (
      // The still frame: the ensō 7/8 drawn from the brush start.
      <Shape d={paths.pose} fill={fill} size={size} />
    )
  ) : (
    <Swept deg={drawn ? drawn * 120 : 360} play={!!wipe && !bare} faint={!!drawn} size={size}>
      <Shape d={paths.enso} fill={fill} size={size} />
    </Swept>
  );
  return (
    <View
      style={{ width: size, height: size }}
      testID={testID ?? (drawn && mood === 'still' ? `mark-drawn-${drawn}` : `mark-${mood}`)}
      aria-hidden
      importantForAccessibility="no-hide-descendants"
    >
      <MotionView style={[FILL, light as ViewStyle]}>
        {body}
        {bare ? null : <Face mood={mood} fill={fill} size={size} blink={blink} />}
      </MotionView>
      <Play play={play} d={paths.seal} size={size} origin={at(110, 79)} lit={lit.current} />
    </View>
  );
});

/** The eyes of a mood. */
function Face({ mood, fill, size, blink }: { mood: Mood; fill: string; size: number; blink: number }): ReactElement {
  const one = mood === 'one-eye-open' || mood === 'trying-next';
  return (
    <>
      <Lid show={mood === 'still' || mood === 'drawing'}>
        <Shape d={paths.lids} fill={fill} size={size} />
      </Lid>
      <Lid show={one}>
        <Shape d={paths.lidLeft} fill={fill} size={size} />
      </Lid>
      <Eye show={mood === 'awake'} origin={at(99.5, 119)} blink={0}>
        <Shape d={paths.eyes} fill={fill} size={size} />
      </Eye>
      <Eye show={one} origin={at(120.5, 119)} blink={blink}>
        <Shape d={paths.eyeRight} fill={fill} size={size} />
      </Eye>
    </>
  );
}

/** Closed lids: they fade out in 80 ms as the eyes open, and back in over 120 ms. */
function Lid({ show, children }: { show: boolean; children: ReactNode }): ReactElement {
  const fade = useTo({ opacity: show ? 1 : 0 }, show ? 120 : motion.lidsMs, 'linear');
  return <MotionView style={[FILL, fade as ViewStyle]}>{children}</MotionView>;
}

/** Open eyes: they grow from 0.2 of their height in 160 ms as they fade in (Wake); they close with a 120 ms fade.
 *  `blink` changing opens them again. */
function Eye({
  show,
  origin,
  blink,
  children,
}: {
  show: boolean;
  origin: string;
  blink: number;
  children: ReactNode;
}): ReactElement {
  const fade = useTo({ opacity: show ? 1 : 0 }, show ? motion.eyesMs : 120, show ? 'enter' : 'linear');
  // Each opening remounts the inner view, which grows once.
  const opened = useRef(0);
  const was = useRef(show);
  if (show && !was.current) opened.current += 1;
  was.current = show;
  return (
    <MotionView style={[FILL, fade as ViewStyle]}>
      <Grow key={`${opened.current}:${blink}`} origin={origin} grow={show}>
        {children}
      </Grow>
    </MotionView>
  );
}
function Grow({ origin, grow, children }: { origin: string; grow: boolean; children: ReactNode }): ReactElement {
  const from = useFrom(grow ? { scaleY: 0.2 } : undefined, motion.eyesMs, 0, 'enter');
  return <MotionView style={[FILL, { transformOrigin: origin }, from as ViewStyle]}>{children}</MotionView>;
}

/** The Play: a Stone view under a Seal one, of the same triangle; only the Seal view's opacity changes. It hides at once
 *  for One eye open and fades back in 160 ms; coming back from absent (Drawing) it is stamped (1.7 → 1, 320 ms). Lit
 *  (`lit` changed: off → on at launch), the Seal view alone is stamped over the Stone one, 100 ms after the light. */
function Play({
  play,
  d,
  size,
  origin,
  lit,
}: {
  play: 'seal' | 'stone' | 'none';
  d: readonly string[];
  size: number;
  origin: string;
  lit: number;
}): ReactElement | null {
  const stamped = lit > 0 && play === 'seal';
  const seal = useTo({ opacity: play === 'seal' ? 1 : 0 }, play === 'seal' && !stamped ? motion.eyesMs : 0, 'linear');
  const stamps = useRef(0);
  const last = useRef(play);
  if (play !== 'none' && last.current === 'none') stamps.current += 1;
  last.current = play;
  if (play === 'none') return null;
  return (
    <Stamp key={stamps.current} on={stamps.current > 0} origin={origin}>
      <Shape d={d} fill={BRAND.stone} size={size} />
      <Stamp key={`lit${lit}`} on={stamped && !animation.reduced} origin={origin} delay={100}>
        <MotionView style={[FILL, seal as ViewStyle]}>
          <Shape d={d} fill={BRAND.seal} size={size} />
        </MotionView>
      </Stamp>
    </Stamp>
  );
}
function Stamp({
  on,
  origin,
  delay = 0,
  children,
}: {
  on: boolean;
  origin: string;
  delay?: number;
  children: ReactNode;
}): ReactElement {
  const from = useFrom(on ? { opacity: 0, scale: 1.7 } : undefined, motion.stampMs, delay, 'stamp');
  return <MotionView style={[FILL, { transformOrigin: origin }, from as ViewStyle]}>{children}</MotionView>;
}

/** The ensō through two half-disc clips held at `deg` clockwise from the brush start (each a rotor with the drawing
 *  counter-rotated inside it): `useSweep` turns them to a larger `deg`, and from 0 at mount when `play` (the wipe).
 *  `faint`: the whole ensō at 20 % under the clips (the first run's ring still to draw). Whole and still: the plain
 *  layer. Where rotated children are not clipped: the whole ensō, `play` a 180 ms fade. */
function Swept({
  deg,
  play,
  faint,
  size,
  children,
}: {
  deg: number;
  play: boolean;
  faint?: boolean;
  size: number;
  children: ReactNode;
}): ReactElement {
  const w = useSweep(deg, play ? 0 : deg);
  const fade = useFrom(play && !animation.clips ? { opacity: 0 } : undefined, motion.fadeMs);
  if (!w.clipped) return <MotionView style={[FILL, fade as ViewStyle]}>{children}</MotionView>;
  const half = size / 2;
  const turned = { transform: [{ rotate: `${START}deg` }] };
  const back = { transform: [{ rotate: `${-START}deg` }] };
  const clip = (left: number): ViewStyle => ({
    position: 'absolute',
    top: 0,
    left,
    width: half,
    height: size,
    overflow: 'hidden',
  });
  const whole = (left: number): ViewStyle => ({ position: 'absolute', top: 0, left, width: size, height: size });
  return (
    <View style={[FILL, turned]}>
      {faint ? <View style={[FILL, back, { opacity: 0.2 }]}>{children}</View> : null}
      {/* Half 1: the right half, its rotor's left half sweeping into it. */}
      <View style={clip(half)}>
        <MotionView style={[whole(-half), w.rotor1 as ViewStyle]}>
          <View style={clip(0)}>
            <MotionView style={[whole(0), w.inner1 as ViewStyle]}>
              <View style={[FILL, back]}>{children}</View>
            </MotionView>
          </View>
        </MotionView>
      </View>
      {/* Half 2: the left half, its rotor's right half sweeping into it after the first. */}
      <View style={clip(0)}>
        <MotionView style={[whole(0), w.rotor2 as ViewStyle]}>
          <View style={clip(half)}>
            <MotionView style={[whole(-half), w.inner2 as ViewStyle]}>
              <View style={[FILL, back]}>{children}</View>
            </MotionView>
          </View>
        </MotionView>
      </View>
    </View>
  );
}

/** Work running: after `after` ms (400 by default) the bare ring turns, `size` wide (busy lists 24 / 40, buffering
 *  40 / 72). `disc`: over a picture, on a scrim disc 1.6 × the ring. Nothing before, so a quick answer never flashes. */
export function Busy({
  size,
  disc,
  after = 400,
  testID,
}: {
  size: number;
  disc?: boolean;
  after?: number;
  testID?: string;
}): ReactElement | null {
  const p = usePalette();
  const [shown, setShown] = useState(after <= 0);
  useEffect(() => {
    if (shown) return undefined;
    const t = setTimeout(() => setShown(true), after);
    return () => clearTimeout(t);
  }, []);
  if (!shown) return null;
  const ring = <Mark mood="drawing" size={size} bare testID={testID ?? 'busy'} />;
  if (!disc) return ring;
  const d = Math.round(size * 1.6);
  return (
    <View
      style={{
        width: d,
        height: d,
        borderRadius: d / 2,
        backgroundColor: p.scrim,
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {ring}
    </View>
  );
}

/** The lockup (docs/design.md › Wordmark): the mark, 1.83 em tall, 0.3 em before the wordmark ("Monk" in the ink, TV
 *  Paper on its Seal box on both grounds); its height is the mark's. Below a 20 px font size, the mark alone. */
export const Lockup = memo(function Lockup({
  height,
  mood = 'still',
  ink,
  testID,
}: {
  height: number;
  mood?: Mood;
  ink?: string;
  testID?: string;
}): ReactElement {
  const p = usePalette();
  const fill = ink ?? p.bone;
  const em = height / 1.83;
  const [x, y, w, h] = WORD_BOX;
  const [deg, cx, cy] = WORDMARK.turn;
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'center' }}
      testID={testID ?? 'lockup'}
      accessibilityLabel="MonkTV"
    >
      <Mark mood={mood} size={height} ink={fill} />
      {em < 20 ? null : (
        <Svg
          width={(w * em) / 100}
          height={(h * em) / 100}
          viewBox={`${x} ${y} ${w} ${h}`}
          style={{ marginLeft: 0.3 * em }}
        >
          <Path d={WORDMARK.monk} fill={fill} />
          <G transform={`rotate(${deg} ${cx} ${cy})`}>
            <Path d={WORDMARK.tvBox} fill={BRAND.seal} />
            <Path d={WORDMARK.tvLetters} fill={BRAND.paper} />
          </G>
        </Svg>
      )}
    </View>
  );
});
