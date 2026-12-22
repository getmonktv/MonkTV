// A choice between a few pages told by their names (Browse's Film | Series, a phone's TV | Sport), docs/design.md › Word switch: big words
// side by side on the page's top band, the chosen one in the text colour with a brush stroke under it, the others
// text2. On a change the stroke lifts from the old word and draws under the new one, both from left to right
// (docs/motion.md › Word switch): a clip (a view with `overflow: hidden`) slides across a still stroke, so only
// transforms move. WordPage is one of the pages it switches: the old one fades out drifting up, the new one fades in
// from below, and each stays mounted, so it keeps its scroll, its focus and its state.
import { useState, type ReactElement, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { platform } from '../platform';
import { Brush } from './Brush';
import { Fade } from './HeroArt';
import { MotionView, useFrom, useTo } from './motion';
import { FocusGroup, Focusable } from './press';
import { motion, usePalette, useUi, type Ui } from './theme';
import { Text } from './Text';

export interface WordOption<T extends string> {
  id: T;
  label: string;
  testID?: string;
}

/** Room above and below the words inside the band, and the fade under it. */
const band = (u: Ui) => ({ above: u.size(8, 12), below: u.size(4, 12), fade: u.size(20, 32) });
/** The stroke's height and its gap under the word. */
const stroke = (u: Ui) => ({ h: u.size(8, 10), gap: u.size(1, 4) });

/** How tall the band is from the screen's top edge (`top`: the status bar's room): what a page keeps clear above its own
 *  content (the billboard's art may run under it). */
export function wordSwitchHeight(u: Ui, top: number): number {
  const b = band(u);
  const s = stroke(u);
  return top + b.above + (u.type.title.lineHeight as number) + s.gap + s.h + b.below;
}

/** The stroke under one word. 'rest': drawn, still (the choice at mount). 'draw': revealed from the left; 'lift':
 *  hidden from the left. A clip of the word's width slides right by its width over the stroke, which slides back as
 *  far, so the stroke stays put while its visible part grows or shrinks. Off, reduced motion: at its end at once. */
function Stroke({ mode, w, h, fill }: { mode: 'draw' | 'lift'; w: number; h: number; fill: string }): ReactElement {
  const at = mode === 'lift' ? w : 0;
  const clip = useFrom({ x: -w }, motion.openMs, 0, 'wipeOut');
  const ink = useFrom({ x: w }, motion.openMs, 0, 'wipeOut');
  return (
    <MotionView
      style={[{ position: 'absolute', top: 0, left: at, width: w, height: h, overflow: 'hidden' }, clip as ViewStyle]}
    >
      <MotionView style={[{ position: 'absolute', top: 0, left: -at, width: w, height: h }, ink as ViewStyle]}>
        <Brush kind="word" width={w} height={h} color={fill} />
      </MotionView>
    </MotionView>
  );
}

export function WordSwitch<T extends string>({
  options,
  value,
  onChange,
  top,
  hard,
  focusKey,
  testID,
}: {
  options: ReadonlyArray<WordOption<T>>;
  value: T;
  onChange(id: T): void;
  /** The screen's top inset: the band starts at the screen's edge. */
  top: number;
  /** The band ends without its fade: a video starts right under it, and nothing lies over a video's picture. */
  hard?: boolean;
  focusKey?: string;
  testID?: string;
}): ReactElement {
  const u = useUi();
  const p = usePalette();
  const b = band(u);
  const s = stroke(u);
  // The choice before the last change (its stroke lifts) and how many changes there were (each one plays again).
  const [was, setWas] = useState<{ value: T; from?: T; n: number }>({ value, n: 0 });
  if (was.value !== value) setWas({ value, from: was.value, n: was.n + 1 });
  // Each word's width: a moving stroke is as wide as its word.
  const [widths, setWidths] = useState<Partial<Record<T, number>>>({});
  const height = wordSwitchHeight(u, top);
  return (
    <View style={[styles.band, { height: height + b.fade }]} testID={testID}>
      <View style={{ height, paddingTop: top + b.above, backgroundColor: p.ink }}>
        <FocusGroup
          focusKey={focusKey}
          preferred={focusKey && `${focusKey}-${value}`}
          style={{ flexDirection: 'row', paddingHorizontal: u.gutter - u.size(4, 8) }}
        >
          {options.map((o, i) => {
            const on = o.id === value;
            const w = widths[o.id];
            const moving = was.n > 0 && !!w && (on || o.id === was.from);
            return (
              <Focusable
                key={o.id}
                focusKey={focusKey && `${focusKey}-${o.id}`}
                onPress={() => {
                  if (on) return;
                  platform.haptic?.('select');
                  onChange(o.id);
                }}
                role="tab"
                checked={on}
                label={o.label}
                ringRadius={u.radius.control}
                testID={o.testID}
                style={{ paddingHorizontal: u.size(4, 8), paddingBottom: b.below, marginLeft: i ? u.size(12, 32) : 0 }}
              >
                <View
                  onLayout={(e) => {
                    const lw = Math.round(e.nativeEvent.layout.width);
                    if (lw !== w) setWidths((m) => ({ ...m, [o.id]: lw }));
                  }}
                >
                  <Text variant="title" tone={on ? 'bone' : 'ash'} numberOfLines={1}>
                    {o.label}
                  </Text>
                  <View style={{ height: s.h, marginTop: s.gap }}>
                    {moving ? (
                      <Stroke
                        key={`${on ? 'draw' : 'lift'}-${was.n}`}
                        mode={on ? 'draw' : 'lift'}
                        w={w}
                        h={s.h}
                        fill={p.bone}
                      />
                    ) : on ? (
                      // Out of the layout: the word alone sets the width.
                      <View style={StyleSheet.absoluteFill}>
                        <Brush kind="word" width="100%" height={s.h} color={p.bone} />
                      </View>
                    ) : null}
                  </View>
                </View>
              </Focusable>
            );
          })}
        </FocusGroup>
      </View>
      {hard ? null : <Fade edge="top" flat size={b.fade} style={{ top: height }} />}
    </View>
  );
}

/** The drift of a page that leaves (up) or arrives (from below). */
const DRIFT = 8;

/** One page of a WordSwitch, filling its parent. Shown: on top, taking touches; hidden: see-through and untouchable,
 *  still mounted. Leaving it fades out drifting up; arriving it fades in from below (enter 220 ms). Three nested views
 *  give the drift its two directions with transforms only: the leaving drift, the arriving one, and one that puts the
 *  hidden page back below at once while nothing shows it. Off: at once; reduced motion: the fade only. */
export function WordPage({
  shown,
  children,
  testID,
}: {
  shown: boolean;
  children: ReactNode;
  testID?: string;
}): ReactElement {
  const ms = motion.enterMs;
  const fade = useTo({ opacity: shown ? 1 : 0 }, ms, shown ? 'enter' : 'move');
  const leave = useTo({ y: shown ? 0 : -DRIFT }, shown ? 0 : ms, 'move');
  const arrive = useTo({ y: shown ? 0 : DRIFT }, shown ? ms : 0, 'enter');
  const back = useTo({ y: shown ? 0 : -DRIFT }, 0);
  return (
    <MotionView
      aria-hidden={!shown}
      style={[StyleSheet.absoluteFill, shown ? styles.shown : styles.hidden, fade as ViewStyle]}
      testID={testID}
    >
      <MotionView style={[styles.fill, leave as ViewStyle]}>
        <MotionView style={[styles.fill, arrive as ViewStyle]}>
          <MotionView style={[styles.fill, back as ViewStyle]}>{children}</MotionView>
        </MotionView>
      </MotionView>
    </MotionView>
  );
}

const styles = StyleSheet.create({
  band: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 2, pointerEvents: 'box-none' },
  fill: { flex: 1 },
  shown: { zIndex: 1, pointerEvents: 'box-none' },
  hidden: { zIndex: 0, pointerEvents: 'none' },
});
