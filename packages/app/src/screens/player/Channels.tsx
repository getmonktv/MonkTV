// Over a live channel in full screen: the channel list (categories and channels) and the guide of the focused channel
// (its days and programmes). Browsing opens nothing: the lists draw only the rows near the view, programme lines are
// read from the saved guide for mounted rows after a short rest, and the guide column follows the focused channel once
// the keys rest. Only OK or a tap on a channel (or on a programme: the channel live, or that programme's catch-up) plays,
// through playChannel, which closes the stream that plays before it opens the new one.
// TV: categories | channels | days and programmes, Left and Right between them; Back (or Guide) closes; digits and CH±
// go on to the player. Touch: ✕ or a tap on the picture closes; where the guide column does not fit (phones, a tablet in
// portrait) ⓘ on a row opens its schedule (days, programmes); phones show the category pill instead of the column.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { channelLabel, type Programme } from '@monktv/sources';
import type { KeyEvent } from '@monktv/platform/types';
import { formatNumber, plural, useLang, useStrings } from '../../i18n';
import { useKey } from '../../nav';
import { player } from '../../play';
import { useFrame } from '../../shell/screen';
import {
  FocusGroup,
  FocusList,
  Icon,
  IconButton,
  Pressable,
  Ring,
  Text,
  atRest,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  motion,
  setFocus,
  useUi,
  veil,
  type GridCellArgs,
  type ListFocus,
} from '../../ui';
import { dayStart, programmeAt } from '../guide/grid';
import { useLive, useNow } from '../live/data';
import { commonTag, createEpgBatcher, type LiveRow, type RailEntry, type SourceLive } from '../live/model';
import { BAR_H, ChannelCell, GroupSheet, LogoPlate, RailCell, cellPad, sizes, usePlayingKey } from '../live/parts';
import { ProgrammeRow, Schedule, catchupOf, dayName, scheduleDays } from '../live/Schedule';
import { strings as liveStrings } from '../live/strings';
import { strings } from './strings';

/** 'pane': the guide column (days and programmes); ChannelCell keeps the row it describes filled while it has focus. */
type Zone = 'rail' | 'list' | 'pane';
interface UiState {
  /** The focused (or last focused) channel. */
  cur: number;
  /** The channel the guide column shows: `cur` once the keys rest. */
  pane: number;
  zone: Zone;
}
type ListFocusKeyed = ListFocus & { prefix: string };

export interface ChannelsProps {
  /** Where the remote starts: the channel list, or the guide of the channel that plays. */
  start: 'list' | 'pane';
  onClose(): void;
  /** Keys that go on to the player (digits, CH±). */
  pass(e: KeyEvent): boolean;
}

const fill = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;

