// The TV section's guide grid, as ARVIO's EpgGrid (live/EpgGrid.kt, ChannelRow.kt, ChannelProgrammeCanvas.kt): a
// header (the channel column's label, then the half hours with a NOW pill in the accent), then one row per channel: the
// channel cell (number, logo, name, ★, the playing channel's bars) and its programmes on one timeline at a fixed scale,
// with the now line across the rows. A row is one focusable: the ring sits on its channel cell or on the programme at
// the chosen time (the store's zone), so a key renders two rows at most. Each row renders only the programmes of a span
// around the window; a move of the window re-renders only what crosses its edges. Nothing here opens a stream.
import { memo, useEffect, useMemo, useRef, type ReactElement } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { KeyPressDetails } from '@noriginmedia/norigin-spatial-navigation';
import type { Guide, Programme } from '@monktv/sources';
import { formatDay, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import {
  Icon,
  Pressable,
  Pulse,
  Ring,
  ringRoom,
  Skel,
  Text,
  color,
  motion,
  themed,
  tint,
  useRowFocusable,
  useShowFocus,
  useUi,
  veil,
} from '../../ui';
import { useUser } from '../../state';
import { useGuideFor, useNow, useRow } from '../live/data';
import { SNAP_SEC, clipped, dayStart, kept, nearDay, nowLine, programmeAt, snap } from '../live/grid';
import { progressOf, type Rows } from '../live/model';
import { LogoPlate, Star, pe, usePlayingKey } from '../live/parts';
import { strings as liveStrings, type LiveStrings } from '../live/strings';
import { strings } from './strings';

export interface GridState {
  /** Window start (epoch s): a drag moves it continuously, the remote on half hours. */
  start: number;
  /** Window width (s). */
  win: number;
  /** The span the rows render (spanOf): it holds the window. */
  from: number;
  to: number;
  /** The focused row. */
  pos: number;
  /** The focused programme of a row is the one on at this time: Up and Down keep it. */
  time: number;
  /** Where the ring is in the focused row: its channel cell or its programme at `time` (ARVIO's focus zones). */
  zone: 'ch' | 'epg';
}
export type GridStore = StoreApi<GridState>;

/** ARVIO's LiveDims × 2 (dp on a 1080p TV) and its compact (phone) grid. */
export const sizes = themed((u) => ({
  drawer: u.px(464),
  name: u.stacked ? 164 : u.px(392),
  row: u.stacked ? 52 : u.px(64),
  ruler: u.stacked ? 32 : u.px(56),
  /** Px a minute of time. */
  ppm: u.stacked ? 3.2 : u.px(8),
  /** Where now opens after the window's left edge, in px (30 dp). */
  lead: u.stacked ? 30 : u.px(60),
  /** The grid's sides and bottom. */
  side: u.stacked ? 0 : u.px(24),
  bottom: u.stacked ? 0 : u.px(40),
  inset: u.stacked ? 1 : u.px(2),
  /** Room for the ring at the list's left and right edges, which it would clip. */
  edge: u.stacked ? 1 : ringRoom(u),
  radius: u.stacked ? 3 : u.px(6),
  logo: u.stacked ? { width: 40, height: 28 } : { width: u.px(48), height: u.px(48) },
  num: u.px(64),
  video: { width: u.px(608), height: u.px(294) },
}));

export const rowKey = (pos: number): string => `tv-row-${pos}`;

/** The programmes of a row from `from` to `to`: undefined while its guide (or the page of it that holds the row's
 *  programmes: useGuideFor) loads; [] without one. */
export function windowOf(
  guide: Guide | null | undefined,
  id: string,
  from: number,
  to: number,
): Programme[] | undefined {
  return guide === undefined ? undefined : guide ? guide.window(id, from, to) : [];
}

/** The day in words: Today, Tomorrow, Yesterday, else "Wed 2 Dec". */
export function dayLabel(t: number, now: number, lt: LiveStrings, lang: Lang): string {
  const near = nearDay(t, now);
  return near ? lt[near] : formatDay(t, lang, 'short');
}

export interface RowCtx {
  store: GridStore;
  guides: ReadonlyMap<string, Guide | null | undefined>;
  /** The time area of every row, in page coordinates: a tap's x picks the programme. */
  area: { left: number; width: number };
  /** Points per second of time. */
  pps: number;
  onFocus(pos: number): void;
  /** An arrow on the focused row: true lets the focus move on (Up, Down). */
  arrow(pos: number, dir: string): boolean;
  /** OK or a tap: on the channel cell (`p` undefined and zone 'ch'), or on a programme. */
  press(pos: number, where: 'ch' | 'epg', p?: Programme): void;
  /** A held OK, a long press or Menu: the channel's menu. */
  menu(pos: number): void;
  /** A row with no programme took the focus in the guide's zone: the ring goes back to its channel (ARVIO). */
  noGuide(pos: number): void;
  mounted(pos: number): void;
}

const held = (d: KeyPressDetails | undefined): boolean =>
  ((d?.pressedKeys as Record<string, number> | undefined)?.enter ?? 1) > 1;

/** One channel. The row is the focusable part; the ring is on its channel cell or its programme at the chosen time. A
 *  tap on the channel plays it, one on the time picks the programme under the finger; a long press opens the menu. A
 *  held OK opens the menu, its release otherwise presses (as ARVIO's ChannelRow). */
export const GuideRow = memo(function GuideRow({
  rows,
  pos,
  ctx,
}: {
  /** The list: the row is read from it (a placeholder until its page is). */
  rows: Rows;
  pos: number;
  ctx: RowCtx;
}): ReactElement {
  const row = useRow(rows, pos);
  const u = useUi();
  const sz = sizes(u);
  const lang = useLang();
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const show = useShowFocus();
  const from = useStore(ctx.store, (s) => s.from);
  const to = useStore(ctx.store, (s) => s.to);
  const guide = row ? ctx.guides.get(row.source.entry.id) : undefined;
  const id = row?.channel.id;
  const read = useGuideFor(guide, id);
  const progs = useMemo(
    () => (id === undefined ? undefined : windowOf(guide, id, from, to)),
    // `read`: its programmes were read.
    [guide, id, from, to, read],
  );
  const hold = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const unhold = (): boolean => {
    if (hold.current === undefined) return false;
    clearTimeout(hold.current);
    hold.current = undefined;
    return true;
  };
  // A held OK belongs to the position it started on (RowList recycles the row for another).
  useEffect(() => () => void unhold(), [pos]);
  const { ref, focused } = useRowFocusable({
    focusKey: rowKey(pos),
    onFocus: () => ctx.onFocus(pos),
    onBlur: () => {
      unhold();
    },
    onEnterPress: (d: KeyPressDetails) => {
      if (held(d)) return;
      unhold();
      hold.current = setTimeout(() => {
        hold.current = undefined;
        ctx.menu(pos);
      }, motion.longPressMs);
    },
    onEnterRelease: () => {
      if (unhold()) ctx.press(pos, ctx.store.getState().zone);
    },
    onArrowPress: (dir: string) => ctx.arrow(pos, dir),
  });
  useEffect(() => {
    ctx.mounted(pos);
  }, [ctx, pos]);
  const on = focused && show;
  const zone = useStore(ctx.store, (s) => (focused ? s.zone : 'ch'));
  // Only the focused row follows the chosen time.
  const time = useStore(ctx.store, (s) => (focused && s.zone === 'epg' ? s.time : -1));
  useEffect(() => {
    if (focused && zone === 'epg' && progs && !progs.length) ctx.noGuide(pos);
  }, [focused, zone, progs, ctx, pos]);
  const now = useNow();
  const playing = usePlayingKey() === row?.key;
  const fav = useUser((s) => !!row && !!s.entries[row.key]?.fav);
  const at = progs && time >= 0 ? programmeAt(progs, time) : -1;
  const tap = (e: GestureResponderEvent): void => {
    const x = ctx.store.getState();
    const tt =
      x.start + (Math.max(0, Math.min(ctx.area.width, e.nativeEvent.pageX - ctx.area.left)) / ctx.area.width) * x.win;
    const list = progs ?? [];
    const i = programmeAt(list, tt);
    if (i < 0 || list[i]!.start > x.start + x.win) ctx.press(pos, 'ch');
    else ctx.press(pos, 'epg', list[i]!);
  };
  const cells: ReactElement[] = [];
  if (progs) {
    for (let j = 0; j < progs.length; j++) {
      const p = progs[j]!;
      cells.push(
        <Cell
          key={p.start}
          p={p}
          store={ctx.store}
          from={from}
          pps={ctx.pps}
          on={on && zone === 'epg' && j === at}
          when={p.end <= now ? 'past' : p.start <= now ? 'now' : 'next'}
          keep={!!row && kept(row.channel, p, now)}
          progress={p.start <= now && p.end > now ? progressOf(p, now) : 0}
          pos={pos}
          lang={lang}
          archive={t.archive}
        />,
      );
      // A hole of 5 minutes or more before the next programme: a muted filler, as ARVIO's guide (never focused).
      const next = progs[j + 1];
      if (next && next.start - p.end >= GAP_S)
        cells.push(
          <Cell
            key={`gap-${p.end}`}
            p={{ start: p.end, end: next.start, title: '' }}
            store={ctx.store}
            from={from}
            pps={ctx.pps}
            on={false}
            when="next"
            keep={false}
            progress={0}
            pos={pos}
            lang={lang}
            archive={t.archive}
            filler
          />,
        );
    }
  }
  const chOn = on && zone === 'ch';
  return (
    <View
      ref={ref}
      style={{ height: sz.row, flexDirection: 'row', backgroundColor: pos % 2 ? veil(0.02) : undefined }}
      testID={rowKey(pos)}
    >
      <Pressable
        onPress={() => ctx.press(pos, 'ch')}
        onLongPress={() => ctx.menu(pos)}
        delayLongPress={motion.longPressMs}
        accessibilityRole="button"
        accessibilityLabel={row?.channel.name}
        style={{ width: sz.name, padding: sz.inset, paddingLeft: sz.edge }}
        testID={`tv-ch-${pos}`}
      >
        <View
          style={{
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            borderRadius: sz.radius,
            paddingRight: u.stacked ? 4 : u.px(12),
            // The focus is the inverted card (as ARVIO's guide): bone with ink text, readable from the sofa.
            backgroundColor: chOn ? color.bone : undefined,
          }}
        >
          {playing && !chOn ? (
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: u.stacked ? 6 : u.px(12),
                bottom: u.stacked ? 6 : u.px(12),
                width: Math.max(2, u.px(6)),
                borderRadius: 4,
                backgroundColor: color.accent,
              }}
              testID="tv-playing"
            />
          ) : null}
          {u.stacked ? (
            <View style={{ width: 10 }} />
          ) : (
            <Text
              variant="label"
              tone={chOn ? 'ink' : playing ? 'bone' : 'ash'}
              numberOfLines={1}
              style={{ width: sz.num, paddingLeft: u.px(22), fontWeight: '500' }}
            >
              {row ? String(row.num) : ''}
            </Text>
          )}
          <LogoPlate uri={row?.channel.logo} name={row?.channel.name ?? ''} {...sz.logo} />
          <Text
            variant={u.stacked ? 'caption' : 'body'}
            tone={chOn ? 'ink' : playing ? 'bone' : 'ash'}
            numberOfLines={1}
            style={{ flexShrink: 1, marginLeft: u.stacked ? 6 : u.px(12), fontWeight: '600' }}
          >
            {row?.channel.name ?? ''}
          </Text>
          {fav ? (
            <View style={{ marginLeft: u.stacked ? 3 : u.px(8) }}>
              <Star size={u.stacked ? 11 : u.px(22)} on />
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {playing ? <Bars /> : null}
          <Ring u={u} radius={sz.radius} on={chOn} />
        </View>
      </Pressable>
      <View style={{ width: 1, backgroundColor: veil(0.1) }} />
      <Pressable
        onPress={tap}
        onLongPress={() => ctx.menu(pos)}
        delayLongPress={motion.longPressMs}
        accessibilityRole="button"
        accessibilityLabel={row?.channel.name}
        style={{ flex: 1, marginRight: sz.edge }}
        testID={`tv-epg-${pos}`}
      >
        {progs && progs.length ? (
          <Strip store={ctx.store} pps={ctx.pps}>
            {cells}
          </Strip>
        ) : (
          <View style={[cellBox(u), { left: 0, right: 0 }]}>
            <View style={[cellFill(u), { backgroundColor: veil(0.04) }]}>
              {progs ? (
                <Text variant="caption" tone="ash" numberOfLines={1} style={{ opacity: 0.7 }}>
                  {lt.noGuideShort}
                </Text>
              ) : (
                <Pulse style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
                  <Skel w="100%" h={sz.row} r={sz.radius} />
                </Pulse>
              )}
              <Ring u={u} radius={sz.radius} on={on && zone === 'epg'} />
            </View>
          </View>
        )}
      </Pressable>
    </View>
  );
});

/** The playing channel's three bars at the end of its cell (ARVIO's row under 48 dp). */
function Bars(): ReactElement {
  const u = useUi();
  const w = Math.max(2, u.px(4));
  return (
    <View
      style={{ flexDirection: 'row', alignItems: 'flex-end', height: u.stacked ? 12 : u.px(24), marginLeft: w * 2 }}
    >
      {[7, 12, 9].map((h, i) => (
        <View
          key={i}
          style={{
            width: w,
            height: u.stacked ? h : u.px(h * 2),
            marginLeft: i ? w : 0,
            backgroundColor: color.accent,
          }}
        />
      ))}
    </View>
  );
}

/** A row's programmes, laid out from the span's start and moved with the window: a drag renders this and the cells at
 *  the window's edges, not the row. */
function Strip({ store, pps, children }: { store: GridStore; pps: number; children: ReactElement[] }): ReactElement {
  const off = useStore(store, (s) => s.from - s.start);
  return (
    <View
      style={[
        pe.boxNone,
        { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, transform: [{ translateX: off * pps }] },
      ]}
    >
      {children}
    </View>
  );
}

const cellBox = themed((u) => ({
  position: 'absolute' as const,
  top: 0,
  bottom: 0,
  padding: sizes(u).inset / 2,
}));
const cellFill = themed((u) => ({
  flex: 1,
  justifyContent: 'center' as const,
  paddingHorizontal: u.stacked ? 6 : u.px(14),
  borderRadius: sizes(u).radius,
}));

/** One programme, cut to the window: its title at the top, its times at the bottom when there is room, the one on air
 *  on a lighter fill with how much has played along its bottom, past ones that are not kept faded, kept ones with an
 *  archive badge (ARVIO's ChannelProgrammeCanvas). A sliver too narrow for a word shows no title. */
/** Holes in a row's guide this long or longer get a filler cell. */
const GAP_S = 5 * 60;

const Cell = memo(function Cell({
  p,
  store,
  from,
  pps,
  on,
  when,
  keep,
  progress,
  pos,
  lang,
  archive,
  filler,
}: {
  p: Programme;
  /** A hole between two programmes: muted, no text. */
  filler?: boolean;
  store: GridStore;
  /** The span's start: where the row's strip begins. */
  from: number;
  pps: number;
  on: boolean;
  when: 'past' | 'now' | 'next';
  keep: boolean;
  progress: number;
  pos: number;
  lang: Lang;
  archive: string;
}): ReactElement | null {
  const u = useUi();
  const sz = sizes(u);
  const l = useStore(store, (s) => clipped(p, s.start, s.win)[0]);
  const r = useStore(store, (s) => clipped(p, s.start, s.win)[1]);
  if (r <= l) return null;
  const px = (r - l) * pps;
  const titled = px >= (u.stacked ? 24 : u.px(48));
  const timed = px >= (u.stacked ? 96 : u.px(240));
  const badge = keep && px >= (u.stacked ? 120 : u.px(300));
  const faded = when === 'past' && !keep && !on;
  return (
    <View
      style={[cellBox(u), { left: (l - from) * pps, width: px }]}
      testID={filler ? `tv-gap-${pos}-${p.start}` : `tv-cell-${pos}-${p.start}`}
    >
      <View
        style={[
          cellFill(u),
          {
            justifyContent: timed && !u.stacked ? 'space-between' : 'center',
            paddingTop: timed && !u.stacked ? u.px(4) : 0,
            paddingBottom: timed && !u.stacked ? u.px(10) : 0,
            backgroundColor: on ? color.bone : filler ? veil(0.02) : when === 'now' ? veil(0.1) : veil(0.05),
            opacity: faded ? 0.55 : 1,
          },
        ]}
      >
        {titled ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {badge ? (
              <View
                style={{
                  paddingHorizontal: u.stacked ? 3 : u.px(6),
                  marginRight: u.stacked ? 4 : u.px(10),
                  borderRadius: u.stacked ? 2 : u.px(4),
                  backgroundColor: veil(0.12),
                }}
              >
                <Text variant="label" tone="ash" style={{ fontSize: u.stacked ? 8 : u.px(14) }}>
                  {archive}
                </Text>
              </View>
            ) : null}
            <Text
              variant={u.stacked ? 'caption' : 'body'}
              tone={on ? 'ink' : when !== 'past' ? 'bone' : 'ash'}
              numberOfLines={u.stacked && !timed ? 2 : 1}
              style={{
                flexShrink: 1,
                fontWeight: on || when === 'now' ? '600' : '500',
                ...(u.stacked ? null : { fontSize: u.px(20), lineHeight: u.px(26) }),
              }}
            >
              {p.title}
            </Text>
          </View>
        ) : null}
        {timed ? (
          <Text
            variant="label"
            tone={on ? 'ink' : 'ash'}
            numberOfLines={1}
            style={{
              fontWeight: '500',
              letterSpacing: 0,
              textTransform: 'none',
              lineHeight: u.stacked ? 13 : u.px(20),
            }}
          >
            {`${formatTime(p.start, lang)} - ${formatTime(p.end, lang)}`}
          </Text>
        ) : null}
        {progress > 0 ? (
          <View
            style={{
              position: 'absolute',
              left: sz.inset * 4,
              right: sz.inset * 4,
              bottom: sz.inset * 2,
              height: Math.max(2, u.px(4)),
              borderRadius: 2,
              backgroundColor: tint(0.18),
            }}
          >
            <View
              style={{ width: `${progress * 100}%`, height: '100%', borderRadius: 2, backgroundColor: color.accent }}
            />
          </View>
        ) : null}
        <Ring u={u} radius={sz.radius} on={on} />
      </View>
    </View>
  );
});

