// The Guide: what is on, for the rail entry chosen in Live (or here). One grid on every screen, as in ARVIO: one
// timeline a week either way of now, seen through a window (90 min on phones, 2 h elsewhere), one row per channel with
// its programmes (found by binary search in the stored guide) and the now line. A finger drags the time sideways (with
// a glide) and the rows up and down; with a remote the row has the focus, Left/Right move it programme by programme and
// the window follows it, into the next or the previous day. Each row renders only the programmes of a span around the
// window, and a move of the window re-renders only what crosses its edges. A tap on a row's time picks the programme
// under the finger. On air: it plays here, in the preview (the band on wide screens, the top on phones); again: full
// screen. Past and kept: catch-up, full screen. Anything else, the channel column and Info: the channel's schedule.
// Nothing opens on focus, scroll, drag or a move of the window.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View, type GestureResponderEvent } from 'react-native';
import type { DragX, DragXOptions } from '@monktv/platform/types';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { useStore } from 'zustand';
import { useFocusable, type KeyPressDetails } from '@noriginmedia/norigin-spatial-navigation';
import { channelLabel, type Guide, type Programme } from '@monktv/sources';
import { formatDay, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import { nav, useBack, useKey, type Params } from '../../nav';
import { player, playStrings } from '../../play';
import {
  Button,
  Chip,
  OnMedia,
  FocusGroup,
  Focusable,
  Icon,
  Pressable,
  Progress,
  Pulse,
  Ring,
  RingSpace,
  Sheet,
  Skel,
  Text,
  color,
  doesFocusableExist,
  getCurrentFocusKey,
  scrim,
  setFocus,
  themed,
  toast,
  useShowFocus,
  useUi,
  veil,
} from '../../ui';
import { platform } from '../../platform';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { openSettings } from '../../shell/sections';
import { useKids } from '../../state';
import type { VideoBox } from '../../shell/video';
import { liveSearch, playsAlready, startLive, useLive, useNow, nowSec } from '../live/data';
import { minutesLeft, progressOf, type LiveRow, type RailEntry } from '../live/model';
import {
  BAR_H,
  ChannelName,
  EmptyLive,
  FadeIn,
  GroupSheet,
  LiveBar,
  LogoPlate,
  MiniPlayer,
  fill,
  pe,
  usePlayingKey,
  usePreview,
  useMiniBox,
  type Preview,
} from '../live/parts';
import { Schedule } from '../live/Schedule';
import { strings as liveStrings, type LiveStrings } from '../live/strings';
import {
  GLIDE_STOP,
  SNAP_SEC,
  atHour,
  clampStart,
  clipped,
  dayStart,
  days,
  glide,
  inSpan,
  kept,
  nearDay,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  revealStart,
  shiftStart,
  snap,
  spanOf,
  windowSec,
} from './grid';
import { strings, type GuideStrings } from './strings';

interface GuideSaved {
  rail?: string;
  pos?: number;
  start?: number;
  time?: number;
}

interface GridState {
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
}
type GridStore = StoreApi<GridState>;

const rowKey = (pos: number): string => `guide-row-${pos}`;

const sizes = themed((u) => ({
  name: u.stacked ? 76 : u.px(400),
  row: u.stacked ? 60 : u.px(92),
  gap: u.stacked ? 4 : u.px(8),
  band: u.px(300),
  ruler: u.stacked ? 28 : u.px(56),
  radius: u.stacked ? 6 : u.px(8),
  logo: u.stacked ? { width: 64, height: 36 } : { width: u.px(96), height: u.px(58) },
  /** Space after the window on the right. */
  right: u.stacked ? 0 : u.gutter,
  preview: { width: u.px(434), height: u.px(244), top: u.px(28) },
}));

/** The day in words: Today, Tomorrow, Yesterday, else "Wed 2 Dec". */
function dayLabel(t: number, now: number, lt: LiveStrings, lang: Lang): string {
  const near = nearDay(t, now);
  return near ? lt[near] : formatDay(t, lang, 'short');
}

/** The programmes of a row from `from` to `to`: undefined while its guide loads; [] without one. */
function windowOf(guide: Guide | null | undefined, id: string, from: number, to: number): Programme[] | undefined {
  return guide === undefined ? undefined : guide ? guide.window(id, from, to) : [];
}

/** Where the remote looks for the programme before or after the focused one, around the window. */
const NEAR_SEC = 6 * 3600;

/** Builds without touch (TVs): no drag. */
const noDrag = (_o: DragXOptions): DragX => ({ handlers: {}, scrollStyle: undefined, scrollEnabled: undefined });
const useDragX = platform.useDragX ?? noDrag;

export default function GuideScreen({ saved, save }: ScreenProps<Params, GuideSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const kids = useKids();
  const lt = useStrings(liveStrings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const { data, all, rail, entry, rows, choose } = useLive(saved?.rail);
  const railId = entry?.id;
  const guides = useMemo(() => {
    const m = new Map<string, Guide | null | undefined>();
    for (const d of data.sources) m.set(d.source.entry.id, d.guide);
    return m;
  }, [data.sources]);
  const sz = sizes(u);

  const store = useState<GridStore>(() => {
    const now = nowSec();
    const win = windowSec(u.stacked);
    const start = clampStart(saved?.start ?? openingStart(now), now, win);
    return createStore<GridState>(() => ({
      start,
      win,
      ...spanOf(start, win),
      pos: saved?.pos ?? 0,
      time: saved?.time ?? now,
    }));
  })[0];
  useEffect(() => {
    const x = store.getState();
    const win = windowSec(u.stacked);
    if (win !== x.win) store.setState({ win, ...spanOf(x.start, win) });
  }, [store, u.stacked]);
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
  /** The window at `start` (kept in range), with `time` if given; the span follows when the window leaves it. False
   *  when it stays where it is. */
  const moveTo = useCallback(
    (start: number, time?: number): boolean => {
      const x = store.getState();
      start = clampStart(start, nowSec(), x.win);
      if (start === x.start && (time === undefined || time === x.time)) return false;
      store.setState({
        start,
        ...(time === undefined ? null : { time }),
        ...(inSpan(start, x.win, x.from, x.to) ? null : spanOf(start, x.win)),
      });
      return start !== x.start;
    },
    [store],
  );
  /** FF and RW, and Left/Right where a row has no programme there: the window moves 30 min, the chosen time with it. */
  const shift = useCallback(
    (steps: number) => {
      const x = store.getState();
      const start = shiftStart(x.start, steps, nowSec(), x.win);
      return moveTo(start, Math.max(start, Math.min(start + x.win - 1, x.time + (start - x.start))));
    },
    [store, moveTo],
  );
  const goTo = useCallback(
    (start: number) => {
      const now = nowSec();
      moveTo(start, Math.max(start, now < start + store.getState().win ? now : start));
      if (latest.current.rows.length && !u.stacked) focusRow(store.getState().pos);
    },
    [store, moveTo, focusRow, u.stacked],
  );
  const toNow = useCallback(() => goTo(openingStart(nowSec())), [goTo]);
  /** Left or Right on a row: the programme before or after (the window follows it), else the window moves 30 min.
   *  False at the end of the range. */
  const step = useCallback(
    (pos: number, dir: 1 | -1): boolean => {
      const row = latest.current.rows[pos];
      const x = store.getState();
      const t = Math.max(x.start, Math.min(x.start + x.win - 1, x.time));
      const g = row ? latest.current.guides.get(row.source.entry.id) : undefined;
      const progs = row ? (windowOf(g, row.channel.id, t - NEAR_SEC, t + NEAR_SEC) ?? []) : [];
      const at = programmeAt(progs, t);
      const to = at >= 0 ? progs[at + dir] : undefined;
      if (!to) return shift(dir);
      const start = revealStart(to, x.start, nowSec(), x.win);
      moveTo(start, Math.max(to.start, start));
      return true;
    },
    [store, shift, moveTo],
  );

  // ── The finger: the time follows it sideways, then glides ──
  const pps = (u.width - frame.rail - sz.name - sz.right) / windowSec(u.stacked);
  const ppsRef = useRef(pps);
  ppsRef.current = pps;
  const gliding = useRef(0);
  /** A touch that stopped a glide is no tap. */
  const caught = useRef(false);
  const stopGlide = useCallback(() => {
    if (gliding.current) cancelAnimationFrame(gliding.current);
    gliding.current = 0;
  }, []);
  useEffect(() => stopGlide, [stopGlide]);
  /** Once the time rests: the chosen time back inside the window. */
  const settle = useCallback(() => {
    const x = store.getState();
    const time = Math.max(x.start, Math.min(x.start + x.win - 1, x.time));
    if (time !== x.time) store.setState({ time });
  }, [store]);
  const base = useRef(0);
  const drag = useDragX({
    onDown: () => {
      caught.current = gliding.current !== 0;
      stopGlide();
    },
    onStart: () => {
      stopGlide();
      base.current = store.getState().start;
    },
    onMove: (dx) => {
      moveTo(base.current - dx / ppsRef.current);
    },
    onEnd: (vx) => {
      if (Math.abs(vx) < GLIDE_STOP) {
        settle();
        return;
      }
      let v = vx,
        last = 0;
      const tick = (ms: number): void => {
        const dt = last ? Math.min(50, ms - last) : 16;
        last = ms;
        v = glide(v, dt);
        if (Math.abs(v) < GLIDE_STOP || !moveTo(store.getState().start - (v * dt) / ppsRef.current)) {
          gliding.current = 0;
          settle();
          return;
        }
        gliding.current = requestAnimationFrame(tick);
      };
      gliding.current = requestAnimationFrame(tick);
    },
  });

  // ── Play, catch-up, schedule ──
  const leave = useCallback(() => {
    const x = store.getState();
    save({ ...(railId ? { rail: railId } : {}), pos: x.pos, start: x.start, time: x.time });
  }, [save, store, railId]);
  const [schedule, setSchedule] = useState<{ row: LiveRow; at?: number } | undefined>(undefined);
  /** Live here (the preview), or full screen when it plays already; catch-up full screen. */
  const watch = useCallback(
    (row: LiveRow, catchup?: Programme) => {
      const here = !catchup && playsAlready(row.key);
      if (here || catchup) {
        leave();
        nav.push('player');
      }
      if (here) return;
      const shown = latest.current.rows;
      const zap = shown.indexOf(row) >= 0 ? shown : [row];
      void player.playChannel(row.source, row.channel, { zap, catchup }).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'guide') toast(pt[out.message], 'error');
      });
    },
    [leave, pt],
  );
  const open = useCallback(
    (pos: number, p?: Programme) => {
      const row = latest.current.rows[pos];
      if (!row) return;
      const x = store.getState();
      const g = latest.current.guides.get(row.source.entry.id);
      const progs = windowOf(g, row.channel.id, x.start, x.start + x.win) ?? [];
      const prog = p ?? progs[programmeAt(progs, Math.max(x.time, x.start))];
      const a = okAction(row.channel, prog, nowSec());
      if ('info' in a) setSchedule({ row, ...(prog ? { at: prog.start } : {}) });
      else watch(row, a.play === 'catchup' ? prog : undefined);
    },
    [store, watch],
  );
  const onCell = useCallback(
    (pos: number, p: Programme) => {
      if (caught.current) return;
      store.setState({ pos, time: Math.max(p.start, store.getState().start) });
      open(pos, p);
    },
    [store, open],
  );
  const info = useCallback((pos: number) => {
    const row = latest.current.rows[pos];
    if (row) setSchedule({ row });
  }, []);

  // FF and RW move the window; Info shows the focused row's schedule.
  useKey((e) => {
    if (e.type !== 'down') return false;
    if (e.key === 'ff' || e.key === 'rw') {
      shift(e.key === 'ff' ? 1 : -1);
      return true;
    }
    if (e.key === 'info') {
      if (!e.repeat) info(store.getState().pos);
      return true;
    }
    return false;
  });
  // Phones: Back stops the preview first.
  useBack(() => {
    const p = player.getState();
    if (!u.stacked || !(p.playing || p.failure || p.working)) return false;
    void player.stop();
    return true;
  });

  // ── Focus when the screen opens (remote): the saved row, else the channel that plays, else the first ──
  const ready = rows.length > 0;
  useEffect(() => {
    if (!ready) return undefined;
    const before = getCurrentFocusKey();
    const raf = requestAnimationFrame(() => {
      const p = player.getState().playing;
      if (p && p.kind === 'channel' && latest.current.rows.some((r) => r.key === p.userKey))
        player.setZapList(latest.current.rows);
      if (u.stacked) return;
      const cur = getCurrentFocusKey();
      if (cur && cur !== before && cur !== SCREEN_FOCUS && doesFocusableExist(cur)) return;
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

  const [sheet, setSheet] = useState<'groups' | 'time' | undefined>(undefined);
  const onPick = useCallback(
    (e: RailEntry) => {
      setSheet(undefined);
      choose(e.id);
      requestAnimationFrame(() => {
        if (latest.current.rows.length && !u.stacked) focusRow(0);
      });
    },
    [choose, focusRow, u.stacked],
  );

  // ── The preview: at the top on phones, in the band on wide screens ──
  const miniBox = useMiniBox(u.stacked);
  const bandBox: VideoBox = {
    left: frame.rail + u.gutter,
    top: frame.top + sz.preview.top,
    width: sz.preview.width,
    height: sz.preview.height,
  };
  const preview = usePreview(u.stacked ? miniBox : bandBox);

  const ctx = useMemo<RowCtx>(
    () => ({
      store,
      guides,
      area: { left: frame.rail + sz.name, width: u.width - frame.rail - sz.name - sz.right },
      pps,
      onFocus: (pos) => {
        if (store.getState().pos !== pos) store.setState({ pos });
        reveal(pos);
      },
      step,
      open,
      onCell,
      info,
      mounted: (pos) => {
        if (wanted.current === pos) {
          wanted.current = -1;
          void setFocus(rowKey(pos));
        }
      },
    }),
    [store, guides, frame.rail, sz, u.width, pps, reveal, step, open, onCell, info],
  );
  const renderItem = useCallback(
    ({ item, index }: { item: LiveRow; index: number }) => <GuideRow row={item} pos={index} ctx={ctx} />,
    [ctx],
  );
  const fixed = useCallback(() => sz.row + sz.gap, [sz]);
  // The rows replace their skeleton with a fade; rows that were there already (Back) show at once.
  const skeleton = useRef(false);

  if (!data.loaded) {
    skeleton.current = true;
    return <GuideSkeleton store={store} lt={lt} lang={lang} />;
  }
  if (!rail.length) {
    return (
      <EmptyLive icon="guide" title={t.emptyTitle} body={t.emptyBody} addSource={t.addSource} testID="screen-guide" />
    );
  }

  const noGuide = data.sources.length > 0 && data.sources.every((d) => d.guide === null);
  const banner = noGuide ? (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: u.gutter,
        marginBottom: u.stacked ? 8 : u.px(16),
        padding: u.stacked ? 12 : u.px(20),
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
      }}
      testID="guide-no-guide"
    >
      <Text variant="body" tone="ash" style={{ flex: 1, marginRight: u.stacked ? 8 : u.px(20) }}>
        {t.noGuideAny}
      </Text>
      {kids ? null : (
        <Button
          label={t.openSources}
          focusKey="guide-open-sources"
          testID="guide-open-sources"
          onPress={() => {
            leave();
            openSettings({ page: 'sources' });
          }}
        />
      )}
    </View>
  ) : null;
  const label = entry?.label ?? lt.categories;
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
      style={[{ flex: 1 }, drag.scrollStyle]}
      {...(drag.scrollEnabled === undefined ? null : { scrollEnabled: drag.scrollEnabled })}
      // Room for the first and the last row's ring, which the list would clip.
      ListHeaderComponent={RingSpace}
      ListFooterComponent={RingSpace}
      extraData={ctx}
      {...(saved?.pos && saved.pos > 0 ? { initialScrollIndex: { index: saved.pos, viewPosition: 0.4 } } : {})}
    />
  ) : (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.gutter, paddingTop: u.px(24) }}>
      {t.noChannels}
    </Text>
  );
  const grid = (
    <View style={{ flex: 1 }} {...drag.handlers}>
      <Ruler
        store={store}
        lt={lt}
        lang={lang}
        t={t}
        onNow={toNow}
        {...(u.stacked ? { onDay: () => setSheet('time') } : {})}
      />
      <View style={{ flex: 1 }} testID="guide-rows">
        <FadeIn on={skeleton.current}>{body}</FadeIn>
        <NowLine store={store} />
      </View>
    </View>
  );
  const sheets = (
    <>
      {sheet === 'groups' ? (
        <GroupSheet entries={rail} selected={railId} onPick={onPick} onClose={() => setSheet(undefined)} />
      ) : null}
      {sheet === 'time' ? (
        <TimeSheet
          rows={rows}
          guides={guides}
          t={t}
          lt={lt}
          lang={lang}
          onNow={() => {
            setSheet(undefined);
            toNow();
          }}
          onPick={(start) => {
            setSheet(undefined);
            goTo(start);
          }}
          onClose={() => setSheet(undefined)}
        />
      ) : null}
      {schedule ? (
        <Schedule
          row={schedule.row}
          guide={guides.get(schedule.row.source.entry.id)}
          {...(schedule.at !== undefined ? { at: schedule.at } : {})}
          playing={preview.playingKey === schedule.row.key && preview.video}
          onWatch={(row, catchup) => {
            setSchedule(undefined);
            watch(row, catchup);
          }}
          onClose={() => setSchedule(undefined)}
        />
      ) : null}
    </>
  );
  const full = (): void => {
    leave();
    nav.push('player');
  };

  if (u.stacked) {
    return (
      <View style={{ flex: 1 }} testID="screen-guide">
        <View style={{ height: frame.top, backgroundColor: color.ink }} />
        <MiniPlayer preview={preview} byKey={all.byKey} onFull={full} testID="guide-preview" />
        <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: frame.bottom }}>
          <LiveBar
            view="guide"
            onView={() => {
              leave();
              nav.reset('live');
            }}
            category={rail.length > 1 ? label : undefined}
            count={rows.length}
            onCategories={() => setSheet('groups')}
            onSearch={() => {
              // Live's search covers every channel and the guide; the preview keeps playing (both are box routes).
              leave();
              liveSearch.setState({ open: true });
              nav.reset('live');
            }}
            prefix="guide"
          />
          {banner}
          {grid}
        </View>
        {sheets}
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }} testID="screen-guide">
      <Band rows={rows} ctx={ctx} preview={preview} box={bandBox} t={t} lt={lt} lang={lang} />
      <View style={{ flex: 1, backgroundColor: color.ink }}>
        <FocusGroup
          focusKey="guide-tools"
          style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter, marginBottom: u.px(20) }}
        >
          <Button label={t.now} focusKey="guide-now" onPress={toNow} testID="guide-now" />
          <View style={{ width: sz.gap * 2 }} />
          <Button label={label} focusKey="guide-groups" onPress={() => setSheet('groups')} testID="guide-groups" />
          <View style={{ width: sz.gap * 2 }} />
          <Focusable
            focusKey="guide-time"
            testID="guide-time"
            label={t.goTo}
            ringRadius={u.radius.pill}
            onPress={() => setSheet('time')}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              height: u.button,
              paddingHorizontal: u.px(32),
              borderRadius: u.radius.pill,
              backgroundColor: color.stone,
            }}
          >
            <TimeLabel store={store} t={t} lt={lt} lang={lang} />
            <View style={{ marginLeft: u.px(10) }}>
              <Icon name="chevron-down" size={u.px(28)} color={color.ash} />
            </View>
          </Focusable>
          <View style={{ width: sz.gap * 2 }} />
          <Button
            icon="info"
            label={lt.programmes}
            focusKey="guide-schedule"
            testID="guide-schedule"
            onPress={() => info(store.getState().pos)}
          />
        </FocusGroup>
        {banner}
        {grid}
      </View>
      {sheets}
    </View>
  );
}