export function Channels({ start, onClose, pass }: ChannelsProps): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(liveStrings);
  const pt = useStrings(strings);
  const lang = useLang();
  const sz = sizes(u);
  const { data, rail, entry, rows, choose } = useLive();
  const railId = entry?.id;
  const playingKey = usePlayingKey();
  const tag = useMemo(() => !commonTag(rows), [rows]);

  // The guide column when it fits beside the categories and the channels (a tablet in portrait: ⓘ on a row instead).
  const paneW = u.px(700);
  const withPane = u.width - frame.left - frame.right - u.px(24 + 320 + 680) >= paneW;

  const ui = useState(() => createStore<UiState>(() => ({ cur: 0, pane: 0, zone: start })))[0];
  // The guide column follows the focus once the keys rest (at once on touch).
  useEffect(() => {
    let cancel = (): void => undefined;
    const off = ui.subscribe((st, prev) => {
      if (st.cur === prev.cur) return;
      cancel();
      cancel = atRest(() => {
        if (ui.getState().pane !== ui.getState().cur) ui.setState({ pane: ui.getState().cur });
      });
    });
    return () => {
      off();
      cancel();
    };
  }, [ui]);
  const railFocus = useMemo(() => createListFocus('ov-cat'), []);
  const listFocus = useMemo(() => createListFocus('ov-ch'), []);
  const dayFocus = useMemo(() => createListFocus('ov-day'), []);
  const progFocus = useMemo(() => createListFocus('ov-p'), []);
  /** Set by the guide column: puts the focus on its programme (or day); false when it has none. */
  const enterPane = useRef<() => boolean>(() => false);

  const guideMap = useRef(new Map<string, SourceLive['guide']>());
  guideMap.current.clear();
  for (const d of data.sources) guideMap.current.set(d.source.entry.id, d.guide);
  const epg = useMemo(() => createEpgBatcher((sid) => guideMap.current.get(sid)), []);
  useEffect(() => () => epg.dispose(), [epg]);
  useEffect(() => {
    epg.refresh();
  }, [epg, data.sources]);

  /** Where the channel that plays sits in the list the overlay opened with (0 once another list shows). */
  const first = useRef<{ pos?: number; moved?: boolean }>({});
  const latest = useRef({ rows, rail, railId });
  latest.current = { rows, rail, railId };

  // ── Play: only here, on OK or a tap ──
  const play = useCallback(
    (row: LiveRow, catchup?: Programme) => {
      onClose();
      const s = player.getState();
      const p = s.playing;
      if (!catchup && p && p.kind === 'channel' && !p.catchup && p.userKey === row.key && !s.failure) return;
      void player.playChannel(row.source, row.channel, {
        zap: latest.current.rows,
        ...(catchup ? { catchup } : {}),
      });
    },
    [onClose],
  );

  // ── Keys: Back and Guide close; digits and CH± go on to the player; the rest moves the focus here ──
  useKey((e) => {
    if (e.key === 'back' || e.key === 'guide') {
      if (e.type === 'down' && !e.repeat) onClose();
      return true;
    }
    return pass(e) ? false : 'focus';
  });
  // The focus comes back to what had it (the HUD's Channels button) when the overlay closes.
  useEffect(() => {
    const before = getCurrentFocusKey();
    return () => {
      if (before && doesFocusableExist(before)) void setFocus(before);
    };
  }, []);

  // ── Categories: the focused one applies once it rests; OK applies it now and moves to the channels ──
  const restTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      if (restTimer.current !== undefined) clearTimeout(restTimer.current);
    },
    [],
  );
  const apply = useCallback(
    (id: string) => {
      if (restTimer.current !== undefined) clearTimeout(restTimer.current);
      restTimer.current = undefined;
      if (latest.current.railId === id) return;
      // Another list opens at its top.
      first.current.pos = 0;
      ui.setState({ cur: 0, pane: 0 });
      listFocus.setState({ focused: -1 });
      choose(id);
    },
    [ui, listFocus, choose],
  );
  const focusList = useCallback(
    (pos?: number) => {
      const n = latest.current.rows.length;
      if (!n) return false;
      listFocus.want(Math.min(n - 1, Math.max(0, pos ?? ui.getState().cur)));
      return true;
    },
    [listFocus, ui],
  );
  const focusRail = useCallback(() => {
    railFocus.want(
      Math.max(
        0,
        latest.current.rail.findIndex((e) => e.id === latest.current.railId),
      ),
    );
    return true;
  }, [railFocus]);
  const focusPane = useCallback(() => {
    const s = ui.getState();
    if (!withPane || !latest.current.rows[s.cur]) return false;
    if (s.pane !== s.cur) ui.setState({ pane: s.cur });
    // After the column shows this channel.
    requestAnimationFrame(() => enterPane.current());
    return true;
  }, [ui, withPane]);
  const onRailFocus = useCallback(
    (e: RailEntry) => {
      ui.setState({ zone: 'rail' });
      if (restTimer.current !== undefined) clearTimeout(restTimer.current);
      restTimer.current = setTimeout(() => apply(e.id), motion.railRestMs);
    },
    [ui, apply],
  );
  const onRailPress = useCallback(
    (e: RailEntry) => {
      apply(e.id);
      requestAnimationFrame(() => focusList());
    },
    [apply, focusList],
  );
  const onRailExit = useCallback((dir: string) => (dir === 'right' ? focusList() : false), [focusList]);
  const onFocusRow = useCallback((_r: LiveRow, pos: number) => ui.setState({ cur: pos, zone: 'list' }), [ui]);
  const onPressRow = useCallback((row: LiveRow) => play(row), [play]);
  const onListExit = useCallback(
    (dir: string) => (dir === 'left' ? focusRail() : dir === 'right' ? focusPane() : false),
    [focusRail, focusPane],
  );
  const onPaneExit = useCallback(() => focusList(), [focusList]);
  const onPaneFocus = useCallback(() => {
    if (ui.getState().zone !== 'pane') ui.setState({ zone: 'pane' });
  }, [ui]);

  // ── Where it opens: the channel that plays, in the category chosen last when it has it, else in all of its
  // source's channels; in the list or in the guide column ──
  if (first.current.pos === undefined && data.loaded) {
    const at = rows.findIndex((r) => r.key === playingKey);
    const p = player.getState().playing;
    const all = p?.kind === 'channel' ? `all:${p.sourceId}` : undefined;
    if (at < 0 && all && railId !== all && !first.current.moved) {
      // Before anything shows: React renders again at once with that list.
      first.current.moved = true;
      choose(all);
    } else if (rows.length) first.current.pos = Math.max(0, at);
  }
  const ready = first.current.pos !== undefined;
  useEffect(() => {
    if (!ready) return undefined;
    const pos = first.current.pos ?? 0;
    ui.setState({ cur: pos, pane: pos });
    if (u.stacked) return undefined;
    const raf = requestAnimationFrame(() => {
      if (start === 'pane' && enterPane.current()) return;
      focusList(pos);
    });
    return () => cancelAnimationFrame(raf);
    // Once, when the list first has rows.
  }, [ready]);

  // ── Render ──
  const chosenStore = useState(() => createStore<{ id?: string }>(() => ({ id: railId })))[0];
  useEffect(() => {
    chosenStore.setState({ id: railId });
  }, [chosenStore, railId]);
  const renderRail = useCallback(
    ({ item, focused }: GridCellArgs<RailEntry>) => <RailCell entry={item} focused={focused} chosen={chosenStore} />,
    [chosenStore],
  );
  const renderRow = useCallback(
    ({ item, pos, focused }: GridCellArgs<LiveRow>) => (
      <ChannelCell row={item} pos={pos} focused={focused} epg={epg} described={ui} tag={tag} />
    ),
    [epg, ui, tag],
  );
  const [sheet, setSheet] = useState(false);
  const [schedule, setSchedule] = useState<LiveRow | undefined>(undefined);
  const renderInfo = useCallback(
    (item: LiveRow, pos: number) => (
      <IconButton
        icon="info"
        label={t.programmes}
        size={44}
        focusable={false}
        onPress={() => setSchedule(item)}
        testID={`ov-info-${pos}`}
      />
    ),
    [t],
  );

  const label = entry?.label ?? t.viewChannels;
  const list = !data.loaded ? (
    <Note text={t.loading} />
  ) : rows.length ? (
    <FocusList
      key={railId}
      items={rows}
      itemHeight={sz.row + cellPad(u)}
      focus={listFocus}
      inset={u.stacked ? 8 : u.px(16)}
      renderCell={renderRow}
      onPress={onPressRow}
      onFocusItem={onFocusRow}
      onExit={onListExit}
      testID="ov-list"
      {...(!withPane && !u.tv ? { renderAside: renderInfo } : {})}
      {...(first.current.pos ? { initialIndex: first.current.pos } : {})}
    />
  ) : (
    <Note text={t.emptyGroup} />
  );

  const scheduleSheet = schedule ? (
    <Schedule
      row={schedule}
      guide={guideMap.current.get(schedule.source.entry.id)}
      playing={playingKey === schedule.key}
      onWatch={(row, catchup) => play(row, catchup)}
      onClose={() => setSchedule(undefined)}
    />
  ) : null;
  if (u.stacked) {
    return (
      <View
        style={[
          fill,
          {
            backgroundColor: color.ink,
            paddingTop: frame.top,
            paddingLeft: frame.left,
            paddingRight: frame.right,
            paddingBottom: frame.bottom,
          },
        ]}
        testID="channels"
      >
        <View style={{ height: BAR_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8 }}>
          <IconButton icon="close" label={pt.closeChannels} onPress={onClose} testID="channels-close" size={44} />
          <Pressable
            onPress={() => setSheet(true)}
            accessibilityRole="button"
            accessibilityLabel={t.categoryA11y
              .replace('{category}', label)
              .replace('{count}', plural(rows.length, lang, t.channels))}
            style={{
              flex: 1,
              flexDirection: 'row',
              alignItems: 'center',
              height: u.button,
              marginLeft: 8,
              paddingHorizontal: 14,
              borderRadius: u.radius.pill,
              backgroundColor: color.stone,
            }}
            testID="channels-groups"
          >
            <Text variant="body" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>
              {label}
            </Text>
            <Icon name="chevron-down" size={18} color={color.ash} />
          </Pressable>
        </View>
        <View style={{ flex: 1 }}>{list}</View>
        {sheet ? (
          <GroupSheet
            entries={rail}
            selected={railId}
            onPick={(e) => {
              setSheet(false);
              apply(e.id);
            }}
            onClose={() => setSheet(false)}
          />
        ) : null}
        {scheduleSheet}
      </View>
    );
  }

  const head = { paddingHorizontal: u.px(28), paddingBottom: u.px(12), height: u.px(96) };
  return (
    <View style={[fill, { flexDirection: 'row' }]} testID="channels">
      <FocusGroup
        focusKey="channels"
        boundary
        style={{
          flexDirection: 'row',
          backgroundColor: color.ink,
          paddingTop: frame.top + u.px(40),
          paddingLeft: frame.left + u.px(24),
          paddingBottom: u.px(24),
        }}
      >
        <View style={{ width: u.px(320) }} testID="ov-rail">
          <View style={[head, { flexDirection: 'row', alignItems: 'flex-start' }]}>
            {u.tv ? null : (
              // Centred on the heading's line.
              <View style={{ marginTop: ((u.type.heading.lineHeight as number) - 44) / 2 }}>
                <IconButton
                  icon="close"
                  label={pt.closeChannels}
                  onPress={onClose}
                  testID="channels-close"
                  size={44}
                  focusable={false}
                />
              </View>
            )}
            <Text variant="heading" tone="ash" numberOfLines={1} style={u.tv ? undefined : { marginLeft: 8, flex: 1 }}>
              {t.categories}
            </Text>
          </View>
          <View style={{ flex: 1 }}>
            <FocusList
              items={rail}
              itemHeight={sz.railRow + cellPad(u)}
              focus={railFocus}
              inset={u.px(12)}
              renderCell={renderRail}
              onPress={onRailPress}
              onFocusItem={onRailFocus}
              onExit={onRailExit}
              {...(railId
                ? {
                    initialIndex: Math.max(
                      0,
                      rail.findIndex((e) => e.id === railId),
                    ),
                  }
                : {})}
            />
          </View>
        </View>
        <View style={{ width: u.px(680) }}>
          <View style={head}>
            <Text variant="heading" numberOfLines={1} accessibilityRole="header">
              {label}
            </Text>
            <Text variant="caption" tone="ash">
              {plural(rows.length, lang, t.channels)}
            </Text>
          </View>
          <View style={{ flex: 1 }}>{list}</View>
        </View>
        {withPane ? (
          <GuidePane
            ui={ui}
            rows={rows}
            sources={data.sources}
            width={paneW}
            dayFocus={dayFocus}
            progFocus={progFocus}
            enter={enterPane}
            onPlay={play}
            onExit={onPaneExit}
            onFocus={onPaneFocus}
          />
        ) : null}
      </FocusGroup>
      {/* The picture stays visible on the right; a tap there closes the overlay. */}
      <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={pt.closeChannels} />
      {scheduleSheet}
    </View>
  );
}

