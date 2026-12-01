// The Guide: what is on, for the rail entry chosen in Live (or here). Wide: the focused programme on top, a 2 h window
// snapped to 30 min, one row per channel with its programmes (found by binary search in the stored guide) and the now
// line. Rows are the only focusable parts: Left and Right move the time (and the window at its edges), Up and Down move
// the row. OK on the programme on air plays the channel live; on a past one the channel keeps, its catch-up. Phones: the
// programme at the chosen time for each channel, with Earlier and Later. Nothing plays here: playing opens the player.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { useFocusable, type KeyPressDetails } from '@noriginmedia/norigin-spatial-navigation';
import type { Guide, Programme } from '@monktv/sources';
import { formatTime, useLang, useStrings, type Lang } from '../../i18n';
import { nav, useKey, type Params } from '../../nav';
import { player, playStrings } from '../../play';
import { useSettings, useUser } from '../../state';
import {
  Button,
  Chip,
  FocusGroup,
  Pressable,
  Progress,
  Ring,
  Text,
  color,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  themed,
  toast,
  useShowFocus,
  useUi,
  veil,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { favouriteKeys, liveChoice, recentKeys, startLive, useLiveData, useNow, nowSec } from '../live/data';
import { allRows, buildRail, minutesLeft, progressOf, rowsFor, type LiveRow, type RailEntry } from '../live/model';
import { EmptyLive, GroupSheet, LogoPlate, usePlayingKey } from '../live/parts';
import { strings as liveStrings } from '../live/strings';
import {
  WIDTH_SEC,
  SNAP_SEC,
  cellBox,
  nearDay,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  shiftStart,
} from './grid';
import { strings, type GuideStrings } from './strings';

interface GuideSaved {
  rail?: string;
  pos?: number;
  start?: number;
  time?: number;
}

interface GridState {
  /** Window start (epoch s, on a 30 min step). */
  start: number;
  /** The focused row. */
  pos: number;
  /** The focused programme of a row is the one on at this time: Up and Down keep it. */
  time: number;
}
type GridStore = StoreApi<GridState>;

const rowKey = (pos: number): string => `guide-row-${pos}`;

const sizes = themed((u) => ({
  name: u.px(400),
  row: u.stacked ? 84 : u.px(92),
  gap: u.stacked ? 8 : u.px(8),
  band: u.px(300),
  ruler: u.px(56),
  radius: u.stacked ? 8 : u.px(8),
  logo: u.stacked ? { width: 64, height: 40 } : { width: u.px(96), height: u.px(58) },
}));

/** The programmes of a row in the window. */
function useWindow(guide: Guide | undefined, channelId: string, start: number): Programme[] | undefined {
  return useMemo(
    () => (guide ? guide.window(channelId, start, start + WIDTH_SEC) : undefined),
    [guide, channelId, start],
  );
}

function dayLabel(t: number, now: number, s: GuideStrings, lang: Lang): string {
  const near = nearDay(t, now);
  if (near) return s[near];
  try {
    return new Intl.DateTimeFormat(lang, { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(t * 1000));
  } catch {
    return new Date(t * 1000).toDateString();
  }
}

export default function GuideScreen({ saved, save }: ScreenProps<Params, GuideSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const data = useLiveData();
  const showAdult = useSettings((s) => s.showAdult);
  const entries = useUser((s) => s.entries);
  const favsNow = useMemo(() => favouriteKeys(), [entries]);
  const recentNow = useMemo(() => recentKeys(entries), [entries]);
  const favs = useStable(favsNow),
    recent = useStable(recentNow);
  const all = useMemo(() => allRows(data.sources, showAdult), [data.sources, showAdult]);
  const rail = useMemo(
    () =>
      buildRail(data.sources, all, favs, recent, { favourites: lt.favourites, recent: lt.recent, all: lt.allChannels }),
    [data.sources, all, favs, recent, lt],
  );
  const [chosen, setChosen] = useState<string | undefined>(() => saved?.rail ?? liveChoice.getState().railId);
  const entry =
    rail.find((e) => e.id === chosen) ?? rail.find((e) => e.kind === 'fav') ?? rail.find((e) => e.kind === 'all');
  const railId = entry?.id;
  useEffect(() => {
    if (railId) liveChoice.setState({ railId });
  }, [railId]);
  const rows = useMemo(() => rowsFor(entry, all, favs, recent), [entry, all, favs, recent]);
  const guides = useMemo(() => {
    const m = new Map<string, Guide>();
    for (const d of data.sources) if (d.guide) m.set(d.source.entry.id, d.guide);
    return m;
  }, [data.sources]);

  const store = useState<GridStore>(() => {
    const now = nowSec();
    return createStore<GridState>(() => ({
      start: saved?.start ?? openingStart(now),
      pos: saved?.pos ?? 0,
      time: saved?.time ?? now,
    }));
  })[0];
  const latest = useRef({ rows, guides });
  latest.current = { rows, guides };
  const list = useRef<LegendListRef>(null);
  const reveal = useCallback((pos: number) => {
    void list.current?.scrollToIndex({ index: pos, animated: false, viewPosition: 0.4 });
  }, []);
  /** A row to focus once it mounts. */
  const wanted = useRef(-1);
  const focusRow = useCallback(
    (pos: number) => {
      if (doesFocusableExist(rowKey(pos))) {
        wanted.current = -1;
        void setFocus(rowKey(pos));
        return;
      }
      wanted.current = pos;
      reveal(pos);
    },
    [reveal],
  );

  // ── Time ──
  const shift = useCallback(
    (steps: number) => {
      const x = store.getState();
      const now = nowSec();
      const start = shiftStart(x.start, steps, now);
      if (start === x.start) return false;
      store.setState({ start, time: Math.max(start, Math.min(start + WIDTH_SEC - 1, x.time + (start - x.start))) });
      return true;
    },
    [store],
  );
  const toNow = useCallback(() => {
    const now = nowSec();
    store.setState({ start: openingStart(now), time: now });
    if (latest.current.rows.length) focusRow(store.getState().pos);
  }, [store, focusRow]);
  /** Left or Right on a row: the programme before or after in the window, else the window moves 30 min. False at the end
   *  of the range. */
  const step = useCallback(
    (pos: number, dir: 1 | -1): boolean => {
      const row = latest.current.rows[pos];
      const x = store.getState();
      const progs = row ? guideWindow(latest.current.guides.get(row.source.entry.id), row.channel.id, x.start) : [];
      const at = programmeAt(progs, Math.max(x.time, x.start));
      const to = at >= 0 ? progs[at + dir] : undefined;
      if (!to) return shift(dir);
      // Every programme of the window overlaps it. One that shows less than a third of itself (or of the window) moves the
      // window, 30 min at a time, until it shows whole or starts at the window's edge.
      const start = revealStart(to, x.start, nowSec());
      store.setState({ start, time: Math.max(to.start, start) });
      return true;
    },
    [store, shift],
  );

  // ── Play ──
  const leave = useCallback(() => {
    const x = store.getState();
    save({ ...(railId ? { rail: railId } : {}), pos: x.pos, start: x.start, time: x.time });
  }, [save, store, railId]);
  const open = useCallback(
    (pos: number, p?: Programme) => {
      const row = latest.current.rows[pos];
      if (!row) return;
      const x = store.getState();
      const progs = guideWindow(latest.current.guides.get(row.source.entry.id), row.channel.id, x.start);
      const prog = p ?? progs[programmeAt(progs, Math.max(x.time, x.start))];
      const now = nowSec();
      const a = okAction(row.channel, prog, now);
      if ('cannot' in a) {
        toast(a.cannot === 'future' ? t.future : t.noCatchup);
        return;
      }
      player.setZapList(latest.current.rows.map((r) => ({ source: r.source, channel: r.channel })));
      leave();
      nav.push('player');
      void player.playChannel(row.source, row.channel, a.play === 'catchup' ? prog : undefined).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'guide') toast(pt[out.message], 'error');
      });
    },
    [store, leave, t, pt],
  );
  const onCell = useCallback(
    (pos: number, p: Programme) => {
      store.setState({ pos, time: Math.max(p.start, store.getState().start) });
      open(pos, p);
    },
    [store, open],
  );

  // FF and RW move the window.
  useKey((e) => {
    if (e.type !== 'down' || (e.key !== 'ff' && e.key !== 'rw')) return false;
    shift(e.key === 'ff' ? 1 : -1);
    return true;
  });

  // ── Focus when the screen opens: the saved row, else the channel that plays, else the first ──
  const ready = rows.length > 0;
  useEffect(() => {
    if (!ready) return undefined;
    const before = getCurrentFocusKey();
    const raf = requestAnimationFrame(() => {
      const cur = getCurrentFocusKey();
      if (cur && cur !== before && cur !== SCREEN_FOCUS && doesFocusableExist(cur)) return;
      const p = player.getState().playing;
      const playingAt = p && p.kind === 'channel' ? latest.current.rows.findIndex((r) => r.key === p.userKey) : -1;
      const pos = Math.min(latest.current.rows.length - 1, saved?.pos ?? Math.max(0, playingAt));
      store.setState({ pos });
      focusRow(pos);
    });
    return () => cancelAnimationFrame(raf);
  }, [ready]);
  // Another rail entry: back to the first row.
  const shownRail = useRef(railId);
  useEffect(() => {
    if (shownRail.current === railId) return;
    shownRail.current = railId;
    store.setState({ pos: 0 });
  }, [railId, store]);

  const [sheet, setSheet] = useState(false);
  const onPick = useCallback(
    (e: RailEntry) => {
      setSheet(false);
      setChosen(e.id);
      requestAnimationFrame(() => {
        if (latest.current.rows.length) focusRow(0);
      });
    },
    [focusRow],
  );

  const ctx = useMemo<RowCtx>(
    () => ({
      store,
      guides,
      onFocus: (pos) => {
        if (store.getState().pos !== pos) store.setState({ pos });
        reveal(pos);
      },
      step,
      open,
      onCell,
      mounted: (pos) => {
        if (wanted.current === pos) {
          wanted.current = -1;
          void setFocus(rowKey(pos));
        }
      },
    }),
    [store, guides, reveal, step, open, onCell],
  );
  const sz = sizes(u);
  const renderItem = useCallback(
    ({ item, index }: { item: LiveRow; index: number }) => <GuideRow row={item} pos={index} ctx={ctx} />,
    [ctx],
  );
  const fixed = useCallback(() => sz.row + sz.gap, [sz]);

  if (!data.loaded || !rail.length) {
    return (
      <EmptyLive
        loading={!data.loaded}
        title={t.title}
        emptyTitle={t.emptyTitle}
        emptyBody={t.emptyBody}
        addSource={t.addSource}
        loadingText={t.loading}
        testID="screen-guide"
      />
    );
  }

  const groupButton = (
    <Button
      label={entry?.label ?? t.group}
      focusKey="guide-group"
      onPress={() => setSheet(true)}
      testID="guide-group"
    />
  );
  const timeTools = (
    <>
      <Button label={t.earlier} focusKey="guide-earlier" onPress={() => shift(-1)} testID="guide-earlier" />
      <View style={{ width: sz.gap }} />
      <Button label={t.later} focusKey="guide-later" onPress={() => shift(1)} testID="guide-later" />
    </>
  );
  const body = rows.length ? (
    <LegendList
      ref={list}
      data={rows}
      renderItem={renderItem}
      keyExtractor={keyOf}
      getFixedItemSize={fixed}
      estimatedItemSize={sz.row + sz.gap}
      recycleItems={false}
      drawDistance={sz.row * 2}
      style={{ flex: 1 }}
      extraData={ctx}
      {...(saved?.pos && saved.pos > 0 ? { initialScrollIndex: { index: saved.pos, viewPosition: 0.4 } } : {})}
    />
  ) : (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.gutter, paddingTop: u.px(24) }}>
      {t.noChannels}
    </Text>
  );

  if (u.stacked) {
    return (
      <View style={{ flex: 1, paddingTop: frame.top, paddingBottom: frame.bottom }} testID="screen-guide">
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: 16,
            paddingBottom: 8,
          }}
        >
          <Text variant="title" accessibilityRole="header" style={{ flex: 1 }}>
            {t.title}
          </Text>
          {groupButton}
        </View>
        <FocusGroup style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 10 }}>
          <PhoneTime store={store} t={t} lang={lang} />
          <Button label={t.now} focusKey="guide-now" onPress={toNow} testID="guide-now" />
        </FocusGroup>
        <FocusGroup style={{ flexDirection: 'row', paddingHorizontal: 16, paddingBottom: 10 }}>{timeTools}</FocusGroup>
        <View style={{ flex: 1 }} testID="guide-rows">
          {body}
        </View>
        {sheet ? (
          <GroupSheet
            entries={rail}
            selected={railId}
            title={t.groups}
            onPick={onPick}
            onClose={() => setSheet(false)}
          />
        ) : null}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, paddingTop: frame.top }} testID="screen-guide">
      <Band rows={rows} ctx={ctx} t={t} lang={lang} />
      <FocusGroup
        focusKey="guide-tools"
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: u.gutter,
          paddingRight: u.gutter,
          marginBottom: u.px(20),
        }}
      >
        <Button label={t.now} focusKey="guide-now" onPress={toNow} testID="guide-now" />
        <View style={{ width: sz.gap * 2 }} />
        {groupButton}
        {u.tv ? null : (
          <>
            <View style={{ width: sz.gap * 2 }} />
            {timeTools}
          </>
        )}
      </FocusGroup>
      <Ruler store={store} t={t} lang={lang} />
      <View style={{ flex: 1 }} testID="guide-rows">
        {/* Under the rows: it shows in the gaps between programmes, never across their text. */}
        <NowLine store={store} />
        {body}
      </View>
      {sheet ? (
        <GroupSheet entries={rail} selected={railId} title={t.groups} onPick={onPick} onClose={() => setSheet(false)} />
      ) : null}
    </View>
  );
}

