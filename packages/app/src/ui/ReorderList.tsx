// A short list whose rows the user puts in order, in place (sources' Play order, Home's rows). Each row is numbered.
// Remote: OK held lifts the focused row (two chevrons at its end), Up and Down carry it (the numbers follow), OK or Back drops it where
// it is. Touch: a row held lifts and follows the finger; its number is a grip that drags at once; while a row is carried
// the page scrolls only at its edges. One `onMove` per drop, never per step. Rows are keyed and focus-keyed by position
// (`<prefix>-<pos>`), so a carried row's focus follows it to each new position. The rows are one block (ui/Group.tsx);
// a carried row lifts out of it, rounded, over the others. Not virtualized: for lists of tens of rows in a ScrollPage.
import { memo, useCallback, useContext, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react';
import { Dimensions, View, type LayoutChangeEvent, type ViewStyle } from 'react-native';
import type { DragY, DragYOptions } from '@monktv/platform/types';
import { useBack, useLatest } from '../nav';
import { platform } from '../platform';
import { MotionView, useTo } from './motion';
import { Rule, blockStyle, useRowFrame } from './Group';
import { Focusable, setFocus } from './press';
import { PageScrollContext } from './ScrollPage';
import { Icon } from './Icon';
import { SealNumber } from './SealNumber';
import { color, motion, surface, useUi } from './theme';

export interface ReorderListProps<T> {
  items: readonly T[];
  /** Focus keys and test ids of the rows' bodies: `<prefix>-<pos>`. */
  prefix: string;
  /** The row's text, after its number. */
  renderBody(item: T, pos: number): ReactNode;
  /** A control at the row's end (a switch), focusable on its own. */
  renderAside?(item: T, pos: number): ReactNode;
  /** What assistive technology says for the row. */
  label(item: T, pos: number): string;
  onPress(item: T, pos: number): void;
  /** The row was dropped at `to` (a new position). */
  onMove(item: T, to: number): void;
  /** What assistive technology calls the two moves. */
  words: { up: string; down: string };
  /** A row is dimmed (switched off): it keeps its place. */
  dim?(item: T): boolean;
  testID?: string;
}

interface Carry {
  from: number;
  at: number;
}

/** The list with the row at `from` put at `to`. */
export function carried<T>(items: readonly T[], from: number, to: number): T[] {
  const out = items.slice();
  const [x] = out.splice(from, 1);
  out.splice(to, 0, x!);
  return out;
}

/** The position a dragged row's centre at `y` (px from the list's top) falls in, by the rows' boxes. */
function slotAt(boxes: ReadonlyArray<{ y: number; h: number } | undefined>, y: number): number {
  let best = 0;
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    if (b && y >= b.y) best = i;
  }
  return best;
}

const noDrag = (): DragY => ({ handlers: {}, gripStyle: undefined });
const useDragY: (o: DragYOptions) => DragY = platform.useDragY ?? noDrag;
const DRAGS = !!platform.useDragY;
const NO_SELECT = { userSelect: 'none' } as ViewStyle;

/** How close to the window's edges (px) a dragged row scrolls the page, and by how much per frame. */
const EDGE = 96;
const STEP = 12;

/** One list's state, shared by its rows (they read it in their handlers, never in render). */
interface Ctl {
  carry: Carry | undefined;
  lift(pos: number): void;
  step(by: -1 | 1): void;
  drop(): void;
  /** Touch drag: from the row at `pos` (a grip) or the carried one. */
  dragStart(pos: number): void;
  dragMove(dy: number, y: number): void;
  boxes: Array<{ y: number; h: number } | undefined>;
}