function Note({ text }: { text: string }): ReactElement {
  const u = useUi();
  return (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.stacked ? 16 : u.px(28), paddingTop: u.px(16) }}>
      {text}
    </Text>
  );
}

interface PaneProps {
  ui: StoreApi<UiState>;
  rows: readonly LiveRow[];
  sources: readonly SourceLive[];
  width: number;
  dayFocus: ListFocusKeyed;
  progFocus: ListFocusKeyed;
  enter: { current: () => boolean };
  onPlay(row: LiveRow, catchup?: Programme): void;
  /** Left from the days: back to the channels. */
  onExit(): boolean;
  onFocus(): void;
}

/** The guide of the channel at `pane`: re-rendered when the keys rest on another channel, never per key press. */
function GuidePane(p: PaneProps): ReactElement {
  const pane = useStore(p.ui, (s) => s.pane);
  const row = p.rows[pane];
  if (!row) return <View style={{ width: p.width }} />;
  const guide = p.sources.find((d) => d.source === row.source)?.guide;
  return <Programmes key={row.key} {...p} row={row} guide={guide} />;
}

function Programmes({
  row,
  guide,
  width,
  dayFocus,
  progFocus,
  enter,
  onPlay,
  onExit,
  onFocus,
}: PaneProps & { row: LiveRow; guide: SourceLive['guide'] }): ReactElement {
  const u = useUi();
  const t = useStrings(liveStrings);
  const lang = useLang();
  const now = useNow();
  const id = row.channel.id;
  const today = dayStart(now);
  const dayList = useMemo(() => scheduleDays(guide, id, now), [guide, id, today]);
  // A store, not a prop: the day list keeps its rendered cells, and a new day re-renders the two it concerns.
  const dayStore = useState(() => createStore<{ day: number }>(() => ({ day: today })))[0];
  const day = useStore(dayStore, (s) => s.day);
  const setDay = useCallback((d: number) => dayStore.setState({ day: d }), [dayStore]);
  const progs = useMemo(() => (guide ? guide.window(id, day, dayStart(day, 1)) : []), [guide, id, day]);
  const onAirAt = day === today ? progs.findIndex((x) => x.start <= now && x.end > now) : -1;
  const sel = !progs.length ? -1 : onAirAt >= 0 ? onAirAt : day === today ? Math.max(0, programmeAt(progs, now)) : 0;
  const latest = useRef({ sel, dayAt: 0 });
  latest.current = { sel, dayAt: Math.max(0, dayList.indexOf(day)) };
  useEffect(() => {
    enter.current = () => {
      if (latest.current.sel >= 0) progFocus.want(latest.current.sel);
      else dayFocus.want(latest.current.dayAt);
      return true;
    };
    return () => {
      enter.current = () => false;
    };
  }, [enter, progFocus, dayFocus]);

  // A focused day shows once the keys rest; OK shows it now and moves to its programmes.
  const rest = useRef<() => void>(() => undefined);
  useEffect(() => () => rest.current(), []);
  const onDayFocus = useCallback(
    (d: number) => {
      onFocus();
      rest.current();
      rest.current = atRest(() => setDay(d));
    },
    [onFocus, setDay],
  );
  const onDayPress = useCallback(
    (d: number) => {
      rest.current();
      setDay(d);
      requestAnimationFrame(() => {
        if (latest.current.sel >= 0) progFocus.want(latest.current.sel);
      });
    },
    [progFocus, setDay],
  );
  const onDayExit = useCallback(
    (dir: string) => {
      if (dir === 'left') return onExit();
      if (dir === 'right' && latest.current.sel >= 0) {
        progFocus.want(latest.current.sel);
        return true;
      }
      return false;
    },
    [onExit, progFocus],
  );
  const onProgExit = useCallback(
    (dir: string) => {
      if (dir !== 'left') return false;
      dayFocus.want(latest.current.dayAt);
      return true;
    },
    [dayFocus],
  );
  const onProgPress = useCallback((x: Programme) => onPlay(row, catchupOf(row, x, now)), [onPlay, row, now]);
  const renderDay = useCallback(
    ({ item, pos, focused }: GridCellArgs<number>) => (
      <DayCell day={item} pos={pos} focused={focused} chosen={dayStore} label={dayName(item, now, t, lang)} />
    ),
    [dayStore, now, t, lang],
  );
  const progH = u.px(84);
  const renderProg = useCallback(
    ({ item, pos, focused }: GridCellArgs<Programme>) => (
      <View testID={`ov-prog-${pos}`}>
        <ProgrammeRow p={item} focused={focused} chosen={false} row={row} now={now} u={u} t={t} lang={lang} />
        <Ring u={u} radius={u.radius.panel} on={focused} />
      </View>
    ),
    [row, now, u, t, lang],
  );

  const label = channelLabel(row.channel);
  const none = guide === null || (!!guide && dayList.length === 1 && day === today && !progs.length);
  return (
    <View style={{ width, paddingHorizontal: u.px(20) }} testID="ov-guide">
      <View style={{ flexDirection: 'row', alignItems: 'center', height: u.px(96), paddingBottom: u.px(12) }}>
        <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(96)} height={u.px(58)} />
        <View style={{ flex: 1, marginLeft: u.px(20) }}>
          <Text variant="heading" numberOfLines={1} testID="ov-guide-name">
            {`${formatNumber(row.num, lang)}  ${label.name}`}
          </Text>
          <Text variant="caption" tone="ash" numberOfLines={1}>
            {row.channel.group ? `${row.source.entry.name} · ${row.channel.group}` : row.source.entry.name}
          </Text>
        </View>
      </View>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        <View style={{ width: u.px(170) }}>
          <FocusList
            items={dayList}
            itemHeight={u.px(64) + cellPad(u)}
            focus={dayFocus}
            inset={u.px(8)}
            renderCell={renderDay}
            onPress={onDayPress}
            onFocusItem={onDayFocus}
            onExit={onDayExit}
            testID="ov-days"
          />
        </View>
        <View style={{ flex: 1, marginLeft: u.px(12) }}>
          {guide === undefined ? (
            <Note text={t.guideLoading} />
          ) : none ? (
            <Note text={t.noGuide} />
          ) : !progs.length ? (
            <Note text={t.schedule.dayEmpty} />
          ) : (
            <FocusList
              key={day}
              items={progs}
              itemHeight={progH + cellPad(u)}
              focus={progFocus}
              inset={u.px(8)}
              renderCell={renderProg}
              onPress={onProgPress}
              onFocusItem={onFocus}
              onExit={onProgExit}
              testID="ov-progs"
              {...(sel > 0 ? { initialIndex: sel } : {})}
            />
          )}
        </View>
      </View>
    </View>
  );
}

/** One day of the guide column: the chosen one in bone. */
function DayCell({
  day,
  pos,
  focused,
  chosen,
  label,
}: {
  day: number;
  pos: number;
  focused: boolean;
  chosen: StoreApi<{ day: number }>;
  label: string;
}): ReactElement {
  const u = useUi();
  const on = useStore(chosen, (s) => s.day === day);
  return (
    <View
      style={{
        height: u.px(64),
        justifyContent: 'center',
        paddingHorizontal: u.px(16),
        borderRadius: u.radius.panel,
        backgroundColor: on ? color.bone : focused ? veil(0.1) : 'transparent',
      }}
      testID={`ov-day-${pos}`}
      aria-selected={on}
    >
      <Text variant="caption" numberOfLines={1} style={{ color: on ? color.ink : color.bone, fontWeight: '600' }}>
        {label}
      </Text>
      <Ring u={u} radius={u.radius.panel} on={focused} />
    </View>
  );
}
