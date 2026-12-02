// Live TV. A tap or OK on a channel plays it in the preview; on the playing one (or the preview, or ⤢) it goes full
// screen with the same stream, and Back comes back to the preview. Focus, scrolling, sheets and typing never open a
// stream. CH± zaps through the play controller (the shell routes them); digits pick a channel by number, '0' the
// previous one; Info shows the channel's schedule.
// Wide: the rail (Favourites, Recent, each source and its groups), the channel list, and a pane with the preview at its
// top (the one VideoSurface sits behind this transparent screen in the box the screen names; ink around it).
// Phones: the preview at the top while a channel plays, Channels | Guide, a category pill, a filter of the list shown,
// the last channel while nothing plays, and the list with ⓘ for each channel's schedule.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { channelLabel, type Guide, type Programme } from '@monktv/sources';
import { formatTime, plural, useLang, useStrings } from '../../i18n';
import { nav, useBack, useKey, type Params } from '../../nav';
import { player, playStrings, usePlay } from '../../play';
import { useSources, useUser } from '../../state';
import {
  Button,
  FocusGroup,
  FocusList,
  Icon,
  IconButton,
  OnMedia,
  Pressable,
  Progress,
  Segmented,
  Text,
  TextField,
  atRest,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  media,
  scrim,
  setFocus,
  toast,
  veil,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { startLive, useLive, useNow } from './data';
import {
  commonTag,
  createEpgBatcher,
  createNumberEntry,
  findByNumber,
  matchChannels,
  minutesLeft,
  nowNextOf,
  progressOf,
  type LiveRow,
  type RailEntry,
} from './model';
import {
  ChannelCell,
  ChannelName,
  EmptyLive,
  GroupSheet,
  LogoPlate,
  MiniPlayer,
  NumberOverlay,
  RailCell,
  ResumeCard,
  cellPad,
  sizes,
  toggleFavourite,
  useMiniBox,
  usePreview,
  views,
  type Preview,
} from './parts';
import { Schedule } from './Schedule';
import { strings, type LiveStrings } from './strings';

interface LiveSaved {
  rail?: string;
  pos?: number;
  zone?: Zone;
}
type Zone = 'rail' | 'list' | 'pane';

type UiStore = StoreApi<UiState>;

interface UiState {
  /** The focused (or last focused) list position. */
  cur: number;
  /** The position the pane describes: `cur` once the keys rest, so a key press re-renders two cells, not the pane. */
  pane: number;
  zone: Zone;
}

/** The last line of a filtered list: the same text in Search. */
type Item = LiveRow | { everywhere: string };
const isRow = (x: Item): x is LiveRow => 'key' in x;

export default function Live({ saved, save }: ScreenProps<Params, LiveSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const { data, all, rail, entry, rows, recent, choose } = useLive(saved?.rail);
  const railId = entry?.id;
  const sz = sizes(u);

  // ── Phones: the filter of the list shown (undefined: closed) ──
  const [filter, setFilter] = useState<string | undefined>(undefined);
  const matched = useMemo(
    () => (filter !== undefined && filter.trim() ? matchChannels(rows, filter).map((m) => m.row) : undefined),
    [rows, filter],
  );
  const shownRows = matched ?? rows;
  const items: readonly Item[] = useMemo(
    () => (matched ? (matched as Item[]).concat([{ everywhere: filter!.trim() }]) : rows),
    [matched, rows, filter],
  );
  const tag = useMemo(() => !commonTag(rows), [rows]);

  // ── Per-screen state: one focused position per list (two cells re-render per key press) ──
  const ui = useState(() =>
    createStore<UiState>(() => ({ cur: saved?.pos ?? 0, pane: saved?.pos ?? 0, zone: saved?.zone ?? 'list' })),
  )[0];
  // The pane follows the focus once the keys rest, in a commit of its own (at once on touch).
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
  const listFocus = useMemo(() => createListFocus('live-ch'), []);
  const railFocus = useMemo(() => createListFocus('live-rail'), []);
  const guides = useRef(new Map<string, Guide | null | undefined>());
  guides.current.clear();
  for (const d of data.sources) guides.current.set(d.source.entry.id, d.guide);
  const epg = useMemo(() => createEpgBatcher((sid) => guides.current.get(sid)), []);
  useEffect(() => () => epg.dispose(), [epg]);
  // A guide arrived (or the lists changed): every mounted row reads it again, keeping its line until then.
  useEffect(() => {
    epg.refresh();
  }, [epg, data.sources]);

  const latest = useRef({ rows: shownRows, rail, all, entry, items });
  latest.current = { rows: shownRows, rail, all, entry, items };

  // ── Rail: the focused entry applies once it rests; OK applies it now and moves to the list ──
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
      if (latest.current.entry?.id !== id) {
        ui.setState({ cur: 0 });
        listFocus.setState({ focused: -1 });
      }
      choose(id);
    },
    [ui, listFocus, choose],
  );
  const onRailFocus = useCallback(
    (e: RailEntry) => {
      ui.setState({ zone: 'rail' });
      if (restTimer.current !== undefined) clearTimeout(restTimer.current);
      restTimer.current = setTimeout(() => apply(e.id), 200);
    },
    [ui, apply],
  );
  const focusList = useCallback(
    (pos?: number) => {
      const n = latest.current.items.length;
      if (!n) return false;
      listFocus.want(Math.min(n - 1, Math.max(0, pos ?? ui.getState().cur)));
      return true;
    },
    [listFocus, ui],
  );
  const focusRail = useCallback(() => {
    const at = latest.current.rail.findIndex((e) => e.id === latest.current.entry?.id);
    railFocus.want(Math.max(0, at));
  }, [railFocus]);
  const onRailPress = useCallback(
    (e: RailEntry) => {
      const same = e.id === latest.current.entry?.id;
      apply(e.id);
      // After the new list mounted.
      requestAnimationFrame(() => {
        focusList(same ? undefined : 0);
      });
    },
    [apply, focusList],
  );
  const onRailExit = useCallback((dir: string) => (dir === 'right' ? focusList() : false), [focusList]);

  // ── Play ──
  const leave = useCallback(() => {
    const s = ui.getState();
    save({ ...(railId ? { rail: railId } : {}), pos: s.cur, zone: s.zone === 'rail' ? 'rail' : 'list' });
  }, [save, ui, railId]);
  const toFull = useCallback(() => {
    leave();
    nav.push('player');
  }, [leave]);
  /** Plays `row` here (the preview), or goes full screen when it plays already. One open; the newest tap wins. */
  const play = useCallback(
    (row: LiveRow, list: readonly LiveRow[], catchup?: Programme) => {
      const s = player.getState();
      const p = s.playing;
      if (!catchup && p && p.kind === 'channel' && !p.catchup && p.userKey === row.key && !s.failure) {
        toFull();
        return;
      }
      if (catchup) toFull();
      void player.playChannel(row.source, row.channel, { zap: list, catchup }).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'live') toast(pt[out.message], 'error');
      });
    },
    [toFull, pt],
  );
  const onPressItem = useCallback(
    (item: Item) => {
      if (isRow(item)) play(item, latest.current.rows);
      else nav.reset('search', { q: item.everywhere });
    },
    [play],
  );
  const onFocusRow = useCallback(
    (_item: Item, pos: number) => {
      ui.setState({ cur: pos, zone: 'list' });
    },
    [ui],
  );
  const onListExit = useCallback(
    (dir: string) => {
      if (u.stacked) return false;
      if (dir === 'left') {
        focusRail();
        return true;
      }
      if (dir === 'right' && doesFocusableExist('live-watch')) {
        void setFocus('live-watch');
        return true;
      }
      return false;
    },
    [focusRail, u.stacked],
  );

  // CH± (or a number, or recall) opened another channel of this list: the list follows it.
  useEffect(
    () =>
      player.subscribe((st, prev) => {
        const p = st.playing;
        if (!p || p.kind !== 'channel' || p === prev.playing || ui.getState().zone !== 'list') return;
        const at = latest.current.rows.findIndex((r) => r.key === p.userKey);
        if (at >= 0 && at !== ui.getState().cur) focusList(at);
      }),
    [ui, focusList],
  );

  // ── Schedule: Info on a row, ⓘ, the pane's Schedule button ──
  const [schedule, setSchedule] = useState<LiveRow | undefined>(undefined);
  const onWatch = useCallback(
    (row: LiveRow, catchup?: Programme) => {
      setSchedule(undefined);
      play(row, latest.current.rows.indexOf(row) >= 0 ? latest.current.rows : [row], catchup);
    },
    [play],
  );

  // ── Number entry: digits, then OK or 2 s of rest; '0' alone recalls the previous channel ──
  const findNumber = useCallback((n: number) => {
    const { rows: shown, all: a, entry: e } = latest.current;
    return findByNumber(n, shown, a, e?.sourceId ?? shown[0]?.source.entry.id);
  }, []);
  const numbers = useMemo(
    () =>
      createNumberEntry({
        commit: (n) => {
          const row = findNumber(n);
          if (!row) return false;
          const { rows: shown, all: a } = latest.current;
          const inList = shown.indexOf(row);
          if (inList >= 0) {
            ui.setState({ cur: inList });
            focusList(inList);
          }
          play(row, inList >= 0 ? shown : (a.bySource.get(row.source.entry.id) ?? [row]));
          return true;
        },
        recall: () => player.recall(),
      }),
    [findNumber, ui, focusList, play],
  );
  useEffect(() => () => numbers.dispose(), [numbers]);
  useKey((e) => {
    if (e.type !== 'down') return false;
    if (e.key.length === 1 && e.key >= '0' && e.key <= '9') {
      if (!latest.current.all.rows.length || filter !== undefined) return false;
      if (!e.repeat) numbers.digit(e.key);
      return true;
    }
    if (e.key === 'ok' && numbers.store.getState().digits) {
      if (!e.repeat) numbers.ok();
      return true;
    }
    if (e.key === 'info' && !e.repeat) {
      const s = ui.getState();
      const row = s.zone === 'rail' ? undefined : latest.current.rows[s.zone === 'pane' ? s.pane : s.cur];
      if (!row) return false;
      setSchedule(row);
      return true;
    }
    if (e.key === 'guide' && !e.repeat) {
      leave();
      nav.push('guide');
      return true;
    }
    return false;
  });

  // ── Back: digits, the filter, an opening stream, the preview (phones), the pane, the list, then the shell ──
  useBack(() => {
    if (numbers.clear()) return true;
    if (filter !== undefined) {
      setFilter(undefined);
      return true;
    }
    const p = player.getState();
    if (p.working && p.playing?.kind === 'channel') {
      void player.stop();
      return true;
    }
    const s = ui.getState();
    if (u.stacked) {
      if (p.playing || p.failure) {
        void player.stop();
        return true;
      }
      return false;
    }
    if (s.zone === 'pane') return focusList();
    if (s.zone === 'list' && latest.current.rail.length) {
      focusRail();
      return true;
    }
    return false;
  });

  // ── Focus when the screen opens: what was saved, else the channel that plays, else the first ──
  const ready = rows.length > 0;
  /** Where the list opens (computed when it first has rows). */
  const firstPos = useRef<{ rail: string | undefined; pos: number } | undefined>(undefined);
  useEffect(() => {
    if (!ready) return undefined;
    const before = getCurrentFocusKey();
    const raf = requestAnimationFrame(() => {
      const cur = getCurrentFocusKey();
      if (cur && cur !== before && cur !== SCREEN_FOCUS && doesFocusableExist(cur)) return;
      // A channel that plays from elsewhere (Home): CH± walks this list.
      const p = player.getState().playing;
      if (p && p.kind === 'channel' && latest.current.rows.some((r) => r.key === p.userKey)) {
        player.setZapList(latest.current.rows);
      }
      if (u.stacked) return;
      if (saved?.zone === 'rail') {
        focusRail();
        return;
      }
      const pos = firstPos.current?.pos ?? 0;
      ui.setState({ cur: pos });
      focusList(pos);
    });
    return () => cancelAnimationFrame(raf);
    // Once, when the list first has rows.
  }, [ready]);

  const [sheet, setSheet] = useState(false);
  const onPick = useCallback(
    (e: RailEntry) => {
      setSheet(false);
      apply(e.id);
    },
    [apply],
  );

  // ── The preview: at the top on phones, in the pane on wide screens ──
  const miniBox = useMiniBox(u.stacked);
  const paneLeft = frame.rail + sz.rail + sz.list;
  const pane = paneBox(u, frame.top, paneLeft);
  const preview = usePreview(u.stacked ? miniBox : pane.box);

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
    ({ item, pos, focused }: GridCellArgs<Item>) =>
      isRow(item) ? (
        <ChannelCell row={item} pos={pos} focused={focused} epg={epg} described={ui} tag={tag} />
      ) : (
        <Everywhere q={item.everywhere} focused={focused} u={u} t={t} />
      ),
    [epg, ui, tag, u, t],
  );
  const renderInfo = useCallback(
    (item: Item, pos: number) =>
      isRow(item) ? (
        <IconButton
          icon="info"
          label={t.programmes}
          size={44}
          focusable={false}
          onPress={() => setSchedule(item)}
          testID={`live-info-${pos}`}
        />
      ) : null,
    [t],
  );
  const failedSource = useSources((s) => s.entries.find((e) => e.enabled && s.failed[e.id])?.name);

  if (!data.loaded || !rail.length) {
    const hidden = data.sources.find((d) => d.channels.length && !all.bySource.get(d.source.entry.id)?.length);
    return (
      <EmptyLive
        loading={!data.loaded}
        title={t.title}
        emptyTitle={t.emptyTitle}
        emptyBody={
          hidden
            ? t.allHidden.replace('{source}', hidden.source.entry.name)
            : failedSource
              ? t.syncFailedEmpty.replace('{source}', failedSource)
              : t.emptyBody
        }
        addSource={t.addSource}
        loadingText={t.loading}
        testID="screen-live"
      />
    );
  }
  if (firstPos.current === undefined && rows.length) {
    const p = player.getState().playing;
    const playingAt = p && p.kind === 'channel' ? rows.findIndex((r) => r.key === p.userKey) : -1;
    firstPos.current = { rail: railId, pos: Math.min(rows.length - 1, saved?.pos ?? Math.max(0, playingAt)) };
  }
  const label = entry?.label ?? t.title;
  const list = items.length ? (
    <FocusList
      key={`${railId}|${matched ? 'q' : ''}`}
      items={items}
      itemHeight={sz.row + cellPad(u)}
      focus={listFocus}
      inset={u.stacked ? 8 : u.px(24)}
      renderCell={renderRow}
      onPress={onPressItem}
      onFocusItem={onFocusRow}
      onExit={onListExit}
      testID="live-list"
      {...(u.stacked ? { renderAside: renderInfo } : {})}
      {...(!matched && firstPos.current && firstPos.current.rail === railId
        ? { initialIndex: firstPos.current.pos }
        : {})}
    />
  ) : (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.stacked ? 16 : u.px(44), paddingTop: u.px(24) }}>
      {t.emptyGroup}
    </Text>
  );
  const count = plural(rows.length, lang, t.channels);
  const scheduleSheet = schedule ? (
    <Schedule
      row={schedule}
      guide={guides.current.get(schedule.source.entry.id)}
      playing={preview.playingKey === schedule.key && preview.video}
      onWatch={onWatch}
      onClose={() => setSchedule(undefined)}
    />
  ) : null;

  if (u.stacked) {
    const resume = !preview.item && filter === undefined && recent[0] ? all.byKey.get(recent[0]) : undefined;
    return (
      <View style={{ flex: 1 }} testID="screen-live">
        <View style={{ height: frame.top, backgroundColor: color.ink }} />
        <MiniPlayer preview={preview} byKey={all.byKey} onFull={toFull} testID="live-preview" />
        <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: frame.bottom }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 }}>
            <View style={{ width: 220 }}>
              <Segmented
                options={views(t)}
                value="live"
                onChange={() => {
                  leave();
                  nav.reset('guide');
                }}
              />
            </View>
            <View style={{ flex: 1 }} />
            <IconButton
              icon={filter === undefined ? 'search' : 'close'}
              label={filter === undefined ? t.search : t.closeSearch}
              onPress={() => setFilter(filter === undefined ? '' : undefined)}
              testID="live-search"
            />
          </View>
          {filter !== undefined ? (
            <View style={{ paddingHorizontal: 16 }}>
              <TextField
                label={t.searchIn.replace('{category}', label)}
                hideLabel
                value={filter}
                onChangeText={setFilter}
                placeholder={t.searchIn.replace('{category}', label)}
                autoFocus
                returnKeyType="done"
                focusKey="live-filter"
                testID="live-filter"
              />
              {matched && !matched.length ? (
                <Text variant="body" tone="ash" style={{ marginBottom: 8 }} testID="live-no-match">
                  {t.noChannelMatch.replace('{category}', label).replace('{q}', filter.trim())}
                </Text>
              ) : null}
            </View>
          ) : rail.length > 1 ? (
            <Pressable
              onPress={() => setSheet(true)}
              accessibilityRole="button"
              accessibilityLabel={t.categories}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                height: 48,
                marginHorizontal: 16,
                marginBottom: 8,
                paddingHorizontal: 16,
                borderRadius: u.radius.panel,
                backgroundColor: color.stone,
              }}
              testID="live-groups"
            >
              <Text variant="body" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>
                {`${label} · ${rows.length}`}
              </Text>
              <Icon name="chevron-down" size={20} color={color.ash} />
            </Pressable>
          ) : null}
          {resume ? <ResumeCard row={resume} onPress={(r) => play(r, rows.indexOf(r) >= 0 ? rows : [r])} /> : null}
          <View style={{ flex: 1 }}>{list}</View>
        </View>
        <NumberOverlay entry={numbers} find={findNumber} top={frame.top + 8} />
        {sheet ? <GroupSheet entries={rail} selected={railId} onPick={onPick} onClose={() => setSheet(false)} /> : null}
        {scheduleSheet}
      </View>
    );
  }

  return (
    <View style={{ flex: 1, flexDirection: 'row' }} testID="screen-live">
      <View style={{ width: sz.rail + sz.list, flexDirection: 'row', backgroundColor: color.ink }}>
        <FocusGroup
          focusKey="live-rail"
          style={{ width: sz.rail, paddingTop: frame.top + u.px(48) }}
          testID="live-rail"
        >
          <FocusList
            items={rail}
            itemHeight={sz.railRow + cellPad(u)}
            focus={railFocus}
            inset={u.px(12)}
            renderCell={renderRail}
            onPress={onRailPress}
            onFocusItem={onRailFocus}
            onExit={onRailExit}
          />
        </FocusGroup>
        <FocusGroup focusKey="live-list" style={{ width: sz.list, paddingTop: frame.top + u.px(48) }}>
          <View style={{ paddingHorizontal: u.px(44), paddingBottom: u.px(12) }}>
            <Text variant="title" numberOfLines={1} accessibilityRole="header">
              {label}
            </Text>
            <Text variant="caption" tone="ash">
              {count}
            </Text>
          </View>
          <View style={{ flex: 1 }}>{list}</View>
        </FocusGroup>
      </View>
      <Pane
        ui={ui}
        rows={rows}
        t={t}
        u={u}
        guides={guides.current}
        top={frame.top}
        box={pane.box}
        side={pane.side}
        preview={preview}
        onWatch={(row) => play(row, latest.current.rows)}
        onFav={toggleFavourite}
        onSchedule={setSchedule}
        onBackToList={focusList}
      />
      <NumberOverlay entry={numbers} find={findNumber} top={frame.top + u.px(48)} />
      {scheduleSheet}
    </View>
  );
}