const keyOf = (r: LiveRow): string => r.key;

/** The window start that shows `p` well enough: unchanged when a third of it (or of the window) is visible. */
function revealStart(p: Programme, start: number, now: number): number {
  const seen = (s: number): number => Math.max(0, Math.min(p.end, s + WIDTH_SEC) - Math.max(p.start, s));
  const enough = Math.min(p.end - p.start, WIDTH_SEC) / 3;
  if (seen(start) >= enough) return start;
  let s = start;
  for (let i = 0; i < 48; i++) {
    const dir = p.start >= s + WIDTH_SEC || (p.end > s + WIDTH_SEC && p.start > s) ? 1 : p.start < s ? -1 : 0;
    if (!dir) break;
    const next = shiftStart(s, dir, now);
    if (next === s) break;
    s = next;
    // Whole, or as much as fits: its start at the left edge.
    if (seen(s) >= Math.min(p.end - p.start, WIDTH_SEC) || (dir > 0 && p.start <= s + SNAP_SEC && p.start >= s)) break;
  }
  return s;
}
const guideWindow = (g: Guide | undefined, id: string, start: number): Programme[] =>
  g ? g.window(id, start, start + WIDTH_SEC) : [];

function useStable(keys: string[]): string[] {
  const ref = useRef(keys);
  if (ref.current.join('\n') !== keys.join('\n')) ref.current = keys;
  return ref.current;
}

