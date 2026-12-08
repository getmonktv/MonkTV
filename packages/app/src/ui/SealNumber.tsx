// A number in a small square (a reorder row's position, a channel's number, an episode's); sealed, a solid Seal box
// tilted −3° like the wordmark's TV box, the number onAccent. Seal only for what plays now or what is pressed
// (docs/design.md › One red). The Seal box lies over the square and comes in by opacity alone (docs/motion.md › Seal
// number): sealing never lays anything out again.
import { useContext, useRef, type ReactElement } from 'react';
import { View, type TextStyle } from 'react-native';
import { keyRest } from './keyRest';
import { MotionView, useFrom } from './motion';
import { Text } from './Text';
import { Inverted, font, media, motion, usePalette, useUi, veil, type Palette } from './theme';

export interface SealNumberProps {
  n: number | string;
  /** The square's side (it grows sideways for a long number). */
  size: number;
  sealed: boolean;
  /** Its ground: a page, a surface or a dense row (a raised square, the default), or a picture (a scrim square). */
  on?: 'page' | 'art';
  /** No square at rest, only the Seal box when sealed (a Top 10 numeral, drawn by its card at rest). */
  bare?: boolean;
  /** A dimmed row's number: text2. */
  dim?: boolean;
  testID?: string;
}

/** The number's size in a square of `size`, never under the label type (tvOS's 23 included). */
export const sealFont = (size: number, floor: number): number => Math.max(Math.round(size * 0.46), floor);
/** The Seal box's corner radius. */
export const sealRadius = (size: number): number => Math.round(0.18 * size);

export function SealNumber({ n, size, sealed, on = 'page', bare, dim, testID }: SealNumberProps): ReactElement {
  const u = useUi();
  const page = usePalette();
  const inv = useContext(Inverted);
  // Over a picture: Night 80 % with a Paper edge and number; on an inverted row the text colour is onSolid.
  const p = on === 'art' ? media : page;
  const fill = on === 'art' ? media.scrim : inv ? veil(0.12, p) : p.card;
  const edge = on === 'art' || inv ? veil(on === 'art' ? 0.24 : 0.14, p) : p.hairline;
  const fontSize = sealFont(size, u.type.label.fontSize as number);
  const text: TextStyle = {
    fontSize,
    lineHeight: Math.round(fontSize * 1.2),
    ...font('700'),
    fontVariant: ['tabular-nums' as const],
  };
  const label = String(n);
  // Sealed as it mounts (a list scrolled to what plays, a sheet opened on it), it shows at once; it fades in only when
  // it turns sealed, and never while a key is held (docs/motion.md › Budgets).
  const seen = useRef(sealed);
  if (!sealed) seen.current = false;
  const fade = !seen.current && !keyRest.getState().held;
  return (
    <View
      style={{
        minWidth: size,
        height: size,
        paddingHorizontal: bare ? 0 : Math.round(size * 0.18),
        borderRadius: u.radius.chip,
        alignItems: 'center',
        justifyContent: 'center',
        // Sealed, the square gives its place to the Seal box at once (its corners would show round the tilt).
        ...(bare || sealed ? null : { backgroundColor: fill, borderWidth: 1, borderColor: edge }),
      }}
      testID={testID}
    >
      {bare ? null : (
        <Text style={[text, { color: dim ? p.ash : p.bone }]} numberOfLines={1}>
          {label}
        </Text>
      )}
      {sealed ? (
        <Seal p={p} fade={fade} label={label} size={size} text={text} testID={testID && `${testID}-seal`} />
      ) : null}
    </View>
  );
}

/** The Seal box over the square: it fades in (`fade`: press, MOVE) and goes at once. */
function Seal({
  p,
  fade,
  label,
  size,
  text,
  testID,
}: {
  p: Palette;
  fade: boolean;
  label: string;
  size: number;
  text: TextStyle;
  testID: string | undefined;
}): ReactElement {
  const enter = useFrom(useRef(fade).current ? { opacity: 0 } : undefined, motion.pressMs, 0, 'move');
  return (
    <MotionView
      style={[
        {
          position: 'absolute',
          left: 0,
          top: 0,
          right: 0,
          bottom: 0,
          minWidth: size,
          borderRadius: sealRadius(size),
          backgroundColor: p.accent,
          alignItems: 'center',
          justifyContent: 'center',
          transform: [{ rotate: '-3deg' }],
        },
        enter as object,
      ]}
      testID={testID}
    >
      <Text style={[text, { color: p.onAccent }]} numberOfLines={1}>
        {label}
      </Text>
    </MotionView>
  );
}