export function ReorderList<T>(p: ReorderListProps<T>): ReactElement {
  const { items, prefix, onMove } = p;
  const [carry, setCarryState] = useState<Carry | undefined>();
  const scroll = useContext(PageScrollContext);
  const ref = useLatest({ items, onMove, scroll });
  const ctl = useMemo<Ctl>(() => {
    const drag = {
      y0: 0,
      dy: 0,
      fingerY: 0,
      scrolled: 0,
      timer: undefined as ReturnType<typeof setInterval> | undefined,
    };
    const c: Ctl = {
      carry: undefined,
      boxes: [],
      lift(pos) {
        if (c.carry || ref.current.items.length < 2) return;
        set({ from: pos, at: pos });
      },
      step(by) {
        const k = c.carry;
        if (!k) return;
        const at = Math.max(0, Math.min(ref.current.items.length - 1, k.at + by));
        if (at === k.at) return;
        set({ from: k.from, at });
        requestAnimationFrame(() => void setFocus(`${prefix}-${at}`));
      },
      drop() {
        const k = c.carry;
        if (!k) return;
        stopEdge();
        set(undefined);
        const item = ref.current.items[k.from];
        if (k.at === k.from || item === undefined) return;
        platform.haptic?.('select');
        ref.current.onMove(item, k.at);
      },
      dragStart(pos) {
        if (!c.carry) c.lift(pos);
        const k = c.carry;
        const b = k && c.boxes[k.at];
        drag.y0 = b ? b.y + b.h / 2 : 0;
        drag.scrolled = 0;
        drag.dy = 0;
      },
      dragMove(dy, y) {
        drag.dy = dy;
        drag.fingerY = y;
        follow();
        const h = Dimensions.get('window').height;
        const edge = y < EDGE ? -1 : y > h - EDGE ? 1 : 0;
        if (edge && !drag.timer && ref.current.scroll)
          drag.timer = setInterval(() => {
            const fy = drag.fingerY;
            const dir = fy < EDGE ? -1 : fy > Dimensions.get('window').height - EDGE ? 1 : 0;
            const went = dir ? (ref.current.scroll?.by(dir * STEP) ?? 0) : 0;
            if (!went) return stopEdge();
            drag.scrolled += went;
            follow();
          }, 16);
        else if (!edge) stopEdge();
      },
    };
    function set(k: Carry | undefined): void {
      // While a row is carried the page does not scroll under the finger (only at its edges, `by`): a native scroll
      // view's own pan would move the page with the row.
      if (DRAGS && !k !== !c.carry) ref.current.scroll?.lock(!!k);
      c.carry = k;
      setCarryState(k);
    }
    function stopEdge(): void {
      if (drag.timer !== undefined) clearInterval(drag.timer);
      drag.timer = undefined;
    }
    /** The carried row goes to the slot under the finger. */
    function follow(): void {
      const k = c.carry;
      if (!k) return;
      // The boxes are of positions, whatever row each shows now: the slots do not move.
      const at = slotAt(c.boxes, drag.y0 + drag.dy + drag.scrolled);
      if (at !== k.at) set({ from: k.from, at: Math.min(at, ref.current.items.length - 1) });
    }
    return c;
  }, [prefix]);
  useEffect(() => () => ctl.drop(), [ctl]);
  // Back drops a carried row where it is (as OK does).
  useBack(() => ctl.drop(), !!carry);
  const view = carry ? carried(items, carry.from, carry.at) : items;
  const u = useUi();
  if (!items.length) return <View testID={p.testID} />;
  return (
    <View style={blockStyle(u)} testID={p.testID}>
      {view.map((item, pos) => (
        <ReorderRow
          key={pos}
          pos={pos}
          count={view.length}
          item={item}
          lifted={carry?.at === pos}
          under={carry?.at === pos - 1}
          ctl={ctl}
          p={p}
        />
      ))}
    </View>
  );
}

