// Live TV. A tap or OK on a channel plays it in the preview; on the playing one (or the preview, or ⤢) it goes full
// screen with the same stream, and Back comes back to the preview. Focus, scrolling, sheets and typing never open a
// stream. CH± zaps through the play controller (the shell routes them); digits pick a channel by number, '0' the
// previous one; Info shows the channel's schedule.
// Wide: the rail (Search, Favourites, Recent, each source and its groups), the channel list, and a pane with the
// preview at its top (the one VideoSurface sits behind this transparent screen in the box the screen names; ink around
// it). Phones: the preview at the top while a channel plays, one header line (Channels | Guide as icons, the category
// pill, 🔍), the last channel while nothing plays, and the list with ⓘ for each channel's schedule.
// Search (🔍 on phones, the rail's first entry on wide screens) finds channels of every category and programmes of the
// guide: channels, then programmes on now (a press plays them here), then later ones (a press opens their channel's
// schedule at them), then "Search everywhere".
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
  Progress,
  Text,
  TextField,
  atRest,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  media,
  motion,
  scrim,
  setFocus,
  toast,
  veil,
  type GridCellArgs,
  type Ui,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { createSearchRunner, programmeQuery, searchProgrammes } from '../search/model';
import { liveSearch, nowSec, startLive, useLive, useNow } from './data';
import {
  LIVE_CHANNELS,
  commonTag,
  createEpgBatcher,
  createNumberEntry,
  findByNumber,
  isRow,
  liveSearchItems,
  matchChannels,
  minutesLeft,
  nowNextOf,
  progressOf,
  rowOf,
  type ChannelMatch,
  type LiveItem,
  type LiveRow,
  type RailEntry,
} from './model';
import {
  BAR_H,
  ChannelCell,
  ChannelName,
  EmptyLive,
  FadeIn,
  GroupSheet,
  HitCell,
  LiveBar,
  LiveSkeleton,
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
  type Preview,
} from './parts';
import { Schedule } from './Schedule';
import { strings, type LiveStrings } from './strings';

