// The TV section's guide grid: a header (the channel column's label, then the half hours with a NOW pill in the
// accent), then one row per channel: the channel cell (number, logo, name, ★, the playing channel's bars) and its
// programmes on one timeline at a fixed scale, with the now line across the rows. A row is one focusable: the ring sits
// on its channel cell or on the programme at the chosen time (the store's zone), so a key renders two rows at most.
// Each row renders only the programmes of a span around the window; a move of the window re-renders only what crosses
// its edges. Nothing here opens a stream.
import { memo, useEffect, type ReactElement } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import { useStore } from 'zustand';
import type { StoreApi } from 'zustand/vanilla';
import type { Guide, Programme } from '@monktv/sources';
import { formatDay, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import {
  tabular,
  Chip,
  font,
  Icon,
  Pressable,
  Pulse,
  Inverted,
  Ring,
  SealNumber,
  ringRoom,
  Skel,
  Text,
  cellPointer,
  color,
  firstOfTwin,
  motion,
  pointerMoves,
  themed,
  useHeldOk,
  useRowFocusable,
  useShowFocus,
  useUi,
  pe,
} from '../../ui';
import { useUser } from '../../state';
import { useNow, useProgrammes, useRow } from '../../live/data';
import { SNAP_SEC, clipped, dayStart, kept, nowLine, programmeAt, snapTime } from '../../live/grid';
import { progressOf, type Rows } from '../../live/model';
import { ChannelName, LogoPlate, Star, usePlayingKey } from '../../live/parts';
import { dayName } from '../../live/Schedule';
import { strings as liveStrings } from '../../live/strings';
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
  /** Where the ring is in the focused row: its channel cell or its programme at `time`. */
  zone: 'ch' | 'epg';
}
export type GridStore = StoreApi<GridState>;

/** The TV grid's sizes (dp × 2, on a 1080p TV) and the compact (phone) grid's. */
export const sizes = themed((u) => ({
  drawer: u.px(464),
  name: u.size(164, 392),
  row: u.size(52, 64),
  ruler: u.size(32, 56),
  /** Px a minute of time. */
  ppm: u.size(3.2, 8),
  /** Where now opens after the window's left edge, in px (30 dp). */
  lead: u.size(30, 60),
  /** The grid's sides and bottom. */
  side: u.size(0, 24),
  bottom: u.size(0, 40),
  inset: u.size(1, 2),
  /** Room for the ring at the list's left and right edges, which it would clip. */
  edge: u.stacked ? 1 : ringRoom(u),
  radius: u.size(3, 6),
  logo: u.stacked ? { width: 40, height: 28 } : { width: u.px(48), height: u.px(48) },
  /** The number's column (wide screens) and its square. */
  num: u.px(72),
  badge: u.px(36),
  video: { width: u.px(608), height: u.px(294) },
}));

export const rowKey = (pos: number): string => `tv-row-${pos}`;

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
  /** A row with no programme took the focus in the guide's zone: the ring goes back to its channel. */
  noGuide(pos: number): void;
  mounted(pos: number): void;
}

const NO_PROPS = {};