interface RowCtx {
  store: GridStore;
  guides: ReadonlyMap<string, Guide>;
  onFocus(pos: number): void;
  step(pos: number, dir: 1 | -1): boolean;
  open(pos: number, p?: Programme): void;
  onCell(pos: number, p: Programme): void;
  mounted(pos: number): void;
}

const held = (d: KeyPressDetails | undefined, key: string): boolean =>
  ((d?.pressedKeys as Record<string, number> | undefined)?.[key] ?? 1) > 1;

/** One channel. The row is the focusable part; the programme at the chosen time carries the ring. */
const GuideRow = memo(function GuideRow({ row, pos, ctx }: { row: LiveRow; pos: number; ctx: RowCtx }): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const lang = useLang();
  const show = useShowFocus();
  const start = useStore(ctx.store, (s) => s.start);
  const guide = ctx.guides.get(row.source.entry.id);
  const progs = useWindow(guide, row.channel.id, start);
  const { ref, focused } = useFocusable({
    focusKey: rowKey(pos),
    onFocus: () => ctx.onFocus(pos),
    onEnterPress: (_p: object, d: KeyPressDetails) => {
      if (!held(d, 'enter')) ctx.open(pos);
    },
    onArrowPress: (dir: string) => {
      if (dir === 'left') return !ctx.step(pos, -1);
      if (dir === 'right') {
        ctx.step(pos, 1);
        return false;
      }
      return true;
    },
  });
  useEffect(() => {
    ctx.mounted(pos);
  }, [ctx, pos]);
  const on = focused && show;
  // Only the focused row (every row on a phone) follows the chosen time.
  const time = useStore(ctx.store, (s) => (focused || u.stacked ? Math.max(s.time, s.start) : -1));
  const now = useNow();
  const playing = usePlayingKey() === row.key;
  const at = progs && time >= 0 ? programmeAt(progs, time) : -1;

  if (u.stacked) {
    const p = progs && at >= 0 ? progs[at] : undefined;
    const next = progs && at >= 0 ? progs[at + 1] : undefined;
    return (
      <Pressable
        ref={ref}
        onPress={() => (p ? ctx.onCell(pos, p) : ctx.open(pos))}
        accessibilityRole="button"
        accessibilityLabel={row.channel.name}
        style={{
          height: sz.row,
          marginBottom: sz.gap,
          marginHorizontal: 16,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: 12,
          borderRadius: sz.radius,
          backgroundColor: color.stone,
        }}
        testID={`guide-row-${pos}`}
      >
        <LogoPlate uri={row.channel.logo} name={row.channel.name} {...sz.logo} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          {/* The channel above its programme; without a guide, the channel is the line. */}
          <View style={{ flexDirection: 'row' }}>
            <Text variant="caption" tone={playing ? 'bone' : 'ash'} style={{ marginRight: 8 }}>
              {String(row.num)}
            </Text>
            {p ? (
              <Text variant="caption" tone={playing ? 'bone' : 'ash'} numberOfLines={1} style={{ flexShrink: 1 }}>
                {row.channel.name}
              </Text>
            ) : null}
          </View>
          <Text variant="body" numberOfLines={1} style={{ fontWeight: '600' }}>
            {p ? p.title : row.channel.name}
          </Text>
          {p && p.start <= now && p.end > now ? (
            <View style={{ marginTop: 4, width: '60%' }}>
              <Progress value={progressOf(p, now)} height={2} />
            </View>
          ) : null}
          {next ? (
            <Text
              variant="caption"
              tone="ash"
              numberOfLines={1}
              style={{ marginTop: 2 }}
            >{`${formatTime(next.start, lang)}  ${next.title}`}</Text>
          ) : null}
        </View>
      </Pressable>
    );
  }
  const cells: ReactElement[] = [];
  if (progs) {
    for (let j = 0; j < progs.length; j++) {
      const p = progs[j]!;
      cells.push(
        <Cell
          key={p.start}
          p={p}
          start={start}
          on={on && j === at}
          when={p.end <= now ? 'past' : p.start <= now ? 'now' : 'next'}
          pos={pos}
          ctx={ctx}
          lang={lang}
        />,
      );
    }
  }
  return (
    <View ref={ref} style={{ height: sz.row, marginBottom: sz.gap, flexDirection: 'row' }} testID={`guide-row-${pos}`}>
      <View
        style={{
          width: sz.name,
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: u.gutter,
          paddingRight: u.px(16),
        }}
      >
        <Text
          variant="body"
          tone={playing ? 'bone' : 'ash'}
          numberOfLines={1}
          style={{ width: u.px(64), fontWeight: playing ? '700' : '500' }}
        >
          {String(row.num)}
        </Text>
        <LogoPlate uri={row.channel.logo} name={row.channel.name} {...sz.logo} />
        <Text
          variant="body"
          numberOfLines={2}
          style={{ flex: 1, marginLeft: u.px(14), fontWeight: on ? '700' : '500' }}
        >
          {row.channel.name}
        </Text>
      </View>
      <View style={{ flex: 1, marginRight: u.gutter }}>
        {cells.length ? (
          cells
        ) : (
          <View style={[cellStyle(u), { left: 0, right: 0, backgroundColor: veil(0.03) }]}>
            <Ring u={u} radius={sz.radius} on={on} />
          </View>
        )}
      </View>
    </View>
  );
});