function ReorderRowImpl<T>({
  pos,
  count,
  item,
  lifted,
  under,
  ctl,
  p,
}: {
  pos: number;
  count: number;
  item: T;
  lifted: boolean;
  /** Right under the carried row: no rule between them. */
  under: boolean;
  ctl: Ctl;
  p: ReorderListProps<T>;
}): ReactElement {
  const u = useUi();
  const key = `${p.prefix}-${pos}`;
  const pad = u.size(12, 24);
  const badge = u.size(28, 48);
  const drag = {
    onStart: () => ctl.dragStart(pos),
    onMove: (dy: number, y: number) => ctl.dragMove(dy, y),
    onEnd: () => ctl.drop(),
  };
  const row = useDragY({ ...drag, armed: () => ctl.carry?.at === pos });
  const grip = useDragY({ ...drag, armed: () => count > 1 });
  const lift = useTo({ scale: lifted && !u.tv ? 1.02 : 1 }, motion.fastMs) as ViewStyle;
  const onLayout = useCallback(
    (e: LayoutChangeEvent) => {
      const { y, height } = e.nativeEvent.layout;
      ctl.boxes[pos] = { y, h: height };
    },
    [ctl, pos],
  );
  const dim = !!p.dim?.(item);
  const frame = useRowFrame({ pos, count });
  return (
    <MotionView
      onLayout={onLayout}
      {...(row.handlers as object)}
      style={[
        {
          flexDirection: 'row',
          alignItems: 'stretch',
          minHeight: u.size(64, 104),
          ...surface(color),
        },
        frame.band,
        // Carried, it lifts out of the block: rounded, over the rows (a remote shows it by its focus too; a finger
        // by the row's own edge).
        lifted
          ? {
              backgroundColor: color.cardFocus,
              borderTopLeftRadius: u.radius.panel,
              borderTopRightRadius: u.radius.panel,
              borderBottomLeftRadius: u.radius.panel,
              borderBottomRightRadius: u.radius.panel,
              zIndex: 1,
              ...(u.stacked ? { borderColor: color.accent } : {}),
            }
          : null,
        // A drag never selects the rows' text.
        DRAGS ? NO_SELECT : null,
        lift,
      ]}
      testID={`${p.prefix}-row-${pos}`}
    >
      {frame.rule ? <Rule inset={pad} hidden={lifted || under} /> : null}
      <Focusable
        focusKey={key}
        testID={key}
        label={`${pos + 1}. ${p.label(item, pos)}`}
        ringRadius={lifted ? u.radius.panel : frame.corners}
        lift={false}
        style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', paddingLeft: pad }}
        onPress={() => (ctl.carry ? ctl.drop() : p.onPress(item, pos))}
        onLongPress={count > 1 ? () => ctl.lift(pos) : undefined}
        onArrow={(dir) => {
          if (!ctl.carry) return true;
          if (dir === 'up' || dir === 'down') ctl.step(dir === 'up' ? -1 : 1);
          return false;
        }}
        actions={[
          { name: 'moveUp', label: p.words.up },
          { name: 'moveDown', label: p.words.down },
        ]}
        onAction={(name) => {
          const to = name === 'moveUp' ? pos - 1 : pos + 1;
          if (to >= 0 && to < count) p.onMove(item, to);
        }}
      >
        {/* A raised square; held, it is pressed: sealed. */}
        <View style={{ marginRight: pad }}>
          <SealNumber n={pos + 1} size={badge} sealed={lifted} dim={dim} testID={`${key}-n`} />
        </View>
        <View style={{ flex: 1, minWidth: 0, paddingRight: pad }}>{p.renderBody(item, pos)}</View>
        {/* A remote's keys while it is carried; a finger sees the row lift. */}
        {lifted && !u.stacked ? (
          <View style={{ marginRight: pad }} testID={`${key}-moving`}>
            <Icon name="chevron-up" size={u.size(18, 28)} color={color.ash} />
            <Icon name="chevron-down" size={u.size(18, 28)} color={color.ash} />
          </View>
        ) : null}
      </Focusable>
      {p.renderAside?.(item, pos)}
      {/* The number's grip lies over it, outside the row's pressable: a press there neither opens the row nor gives a
          browser focus that would end the drag. Touch builds only. */}
      {DRAGS && count > 1 ? (
        <View
          {...(grip.handlers as object)}
          style={[
            { position: 'absolute', top: 0, bottom: 0, left: 0, width: badge + 2 * pad },
            grip.gripStyle as ViewStyle,
          ]}
          testID={`${key}-grip`}
        />
      ) : null}
    </MotionView>
  );
}
const ReorderRow = memo(ReorderRowImpl) as typeof ReorderRowImpl;