/** The header: the channel column (its label and count on phones, the day elsewhere), then the half hours of the
 *  window with the time now in an accent pill on the now line, or at the edge it is off (a tap goes back to now).
 *  Phones: a tap on the day opens Go to…. */
export const Ruler = memo(function Ruler({
  store,
  width,
  onNow,
  onDay,
}: {
  store: GridStore;
  /** The timeline's width. */
  width: number;
  onNow?: () => void;
  onDay?: () => void;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const lang = useLang();
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const start = useStore(store, (s) => s.start);
  const win = useStore(store, (s) => s.win);
  const now = useNow();
  const line = nowLine(now, start, win);
  const pillW = u.stacked ? 52 : u.px(96);
  const pillL = line !== undefined ? line * width - pillW / 2 : now < start ? 0 : width - pillW;
  const labelW = u.stacked ? 40 : u.px(90);
  const covered = (x: number): boolean => x < pillL + pillW && x + labelW > pillL;
  const ticks: number[] = [];
  for (let x = snap(start); x < start + win; x += SNAP_SEC) ticks.push(x);
  const day = dayStart(start);
  const pill = (
    <View
      style={{
        paddingHorizontal: u.stacked ? 6 : u.px(16),
        height: u.stacked ? 20 : u.px(30),
        minWidth: pillW,
        borderRadius: u.radius.pill,
        backgroundColor: color.accent,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {line === undefined && now < start ? <Icon name="chevron-left" size={12} color={color.ink} /> : null}
      <Text variant="caption" tone="ink" style={{ fontWeight: '700' }}>
        {formatTime(now, lang)}
      </Text>
      {line === undefined && now >= start ? <Icon name="chevron-right" size={12} color={color.ink} /> : null}
    </View>
  );
  return (
    <View style={{ height: sz.ruler, flexDirection: 'row', alignItems: 'center' }} testID="tv-ruler">
      {onDay ? (
        <Pressable
          onPress={onDay}
          accessibilityRole="button"
          accessibilityLabel={t.goTo}
          style={{ width: sz.name, height: sz.ruler, flexDirection: 'row', alignItems: 'center', paddingLeft: 8 }}
          testID="tv-day"
        >
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>
            {dayLabel(day, now, lt, lang)}
          </Text>
          <Icon name="chevron-down" size={12} color={color.ash} />
        </Pressable>
      ) : (
        <Text
          variant="caption"
          tone="ash"
          numberOfLines={1}
          style={{ width: sz.name, paddingLeft: sz.edge + sz.num / 3, fontWeight: '600' }}
          testID="tv-day"
        >
          {dayLabel(day, now, lt, lang)}
        </Text>
      )}
      <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: veil(0.16) }} />
      <View style={{ flex: 1, height: sz.ruler, marginRight: sz.edge, overflow: 'hidden' }}>
        {ticks.map((tick) => {
          const x = ((tick - start) / win) * width;
          return x < 0 || covered(x) ? null : (
            <View
              key={tick}
              style={{
                position: 'absolute',
                left: x,
                top: 0,
                bottom: u.stacked ? 0 : u.px(8),
                justifyContent: u.stacked ? 'center' : 'flex-end',
                paddingLeft: u.stacked ? 4 : u.px(24),
              }}
            >
              <Text variant="caption" tone="ash" numberOfLines={1}>
                {dayStart(tick) === tick
                  ? `${formatDay(tick, lang, 'short').split(' ')[0]} ${formatTime(tick, lang)}`
                  : formatTime(tick, lang)}
              </Text>
            </View>
          );
        })}
        {line !== undefined ? (
          <View
            style={[
              {
                position: 'absolute',
                left: Math.max(0, Math.min(width - pillW, line * width - pillW / 2)),
                top: u.stacked ? 6 : u.px(4),
              },
              pe.none,
            ]}
            testID="tv-now-pill"
          >
            {pill}
          </View>
        ) : (
          <Pressable
            onPress={onNow}
            accessibilityRole="button"
            accessibilityLabel={t.now}
            style={{
              position: 'absolute',
              top: u.stacked ? 6 : u.px(4),
              ...(now < start ? { left: 0 } : { right: 0 }),
            }}
            testID="tv-to-now"
          >
            {pill}
          </Pressable>
        )}
      </View>
    </View>
  );
});

/** Now, as a line in the accent across the rows (over them: it never takes a tap). */
export const NowLine = memo(function NowLine({ store }: { store: GridStore }): ReactElement | null {
  const u = useUi();
  const sz = sizes(u);
  const start = useStore(store, (s) => s.start);
  const win = useStore(store, (s) => s.win);
  const line = nowLine(useNow(), start, win);
  if (line === undefined) return null;
  return (
    <View style={[{ position: 'absolute', top: 0, bottom: 0, left: sz.name + 1, right: sz.edge }, pe.none]}>
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${line * 100}%`,
          width: Math.max(2, u.px(3)),
          marginLeft: -1,
          backgroundColor: color.accent,
        }}
        testID="tv-now-line"
      />
    </View>
  );
});

/** The grid while the channels load: the header and the rows pulsing in their final places. */
export function GridSkeleton({ rows }: { rows: number }): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const blocks = [0.38, 0.27, 0.35];
  return (
    <Pulse style={{ flex: 1, overflow: 'hidden' }} testID="tv-loading">
      {Array.from({ length: rows }, (_, k) => (
        <View key={k} style={{ height: sz.row, flexDirection: 'row', padding: sz.inset }}>
          <View
            style={{ width: sz.name, flexDirection: 'row', alignItems: 'center', paddingLeft: u.stacked ? 10 : sz.num }}
          >
            <Skel w={sz.logo.width} h={sz.logo.height} r={u.radius.poster} />
            <View style={{ flex: 1, marginLeft: u.stacked ? 6 : u.px(12), marginRight: u.px(16) }}>
              <Skel w={u.stacked ? 60 : u.px(180)} h={u.stacked ? 10 : u.px(20)} r={4} style={{ maxWidth: '100%' }} />
            </View>
          </View>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            {blocks.map((f, i) => (
              <View key={i} style={{ flex: f, paddingLeft: sz.inset }}>
                <Skel w="100%" h={sz.row - sz.inset * 2} r={sz.radius} />
              </View>
            ))}
          </View>
        </View>
      ))}
    </Pulse>
  );
}