const cellStyle = themed((u) => ({
  position: 'absolute' as const,
  top: 0,
  bottom: 0,
  justifyContent: 'center' as const,
  paddingHorizontal: u.px(16),
  borderRadius: sizes(u).radius,
  borderRightWidth: Math.max(2, u.px(4)),
  borderRightColor: color.ink,
}));

const Cell = memo(function Cell({
  p,
  start,
  on,
  when,
  pos,
  ctx,
  lang,
}: {
  p: Programme;
  start: number;
  on: boolean;
  when: 'past' | 'now' | 'next';
  pos: number;
  ctx: RowCtx;
  lang: Lang;
}): ReactElement {
  const u = useUi();
  const box = cellBox(p, start);
  const short = box.width < 0.1;
  return (
    // Solid stone: the now line, drawn under the rows, shows only in the gaps, never through a programme's text.
    <Pressable
      onPress={() => ctx.onCell(pos, p)}
      accessibilityRole="button"
      accessibilityLabel={p.title}
      style={[cellStyle(u), { left: `${box.left * 100}%`, width: `${box.width * 100}%`, backgroundColor: color.stone }]}
    >
      {on || when === 'now' ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            right: 0,
            bottom: 0,
            borderRadius: sizes(u).radius,
            backgroundColor: veil(on ? 0.12 : 0.05),
          }}
        />
      ) : null}
      <Text
        variant="body"
        tone={when === 'past' && !on ? 'ash' : 'bone'}
        numberOfLines={1}
        style={{ fontWeight: on ? '700' : '500' }}
      >
        {p.title}
      </Text>
      {short ? null : (
        <Text
          variant="caption"
          tone="ash"
          numberOfLines={1}
        >{`${formatTime(p.start, lang)} – ${formatTime(p.end, lang)}`}</Text>
      )}
      <Ring u={u} radius={sizes(u).radius} on={on} />
    </Pressable>
  );
});