interface LiveSaved {
  rail?: string;
  pos?: number;
  zone?: Zone;
  /** The search's text while it was open. */
  q?: string;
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

type Programmes = Awaited<ReturnType<typeof searchProgrammes>>;
const NO_PROGS: Programmes = { onNow: [], later: [] };
const NO_MATCH: readonly ChannelMatch[] = [];
const NO_ITEMS: readonly LiveItem[] = [];
/** The rail's search entry (wide screens): Live's own, never stored as the rail choice the Guide reads. */
const SEARCH = 'search';
const FIELD = 'live-q';

export default function Live({ saved, save }: ScreenProps<Params, LiveSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const { data, all, rail, entry, rows, recent, choose } = useLive(saved?.rail === SEARCH ? undefined : saved?.rail);
  const railId = entry?.id;
  const sz = sizes(u);

  // ── Search: the field's text (undefined: closed), the query after the rest, the guide's answer ──
  const [text, setText] = useState<string | undefined>(() =>
    saved?.q !== undefined || saved?.rail === SEARCH ? (saved?.q ?? '') : liveSearch.getState().open ? '' : undefined,
  );
  // The keyboard opens with a field the user just opened (here or by the Guide's 🔍), not with one shown again.
  const [typing, setTyping] = useState(() => saved?.q === undefined && text !== undefined);
  useEffect(() => {
    if (liveSearch.getState().open) liveSearch.setState({ open: false });
  }, []);
  const searching = text !== undefined;
  const textNow = useRef(text);
  textNow.current = text;
  const [query, setQuery] = useState(() => (text ?? '').trim());
  const [progs, setProgs] = useState<{ q: string; v: Programmes } | undefined>(undefined);
  const source = useRef({ data, all });
  source.current = { data, all };
  const runner = useMemo(
    () =>
      createSearchRunner<Programmes>({
        run: (q, signal) =>
          programmeQuery(q)
            ? searchProgrammes(source.current.data.sources, source.current.all, q, nowSec(), signal)
            : Promise.resolve(NO_PROGS),
        onQuery: setQuery,
        onResult: (q, out) => setProgs({ q, v: 'value' in out ? out.value : NO_PROGS }),
      }),
    [],
  );
  useEffect(() => () => runner.dispose(), [runner]);
  // A guide arrived or the channels changed (and the screen came back with a search): searched again.
  const guides = data.sources.map((d) => (d.guide === undefined ? 'u' : d.guide ? 'g' : 'n')).join('');
  useEffect(() => {
    const q = textNow.current?.trim();
    if (q) runner.now(q);
  }, [guides, all, runner]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
    },
    [runner],
  );
  const asked = searching && !!query;
  const channelHits = useMemo(
    () => (asked ? matchChannels(all.rows, query, LIVE_CHANNELS) : NO_MATCH),
    [asked, all.rows, query],
  );
  const guideAsked = asked && programmeQuery(query) && data.sources.some((d) => d.guide !== null);
  const found = guideAsked && progs && progs.q === query ? progs.v : undefined;
  const items: readonly LiveItem[] = useMemo(
    () => (asked ? liveSearchItems(channelHits, found, query) : searching && !u.stacked ? NO_ITEMS : rows),
    [asked, channelHits, found, query, searching, u.stacked, rows],
  );
  /** The channels the list shows: what CH± walks after a press on one of them. */
  const shownRows = useMemo(() => (asked ? channelHits.map((m) => m.row) : rows), [asked, channelHits, rows]);
  const onNowRows = useMemo(() => (found ? found.onNow.map((h) => h.row) : []), [found]);
  const noMatch =
    asked && !channelHits.length && (!guideAsked || (!!found && !found.onNow.length && !found.later.length));
  const tag = useMemo(() => !commonTag(shownRows), [shownRows]);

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
  const guideMap = useRef(new Map<string, Guide | null | undefined>());
  guideMap.current.clear();
  for (const d of data.sources) guideMap.current.set(d.source.entry.id, d.guide);
  const epg = useMemo(() => createEpgBatcher((sid) => guideMap.current.get(sid)), []);
  useEffect(() => () => epg.dispose(), [epg]);
  // A guide arrived (or the lists changed): every mounted row reads it again, keeping its line until then.
  useEffect(() => {
    epg.refresh();
  }, [epg, data.sources]);

  // ── Rail (wide): Search, then the entries of useLive ──
  const railItems = useMemo(
    () =>
      u.stacked ? rail : [{ id: SEARCH, kind: 'search', label: t.railSearch, count: 0 } as RailEntry].concat(rail),
    [u.stacked, rail, t],
  );
  const chosenId = searching && !u.stacked ? SEARCH : railId;

  const latest = useRef({ rows: shownRows, rail: railItems, all, entry, items, onNowRows, chosenId, shown: false });
  // `shown`: the rail and the list are on screen (there are channels).
  latest.current = { rows: shownRows, rail: railItems, all, entry, items, onNowRows, chosenId, shown: rail.length > 0 };

  const reset = useCallback(() => {
    ui.setState({ cur: 0 });
    listFocus.setState({ focused: -1 });
  }, [ui, listFocus]);
  const openSearch = useCallback(() => {
    if (textNow.current !== undefined) return;
    reset();
    setTyping(true);
    setText('');
  }, [reset]);
  const closeSearch = useCallback(() => {
    if (textNow.current === undefined) return;
    reset();
    setText(undefined);
    runner.now('');
  }, [reset, runner]);