/** The Guide while the channels load (the first sync): the header and the rows pulsing in their final places (the
 *  channel column, then three programmes of the window); the ruler is real. */
function GuideSkeleton({ store, lt, lang }: { store: GridStore; lt: LiveStrings; lang: Lang }): ReactElement {
  const { u, top, bottom } = useFrame();
  const sz = sizes(u);
  const rowH = sz.row + sz.gap;
  const blocks = [0.38, 0.27, 0.35];
  const row = (k: number): ReactElement => (
    <View key={k} style={{ height: sz.row, marginBottom: sz.gap, flexDirection: 'row' }}>
      <View
        style={
          u.stacked
            ? { width: sz.name, alignItems: 'center', justifyContent: 'center' }
            : { width: sz.name, flexDirection: 'row', alignItems: 'center', paddingLeft: u.gutter + u.px(64) }
        }
      >
        <Skel w={sz.logo.width} h={sz.logo.height} r={u.radius.poster} />
        {u.stacked ? null : (
          <View style={{ flex: 1, marginLeft: u.px(14), marginRight: u.px(16) }}>
            <Skel w={u.px(220)} h={u.px(22)} r={4} style={{ maxWidth: '100%' }} />
          </View>
        )}
      </View>
      <View style={{ flex: 1, flexDirection: 'row', marginRight: sz.right }}>
        {blocks.map((f, i) => (
          <View key={i} style={{ flex: f, paddingRight: sz.gap }}>
            <Skel w="100%" h={sz.row} r={sz.radius} />
          </View>
        ))}
      </View>
    </View>
  );
  // Wide: the band's preview and the tools line keep their places above the grid.
  const above = u.stacked ? BAR_H : sz.preview.top * 2 + sz.preview.height + u.button + u.px(20);
  return (
    <View style={{ flex: 1, backgroundColor: color.ink, paddingTop: top, paddingBottom: bottom }} testID="screen-guide">
      <Pulse style={{ height: above, overflow: 'hidden' }}>
        {u.stacked ? (
          <View style={{ height: BAR_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
            <Skel w={110} h={u.button} r={u.radius.pill} />
            <Skel w={0} h={u.button} r={u.radius.pill} style={{ flex: 1, marginHorizontal: 8 }} />
            <Skel w={u.button} h={u.button} r={u.button / 2} />
          </View>
        ) : (
          <Skel
            w={sz.preview.width}
            h={sz.preview.height}
            r={u.radius.poster}
            style={{ marginTop: sz.preview.top, marginLeft: u.gutter }}
          />
        )}
      </Pulse>
      <Ruler store={store} lt={lt} lang={lang} />
      <Pulse style={{ flex: 1, overflow: 'hidden' }} testID="guide-loading">
        {fill(u.height - top - bottom - above - sz.ruler, rowH).map(row)}
      </Pulse>
    </View>
  );
}

const keyOf = (r: LiveRow): string => r.key;

/** "Today · 09:00–10:30". */
function TimeLabel({
  store,
  t,
  lt,
  lang,
}: {
  store: GridStore;
  t: GuideStrings;
  lt: LiveStrings;
  lang: Lang;
}): ReactElement {
  const u = useUi();
  // To the minute: a drag does not render it on each frame.
  const start = useStore(store, (s) => Math.round(s.start / 60) * 60);
  const win = useStore(store, (s) => s.win);
  const now = useNow();
  return (
    <Text variant={u.stacked ? 'caption' : 'heading'} numberOfLines={1} style={{ fontWeight: '600', flexShrink: 1 }}>
      {t.range
        .replace('{day}', dayLabel(start, now, lt, lang))
        .replace('{from}', formatTime(start, lang))
        .replace('{to}', formatTime(start + win, lang))}
    </Text>
  );
}

interface RowCtx {
  store: GridStore;
  guides: ReadonlyMap<string, Guide | null | undefined>;
  /** The time area of every row, in page coordinates: a tap's x picks the programme. */
  area: { left: number; width: number };
  /** Points per second of time. */
  pps: number;
  onFocus(pos: number): void;
  step(pos: number, dir: 1 | -1): boolean;
  open(pos: number, p?: Programme): void;
  onCell(pos: number, p: Programme): void;
  info(pos: number): void;
  mounted(pos: number): void;
}

const held = (d: KeyPressDetails | undefined, key: string): boolean =>
  ((d?.pressedKeys as Record<string, number> | undefined)?.[key] ?? 1) > 1;

/** One channel. The row is the focusable part; the programme at the chosen time carries the ring. A tap on the channel
 *  shows its schedule; a tap on the time picks the programme under the finger. */
const GuideRow = memo(function GuideRow({ row, pos, ctx }: { row: LiveRow; pos: number; ctx: RowCtx }): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const lang = useLang();
  const lt = useStrings(liveStrings);
  const show = useShowFocus();
  const from = useStore(ctx.store, (s) => s.from);
  const to = useStore(ctx.store, (s) => s.to);
  const guide = ctx.guides.get(row.source.entry.id);
  const progs = useMemo(() => windowOf(guide, row.channel.id, from, to), [guide, row.channel.id, from, to]);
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
  // Only the focused row follows the chosen time.
  const time = useStore(ctx.store, (s) => (focused ? s.time : -1));
  const now = useNow();
  const playing = usePlayingKey() === row.key;
  const at = progs && time >= 0 ? programmeAt(progs, time) : -1;
  const tap = (e: GestureResponderEvent): void => {
    const x = ctx.store.getState();
    const t =
      x.start + (Math.max(0, Math.min(ctx.area.width, e.nativeEvent.pageX - ctx.area.left)) / ctx.area.width) * x.win;
    const list = progs ?? [];
    const i = programmeAt(list, t);
    if (i < 0 || list[i]!.start > x.start + x.win) ctx.open(pos);
    else ctx.onCell(pos, list[i]!);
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
          on={on && j === at}
          when={p.end <= now ? 'past' : p.start <= now ? 'now' : 'next'}
          keep={kept(row.channel, p, now)}
          pos={pos}
          lang={lang}
        />,
      );
    }
  }
  return (
    <View ref={ref} style={{ height: sz.row, marginBottom: sz.gap, flexDirection: 'row' }} testID={rowKey(pos)}>
      <Pressable
        onPress={() => ctx.info(pos)}
        accessibilityRole="button"
        accessibilityLabel={`${lt.programmes}: ${row.channel.name}`}
        style={
          u.stacked
            ? { width: sz.name, alignItems: 'center', justifyContent: 'center' }
            : {
                width: sz.name,
                flexDirection: 'row',
                alignItems: 'center',
                paddingLeft: u.gutter,
                paddingRight: u.px(16),
              }
        }
        testID={`guide-channel-${pos}`}
      >
        <Text
          variant={u.stacked ? 'caption' : 'body'}
          tone={playing ? 'bone' : 'ash'}
          numberOfLines={1}
          style={
            u.stacked ? { fontSize: 11, lineHeight: 14 } : { width: u.px(64), fontWeight: playing ? '700' : '500' }
          }
        >
          {String(row.num)}
        </Text>
        <LogoPlate uri={row.channel.logo} name={row.channel.name} {...sz.logo} />
        {u.stacked ? null : (
          <View style={{ flex: 1, marginLeft: u.px(14) }}>
            <ChannelName name={row.channel.name} bold={on} />
          </View>
        )}
      </Pressable>
      <Pressable
        onPress={tap}
        accessibilityRole="button"
        accessibilityLabel={row.channel.name}
        style={{ flex: 1, marginRight: sz.right }}
      >
        {progs && progs.length ? (
          <Strip store={ctx.store} pps={ctx.pps}>
            {cells}
          </Strip>
        ) : (
          <View style={[cellStyle(u), { left: 0, right: 0, backgroundColor: veil(0.03) }]}>
            {progs ? (
              <Text variant="caption" tone="ash" numberOfLines={1} style={{ opacity: 0.6 }}>
                {lt.noGuideShort}
              </Text>
            ) : (
              <Pulse style={{ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 }}>
                <Skel w="100%" h={sz.row} r={sz.radius} />
              </Pulse>
            )}
            <Ring u={u} radius={sz.radius} on={on} />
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

const cellStyle = themed((u) => ({
  position: 'absolute' as const,
  top: 0,
  bottom: 0,
  justifyContent: 'center' as const,
  paddingHorizontal: u.stacked ? 8 : u.px(16),
  borderRadius: sizes(u).radius,
  borderRightWidth: Math.max(2, u.px(4)),
  borderRightColor: color.ink,
}));

/** One programme, cut to the window (nothing outside it): past ones dim (↺ when kept), the one on air with an ember bar.
 *  A sliver too narrow for a word shows no title (never a letter per line). Only a cell at the window's edges renders
 *  again as the window moves. */
const Cell = memo(function Cell({
  p,
  store,
  from,
  pps,
  on,
  when,
  keep,
  pos,
  lang,
}: {
  p: Programme;
  store: GridStore;
  /** The span's start: where the row's strip begins. */
  from: number;
  pps: number;
  on: boolean;
  when: 'past' | 'now' | 'next';
  keep: boolean;
  pos: number;
  lang: Lang;
}): ReactElement | null {
  const u = useUi();
  const l = useStore(store, (s) => clipped(p, s.start, s.win)[0]);
  const r = useStore(store, (s) => clipped(p, s.start, s.win)[1]);
  const win = useStore(store, (s) => s.win);
  if (r <= l) return null;
  const px = (r - l) * pps;
  const timed = r - l >= (u.stacked ? 0.3 : 0.1) * win;
  const lines = px < (u.stacked ? 40 : u.px(80)) ? 0 : u.stacked && px >= 80 ? 2 : 1;
  const past = when === 'past';
  return (
    <View
      style={[
        cellStyle(u),
        {
          left: (l - from) * pps,
          width: px,
          backgroundColor: on ? veil(0.16) : past ? veil(0.03) : color.stone,
        },
      ]}
      testID={`guide-cell-${pos}-${p.start}`}
    >
      {when === 'now' ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: Math.max(3, u.px(5)),
            borderTopLeftRadius: sizes(u).radius,
            borderBottomLeftRadius: sizes(u).radius,
            backgroundColor: color.ember,
          }}
        />
      ) : null}
      {lines ? (
        <Text
          variant={u.stacked ? 'caption' : 'body'}
          tone={past && !on ? 'ash' : 'bone'}
          numberOfLines={lines}
          style={{ fontWeight: on || when === 'now' ? '700' : '500' }}
        >
          {p.title}
        </Text>
      ) : null}
      {timed ? (
        <Text variant="caption" tone="ash" numberOfLines={1}>
          {`${keep ? '↺ ' : ''}${formatTime(p.start, lang)}${u.stacked ? '' : ` – ${formatTime(p.end, lang)}`}`}
        </Text>
      ) : null}
      <Ring u={u} radius={sizes(u).radius} on={on} />
    </View>
  );
});

/** Wide screens: the preview (the channel that plays, else the focused one's logo) and the focused programme. */
const Band = memo(function Band({
  rows,
  ctx,
  preview,
  box,
  t,
  lt,
  lang,
}: {
  rows: readonly LiveRow[];
  ctx: RowCtx;
  preview: Preview;
  box: VideoBox;
  t: GuideStrings;
  lt: LiveStrings;
  lang: Lang;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const pt = useStrings(playStrings);
  const pos = useStore(ctx.store, (s) => s.pos);
  const win = useStore(ctx.store, (s) => s.win);
  // The chosen time, not the window: a drag does not render the band.
  const time = useStore(ctx.store, (s) => s.time);
  const now = useNow();
  const row = rows[pos];
  const guide = row ? ctx.guides.get(row.source.entry.id) : undefined;
  const progs = useMemo(
    () => (row ? windowOf(guide, row.channel.id, time, time + win) : undefined),
    [guide, row, time, win],
  );
  const p = row && progs ? progs[programmeAt(progs, time)] : undefined;
  const live = !!p && p.start <= now && p.end > now;
  const catchup = !!p && !!row && kept(row.channel, p, now);
  const item = preview.item;
  const plate = !preview.video || preview.working;
  // The band starts at the screen's top left (after the rail): the box is in app coordinates.
  const top = box.top;
  const pvLeft = u.gutter;
  const ink = { position: 'absolute' as const, backgroundColor: color.ink };
  const rightX = pvLeft + box.width;
  const plateRow = item ? undefined : row;
  return (
    <View style={{ height: top + box.height + sz.preview.top }} testID="guide-band">
      <View style={[ink, { left: 0, right: 0, top: 0, height: top }]} />
      <View style={[ink, { left: 0, width: pvLeft, top, height: box.height }]} />
      <View style={[ink, { left: rightX, right: 0, top, height: box.height }]} />
      <View style={[ink, { left: 0, right: 0, top: top + box.height, bottom: 0 }]} />
      <View
        style={{ position: 'absolute', left: pvLeft, top, width: box.width, height: box.height }}
        testID="guide-preview"
      >
        {plate ? (
          <View
            style={{
              flex: 1,
              borderRadius: u.radius.poster,
              backgroundColor: color.stone,
              alignItems: 'center',
              justifyContent: 'center',
              padding: u.px(16),
            }}
          >
            {preview.stopped !== undefined ? (
              <Text
                variant="caption"
                tone="ember"
                numberOfLines={4}
                style={{ textAlign: 'center' }}
                testID="live-failure"
              >
                {pt[preview.stopped]}
              </Text>
            ) : item || plateRow ? (
              <LogoPlate
                uri={(item ? item.channel : plateRow!.channel).logo}
                name={(item ? item.channel : plateRow!.channel).name}
                width={u.px(200)}
                height={u.px(120)}
              />
            ) : null}
          </View>
        ) : null}
        {preview.waiting ? (
          <View style={[{ position: 'absolute', left: u.px(14), top: u.px(14) }, pe.none]}>
            <OnMedia.Provider value={true}>
              <Chip label={lt.waiting} style={{ backgroundColor: scrim(0.8) }} />
            </OnMedia.Provider>
          </View>
        ) : null}
      </View>
      {row ? (
        <View
          style={{
            position: 'absolute',
            left: rightX + u.px(36),
            right: u.gutter,
            top,
            height: box.height,
            justifyContent: 'center',
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="body" tone="ash" style={{ marginRight: u.px(16) }}>
              {String(row.num)}
            </Text>
            <ChannelName name={row.channel.name} tone="ash" />
            {live ? (
              <Chip label={t.onNow} tone="ember" style={{ marginLeft: u.px(16) }} />
            ) : catchup ? (
              <Chip label={t.catchup} style={{ marginLeft: u.px(16) }} />
            ) : null}
          </View>
          <Text variant="title" numberOfLines={1} style={{ marginTop: u.px(6) }} testID="guide-title">
            {p ? p.title : channelLabel(row.channel).name}
          </Text>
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
          ) : (
            <Text variant="body" tone="ash" style={{ marginTop: u.px(10) }}>
              {progs ? t.noGuide : lt.guideLoading}
            </Text>
          )}
          {item && preview.playingKey !== row.key ? (
            <Text
              variant="caption"
              tone="ash"
              numberOfLines={1}
              style={{ marginTop: u.px(10) }}
              testID="guide-preview-caption"
            >
              {t.nowPlaying.replace('{name}', channelLabel(item.channel).name)}
            </Text>
          ) : null}
          {p?.description ? (
            <Text variant="body" tone="ash" numberOfLines={2} style={{ marginTop: u.px(10), maxWidth: u.px(1100) }}>
              {p.description}
            </Text>
          ) : null}
        </View>
      ) : null}
      <Text variant="heading" style={{ position: 'absolute', top: top - u.px(10), right: u.gutter }}>
        {formatTime(now, lang)}
      </Text>
    </View>
  );
});

/** The day and the half hours of the window, with the time now: a pill on it, or at the edge it is off (a tap goes back
 *  to now). Phones: a tap on the day opens Go to…. */
const Ruler = memo(function Ruler({
  store,
  lt,
  lang,
  t,
  onNow,
  onDay,
}: {
  store: GridStore;
  lt: LiveStrings;
  lang: Lang;
  t?: GuideStrings;
  onNow?: () => void;
  onDay?: () => void;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const { rail } = useFrame();
  const start = useStore(store, (s) => s.start);
  const win = useStore(store, (s) => s.win);
  const now = useNow();
  const line = nowLine(now, start, win);
  const w = u.width - rail - sz.name - sz.right;
  const pillW = u.stacked ? 76 : u.px(120);
  // A half-hour label under the now pill is left out (the pill says the time). In px of the window: the pill, and a
  // label (its width in minutes of the window).
  const pillL = line !== undefined ? line * w - pillW / 2 : now < start ? 0 : w - pillW;
  const labelW = ((u.stacked ? 18 : 12) * 60 * w) / win;
  const covered = (tick: number): boolean => {
    const x = ((tick - start) / win) * w;
    return x < pillL + pillW && x + labelW > pillL;
  };
  const ticks: number[] = [];
  for (let x = snap(start); x < start + win; x += SNAP_SEC) ticks.push(x);
  const day = dayStart(start);
  const corner = onDay ? dayLabel(day, now, lt, lang) : formatDay(day, lang, 'short');
  const pill = (
    <View
      style={{
        height: sz.ruler - (u.stacked ? 6 : u.px(16)),
        width: pillW,
        borderRadius: u.radius.pill,
        backgroundColor: color.bone,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {line === undefined && now < start ? <Icon name="chevron-left" size={14} color={color.ink} /> : null}
      <Text variant="caption" tone="ink" style={{ fontWeight: '700' }}>
        {formatTime(now, lang)}
      </Text>
      {line === undefined && now >= start ? <Icon name="chevron-right" size={14} color={color.ink} /> : null}
    </View>
  );
  const pillTop = u.stacked ? 3 : u.px(8);
  return (
    <View style={{ height: sz.ruler, flexDirection: 'row', alignItems: 'center' }} testID="guide-ruler">
      {onDay ? (
        <Pressable
          onPress={onDay}
          accessibilityRole="button"
          accessibilityLabel={t?.goTo}
          style={{ width: sz.name, height: sz.ruler, flexDirection: 'row', alignItems: 'center', paddingLeft: 4 }}
          testID="guide-day"
        >
          <Text variant="caption" numberOfLines={1} style={{ fontWeight: '600', fontSize: 11, flexShrink: 1 }}>
            {corner}
          </Text>
          <Icon name="chevron-down" size={12} color={color.ash} />
        </Pressable>
      ) : (
        <Text
          variant="caption"
          tone="ash"
          numberOfLines={1}
          style={{ width: sz.name, paddingLeft: u.stacked ? 6 : u.gutter, fontWeight: '600' }}
          testID="guide-day"
        >
          {corner}
        </Text>
      )}
      <View style={{ flex: 1, marginRight: sz.right, height: sz.ruler, overflow: 'hidden' }}>
        {ticks.map((tick) => (
          <View
            key={tick}
            style={{
              position: 'absolute',
              left: `${((tick - start) / win) * 100}%`,
              top: 0,
              bottom: 0,
              justifyContent: 'center',
              paddingLeft: u.stacked ? 4 : u.px(16),
              borderLeftWidth: 1,
              borderLeftColor: veil(0.12),
            }}
          >
            {covered(tick) ? null : (
              <Text variant="caption" tone="ash" numberOfLines={1}>
                {dayStart(tick) === tick
                  ? `${formatDay(tick, lang, 'short').split(' ')[0]} ${formatTime(tick, lang)}`
                  : formatTime(tick, lang)}
              </Text>
            )}
          </View>
        ))}
        {line !== undefined ? (
          <View
            style={[{ position: 'absolute', left: `${line * 100}%`, top: pillTop, marginLeft: -pillW / 2 }, pe.none]}
            testID="guide-now-pill"
          >
            {pill}
          </View>
        ) : (
          <Pressable
            onPress={onNow}
            accessibilityRole="button"
            accessibilityLabel={t?.now}
            style={{ position: 'absolute', top: pillTop, ...(now < start ? { left: 0 } : { right: 0 }) }}
            testID="guide-to-now"
          >
            {pill}
          </Pressable>
        )}
      </View>
    </View>
  );
});

/** Now, as a line across the rows (over them: it never takes a tap). */
const NowLine = memo(function NowLine({ store }: { store: GridStore }): ReactElement | null {
  const u = useUi();
  const sz = sizes(u);
  const start = useStore(store, (s) => s.start);
  const win = useStore(store, (s) => s.win);
  const line = nowLine(useNow(), start, win);
  if (line === undefined) return null;
  return (
    <View style={[{ position: 'absolute', top: 0, bottom: 0, left: sz.name, right: sz.right }, pe.none]}>
      <View
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: `${line * 100}%`,
          width: 2,
          marginLeft: -1,
          backgroundColor: color.bone,
        }}
        testID="guide-now-line"
      />
    </View>
  );
});

const HOURS = [6, 9, 12, 15, 18, 21];
/** How many of the first rows are looked at for the days the guide covers. */
const PEEK = 20;

/** "Go to…": Now, or a day and an hour (yesterday only when a channel keeps catch-up; up to the last day the guide
 *  covers, at most 3 days ahead). */
function TimeSheet({
  rows,
  guides,
  t,
  lt,
  lang,
  onNow,
  onPick,
  onClose,
}: {
  rows: readonly LiveRow[];
  guides: ReadonlyMap<string, Guide | null | undefined>;
  t: GuideStrings;
  lt: LiveStrings;
  lang: Lang;
  onNow(): void;
  onPick(start: number): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const now = useNow();
  const list = useMemo(() => {
    const peek = rows.slice(0, PEEK);
    const covers = (d: number): boolean =>
      peek.some((r) => {
        const g = guides.get(r.source.entry.id);
        return !!g && g.window(r.channel.id, d, dayStart(d, 1)).length > 0;
      });
    const out: Array<{ k: number; day: number }> = [];
    if (rows.some((r) => (r.channel.catchupDays ?? 0) > 0)) out.push({ k: -1, day: dayStart(now, -1) });
    out.push({ k: 0, day: dayStart(now) });
    for (const [k, d] of days(now, 0, 3).slice(1).entries()) {
      if (!covers(d)) break;
      out.push({ k: k + 1, day: d });
    }
    return out;
  }, [rows, guides, now]);
  const gap = u.stacked ? 8 : u.px(14);
  return (
    <Sheet title={t.goTo} focusKey="time-sheet" onClose={onClose} testID="time-sheet">
      <View style={{ flexDirection: 'row', marginBottom: gap * 2 }}>
        <Button label={t.now} focusKey="time-now" testID="time-now" onPress={onNow} />
      </View>
      {list.map(({ k, day }) => (
        <View key={day} style={{ flexDirection: 'row', marginBottom: gap * 1.5 }}>
          <Text variant="body" style={{ width: u.stacked ? 88 : u.px(160), paddingTop: u.stacked ? 12 : u.px(12) }}>
            {dayLabel(day, now, lt, lang)}
          </Text>
          <FocusGroup style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
            {HOURS.map((h) => (
              <Focusable
                key={h}
                focusKey={`time-${k}-${h}`}
                testID={`time-${k}-${h}`}
                label={`${dayLabel(day, now, lt, lang)} ${formatTime(atHour(day, h), lang)}`}
                ringRadius={u.radius.pill}
                lift={false}
                onPress={() => onPick(atHour(day, h))}
                style={{
                  height: u.stacked ? u.button : u.px(52),
                  minWidth: u.stacked ? 64 : u.px(110),
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: gap,
                  marginBottom: gap,
                  borderRadius: u.radius.pill,
                  backgroundColor: color.stone,
                }}
              >
                <Text variant="caption">{formatTime(atHour(day, h), lang)}</Text>
              </Focusable>
            ))}
          </FocusGroup>
        </View>
      ))}
    </Sheet>
  );
}