/** One channel. The row is the focusable part; the ring is on its channel cell or its programme at the chosen time. A
 *  tap on the channel plays it, one on the time picks the programme under the finger; a long press opens the menu. A
 *  held OK opens the menu, its release otherwise presses. */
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
  const progs = useProgrammes(guide, id, from, to);
  const key = rowKey(pos);
  const ok = useHeldOk(
    () => {
      if (firstOfTwin(key, 'key')) ctx.press(pos, ctx.store.getState().zone);
    },
    () => ctx.menu(pos),
  );
  // A held OK belongs to the position it started on (RowList recycles the row for another).
  useEffect(() => ok.cancel, [pos, ok.cancel]);
  const { ref, focused } = useRowFocusable({
    focusKey: key,
    onFocus: () => ctx.onFocus(pos),
    onBlur: ok.cancel,
    onEnterPress: (d) => ok.onEnterPress(NO_PROPS, d),
    onEnterRelease: ok.onEnterRelease,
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
  /** The time under a pointer or a finger on the strip. */
  const timeAt = (pageX: number): number => {
    const x = ctx.store.getState();
    return x.start + (Math.max(0, Math.min(ctx.area.width, pageX - ctx.area.left)) / ctx.area.width) * x.win;
  };
  const tap = (e: GestureResponderEvent): void => {
    const x = ctx.store.getState();
    const list = progs ?? [];
    const i = programmeAt(list, timeAt(e.nativeEvent.pageX));
    if (i < 0 || list[i]!.start > x.start + x.win) ctx.press(pos, 'ch');
    else ctx.press(pos, 'epg', list[i]!);
  };
  // A TV's pointer: the channel or the programme it enters takes the focus, in its zone (and at its time).
  const channel = cellPointer(key, () => ctx.press(pos, 'ch'));
  const strip = cellPointer(key, () => undefined);
  const hoverStrip = (e: { nativeEvent: { pageX: number } }): void => {
    if (pointerMoves()) ctx.store.setState({ zone: 'epg', time: timeAt(e.nativeEvent.pageX) });
    strip.onHoverIn();
  };
  const hoverChannel = (): void => {
    if (pointerMoves()) ctx.store.setState({ zone: 'ch' });
    channel.onHoverIn();
  };
  const cells: ReactElement[] = [];
  const common = { store: ctx.store, from, pps: ctx.pps, pos, lang, archive: t.archive };
  if (progs) {
    for (let j = 0; j < progs.length; j++) {
      const p = progs[j]!;
      cells.push(
        <Cell
          key={p.start}
          p={p}
          {...common}
          on={on && zone === 'epg' && j === at}
          when={p.end <= now ? 'past' : p.start <= now ? 'now' : 'next'}
          keep={!!row && kept(row.channel, p, now)}
          progress={p.start <= now && p.end > now ? progressOf(p, now) : 0}
        />,
      );
      // A hole of 5 minutes or more before the next programme: a muted filler (never focused).
      const next = progs[j + 1];
      if (next && next.start - p.end >= GAP_S)
        cells.push(
          <Cell
            key={`gap-${p.end}`}
            p={{ start: p.end, end: next.start, title: '' }}
            {...common}
            on={false}
            when="next"
            keep={false}
            progress={0}
            filler
          />,
        );
    }
  }
  const chOn = on && zone === 'ch';
  const tone = chOn ? 'ink' : playing ? 'bone' : 'ash';
  return (
    <View ref={ref} style={{ height: sz.row, flexDirection: 'row' }} testID={rowKey(pos)}>
      <Pressable
        onPress={channel.onPress}
        onHoverIn={hoverChannel}
        onHoverOut={channel.onHoverOut}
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
            paddingRight: u.size(4, 12),
            // The focus is the inverted card: solid with onSolid text, readable from the sofa.
            backgroundColor: chOn ? color.solid : undefined,
          }}
        >
          {u.stacked ? (
            <View style={{ width: 10 }} />
          ) : (
            // The number in a square; the channel on air has it sealed (live: docs/design.md › One red).
            <View style={{ width: sz.num, paddingLeft: u.px(12), alignItems: 'flex-start' }}>
              {row ? (
                <Inverted.Provider value={chOn}>
                  <SealNumber n={row.num} size={sz.badge} sealed={playing} testID={`tv-num-${pos}`} />
                </Inverted.Provider>
              ) : null}
            </View>
          )}
          <LogoPlate uri={row?.channel.logo} name={row?.channel.name ?? ''} {...sz.logo} />
          {/* "Rai 1 FHD": the name, its country and quality as chips (ChannelName). */}
          <View style={{ flexShrink: 1, marginLeft: u.size(6, 12) }}>
            <ChannelName name={row?.channel.name ?? ''} variant={u.stacked ? 'caption' : 'body'} tone={tone} bold />
          </View>
          {/* It keeps past programmes: the catch-up mark before its star, as in the list. */}
          {(row?.channel.catchupDays ?? 0) > 0 ? (
            <Text variant={u.stacked ? 'caption' : 'body'} tone="ash" style={{ marginLeft: u.size(3, 8) }}>
              ↺
            </Text>
          ) : null}
          {fav ? (
            <View style={{ marginLeft: u.size(3, 8) }}>
              <Star size={u.size(11, 22)} on />
            </View>
          ) : null}
          <View style={{ flex: 1 }} />
          {playing ? (
            <View style={{ marginLeft: u.size(4, 8) }} testID="tv-playing">
              <Icon name="playing" size={u.size(14, 28)} color={chOn ? color.accentOnSolid : color.accent} />
            </View>
          ) : null}
          <Ring u={u} radius={sz.radius} on={chOn} />
        </View>
      </Pressable>
      <View style={{ width: 1, backgroundColor: color.hairline }} />
      <Pressable
        onPress={(e) => {
          if (firstOfTwin(key, 'pointer')) tap(e);
        }}
        onHoverIn={hoverStrip}
        onHoverOut={strip.onHoverOut}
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
            <View style={[cellFill(u), { backgroundColor: color.wash, borderWidth: 1, borderColor: color.hairline }]}>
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
  paddingHorizontal: u.size(6, 14),
  borderRadius: sizes(u).radius,
}));

