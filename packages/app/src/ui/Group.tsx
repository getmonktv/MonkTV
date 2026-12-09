// Rows grouped in one block (docs/design.md › Components › Group), as iOS's and Android TV's settings lists: the block
// draws the surface, its line edge and the panel's corners; its rows draw no fill, edge, corners or gap of their own,
// only a hairline between them. A Line knows it is inside one; a row of its own (ReorderList's, a screen's) reads its
// place with useRowFrame and draws a Rule.
import { Children, createContext, isValidElement, useContext, type ReactElement, type ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';
import type { Corners } from './press';
import { Text } from './Text';
import { color, surface, themed, useUi, type Ui } from './theme';

/** Where a row sits in its block. */
interface Place {
  first: boolean;
  last: boolean;
}
const PLACES: readonly Place[] = [
  { first: false, last: false },
  { first: true, last: false },
  { first: false, last: true },
  { first: true, last: true },
];
const PlaceContext = createContext<Place | undefined>(undefined);
const placeOf = (pos: number, count: number): Place => PLACES[(pos === 0 ? 1 : 0) + (pos === count - 1 ? 2 : 0)]!;

const styles = themed((u) => {
  // Inside the block's 1 px edge.
  const r = u.radius.panel - 1;
  const band = (p: Place) => ({
    style: {
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      marginBottom: 0,
      borderRadius: 0,
      borderTopLeftRadius: p.first ? r : 0,
      borderTopRightRadius: p.first ? r : 0,
      borderBottomLeftRadius: p.last ? r : 0,
      borderBottomRightRadius: p.last ? r : 0,
    } satisfies ViewStyle,
    corners: [p.first ? r : 0, p.last ? r : 0] as const,
  });
  // Focused: over the next row, opaque, so it hides that row's rule (and its ring shows whole).
  const raised = { zIndex: 1, backgroundColor: color.stone } satisfies ViewStyle;
  return {
    alone: { band: null, raised: null, corners: u.radius.panel, rule: false } satisfies RowFrame,
    rows: PLACES.map((p): RowFrame => {
      const b = band(p);
      return { band: b.style, raised, corners: b.corners, rule: !p.first };
    }),
    block: { ...surface(color), borderRadius: u.radius.panel, marginBottom: u.size(8, 12) } satisfies ViewStyle,
    rule: {
      position: 'absolute',
      top: -2,
      right: -1,
      height: 1,
      backgroundColor: color.hairline,
      pointerEvents: 'none',
    } satisfies ViewStyle,
  };
});

/** One block of rows: each child is a row (a Line, a Toggle that draws one, a row of a screen's own); a child left out
 *  (null, false) is no row. Nothing when it has none. A child must draw one row: a component that may draw nothing is
 *  left out by its caller. */
export function Group({ children, testID }: { children: ReactNode; testID?: string }): ReactElement | null {
  const u = useUi();
  const rows = Children.toArray(children);
  if (!rows.length) return null;
  return (
    <View style={styles(u).block} testID={testID}>
      {rows.map((row, i) => (
        // The row's own key (Children.toArray gives every element one): a row that moves keeps its state.
        <PlaceContext.Provider
          key={isValidElement(row) && row.key !== null ? row.key : i}
          value={placeOf(i, rows.length)}
        >
          {row}
        </PlaceContext.Provider>
      ))}
    </View>
  );
}

/** A list that draws its rows itself as one block (ReorderList): the block's style, and each row's place by position. */
export const blockStyle = (u: Ui): ViewStyle => styles(u).block;

export interface RowFrame {
  /** Over the row's own card (surface, line edge, radius panel, the gap under it): none alone; in a block, no fill,
   *  edge colour, corners or gap of its own but the block's corners at its ends. Its 1 px edge stays, transparent, so
   *  the row is the same size alone and in a block. */
  band: ViewStyle | null;
  /** Added while focused: in a block, over the next row and opaque (its rule hides under it); a fill of its own (a
   *  remote's) goes over it. */
  raised: ViewStyle | null;
  /** The corners its ring and its hover wash follow. */
  corners: Corners;
  /** Not the block's first row: a Rule over it. */
  rule: boolean;
}

/** The frame of a row inside a Group (or, given `at`, of row `at` of `count` in a block a list draws itself). */
export function useRowFrame(at?: { pos: number; count: number }): RowFrame {
  const u = useUi();
  const inGroup = useContext(PlaceContext);
  const place = at ? placeOf(at.pos, at.count) : inGroup;
  return place ? styles(u).rows[PLACES.indexOf(place)]! : styles(u).alone;
}

const HIDDEN = { backgroundColor: 'transparent' } as const;

/** The hairline over a row of a block (line colour, 1 px, in the row above's last pixel), from `inset` (the row's own
 *  padding: its text's start) to the right edge. `hidden` (transparent: it stays mounted, nothing is added or removed
 *  as the focus moves) while the row is focused or carried; the focused row, raised over the next one, covers that
 *  one's rule. Put it in the row itself (a view with a 1 px edge). */
export function Rule({ inset, hidden }: { inset: number; hidden?: boolean }): ReactElement {
  const u = useUi();
  return <View style={[styles(u).rule, { left: inset }, hidden ? HIDDEN : null]} testID="rule" />;
}

/** A caption over a group of lines ("GUIDE"), and `note`, one short line under it on what applies to all of them. */
export function Section({ label, note, testID }: { label: string; note?: string; testID?: string }): ReactElement {
  const u = useUi();
  const caption = (
    <Text
      variant="label"
      tone="ash"
      numberOfLines={1}
      testID={testID}
      style={{
        marginTop: u.size(16, 32),
        marginBottom: note ? u.size(2, 4) : u.size(8, 14),
        marginLeft: u.size(4, 8),
      }}
    >
      {label}
    </Text>
  );
  if (!note) return caption;
  return (
    <>
      {caption}
      <Text
        variant="caption"
        tone="ash"
        testID={testID && `${testID}-note`}
        style={{ marginBottom: u.size(8, 14), marginHorizontal: u.size(4, 8) }}
      >
        {note}
      </Text>
    </>
  );
}