  // ── Rail: the focused entry applies once it rests; OK applies it now and moves to the list (or the field) ──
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
      if (id === SEARCH) {
        openSearch();
        return;
      }
      if (textNow.current !== undefined) closeSearch();
      else if (latest.current.entry?.id !== id) reset();
      choose(id);
    },
    [openSearch, closeSearch, reset, choose],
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
      const n = latest.current.items.length;
      if (!n) return false;
      listFocus.want(Math.min(n - 1, Math.max(0, pos ?? ui.getState().cur)));
      return true;
    },
    [listFocus, ui],
  );
  const focusRail = useCallback(() => {
    const at = latest.current.rail.findIndex((e) => e.id === latest.current.chosenId);
    railFocus.want(Math.max(0, at));
  }, [railFocus]);
  const onRailPress = useCallback(
    (e: RailEntry) => {
      const same = e.id === latest.current.chosenId;
      apply(e.id);
      // After the new list (or the field) mounted.
      requestAnimationFrame(() => {
        if (e.id === SEARCH) void setFocus(FIELD);
        else focusList(same ? undefined : 0);
      });
    },
    [apply, focusList],
  );
  const onRailExit = useCallback(
    (dir: string) => {
      if (dir !== 'right') return false;
      if (latest.current.chosenId !== SEARCH) return focusList();
      void setFocus(FIELD);
      return true;
    },
    [focusList],
  );

  // ── Play ──
  const leave = useCallback(() => {
    const s = ui.getState();
    const q = textNow.current;
    save({
      ...(latest.current.chosenId ? { rail: latest.current.chosenId } : {}),
      pos: s.cur,
      zone: s.zone === 'rail' ? 'rail' : 'list',
      ...(q !== undefined ? { q } : {}),
    });
  }, [save, ui]);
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
  /** The list CH± walks after `row` opened: the channels shown, else the programmes on now, else the row alone. */
  const listFor = useCallback((row: LiveRow): readonly LiveRow[] => {
    const { rows: shown, onNowRows: onNow } = latest.current;
    return shown.indexOf(row) >= 0 ? shown : onNow.indexOf(row) >= 0 ? onNow : [row];
  }, []);

  // ── Schedule: Info on a row, ⓘ, the pane's Schedule button, a programme found for later ──
  const [schedule, setSchedule] = useState<{ row: LiveRow; at?: number } | undefined>(undefined);
  const onWatch = useCallback(
    (row: LiveRow, catchup?: Programme) => {
      setSchedule(undefined);
      play(row, listFor(row), catchup);
    },
    [play, listFor],
  );
  const onPressItem = useCallback(
    (item: LiveItem) => {
      if (isRow(item)) play(item, latest.current.rows);
      else if ('hit' in item) {
        const p = item.hit.programme;
        if (p.start <= nowSec()) play(item.hit.row, latest.current.onNowRows);
        else setSchedule({ row: item.hit.row, at: p.start });
      } else nav.reset('search', { q: item.everywhere });
    },
    [play],
  );
  const onFocusRow = useCallback(
    (_item: LiveItem, pos: number) => {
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
        const at = latest.current.items.findIndex((x) => rowOf(x)?.key === p.userKey);
        if (at >= 0 && at !== ui.getState().cur) focusList(at);
      }),
    [ui, focusList],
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
          const { rows: shown, all: a, items: listed } = latest.current;
          const inList = listed.indexOf(row);
          if (inList >= 0) {
            ui.setState({ cur: inList });
            focusList(inList);
          }
          play(row, shown.indexOf(row) >= 0 ? shown : (a.bySource.get(row.source.entry.id) ?? [row]));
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
      // While the search is open digits are text.
      if (!latest.current.all.rows.length || textNow.current !== undefined) return false;
      if (!e.repeat) numbers.digit(e.key);
      return true;
    }
    if (e.key === 'ok' && numbers.store.getState().digits) {
      if (!e.repeat) numbers.ok();
      return true;
    }
    if (e.key === 'info' && !e.repeat) {
      const s = ui.getState();
      const row = s.zone === 'rail' ? undefined : rowOf(latest.current.items[s.zone === 'pane' ? s.pane : s.cur]);
      if (!row) return false;
      setSchedule({ row });
      return true;
    }
    if (e.key === 'guide' && !e.repeat) {
      leave();
      nav.reset('guide');
      return true;
    }
    return false;
  });

  // ── Back: digits, the search (phones), an opening stream, the preview (phones), the field, the pane, the list,
  //    then the shell ──
  useBack(() => {
    if (numbers.clear()) return true;
    if (u.stacked && textNow.current !== undefined) {
      closeSearch();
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
    if (getCurrentFocusKey() === FIELD) {
      focusRail();
      return true;
    }
    if (s.zone === 'pane') return focusList();
    if (s.zone === 'list' && latest.current.shown) {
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
      if (latest.current.chosenId === SEARCH && !latest.current.items.length) {
        void setFocus(FIELD);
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
  const chosenStore = useState(() => createStore<{ id?: string }>(() => ({ id: chosenId })))[0];
  useEffect(() => {
    chosenStore.setState({ id: chosenId });
  }, [chosenStore, chosenId]);
  const renderRail = useCallback(
    ({ item, focused }: GridCellArgs<RailEntry>) => <RailCell entry={item} focused={focused} chosen={chosenStore} />,
    [chosenStore],
  );
  const renderRow = useCallback(
    ({ item, pos, focused }: GridCellArgs<LiveItem>) =>
      isRow(item) ? (
        <ChannelCell row={item} pos={pos} focused={focused} epg={epg} described={ui} tag={tag} />
      ) : 'hit' in item ? (
        <HitCell hit={item.hit} pos={pos} focused={focused} />
      ) : (
        <Everywhere q={item.everywhere} focused={focused} u={u} t={t} />
      ),
    [epg, ui, tag, u, t],
  );
  const renderInfo = useCallback(
    (item: LiveItem, pos: number) =>
      isRow(item) ? (
        <IconButton
          icon="info"
          label={t.programmes}
          size={44}
          focusable={false}
          onPress={() => setSchedule({ row: item })}
          testID={`live-info-${pos}`}
        />
      ) : null,
    [t],
  );
  const failedSource = useSources((s) => s.entries.find((e) => e.enabled && s.failed[e.id])?.name);
  // The list replaces its skeleton with a fade; a list that was there already (Back) shows at once.
  const skeleton = useRef(false);

  if (!data.loaded) {
    skeleton.current = true;
    return <LiveSkeleton testID="screen-live" />;
  }
  if (!rail.length) {
    const hidden = data.sources.find((d) => d.channels.length && !all.bySource.get(d.source.entry.id)?.length);
    return (
      <EmptyLive
        icon="live"
        title={t.emptyTitle}
        body={
          hidden
            ? t.allHidden.replace('{source}', hidden.source.entry.name)
            : failedSource
              ? t.syncFailedEmpty.replace('{source}', failedSource)
              : t.emptyBody
        }
        addSource={t.addSource}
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
      key={`${railId}|${asked ? 'q' : ''}`}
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
      {...(!searching && firstPos.current && firstPos.current.rail === railId
        ? { initialIndex: firstPos.current.pos }
        : {})}
    />
  ) : searching ? null : (
    <Text variant="body" tone="ash" style={{ paddingHorizontal: u.stacked ? 16 : u.px(44), paddingTop: u.px(24) }}>
      {t.emptyGroup}
    </Text>
  );
  const shown = <FadeIn on={skeleton.current}>{list}</FadeIn>;
  const field = searching ? (
    <TextField
      label={t.searchLive}
      hideLabel
      value={text}
      onChangeText={onChangeText}
      placeholder={t.searchLive}
      autoFocus={u.stacked && typing}
      returnKeyType="done"
      focusKey={u.stacked ? 'live-filter' : FIELD}
      testID={u.stacked ? 'live-filter' : FIELD}
    />
  ) : null;
  const none = noMatch ? (
    <Text
      variant="body"
      tone="ash"
      style={u.stacked ? { paddingHorizontal: 16, marginBottom: 8 } : undefined}
      testID="live-no-match"
    >
      {t.noLiveMatch.replace('{q}', query)}
    </Text>
  ) : null;
  const scheduleSheet = schedule ? (
    <Schedule
      row={schedule.row}
      guide={guideMap.current.get(schedule.row.source.entry.id)}
      {...(schedule.at !== undefined ? { at: schedule.at } : {})}
      playing={preview.playingKey === schedule.row.key && preview.video}
      onWatch={onWatch}
      onClose={() => setSchedule(undefined)}
    />
  ) : null;

  if (u.stacked) {
    const resume = !preview.item && !searching && recent[0] ? all.byKey.get(recent[0]) : undefined;
    return (
      <View style={{ flex: 1 }} testID="screen-live">
        <View style={{ height: frame.top, backgroundColor: color.ink }} />
        <MiniPlayer preview={preview} byKey={all.byKey} onFull={toFull} testID="live-preview" />
        <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: frame.bottom }}>
          {searching ? (
            <View style={{ height: BAR_H, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16 }}>
              {/* The field's own bottom margin hangs below the line. */}
              <View style={{ flex: 1, height: u.button, marginRight: 8 }}>{field}</View>
              <IconButton icon="close" label={t.closeSearch} onPress={closeSearch} testID="live-search" />
            </View>
          ) : (
            <LiveBar
              view="live"
              onView={() => {
                leave();
                nav.reset('guide');
              }}
              category={rail.length > 1 ? label : undefined}
              count={rows.length}
              onCategories={() => setSheet(true)}
              onSearch={openSearch}
              prefix="live"
            />
          )}
          {none}
          {resume ? <ResumeCard row={resume} onPress={(r) => play(r, rows.indexOf(r) >= 0 ? rows : [r])} /> : null}
          <View style={{ flex: 1 }}>{shown}</View>
        </View>
        <NumberOverlay entry={numbers} find={findNumber} top={frame.top + 8} />
        {sheet ? <GroupSheet entries={rail} selected={railId} onPick={onPick} onClose={() => setSheet(false)} /> : null}
        {scheduleSheet}
      </View>
    );
  }

  const count = plural(rows.length, lang, t.channels);
  return (
    <View style={{ flex: 1, flexDirection: 'row' }} testID="screen-live">
      <View style={{ width: sz.rail + sz.list, flexDirection: 'row', backgroundColor: color.ink }}>
        <FocusGroup
          focusKey="live-rail"
          style={{ width: sz.rail, paddingTop: frame.top + u.px(48) }}
          testID="live-rail"
        >
          <FocusList
            items={railItems}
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
            {searching ? (
              <>
                {field}
                {none}
              </>
            ) : (
              <>
                <Text variant="title" numberOfLines={1} accessibilityRole="header">
                  {label}
                </Text>
                <Text variant="caption" tone="ash">
                  {count}
                </Text>
              </>
            )}
          </View>
          <View style={{ flex: 1 }}>{shown}</View>
        </FocusGroup>
      </View>
      <Pane
        ui={ui}
        items={items}
        t={t}
        u={u}
        guides={guideMap.current}
        top={frame.top}
        box={pane.box}
        side={pane.side}
        preview={preview}
        onWatch={(row) => play(row, listFor(row))}
        onFav={toggleFavourite}
        onSchedule={(row) => setSchedule({ row })}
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

/** "Search everywhere for …": the last line of the search's list. */
function Everywhere({ q, focused, u, t }: { q: string; focused: boolean; u: Ui; t: LiveStrings }): ReactElement {
  return (
    <View
      style={{
        height: sizes(u).row,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.stacked ? 12 : sizes(u).pad,
        borderRadius: sizes(u).radius,
        backgroundColor: focused ? veil(0.12) : 'transparent',
      }}
      testID="live-search-everywhere"
    >
      <Icon name="search" size={u.stacked ? 20 : u.px(28)} color={color.ash} />
      <Text variant="body" numberOfLines={1} style={{ marginLeft: u.stacked ? 12 : u.px(16), flex: 1 }}>
        {t.everywhere.replace('{q}', q)}
      </Text>
    </View>
  );
}

/** The channel the pane describes: the focused row, or the one that plays while the focus is in the rail. */
function Pane({
  ui,
  items,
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
  items: readonly LiveItem[];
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
    () => (playingKey ? items.map(rowOf).find((r) => r?.key === playingKey) : undefined),
    [items, playingKey],
  );
  // The focus moves a key press ahead of `at` (see UiState.pane): the pane never re-renders with it. A programme found
  // by the search describes its channel.
  const row = zone === 'rail' && playingRow ? playingRow : rowOf(items[at]);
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