/** The focused programme: its channel, title, times, progress and description. */
const Band = memo(function Band({
  rows,
  ctx,
  t,
  lang,
}: {
  rows: readonly LiveRow[];
  ctx: RowCtx;
  t: GuideStrings;
  lang: Lang;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const pos = useStore(ctx.store, (s) => s.pos);
  const start = useStore(ctx.store, (s) => s.start);
  const time = useStore(ctx.store, (s) => Math.max(s.time, s.start));
  const now = useNow();
  const row = rows[pos];
  const guide = row ? ctx.guides.get(row.source.entry.id) : undefined;
  const progs = useWindow(guide, row?.channel.id ?? '', start);
  const p = row && progs ? progs[programmeAt(progs, time)] : undefined;
  const live = !!p && p.start <= now && p.end > now;
  const action = row && p ? okAction(row.channel, p, now) : undefined;
  return (
    <View
      style={{
        height: sz.band,
        flexDirection: 'row',
        alignItems: 'flex-end',
        paddingLeft: u.gutter,
        paddingRight: u.gutter,
        paddingBottom: u.px(28),
      }}
      testID="guide-band"
    >
      {row ? <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(200)} height={u.px(120)} /> : null}
      {row ? (
        <View style={{ flex: 1, marginLeft: u.px(36) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="body" tone="ash" style={{ marginRight: u.px(16) }}>
              {String(row.num)}
            </Text>
            {p ? (
              <Text variant="body" tone="ash" numberOfLines={1}>
                {row.channel.name}
              </Text>
            ) : null}
            {live ? (
              <Chip label={t.onNow} tone="ember" style={{ marginLeft: u.px(16) }} />
            ) : action && 'play' in action && action.play === 'catchup' ? (
              <Chip label={t.catchup} style={{ marginLeft: u.px(16) }} />
            ) : null}
          </View>
          <Text variant="title" numberOfLines={1} style={{ marginTop: u.px(6) }} testID="guide-title">
            {p ? p.title : row.channel.name}
          </Text>
          {p ? null : (
            <Text variant="body" tone="ash" style={{ marginTop: u.px(10) }}>
              {t.noGuide}
            </Text>
          )}
          {p ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.px(10) }}>
              <Text variant="caption" tone="ash">{`${formatTime(p.start, lang)} – ${formatTime(p.end, lang)}`}</Text>
              {live ? (
                <>
                  <View style={{ width: u.px(180), marginHorizontal: u.px(16) }}>
                    <Progress value={progressOf(p, now)} height={Math.max(3, u.px(5))} />
                  </View>
                  <Text variant="caption" tone="ash">
                    {t.minLeft.replace('{n}', String(minutesLeft(p, now)))}
                  </Text>
                </>
              ) : null}
            </View>
          ) : null}
          {p?.description ? (
            <Text variant="body" tone="ash" numberOfLines={2} style={{ marginTop: u.px(10), maxWidth: u.px(1300) }}>
              {p.description}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
});

/** The day and the four half hours of the window, with the time now. */
const Ruler = memo(function Ruler({ store, t, lang }: { store: GridStore; t: GuideStrings; lang: Lang }): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const start = useStore(store, (s) => s.start);
  const now = useNow();
  const line = nowLine(now, start);
  // A half-hour label under the now chip is left out (the chip says the time).
  const covered = (tick: number): boolean => line !== undefined && now + 5 * 60 > tick && now - 5 * 60 < tick + 12 * 60;
  return (
    <View style={{ height: sz.ruler, flexDirection: 'row', alignItems: 'center' }} testID="guide-ruler">
      <Text variant="body" numberOfLines={1} style={{ width: sz.name, paddingLeft: u.gutter, fontWeight: '600' }}>
        {dayLabel(start, now, t, lang)}
      </Text>
      <View style={{ flex: 1, marginRight: u.gutter, height: sz.ruler }}>
        {[0, 1, 2, 3].map((q) => (
          <View
            key={q}
            style={{
              position: 'absolute',
              left: `${q * 25}%`,
              top: 0,
              bottom: 0,
              justifyContent: 'center',
              paddingLeft: u.px(16),
              borderLeftWidth: 1,
              borderLeftColor: veil(0.12),
            }}
          >
            {covered(start + q * SNAP_SEC) ? null : (
              <Text variant="caption" tone="ash">
                {formatTime(start + q * SNAP_SEC, lang)}
              </Text>
            )}
          </View>
        ))}
        {line === undefined ? null : (
          <View
            style={{
              position: 'absolute',
              left: `${line * 100}%`,
              top: u.px(8),
              height: sz.ruler - u.px(16),
              marginLeft: -u.px(44),
              width: u.px(88),
              borderRadius: u.radius.pill,
              backgroundColor: color.bone,
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Text variant="caption" tone="ink" style={{ fontWeight: '700' }}>
              {formatTime(now, lang)}
            </Text>
          </View>
        )}
      </View>
    </View>
  );
});

const NowLine = memo(function NowLine({ store }: { store: GridStore }): ReactElement | null {
  const u = useUi();
  const sz = sizes(u);
  const start = useStore(store, (s) => s.start);
  const line = nowLine(useNow(), start);
  if (line === undefined) return null;
  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: sz.name, right: u.gutter, pointerEvents: 'none' }}>
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${line * 100}%`,
          width: Math.max(2, u.px(3)),
          marginLeft: -Math.max(1, u.px(1)),
          backgroundColor: color.bone,
        }}
        testID="guide-now-line"
      />
    </View>
  );
});

function PhoneTime({ store, t, lang }: { store: GridStore; t: GuideStrings; lang: Lang }): ReactElement {
  const time = useStore(store, (s) => Math.max(s.time, s.start));
  const now = useNow();
  return (
    <Text
      variant="heading"
      numberOfLines={1}
      style={{ flex: 1 }}
    >{`${dayLabel(time, now, t, lang)}  ${formatTime(time, lang)}`}</Text>
  );
}