/** The pane's 16:9 preview under the clock, in app coordinates; `side` is its left margin inside the pane. */
function paneBox(u: Ui, top: number, left: number) {
  const side = u.px(56);
  const width = u.width - left - side - u.gutter;
  const height = Math.round((width * 9) / 16);
  return { side, box: { left: left + side, top: top + u.px(112), width, height } };
}

/** "Search everywhere for …": the last line of a filtered list. */
function Everywhere({ q, focused, u, t }: { q: string; focused: boolean; u: Ui; t: LiveStrings }): ReactElement {
  return (
    <View
      style={{
        height: sizes(u).row,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 12,
        borderRadius: sizes(u).radius,
        backgroundColor: focused ? veil(0.12) : 'transparent',
      }}
      testID="live-search-everywhere"
    >
      <Icon name="search" size={20} color={color.ash} />
      <Text variant="body" numberOfLines={1} style={{ marginLeft: 12, flex: 1 }}>
        {t.everywhere.replace('{q}', q)}
      </Text>
    </View>
  );
}

/** The channel the pane describes: the focused row, or the one that plays while the focus is in the rail. */
function Pane({
  ui,
  rows,
  t,
  u,
  guides,
  top,
  box,
  side,
  preview,
  onWatch,
  onFav,
  onSchedule,
  onBackToList,
}: {
  ui: UiStore;
  rows: readonly LiveRow[];
  t: LiveStrings;
  u: Ui;
  guides: ReadonlyMap<string, Guide | null | undefined>;
  top: number;
  box: { left: number; top: number; width: number; height: number };
  side: number;
  preview: Preview;
  onWatch(row: LiveRow): void;
  onFav(row: LiveRow): void;
  onSchedule(row: LiveRow): void;
  onBackToList(pos?: number): boolean;
}): ReactElement {
  const lang = useLang();
  const pt = useStrings(playStrings);
  const at = useStore(ui, (s) => s.pane);
  const zone = useStore(ui, (s) => s.zone);
  const playingKey = usePlay((s) =>
    s.playing && s.playing.kind === 'channel' && !s.playing.catchup ? s.playing.userKey : undefined,
  );
  const now = useNow();
  // Once per list or channel, not per key press.
  const playingRow = useMemo(
    () => (playingKey ? rows.find((r) => r.key === playingKey) : undefined),
    [rows, playingKey],
  );
  // The focus moves a key press ahead of `at` (see UiState.pane): the pane never re-renders with it.
  const row = zone === 'rail' && playingRow ? playingRow : rows[at];
  const fav = useUser((s) => (row ? !!s.entries[row.key]?.fav : false));
  const { video } = preview;
  const shows = !!row && preview.playingKey === row.key;
  // Why the described channel stopped, if it did.
  const stopped = shows ? preview.stopped : undefined;
  const nn = row ? nowNextOf(guides.get(row.source.entry.id), row.channel.id, now) : null;
  const known = nn && nn !== 'loading' ? nn : undefined;
  const p = known && known.now && known.now.end > now ? known.now : undefined;
  const onAir = p && p.start <= now ? p : undefined;
  const next = onAir ? known?.next : p;
  const isPlaying = shows && video;
  const gap = u.px(16);
  // Left from Watch goes back to the list; Up and Down stay; Right from the last button stays.
  const watchArrow = useCallback((dir: string) => (dir === 'left' ? !onBackToList() : dir === 'right'), [onBackToList]);
  const lastArrow = useCallback((dir: string) => dir === 'left', []);
  const pvTop = box.top;
  const pvLeft = side;
  const ink = { position: 'absolute' as const, backgroundColor: color.ink };
  const onPane = (): void => ui.setState({ zone: 'pane' });
  return (
    <View style={{ flex: 1 }} testID="live-pane">
      <View style={[ink, { left: 0, right: 0, top: 0, height: pvTop }]} />
      <View style={[ink, { left: 0, width: side, top: pvTop, height: box.height }]} />
      <View style={[ink, { right: 0, width: u.gutter, top: pvTop, height: box.height }]} />
      <View style={[ink, { left: 0, right: 0, top: pvTop + box.height, bottom: 0 }]} />
      {(!video || preview.working) && row ? (
        <View
          style={{
            position: 'absolute',
            left: pvLeft,
            top: pvTop,
            width: box.width,
            height: box.height,
            borderRadius: u.radius.poster,
            backgroundColor: media.stone,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(220)} height={u.px(132)} />
        </View>
      ) : null}
      {/* Over the video: the media palette, in every theme. */}
      <OnMedia.Provider value={true}>
        {video && preview.item && row && preview.playingKey !== row.key ? (
          // The preview shows another channel than the one described below it: say which.
          <View
            style={{
              position: 'absolute',
              left: pvLeft + u.px(20),
              top: pvTop + box.height - u.px(20) - u.chip,
              height: u.chip,
              paddingHorizontal: u.px(14),
              borderRadius: u.radius.pill,
              backgroundColor: scrim(0.8),
              justifyContent: 'center',
            }}
            testID="live-preview-caption"
          >
            <Text
              variant="caption"
              numberOfLines={1}
            >{`${playingRow ? playingRow.num : ''}   ${channelLabel(preview.item.channel).name}`}</Text>
          </View>
        ) : null}
        {preview.waiting && shows ? (
          <View
            style={{
              position: 'absolute',
              left: pvLeft + u.px(20),
              top: pvTop + u.px(20),
              paddingHorizontal: u.px(14),
              height: u.chip,
              justifyContent: 'center',
              borderRadius: u.radius.pill,
              backgroundColor: scrim(0.8),
            }}
            testID="live-waiting"
          >
            <Text variant="caption">{t.waiting}</Text>
          </View>
        ) : null}
      </OnMedia.Provider>
      <Text variant="heading" tone="bone" style={{ position: 'absolute', top: top + u.px(48), right: u.gutter }}>
        {formatTime(now, lang)}
      </Text>
      {row ? (
        <View style={{ position: 'absolute', left: side, right: u.gutter, top: pvTop + box.height + u.px(28) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Text variant="heading" tone="ash" style={{ marginRight: gap }}>
              {String(row.num)}
            </Text>
            <ChannelName name={row.channel.name} variant="heading" />
          </View>
          {p ? (
            <>
              <Text variant="title" numberOfLines={2} style={{ marginTop: u.px(8) }} testID="live-now">
                {p.title}
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.px(12) }}>
                <Text variant="caption" tone="ash">{`${formatTime(p.start, lang)} – ${formatTime(p.end, lang)}`}</Text>
                {onAir ? (
                  <>
                    <View style={{ width: u.px(160), marginHorizontal: gap }}>
                      <Progress value={progressOf(onAir, now)} height={Math.max(3, u.px(5))} />
                    </View>
                    <Text variant="caption" tone="ash">
                      {t.minLeft.replace('{n}', String(minutesLeft(onAir, now)))}
                    </Text>
                  </>
                ) : null}
              </View>
              {p.description ? (
                <Text variant="body" tone="ash" numberOfLines={3} style={{ marginTop: u.px(14) }}>
                  {p.description}
                </Text>
              ) : null}
            </>
          ) : (
            <Text variant="body" tone="ash" style={{ marginTop: u.px(8) }}>
              {nn === null ? t.noGuide : nn === 'loading' ? t.guideLoading : ''}
            </Text>
          )}
          {next && next !== p ? (
            <View style={{ marginTop: u.px(18) }}>
              <Text variant="caption" tone="ash">
                {t.upNext.replace('{time}', formatTime(next.start, lang))}
              </Text>
              <Text variant="body" numberOfLines={1}>
                {next.title}
              </Text>
            </View>
          ) : null}
          {shows && preview.working ? (
            <Text variant="body" tone="ash" style={{ marginTop: u.px(18) }}>
              {t.opening.replace('{name}', channelLabel(row.channel).name)}
            </Text>
          ) : null}
          {stopped ? (
            <Text variant="body" tone="ember" style={{ marginTop: u.px(18) }} testID="live-failure">
              {pt[stopped]}
            </Text>
          ) : null}
          <FocusGroup
            focusKey="live-pane-actions"
            boundary
            style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.px(28) }}
          >
            <Button
              primary
              icon={isPlaying ? 'expand' : 'play'}
              label={isPlaying ? t.full : t.watch}
              focusKey="live-watch"
              testID="live-watch"
              onPress={() => onWatch(row)}
              onFocus={onPane}
              onArrow={watchArrow}
            />
            <View style={{ width: gap }} />
            <IconButton
              icon={fav ? 'star-on' : 'star'}
              on={fav}
              label={fav ? t.removeFavourite : t.addFavourite}
              focusKey="live-fav"
              testID="live-fav"
              onPress={() => {
                onPane();
                onFav(row);
              }}
              hint
            />
            <View style={{ width: gap }} />
            <Button
              icon="info"
              label={t.programmes}
              focusKey="live-programmes"
              testID="live-programmes"
              onPress={() => onSchedule(row)}
              onFocus={onPane}
              onArrow={lastArrow}
            />
          </FocusGroup>
        </View>
      ) : null}
    </View>
  );
}