/** Holes in a row's guide this long or longer get a filler cell. */
const GAP_S = 5 * 60;

/** One programme, cut to the window: its title at the top, its times at the bottom when there is room, the one on air
 *  on a lighter fill with how much has played along its bottom, past ones that are not kept faded, kept ones with an
 *  archive badge. A sliver too narrow for a word shows no title. */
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
  const titled = px >= u.size(24, 48);
  const timed = px >= u.size(96, 240);
  const badge = keep && px >= u.size(120, 300);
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
            // Past and next on a wash with a line edge, the one on air on washHi; focused, inverted (solid).
            backgroundColor: on ? color.solid : when === 'now' && !filler ? color.cardFocus : color.wash,
            borderWidth: on ? 0 : 1,
            borderColor: color.hairline,
            opacity: faded ? 0.55 : 1,
          },
        ]}
      >
        {titled ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {badge ? (
              <View
                style={{
                  paddingHorizontal: u.size(3, 6),
                  marginRight: u.size(4, 10),
                  borderRadius: u.size(2, 4),
                  backgroundColor: color.cardFocus,
                }}
              >
                <Text variant="label" style={{ fontSize: u.size(9, 18), color: on ? color.onSolid : color.bone }}>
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
                ...font('500'),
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
            tone={on ? 'ink' : when === 'now' ? 'bone' : 'ash'}
            numberOfLines={1}
            style={{
              ...font('500'),
              ...tabular,
              letterSpacing: 0,
              textTransform: 'none',
              lineHeight: u.size(13, 20),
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
              backgroundColor: on ? color.cardFocus : color.line2,
            }}
          >
            <View
              style={{
                width: `${progress * 100}%`,
                height: '100%',
                borderRadius: 2,
                backgroundColor: on ? color.onSolid : color.bone,
              }}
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
  const pillW = u.size(52, 96);
  const pillL = line !== undefined ? line * width - pillW / 2 : now < start ? 0 : width - pillW;
  const labelW = u.size(40, 90);
  const covered = (x: number): boolean => x < pillL + pillW && x + labelW > pillL;
  const ticks: number[] = [];
  for (let x = snapTime(start); x < start + win; x += SNAP_SEC) ticks.push(x);
  const day = dayStart(start);
  // The NOW stamp (Seal, Night numerals); off the window, the chevron beside it in the text colour.
  const chevron = u.size(12, 24);
  const pill = (
    <View style={{ minWidth: pillW, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' }}>
      {line === undefined && now < start ? <Icon name="chevron-left" size={chevron} color={color.bone} /> : null}
      <Chip label={formatTime(now, lang)} tone="live" />
      {line === undefined && now >= start ? <Icon name="chevron-right" size={chevron} color={color.bone} /> : null}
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
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1, ...font('600') }}>
            {dayName(day, now, lt, lang)}
          </Text>
          <Icon name="chevron-down" size={12} color={color.ash} />
        </Pressable>
      ) : (
        <Text
          variant="caption"
          tone="ash"
          numberOfLines={1}
          style={{ width: sz.name, paddingLeft: sz.edge + sz.num / 3, ...font('600') }}
          testID="tv-day"
        >
          {dayName(day, now, lt, lang)}
        </Text>
      )}
      <View style={{ width: 1, alignSelf: 'stretch', backgroundColor: color.hairline }} />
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
                bottom: u.size(0, 8),
                justifyContent: u.stacked ? 'center' : 'flex-end',
                paddingLeft: u.size(4, 24),
              }}
            >
              <Text variant="caption" tone="ash" numberOfLines={1} style={tabular}>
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
                top: u.size(6, 4),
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
            accessibilityLabel={lt.schedule.now}
            style={{
              position: 'absolute',
              top: u.size(6, 4),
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
            <View style={{ flex: 1, marginLeft: u.size(6, 12), marginRight: u.px(16) }}>
              <Skel w={u.size(60, 180)} h={u.size(10, 20)} r={4} style={{ maxWidth: '100%' }} />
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
