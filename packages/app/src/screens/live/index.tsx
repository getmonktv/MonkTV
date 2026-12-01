// Live TV. Wide: the rail (Favourites, Recent, each source and its groups), the channel list, and an info pane with a
// 16:9 preview at its top where the video shows (the one VideoSurface sits behind this transparent screen; the screen
// names the preview's box and paints ink around it). A stream opens only when the user presses OK on a channel, never on focus. OK on the channel that plays opens
// the player; CH± zaps through the play controller (the shell routes them); digits pick a channel by number.
// Phones: a group button and the list; a tap plays full screen.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { formatTime, plural, useLang, useStrings } from '../../i18n';
import type { Guide } from '@monktv/sources';
import { nav, useBack, useKey, type Params } from '../../nav';
import { player, playStrings, usePlay, usePlayback } from '../../play';
import { user, useSettings, useUser } from '../../state';
import {
  Button,
  FocusGroup,
  FocusList,
  IconButton,
  Progress,
  Text,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  motion,
  scrim,
  setFocus,
  toast,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { useVideoBox } from '../../shell/video';
import { favouriteKeys, liveChoice, recentKeys, startLive, useLiveData, useNow } from './data';
import {
  allRows,
  buildRail,
  createEpgBatcher,
  findByNumber,
  minutesLeft,
  nowNextOf,
  progressOf,
  rowsFor,
  type LiveRow,
  type RailEntry,
} from './model';
import { ChannelCell, EmptyLive, GroupSheet, LogoPlate, RailCell, StarButton, cellPad, sizes } from './parts';
import { strings, type LiveStrings } from './strings';

interface LiveSaved {
  rail?: string;
  pos?: number;
  zone?: Zone;
}
type Zone = 'rail' | 'list' | 'pane';

const NUMBER_COMMIT_MS = 2000;
const NUMBER_MAX = 5;

type UiStore = StoreApi<UiState>;

interface UiState {
  /** The focused (or last focused) list position. */
  cur: number;
  /** The position the pane describes: `cur` once the keys rest, so a key press re-renders two cells, not the pane. */
  pane: number;
  zone: Zone;
  digits: string;
  /** No channel has the typed number. */
  missing?: string;
}

/** Stable identity for a list of keys that did not change. */
function useKeys(keys: string[]): string[] {
  const ref = useRef(keys);
  if (ref.current.join('\n') !== keys.join('\n')) ref.current = keys;
  return ref.current;
}

export default function Live({ saved, save }: ScreenProps<Params, LiveSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const data = useLiveData();
  const showAdult = useSettings((s) => s.showAdult);
  const entries = useUser((s) => s.entries);
  const favs = useKeys(useMemo(() => favouriteKeys(), [entries]));
  const recent = useKeys(useMemo(() => recentKeys(entries), [entries]));
  const all = useMemo(() => allRows(data.sources, showAdult), [data.sources, showAdult]);
  const rail = useMemo(
    () =>
      buildRail(data.sources, all, favs, recent, { favourites: t.favourites, recent: t.recent, all: t.allChannels }),
    [data.sources, all, favs, recent, t],
  );

  // ── The rail entry: what the user chose (saved, or last this session), else Favourites, else the first source ──
  const [chosen, setChosen] = useState<string | undefined>(() => saved?.rail ?? liveChoice.getState().railId);
  const entry =
    rail.find((e) => e.id === chosen) ?? rail.find((e) => e.kind === 'fav') ?? rail.find((e) => e.kind === 'all');
  const railId = entry?.id;
  useEffect(() => {
    if (railId) liveChoice.setState({ railId });
  }, [railId]);
  const rows = useMemo(() => rowsFor(entry, all, favs, recent), [entry, all, favs, recent]);

  // ── Per-screen state: one focused position per list (two cells re-render per key press) ──
  const ui = useState(() =>
    createStore<UiState>(() => ({
      cur: saved?.pos ?? 0,
      pane: saved?.pos ?? 0,
      zone: saved?.zone ?? 'list',
      digits: '',
    })),
  )[0];
  // The pane follows the focus after a rest, in a commit of its own.
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const off = ui.subscribe((st, prev) => {
      if (st.cur === prev.cur) return;
      if (timer !== undefined) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        if (ui.getState().pane !== ui.getState().cur) ui.setState({ pane: ui.getState().cur });
      }, motion.imageRestMs);
    });
    return () => {
      off();
      if (timer !== undefined) clearTimeout(timer);
    };
  }, [ui]);
  const listFocus = useMemo(() => createListFocus('live-ch'), []);
  const railFocus = useMemo(() => createListFocus('live-rail'), []);
  const guides = useRef(new Map<string, Guide>());
  guides.current.clear();
  for (const d of data.sources) if (d.guide) guides.current.set(d.source.entry.id, d.guide);
  const epg = useMemo(() => createEpgBatcher((sid) => guides.current.get(sid)), []);
  useEffect(() => () => epg.dispose(), [epg]);
  const guideCount = data.sources.filter((d) => d.guide).length;
  // A guide arrived: every mounted row asks again.
  useEffect(() => {
    epg.reset();
  }, [epg, guideCount]);

  const latest = useRef({ rows, rail, all, entry });
  latest.current = { rows, rail, all, entry };

  // ── Rail: the focused entry applies after 200 ms of rest; OK applies it now and moves to the list ──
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
      setChosen(id);
    },
    [ui, listFocus],
  );
  const onRailFocus = useCallback(
    (e: RailEntry) => {
      ui.setState({ zone: 'rail' });
      if (restTimer.current !== undefined) clearTimeout(restTimer.current);
      restTimer.current = setTimeout(() => apply(e.id), motion.railRestMs);
    },
    [ui, apply],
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
  const play = useCallback(
    (row: LiveRow, list: readonly LiveRow[]) => {
      const s = player.getState();
      const p = s.playing;
      if (p && p.kind === 'channel' && !p.catchup && p.userKey === row.key && !s.failure) {
        toFull();
        return;
      }
      player.setZapList(list.map((r) => ({ source: r.source, channel: r.channel })));
      if (u.stacked) toFull();
      void player.playChannel(row.source, row.channel).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'live') toast(pt[out.message], 'error');
      });
    },
    [toFull, u.stacked, pt],
  );
  const onPressRow = useCallback((row: LiveRow) => play(row, latest.current.rows), [play]);
  const onFocusRow = useCallback(
    (_row: LiveRow, pos: number) => {
      ui.setState({ cur: pos, zone: 'list' });
    },
    [ui],
  );
  const onListExit = useCallback(
    (dir: string) => {
      if (dir === 'left' && !u.stacked) {
        focusRail();
        return true;
      }
      if (dir === 'right' && !u.stacked && doesFocusableExist('live-watch')) {
        void setFocus('live-watch');
        return true;
      }
      return false;
    },
    [focusRail, u.stacked],
  );
  const toggleFav = useCallback((row: LiveRow) => {
    const c = row.channel;
    user.toggleFavourite(row.key, {
      channel: {
        sourceId: row.source.entry.id,
        id: c.id,
        name: c.name,
        ...(c.logo ? { logo: c.logo } : {}),
        ...(c.number !== undefined ? { number: c.number } : {}),
      },
    });
  }, []);

  // A phone shows no video here (the player is full screen): coming back from it stops the stream.
  useEffect(() => {
    if (!u.stacked) return;
    const p = player.getState();
    if (p.playing || p.working) void player.stop();
  }, []);

  // CH± (or a number) opened another channel of this list: the list follows it.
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

  // ── Number entry: digits, then OK or 2 s of rest ──
  const findNumber = useCallback((n: number) => {
    const { rows: shown, all: a, entry: e } = latest.current;
    return findByNumber(n, shown, a, e?.sourceId ?? shown[0]?.source.entry.id);
  }, []);
  const digitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clearDigits = useCallback(() => {
    if (digitTimer.current !== undefined) clearTimeout(digitTimer.current);
    digitTimer.current = undefined;
    ui.setState({ digits: '' });
  }, [ui]);
  useEffect(() => clearDigits, [clearDigits]);
  const commitDigits = useCallback(() => {
    const d = ui.getState().digits;
    clearDigits();
    if (!d) return;
    const { rows: shown, all: a } = latest.current;
    const row = findNumber(Number(d));
    if (!row) {
      ui.setState({ missing: d });
      setTimeout(() => {
        if (ui.getState().missing === d) ui.setState({ missing: undefined });
      }, 1500);
      return;
    }
    const inList = shown.indexOf(row);
    if (inList >= 0) {
      ui.setState({ cur: inList });
      focusList(inList);
    }
    play(row, inList >= 0 ? shown : (a.bySource.get(row.source.entry.id) ?? [row]));
  }, [ui, clearDigits, focusList, play, findNumber]);
  const commit = useRef(commitDigits);
  commit.current = commitDigits;
  useKey((e) => {
    if (e.type !== 'down') return false;
    const s = ui.getState();
    if (e.key.length === 1 && e.key >= '0' && e.key <= '9') {
      if (!latest.current.all.rows.length) return false;
      if (!s.digits && e.key === '0') return true;
      if (s.digits.length < NUMBER_MAX) ui.setState({ digits: s.digits + e.key, missing: undefined });
      if (digitTimer.current !== undefined) clearTimeout(digitTimer.current);
      digitTimer.current = setTimeout(() => commit.current(), NUMBER_COMMIT_MS);
      return true;
    }
    if (e.key === 'ok' && s.digits) {
      if (!e.repeat) commitDigits();
      return true;
    }
    if (e.key === 'guide' && !e.repeat) {
      leave();
      nav.push('guide');
      return true;
    }
    return false;
  });

  // ── Back: digits, an opening stream, the pane, the list, then the shell (menu, exit) ──
  useBack(() => {
    const s = ui.getState();
    if (s.digits) {
      clearDigits();
      return true;
    }
    const p = player.getState();
    if (p.working && p.playing?.kind === 'channel') {
      void player.stop();
      return true;
    }
    if (u.stacked) return false;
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
        player.setZapList(latest.current.rows.map((r) => ({ source: r.source, channel: r.channel })));
      }
      if (saved?.zone === 'rail' && !u.stacked) {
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

  // ── Render ──
  const sz = sizes(u);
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
      <ChannelCell row={item} pos={pos} focused={focused} epg={epg} described={ui} />
    ),
    [epg, ui],
  );
  const renderStar = useCallback((row: LiveRow) => <StarButton row={row} onStar={toggleFav} />, [toggleFav]);

  if (!data.loaded || !rail.length) {
    return (
      <EmptyLive
        loading={!data.loaded}
        title={t.title}
        emptyTitle={t.emptyTitle}
        emptyBody={t.emptyBody}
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
  const list = rows.length ? (
    <FocusList
      key={railId}
      items={rows}
      itemHeight={sz.row + cellPad(u)}
      focus={listFocus}
      inset={u.stacked ? 16 : u.px(24)}
      renderCell={renderRow}
      onPress={onPressRow}
      onFocusItem={onFocusRow}
      onExit={onListExit}
      testID="live-list"
      {...(u.stacked ? { renderAside: renderStar } : {})}
      {...(firstPos.current && firstPos.current.rail === railId ? { initialIndex: firstPos.current.pos } : {})}
    />
  ) : (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.stacked ? 16 : u.px(44), paddingTop: u.px(24) }}>
      {t.emptyGroup}
    </Text>
  );
  const count = plural(rows.length, lang, t.channels);

  if (u.stacked) {
    return (
      <View
        style={{ flex: 1, backgroundColor: color.ink, paddingTop: frame.top, paddingBottom: frame.bottom }}
        testID="screen-live"
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 16,
            paddingTop: 16,
            paddingBottom: 8,
          }}
        >
          <View style={{ flex: 1 }}>
            <Text variant="title" accessibilityRole="header">
              {t.title}
            </Text>
            <Text variant="caption" tone="ash">
              {count}
            </Text>
          </View>
          <Button
            label={entry?.label ?? t.group}
            focusKey="live-group"
            onPress={() => setSheet(true)}
            testID="live-group"
          />
          {/* Phones have no Guide tab: it opens from here. */}
          <View style={{ marginLeft: 8 }}>
            <IconButton
              icon="guide"
              label={t.guide}
              focusKey="live-guide"
              testID="live-guide"
              onPress={() => {
                leave();
                nav.push('guide');
              }}
            />
          </View>
        </View>
        <View style={{ flex: 1 }}>{list}</View>
        <Overlay ui={ui} t={t} u={u} find={findNumber} />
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
              {entry?.label ?? t.title}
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
        left={frame.rail + sz.rail + sz.list}
        onWatch={onPressRow}
        onFav={toggleFav}
        onBackToList={focusList}
      />
      <Overlay ui={ui} t={t} u={u} find={findNumber} />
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
  left,
  onWatch,
  onFav,
  onBackToList,
}: {
  ui: UiStore;
  rows: readonly LiveRow[];
  t: LiveStrings;
  u: Ui;
  guides: ReadonlyMap<string, Guide>;
  top: number;
  /** Where the pane starts, from the app's left edge (the preview box is in app coordinates). */
  left: number;
  onWatch(row: LiveRow): void;
  onFav(row: LiveRow): void;
  onBackToList(pos?: number): boolean;
}): ReactElement {
  const lang = useLang();
  const pt = useStrings(playStrings);
  const at = useStore(ui, (s) => s.pane);
  const zone = useStore(ui, (s) => s.zone);
  const playing = usePlay((s) => s.playing);
  const working = usePlay((s) => s.working);
  const failure = usePlay((s) => s.failure);
  // The stream broke while playing (the account's slot taken by another window, a network drop).
  const dropped = usePlayback((s) => (s.status === 'failed' ? s.failure?.reason : undefined));
  const now = useNow();
  const playingKey = playing && playing.kind === 'channel' ? playing.userKey : undefined;
  // Once per list or channel, not per key press.
  const playingRow = useMemo(
    () => (playingKey ? rows.find((r) => r.key === playingKey) : undefined),
    [rows, playingKey],
  );
  // The focus moves a key press ahead of `at` (see UiState.pane): the pane never re-renders with it.
  const row = zone === 'rail' && playingRow ? playingRow : rows[at];
  const fav = useUser((s) => (row ? !!s.entries[row.key]?.fav : false));
  const onAirKey = playing && playing.kind === 'channel' ? playing.userKey : undefined;
  const broken = !working && !!playing && !!dropped;
  const video = !!playing && (working || !failure) && !broken;
  // Why the described channel stopped, if it did: what the controller kept, or what broke while it played.
  const stopped = !row
    ? undefined
    : failure && failure.item && failure.item.userKey === row.key
      ? failure.message
      : broken && playingKey === row.key
        ? dropped
        : undefined;
  const nn = row ? nowNextOf(guides.get(row.source.entry.id), row.channel.id, now) : null;
  const p = nn && nn.now && nn.now.end > now ? nn.now : undefined;
  const onAir = p && p.start <= now ? p : undefined;
  const next = onAir ? nn?.next : p;
  const isPlaying = !!row && onAirKey === row.key && !(playing && playing.kind === 'channel' && playing.catchup);
  const gap = u.px(16);
  // Left from Watch goes back to the list; Up and Down stay.
  const watchArrow = useCallback((dir: string) => (dir === 'left' ? !onBackToList() : dir === 'right'), [onBackToList]);
  const favArrow = useCallback((dir: string) => dir === 'left', []);
  // The preview: 16:9 under the clock. Ink everywhere else; the hole shows the video, or the channel's logo on stone.
  const side = u.px(56),
    paneW = u.width - left;
  const pvW = paneW - side - u.gutter,
    pvH = Math.round((pvW * 9) / 16),
    pvTop = top + u.px(112);
  useVideoBox(video ? { left: left + side, top: pvTop, width: pvW, height: pvH } : undefined);
  const ink = { position: 'absolute' as const, backgroundColor: color.ink };
  return (
    <View style={{ flex: 1 }} testID="live-pane">
      <View style={[ink, { left: 0, right: 0, top: 0, height: pvTop }]} />
      <View style={[ink, { left: 0, width: side, top: pvTop, height: pvH }]} />
      <View style={[ink, { right: 0, width: u.gutter, top: pvTop, height: pvH }]} />
      <View style={[ink, { left: 0, right: 0, top: pvTop + pvH, bottom: 0 }]} />
      {!video && row ? (
        <View
          style={{
            position: 'absolute',
            left: side,
            top: pvTop,
            width: pvW,
            height: pvH,
            borderRadius: u.radius.poster,
            backgroundColor: color.stone,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(220)} height={u.px(132)} />
        </View>
      ) : null}
      {video && playingRow && row && playingRow.key !== row.key ? (
        // The preview shows another channel than the one described below it: say which.
        <View
          style={{
            position: 'absolute',
            left: side + u.px(20),
            top: pvTop + pvH - u.px(20) - u.chip,
            height: u.chip,
            paddingHorizontal: u.px(14),
            borderRadius: u.radius.pill,
            backgroundColor: scrim(0.8),
            justifyContent: 'center',
          }}
          testID="live-preview-caption"
        >
          <Text variant="caption" numberOfLines={1}>{`${playingRow.num}   ${playingRow.channel.name}`}</Text>
        </View>
      ) : null}
      <Text variant="heading" tone="bone" style={{ position: 'absolute', top: top + u.px(48), right: u.gutter }}>
        {formatTime(now, lang)}
      </Text>
      {row ? (
        <View style={{ position: 'absolute', left: side, right: u.gutter, top: pvTop + pvH + u.px(28) }}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
            <Text variant="heading" tone="ash" style={{ marginRight: gap }}>
              {String(row.num)}
            </Text>
            <Text variant="heading" numberOfLines={1} style={{ flex: 1 }}>
              {row.channel.name}
            </Text>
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
              {nn === null ? t.noGuide : ''}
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
          {isPlaying && working ? (
            <Text variant="body" tone="ash" style={{ marginTop: u.px(18) }}>
              {t.opening.replace('{name}', row.channel.name)}
            </Text>
          ) : null}
          {stopped ? (
            <Text variant="body" tone="ember" style={{ marginTop: u.px(18) }} testID="live-failure">
              {pt[stopped]}
            </Text>
          ) : null}
          <FocusGroup focusKey="live-pane-actions" style={{ flexDirection: 'row', marginTop: u.px(28) }}>
            <Button
              primary
              icon="play"
              label={isPlaying ? t.fullScreen : t.watch}
              focusKey="live-watch"
              testID="live-watch"
              onPress={() => onWatch(row)}
              onFocus={() => ui.setState({ zone: 'pane' })}
              onArrow={watchArrow}
            />
            <View style={{ width: gap }} />
            <Button
              icon={fav ? 'star-on' : 'star'}
              label={fav ? t.removeFavourite : t.addFavourite}
              focusKey="live-fav"
              testID="live-fav"
              onPress={() => onFav(row)}
              onFocus={() => ui.setState({ zone: 'pane' })}
              onArrow={favArrow}
            />
          </FocusGroup>
        </View>
      ) : null}
    </View>
  );
}

/** Typed digits and the channel they match, or the channel CH± is about to open. */
function Overlay({
  ui,
  t,
  u,
  find,
}: {
  ui: UiStore;
  t: LiveStrings;
  u: Ui;
  find(n: number): LiveRow | undefined;
}): ReactElement | null {
  const digits = useStore(ui, (s) => s.digits);
  const missing = useStore(ui, (s) => s.missing);
  const zapping = usePlay((s) => s.zapping);
  let big = '',
    name = '';
  if (digits) {
    big = digits;
    const row = find(Number(digits));
    name = row ? row.channel.name : '';
  } else if (missing) {
    big = missing;
    name = t.noNumber.replace('{n}', missing);
  } else if (zapping) {
    big = zapping.channel.number !== undefined ? String(zapping.channel.number) : '';
    name = zapping.channel.name;
  } else return null;
  return (
    <View
      style={{
        position: 'absolute',
        top: u.stacked ? 72 : u.px(48),
        right: u.stacked ? 16 : u.gutter,
        minWidth: u.stacked ? 120 : u.px(260),
        alignItems: 'flex-end',
        paddingVertical: u.stacked ? 10 : u.px(20),
        paddingHorizontal: u.stacked ? 16 : u.px(32),
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
        zIndex: 20,
      }}
      testID="live-number"
    >
      {big ? <Text variant="display">{big}</Text> : null}
      <Text
        variant="body"
        tone={missing && !digits ? 'ember' : 'ash'}
        numberOfLines={1}
        style={{ maxWidth: u.stacked ? 220 : u.px(520) }}
      >
        {name}
      </Text>
    </View>
  );
}
