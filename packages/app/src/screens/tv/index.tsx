// TV: live channels and their guide on one screen, as ARVIO's TV screen (ui/screens/tv/live/LiveTvScreen.kt).
// Wide (TV, desktop, tablet): a category drawer (LiveDrawerWorkspace, CategorySidebar: Search, Favourites, Recent, each
// source and its groups) that pushes the screen when it opens; on top the focused programme (GuideProgrammeSummary) with
// the preview on the right (MiniPlayerRow's VideoCard); under them the guide (EpgGrid: channel column and programmes).
// Remote: the screen opens on the drawer; OK on a category shows it and goes to its channels, Right goes to them; Left
// or Back on the channel column opens the drawer again; Right goes to the programme on now, Left and Right go programme
// by programme (Left from the first one that can play goes back to the channel), Up and Down keep the time; Back
// returns to the channel. OK on a channel (or on the programme on now) plays it in the preview; on the one that plays
// it goes full screen with the same stream. OK on a past programme the channel keeps plays its catch-up full screen; on
// any other one it shows the channel's schedule at it. A held OK or Menu opens the channel's menu (ChannelContextMenu);
// on a category, the category's. Digits pick a channel by number, FF and RW move the time, Info shows the schedule.
// Phones (ARVIO's touch layout): the categories page (LiveTvGroupHome: Search, the last channel, All, Favourites,
// Recent, then every category), and a category's page under the preview (its channels, or their guide: a finger drags
// the time). Focus, scrolling, the drawer, the menus and typing never open a stream: only OK or a tap on a channel.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { createStore } from 'zustand/vanilla';
import type { DragX, DragXOptions } from '@monktv/platform/types';
import { channelLabel, type Guide, type GuideStatus, type Programme, type Source } from '@monktv/sources';
import { formatNumber, formatTime, plural, useLang, useStrings } from '../../i18n';
import { nav, useBack, useKey, type Params } from '../../nav';
import { player, playStrings } from '../../play';
import { platform } from '../../platform';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { useHintToast } from '../../shell/hints';
import { PinDialog } from '../../shell/Profiles';
import { openSearch, openSettings } from '../../shell/sections';
import { closeGroup, openGroup, profiles, settings, useKids, useSettings, user, useUser } from '../../state';
import { moveName } from '../../state/settings';
import {
  Button,
  Chip,
  Dialog,
  FocusList,
  Icon,
  IconButton,
  Line,
  OnMedia,
  Pressable,
  Progress,
  Pulse,
  Skel,
  SyncNote,
  RingSpace,
  ringRoom,
  Sheet,
  Text,
  TextField,
  atRest,
  color,
  createListFocus,
  doesFocusableExist,
  focusIfLost,
  getCurrentFocusKey,
  media,
  scrim,
  setFocus,
  toast,
  useUi,
  veil,
  revealIndex,
  MotionView,
  useFrom,
  useTo,
} from '../../ui';
import { createSearchRunner, programmeQuery, searchProgrammes } from '../search/model';
import {
  nowSec,
  playsAlready,
  startLive,
  useDescription,
  useGuideFor,
  useGuides,
  useKeptRow,
  useLive,
  useNow,
  useRow,
} from '../live/data';
import {
  GLIDE_STOP,
  atHour,
  clampStart,
  dayStart,
  days,
  glide,
  inSpan,
  kept,
  okAction,
  openingStart,
  programmeAt,
  revealStart,
  shiftStart,
  spanOf,
  windowSec,
} from '../live/grid';
import {
  LIVE_CHANNELS,
  allOf,
  createNumberEntry,
  findByNumber,
  isRow,
  liveRow,
  liveSearchItems,
  minutesLeft,
  progressOf,
  rowsOf,
  searchChannels,
  slots,
  type ChannelMatch,
  type LiveIndex,
  type LiveItem,
  type LiveRow,
  type RailEntry,
  type Rows,
  type SourceLive,
} from '../live/model';
import {
  BAR_H,
  ChannelCell,
  RowCell,
  EmptyLive,
  FadeIn,
  HitCell,
  LogoPlate,
  MiniPlayer,
  NumberOverlay,
  ResumeCard,
  RailCell,
  cellPad,
  fill,
  pe,
  sizes as liveSizes,
  toggleFavourite,
  useMiniBox,
  usePreview,
  type Preview,
} from '../live/parts';
import { Schedule } from '../live/Schedule';
import { strings as liveStrings, type LiveStrings } from '../live/strings';
import {
  GridSkeleton,
  GuideRow,
  NowLine,
  Ruler,
  dayLabel,
  rowKey,
  sizes,
  windowOf,
  type GridState,
  type GridStore,
  type RowCtx,
} from './Epg';
import { strings, type TvStrings } from './strings';

/** `cat`: open on this category's channels (Search). */
type TvParams = Params & { cat?: string };

interface TvSaved {
  /** The category shown. */
  cat?: string;
  pos?: number;
  start?: number;
  time?: number;
  zone?: GridState['zone'];
  /** Wide: the drawer was open. */
  drawer?: boolean;
  /** Phones: a category's page (else the categories), as its guide (else its channel list). */
  page?: boolean;
  guide?: boolean;
}

/** The drawer's first entry: the channel search (ARVIO's SearchEntry). */
const SEARCH = 'search';
const DRAWER = 'tv-cat';
const FIELD = 'tv-q';
/** Where the remote looks for the programme before or after the focused one, around the window. */
const NEAR_SEC = 6 * 3600;

/** Builds without touch (TVs): no drag. */
const noDrag = (_o: DragXOptions): DragX => ({ handlers: {}, scrollStyle: undefined, scrollEnabled: undefined });
const useDragX = platform.useDragX ?? noDrag;

type Menu = { kind: 'channel'; row: LiveRow } | { kind: 'cat'; entry: RailEntry } | undefined;
/** The profile's PIN asked for a locked group: to open it this session, to lock it, or to take its lock off; 'nopin':
 *  the profile has none to ask (ARVIO's LockedGroupPinAction and its missing-PIN dialog). */
type LockAsk = { kind: 'open' | 'lock' | 'unlock'; entry: RailEntry } | { kind: 'nopin' } | undefined;

export default function TvScreen({ params, saved, save, top }: ScreenProps<TvParams, TvSaved>): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const pt = useStrings(playStrings);
  const kids = useKids();
  // A category opened from Search shows its channels.
  const asked = saved ? undefined : params.cat;
  const { data, all, rail, entry, rows, recent, choose } = useLive(saved?.cat ?? asked, true);
  const catId = entry?.id;
  const { guides, epg } = useGuides(data.sources);
  const sz = sizes(u);
  const wide = !u.stacked;

  // ── Layout: the drawer pushes the screen; the timeline keeps its scale and shows less time ──
  const [drawer, setDrawer] = useState(() => wide && (saved?.drawer ?? !asked));
  const [page, setPage] = useState(() => !!saved?.page || !!asked);
  const [asGuide, setAsGuide] = useState(() => !!saved?.guide);
  const left = wide ? frame.rail + (drawer ? sz.drawer : 0) + sz.side : 0;
  const timeline = u.width - left - (wide ? sz.side : 0) - sz.name - 1 - sz.edge;
  const win = windowSec(timeline, sz.ppm);
  const pps = timeline / win;
  const lead = sz.lead / pps;

  const store = useState<GridStore>(() => {
    const now = nowSec();
    const start = clampStart(saved?.start ?? openingStart(now, lead), now, win);
    return createStore<GridState>(() => ({
      start,
      win,
      ...spanOf(start, win),
      pos: saved?.pos ?? 0,
      time: saved?.time ?? now,
      zone: saved?.zone ?? 'ch',
    }));
  })[0];
  useEffect(() => {
    const x = store.getState();
    if (win !== x.win) store.setState({ win, ...spanOf(x.start, win) });
  }, [store, win]);
  const latest = useRef({ rows, guides, rail, catId, all });
  latest.current = { rows, guides, rail, catId, all };
  const list = useRef<LegendListRef>(null);
  const placed = useRef(false);
  const reveal = useCallback((pos: number) => {
    revealIndex(list.current, pos, !placed.current);
    placed.current = true;
  }, []);
  /** A row to focus once it mounts. */
  const wanted = useRef(-1);
  const focusRow = useCallback(
    (pos: number, zone: GridState['zone'] = 'ch') => {
      store.setState({ pos, zone });
      if (doesFocusableExist(rowKey(pos))) {
        wanted.current = -1;
        void setFocus(rowKey(pos));
        return;
      }
      wanted.current = pos;
      reveal(pos);
    },
    [store, reveal],
  );
  /** The row each category was left on (ARVIO's rememberedChannelByCategory). */
  const remembered = useRef(new Map<string, number>());
  /** Where the focus goes in the rows: the row left in this category, else the channel that plays, else the first. */
  const target = useCallback((): number => {
    const { rows: shown, catId: id } = latest.current;
    const r = id ? remembered.current.get(id) : undefined;
    if (r !== undefined && r < shown.length) return r;
    const p = player.getState().playing;
    const at = p && p.kind === 'channel' ? shown.indexOf(p.sourceId, p.channel) : -1;
    return Math.max(0, at);
  }, []);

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
  /** FF and RW: the window moves 30 min, the chosen time with it. */
  const shift = useCallback(
    (steps: number) => {
      const x = store.getState();
      const start = shiftStart(x.start, steps, nowSec(), x.win);
      return moveTo(start, Math.max(start, Math.min(start + x.win - 1, x.time + (start - x.start))));
    },
    [store, moveTo],
  );
  const toNow = useCallback(() => {
    const now = nowSec();
    moveTo(openingStart(now, lead), now);
  }, [moveTo, lead]);
  const progsOf = useCallback((row: LiveRow, from: number, to: number): Programme[] => {
    const g = latest.current.guides.get(row.source.entry.id);
    return windowOf(g, row.channel.id, from, to) ?? [];
  }, []);
  /** Right on a channel: the programme on now (the window shows it). False when the row has none. */
  const enterGuide = useCallback(
    (pos: number): boolean => {
      const row = latest.current.rows.at(pos);
      const now = nowSec();
      if (!row || !progsOf(row, now - NEAR_SEC, now + NEAR_SEC).length) return false;
      const x = store.getState();
      if (now < x.start || now >= x.start + x.win) moveTo(openingStart(now, lead), now);
      else store.setState({ time: now });
      store.setState({ zone: 'epg' });
      return true;
    },
    [store, moveTo, progsOf, lead],
  );
  /** Left or Right in the guide: the programme before or after (the window follows it). Left stops at a past one the
   *  channel does not keep (false: back to the channel); Right at the last one. */
  const step = useCallback(
    (pos: number, dir: 1 | -1): boolean => {
      const row = latest.current.rows.at(pos);
      if (!row) return false;
      const x = store.getState();
      const tt = Math.max(x.start, Math.min(x.start + x.win - 1, x.time));
      const progs = progsOf(row, tt - NEAR_SEC, tt + NEAR_SEC);
      const at = programmeAt(progs, tt);
      const to = at >= 0 ? progs[at + dir] : undefined;
      const now = nowSec();
      if (!to) return dir > 0;
      if (dir < 0 && to.end <= now && !kept(row.channel, to, now)) return false;
      const start = revealStart(to, x.start, now, x.win);
      moveTo(start, Math.max(to.start, start));
      return true;
    },
    [store, moveTo, progsOf],
  );

  // ── The finger: the time follows it sideways, then glides ──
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
    save({
      ...(latest.current.catId ? { cat: latest.current.catId } : {}),
      pos: x.pos,
      start: x.start,
      time: x.time,
      zone: x.zone,
      drawer: false,
      page,
      guide: asGuide,
    });
  }, [save, store, page, asGuide]);
  const full = useCallback(() => {
    leave();
    nav.push('player');
  }, [leave]);
  const [schedule, setSchedule] = useState<{ row: LiveRow; at?: number } | undefined>(undefined);
  /** Plays `row` in the preview, or goes full screen when it plays already (ARVIO's selectChannel); a catch-up full
   *  screen. One open; the newest press wins. */
  const watch = useCallback(
    (row: LiveRow, catchup?: Programme, zap?: Rows) => {
      const here = !catchup && playsAlready(row.key);
      if (here || catchup) full();
      if (here) return;
      const shown = latest.current.rows;
      const list = zap ?? (shown.indexOf(row.source.entry.id, row.channel) >= 0 ? shown : [row]);
      void player.playChannel(row.source, row.channel, { zap: list, catchup }).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'tv') toast(pt[out.message], 'error');
      });
    },
    [full, pt],
  );
  const press = useCallback(
    (pos: number, where: 'ch' | 'epg', p?: Programme) => {
      if (caught.current) return;
      const row = latest.current.rows.at(pos);
      if (!row) return;
      if (wide && drawer) setDrawer(false);
      if (where === 'ch') {
        store.setState({ pos, zone: 'ch' });
        watch(row);
        return;
      }
      const x = store.getState();
      const prog = p ?? progsOf(row, x.time - NEAR_SEC, x.time + NEAR_SEC).find((q) => q.end > x.time);
      if (p) store.setState({ pos, time: Math.max(p.start, x.start) });
      const a = okAction(row.channel, prog, nowSec());
      if ('info' in a) setSchedule({ row, ...(prog ? { at: prog.start } : {}) });
      else watch(row, a.play === 'catchup' ? prog : undefined);
    },
    [store, watch, progsOf, wide, drawer],
  );

  // ── Menus ──
  const [menu, setMenu] = useState<Menu>(undefined);
  const openMenu = useCallback((pos: number) => {
    const row = latest.current.rows.at(pos);
    if (row) setMenu({ kind: 'channel', row });
  }, []);

  // ── The drawer ──
  const drawerFocus = useMemo(() => createListFocus(DRAWER), []);
  const drawerItems = useMemo(
    () => [{ id: SEARCH, kind: 'search', label: lt.railSearch, count: 0 } as RailEntry].concat(rail),
    [rail, lt],
  );
  const [search, setSearch] = useState(false);
  const [lockAsk, setLockAsk] = useState<LockAsk>(undefined);
  /** The profile's PIN for a locked group (none: the dialog that says to set one). */
  const askLock = useCallback((kind: 'open' | 'lock' | 'unlock', e: RailEntry) => {
    setLockAsk(profiles.now().pin ? { kind, entry: e } : { kind: 'nopin' });
  }, []);
  const focusDrawer = useCallback(() => {
    const at = drawerItems.findIndex((e) => e.id === latest.current.catId);
    drawerFocus.want(Math.max(0, at));
  }, [drawerItems, drawerFocus]);
  const openDrawer = useCallback(() => {
    setDrawer(true);
    requestAnimationFrame(focusDrawer);
  }, [focusDrawer]);
  /** Out of the drawer to the channel column: the row left in the category shown, else the one that plays. */
  const toRows = useCallback(() => {
    if (!latest.current.rows.length) return false;
    setDrawer(false);
    const pos = target();
    requestAnimationFrame(() => focusRow(pos));
    return true;
  }, [target, focusRow]);
  const pick = useCallback(
    (e: RailEntry) => {
      if (e.id === SEARCH) {
        setSearch(true);
        return;
      }
      if (e.lock === 'shut') {
        askLock('open', e);
        return;
      }
      const same = e.id === latest.current.catId;
      if (!same) {
        const x = store.getState();
        if (latest.current.catId) remembered.current.set(latest.current.catId, x.pos);
        choose(e.id);
      }
      if (!wide) {
        setPage(true);
        return;
      }
      // After the new rows mounted.
      requestAnimationFrame(toRows);
    },
    [choose, store, toRows, wide, askLock],
  );
  const onDrawerExit = useCallback(
    (dir: string) => {
      if (dir === 'right') return toRows();
      // Left: the app's menu.
      return false;
    },
    [toRows],
  );
  const onCatLong = useCallback((e: RailEntry) => {
    if (e.kind === 'group') setMenu({ kind: 'cat', entry: e });
  }, []);

  // ── Rows: the ring moves between the channel and its programmes, Left opens the drawer ──
  const arrow = useCallback(
    (pos: number, dir: string): boolean => {
      const x = store.getState();
      if (dir === 'left') {
        if (x.zone === 'epg' && step(pos, -1)) return false;
        if (x.zone === 'epg') {
          store.setState({ zone: 'ch' });
          return false;
        }
        if (wide) openDrawer();
        return false;
      }
      if (dir === 'right') {
        if (x.zone === 'ch') enterGuide(pos);
        else step(pos, 1);
        return false;
      }
      return true;
    },
    [store, step, enterGuide, openDrawer, wide],
  );
  const ctx = useMemo<RowCtx>(
    () => ({
      store,
      guides,
      area: { left: left + sz.name + 1, width: timeline },
      pps,
      onFocus: (pos) => {
        if (store.getState().pos !== pos) store.setState({ pos });
        if (latest.current.catId) remembered.current.set(latest.current.catId, pos);
        reveal(pos);
      },
      arrow,
      press,
      menu: openMenu,
      noGuide: () => store.setState({ zone: 'ch' }),
      mounted: (pos) => {
        if (wanted.current === pos) {
          wanted.current = -1;
          void setFocus(rowKey(pos));
        }
      },
    }),
    [store, guides, left, sz.name, timeline, pps, reveal, arrow, press, openMenu],
  );

  // ── Number entry: digits, then OK or 2 s of rest; '0' alone recalls the previous channel ──
  const findNumber = useCallback((n: number) => {
    const { rows: shown, all: a, catId: id } = latest.current;
    const sid = id ? latest.current.rail.find((e) => e.id === id)?.sourceId : undefined;
    return findByNumber(n, shown, a, sid ?? shown.where(0)?.d.source.entry.id);
  }, []);
  const readNumber = useCallback(
    (n: number) => {
      const at = findNumber(n);
      return at ? at.d.list.read(at.pos).then((c) => (c ? liveRow(at.d.source, c) : undefined)) : undefined;
    },
    [findNumber],
  );
  const numbers = useMemo(
    () =>
      createNumberEntry({
        commit: (n) => {
          const found = findNumber(n);
          if (!found) return false;
          const { rows: shown, all: a } = latest.current;
          const sid = found.d.source.entry.id;
          const at = shown.indexAt(sid, found.pos);
          if (at >= 0 && wide) focusRow(at);
          void found.d.list.read(found.pos).then((c) => {
            if (c) watch(liveRow(found.d.source, c), undefined, at >= 0 ? shown : allOf(a, sid));
          });
          return true;
        },
        recall: () => player.recall(),
      }),
    [findNumber, focusRow, watch, wide],
  );
  useEffect(() => () => numbers.dispose(), [numbers]);
  const overlay = !!menu || !!schedule || search || !!lockAsk;
  useKey((e) => {
    if (e.type !== 'down') return false;
    if (e.key.length === 1 && e.key >= '0' && e.key <= '9') {
      if (!latest.current.all.count) return false;
      if (!e.repeat) numbers.digit(e.key);
      return true;
    }
    if (e.key === 'ok' && numbers.store.getState().digits) {
      if (!e.repeat) numbers.ok();
      return true;
    }
    if (e.key === 'ff' || e.key === 'rw') {
      shift(e.key === 'ff' ? 1 : -1);
      return true;
    }
    const cur = getCurrentFocusKey() ?? '';
    const onRow = cur.startsWith('tv-row-');
    if (e.key === 'info' && onRow) {
      const row = latest.current.rows.at(store.getState().pos);
      if (row && !e.repeat) setSchedule({ row });
      return true;
    }
    if (e.key === 'menu' && !e.repeat) {
      if (onRow) {
        openMenu(store.getState().pos);
        return true;
      }
      if (cur.startsWith(`${DRAWER}-`)) {
        const item = drawerItems[Number(cur.slice(DRAWER.length + 1))];
        if (item?.kind === 'group') setMenu({ kind: 'cat', entry: item });
        return true;
      }
    }
    return false;
  }, !overlay);

  // ── Back: digits, the guide's zone, the drawer, then the shell (ARVIO's guideBackAction) ──
  useBack(() => {
    if (numbers.clear()) return true;
    if (!wide) {
      if (page) {
        setPage(false);
        return true;
      }
      return false;
    }
    const cur = getCurrentFocusKey() ?? '';
    if (cur.startsWith('tv-row-')) {
      if (store.getState().zone === 'epg') {
        store.setState({ zone: 'ch' });
        return true;
      }
      openDrawer();
      return true;
    }
    return false;
  }, !overlay);

  // CH± (or a number, or recall) opened another channel of this list: the focus follows it in the channel column.
  useEffect(
    () =>
      player.subscribe((st, prev) => {
        const p = st.playing;
        if (!p || p.kind !== 'channel' || p === prev.playing) return;
        if (!(getCurrentFocusKey() ?? '').startsWith('tv-row-')) return;
        const at = latest.current.rows.indexOf(p.sourceId, p.channel);
        if (at >= 0 && at !== store.getState().pos) focusRow(at);
      }),
    [store, focusRow],
  );

  // ── Focus when the screen opens (remote): back from full screen on the row left, else the drawer ──
  const ready = rows.length > 0;
  // Favourites and the categories' order are only behind a held press: said once, the first time channels show.
  useHintToast('tv-hold', u.tv ? t.holdHintTv : t.holdHint, top && ready);
  useEffect(() => {
    if (!ready) return undefined;
    const before = getCurrentFocusKey();
    const raf = requestAnimationFrame(() => {
      const p = player.getState().playing;
      if (p && p.kind === 'channel' && latest.current.rows.indexOf(p.sourceId, p.channel) >= 0)
        player.setZapList(latest.current.rows);
      if (!wide) return;
      const cur = getCurrentFocusKey();
      if (cur && cur !== before && cur !== SCREEN_FOCUS && doesFocusableExist(cur)) return;
      if (drawer) focusDrawer();
      else focusRow(Math.min(latest.current.rows.length - 1, saved?.pos ?? target()), saved?.zone ?? 'ch');
    });
    return () => cancelAnimationFrame(raf);
  }, [ready]);
  // Another category: back to its remembered row.
  const shownCat = useRef(catId);
  useEffect(() => {
    if (shownCat.current === catId) return;
    shownCat.current = catId;
    store.setState({ pos: target(), zone: 'ch' });
    if (!wide) void list.current?.scrollToIndex({ index: 0, animated: false });
  }, [catId, store, target, wide]);
  // A channel picked in the search: its row, once its category's rows are there (ARVIO focuses it).
  const pending = useRef<LiveRow | undefined>(undefined);
  const [pendingTick, setPendingTick] = useState(0);
  const listFocus = useMemo(() => createListFocus('tv-list'), []);
  useEffect(() => {
    const k = pending.current;
    const at = k ? rows.indexOf(k.source.entry.id, k.channel) : -1;
    if (at < 0) return;
    pending.current = undefined;
    // After the search panel gave the focus back to the drawer's entry it was opened from (gone with the drawer).
    if (wide) requestAnimationFrame(() => focusRow(at));
    else {
      store.setState({ pos: at });
      reveal(at);
      listFocus.reveal.current?.(at);
    }
  }, [rows, pendingTick, wide, focusRow, store, reveal, listFocus]);
  // A menu, a sheet or the search closed over a row that is gone: the focus goes back somewhere useful.
  useEffect(() => {
    if (!overlay && wide) focusIfLost?.(rowKey(store.getState().pos));
  }, [overlay, wide, store]);

  // ── The preview: the band's video card on wide screens, at the top of a phone's page ──
  const miniBox = useMiniBox(!wide && (page || !!player.getState().playing), BAR_H);
  const bandTop = frame.top + u.px(40);
  const videoBox = {
    left: u.width - u.px(28) - sz.video.width,
    top: bandTop + u.px(2),
    width: sz.video.width,
    height: sz.video.height,
  };
  const preview = usePreview(wide ? videoBox : miniBox);

  const renderItem = useCallback(
    ({ index }: { index: number }) => <GuideRow rows={rows} pos={index} ctx={ctx} />,
    [rows, ctx],
  );
  // The list's data: as many slots as rows, each row read by its position.
  const cells = useMemo(() => slots(rows.length), [rows]);
  const fixed = useCallback(() => sz.row, [sz]);
  // The rows replace their skeleton with a fade; rows that were there already (Back) show at once.
  const skeleton = useRef(false);
  const [sheet, setSheet] = useState(false);

  // ── Overlays ──
  const overlays = (
    <>
      {search ? (
        <SearchPanel
          sources={data.sources}
          all={all}
          onClose={() => setSearch(false)}
          onRow={(row, list) => {
            setSearch(false);
            // Its category, then its row (ARVIO: the search picks the channel's category and tunes it).
            const g = row.channel.group ? `g:${row.source.entry.id}:${row.channel.group}` : '';
            const cat = rail.find((e) => e.id === g) ?? rail.find((e) => e.id === `all:${row.source.entry.id}`);
            if (cat && cat.id !== latest.current.catId) choose(cat.id);
            if (!wide) setPage(true);
            setDrawer(false);
            watch(row, undefined, list);
            pending.current = row;
            setPendingTick((n) => n + 1);
          }}
          onLater={(row, at) => {
            setSearch(false);
            setSchedule({ row, at });
          }}
        />
      ) : null}
      {menu?.kind === 'channel' ? (
        <ChannelMenu
          row={menu.row}
          guide={guides.get(menu.row.source.entry.id)}
          inFavourites={catId === 'fav'}
          t={t}
          onClose={() => setMenu(undefined)}
          onRestart={(p) => {
            setMenu(undefined);
            watch(menu.row, p);
          }}
          onNext={(p) => {
            setMenu(undefined);
            setSchedule({ row: menu.row, at: p.start });
          }}
        />
      ) : null}
      {menu?.kind === 'cat' ? (
        <CategoryMenu
          entry={menu.entry}
          rail={rail}
          kids={kids}
          t={t}
          onClose={() => setMenu(undefined)}
          onLock={(how) => {
            setMenu(undefined);
            askLock(how, menu.entry);
          }}
        />
      ) : null}
      {lockAsk?.kind === 'nopin' ? (
        <NoPinDialog
          t={t}
          onClose={() => setLockAsk(undefined)}
          onSettings={() => {
            setLockAsk(undefined);
            leave();
            openSettings({ page: 'profile', id: profiles.now().id });
          }}
        />
      ) : lockAsk ? (
        <PinDialog
          title={t.lock[lockAsk.kind]}
          check={profiles.now().pin ?? ''}
          onClose={() => setLockAsk(undefined)}
          onDone={() => {
            const e = lockAsk.entry;
            const sid = e.sourceId ?? '';
            if (lockAsk.kind === 'open') {
              openGroup(sid, e.group!);
              // Shown once its rows are in (the rail lists it as open on the next render).
              pick({ ...e, lock: 'open' });
            } else setGroupLock(sid, e.group!, lockAsk.kind === 'lock');
          }}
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
      {sheet ? (
        <TimeSheet
          rows={rows}
          guides={guides}
          t={t}
          lt={lt}
          onNow={() => {
            setSheet(false);
            toNow();
          }}
          onPick={(start) => {
            setSheet(false);
            moveTo(start, Math.max(start, nowSec()));
          }}
          onClose={() => setSheet(false)}
        />
      ) : null}
    </>
  );

  if (!data.loaded) {
    skeleton.current = true;
    // A first sync: its channels come once they are stored, so how far it is shows over the skeleton.
    const syncNote = (
      <View
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          top: 0,
          bottom: 0,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: u.gutter,
          pointerEvents: 'none',
        }}
      >
        <SyncNote testID="tv-sync" />
      </View>
    );
    const lines = (h: number, line: number, k: string, w: number, r: number): ReactElement => (
      <Pulse style={{ flex: 1, overflow: 'hidden' }} testID={k}>
        {fill(h, line).map((i) => (
          <View key={i} style={{ height: line, justifyContent: 'center' }}>
            <Skel w={w} h={line * 0.7} r={r} />
          </View>
        ))}
      </Pulse>
    );
    if (!wide)
      return (
        <View style={{ flex: 1, backgroundColor: color.ink, paddingTop: frame.top }} testID="screen-tv">
          <View style={{ height: BAR_H }} />
          {page ? (
            <>
              <Ruler store={store} width={timeline} />
              <GridSkeleton rows={fill(u.height - frame.top - BAR_H, sz.row).length} />
            </>
          ) : (
            <View style={{ flex: 1, paddingHorizontal: 12 }}>
              {lines(u.height - frame.top - BAR_H, 64, 'tv-loading', u.width - 24, u.radius.poster)}
            </View>
          )}
          {syncNote}
        </View>
      );
    return (
      <View style={{ flex: 1, flexDirection: 'row', backgroundColor: color.ink }} testID="screen-tv">
        {drawer ? (
          <View style={{ width: sz.drawer, paddingTop: bandTop, paddingHorizontal: u.px(24) }}>
            {lines(u.height - bandTop, u.px(72), 'tv-drawer-loading', sz.drawer - u.px(48), u.px(8))}
          </View>
        ) : null}
        <View style={{ flex: 1, paddingTop: bandTop }}>
          <Pulse style={{ height: sz.video.height + u.px(10), alignItems: 'flex-end', paddingRight: u.px(28) }}>
            <Skel w={sz.video.width} h={sz.video.height} r={u.px(8)} />
          </Pulse>
          <View style={{ flex: 1, paddingHorizontal: sz.side }}>
            <Ruler store={store} width={timeline} />
            <GridSkeleton rows={fill(u.height - bandTop - sz.video.height - sz.ruler, sz.row).length} />
          </View>
        </View>
        {syncNote}
      </View>
    );
  }
  if (!rail.length) {
    const hidden = data.sources.find((d) => d.list.count && !all.of.get(d.source.entry.id)?.count);
    return (
      <EmptyLive
        icon="live"
        title={lt.emptyTitle}
        body={hidden ? lt.allHidden.replace('{source}', hidden.source.entry.name) : lt.emptyBody}
        addSource={lt.addSource}
        loading={lt.loading}
        testID="screen-tv"
      />
    );
  }

  const noGuide = data.sources.length > 0 && data.sources.every((d) => d.guide === null);
  const banner = noGuide ? (
    <NoGuide
      t={t}
      wide={wide}
      one={data.sources.length === 1 ? data.sources[0]!.source : undefined}
      onOpen={
        kids
          ? undefined
          : (params) => {
              leave();
              openSettings(params);
            }
      }
    />
  ) : null;
  const label = entry?.label ?? lt.categories;
  const grid = (
    <View style={{ flex: 1 }} {...drag.handlers}>
      <Ruler store={store} width={timeline} onNow={toNow} {...(wide ? {} : { onDay: () => setSheet(true) })} />
      <View style={{ height: 1, backgroundColor: veil(0.08) }} />
      <View style={{ flex: 1 }} testID="tv-rows">
        <FadeIn on={skeleton.current}>
          {rows.length ? (
            <LegendList
              ref={list}
              data={cells}
              renderItem={renderItem}
              keyExtractor={keyOf}
              getFixedItemSize={fixed}
              estimatedItemSize={sz.row}
              recycleItems={false}
              drawDistance={sz.row * 2}
              style={[{ flex: 1 }, drag.scrollStyle]}
              {...(drag.scrollEnabled === undefined ? null : { scrollEnabled: drag.scrollEnabled })}
              // Room for the first and the last row's ring, which the list would clip.
              ListHeaderComponent={RingSpace}
              ListFooterComponent={RingSpace}
              extraData={renderItem}
              {...(store.getState().pos > 0
                ? { initialScrollIndex: { index: store.getState().pos, viewPosition: 0.4 } }
                : {})}
            />
          ) : (
            <Text variant="body" tone="ash" style={{ padding: wide ? u.px(24) : 16 }}>
              {t.noChannels}
            </Text>
          )}
        </FadeIn>
        <NowLine store={store} />
      </View>
    </View>
  );

  if (!wide) {
    return (
      <PhoneTv
        page={page}
        asGuide={asGuide}
        setAsGuide={setAsGuide}
        label={label}
        rows={rows}
        listFocus={listFocus}
        pos={store.getState().pos}
        rail={rail}
        recentKey={!preview.item ? recent[0] : undefined}
        all={all}
        catId={catId}
        preview={preview}
        epg={epg}
        grid={grid}
        banner={banner}
        t={t}
        lt={lt}
        onBack={() => setPage(false)}
        onSearch={() => setSearch(true)}
        onPick={pick}
        onCatLong={onCatLong}
        onRow={(row) => watch(row)}
        onRowLong={(row) => setMenu({ kind: 'channel', row })}
        onFull={full}
        numbers={<NumberOverlay entry={numbers} find={readNumber} top={frame.top + 8} />}
        overlays={overlays}
      />
    );
  }

  return (
    <View style={{ flex: 1, flexDirection: 'row' }} testID="screen-tv">
      {drawer ? (
        <DrawerBox
          width={sz.drawer}
          style={{
            width: sz.drawer,
            paddingTop: bandTop,
            paddingHorizontal: u.px(8),
            backgroundColor: color.ink,
            borderRightWidth: 1,
            borderRightColor: veil(0.08),
          }}
        >
          <Drawer
            items={drawerItems}
            chosen={catId}
            focus={drawerFocus}
            onPress={pick}
            onLong={onCatLong}
            onExit={onDrawerExit}
          />
        </DrawerBox>
      ) : null}
      <Slide by={wide ? sz.drawer : 0} open={drawer}>
        <Band
          rows={rows}
          guides={guides}
          store={store}
          preview={preview}
          box={videoBox}
          x0={frame.rail + (drawer ? sz.drawer : 0)}
          top={bandTop}
          t={t}
          lt={lt}
        />
        <View style={{ flex: 1, paddingHorizontal: sz.side, paddingBottom: sz.bottom, backgroundColor: color.ink }}>
          {banner}
          {!u.tv ? (
            <Pressable
              onPress={() => (drawer ? setDrawer(false) : setDrawer(true))}
              accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: u.px(8) }}
              testID="tv-categories"
            >
              <Text variant="heading" numberOfLines={1}>
                {label}
              </Text>
              <Icon name={drawer ? 'chevron-left' : 'chevron-right'} size={u.px(28)} color={color.ash} />
            </Pressable>
          ) : !drawer ? (
            // A TV with the drawer closed still says which category the guide shows (ARVIO's category title).
            <Text variant="heading" numberOfLines={1} style={{ paddingVertical: u.px(8) }} testID="tv-category-title">
              {label}
            </Text>
          ) : null}
          {grid}
        </View>
      </Slide>
      <NumberOverlay entry={numbers} find={readNumber} top={bandTop} />
      {overlays}
    </View>
  );
}

const keyOf = (_x: number, i: number): string => String(i);

/** ARVIO's drawer slide (LiveDrawerWorkspace, 260 ms). */
const DRAWER_MS = 260;

/** The drawer slides in from the left as it opens. */
/** No source has a guide. With one source that takes a guide link: which, whether its guide failed, and a way to
 *  its guide link (its page, on the link's row); else a way to Sources. No way out on a kids profile. */
function NoGuide({
  t,
  wide,
  one,
  onOpen,
}: {
  t: TvStrings;
  wide: boolean;
  one: Source | undefined;
  onOpen: ((params: { page: string; id?: string; focus?: string }) => void) | undefined;
}): ReactElement | null {
  const u = useUi();
  const own = one?.setGuide ? one : undefined;
  // What its last sync found, once read (a kv read): the banner waits for it rather than say one thing then another.
  const [status, setStatus] = useState<{ of: Source; v: GuideStatus | undefined } | undefined>();
  useEffect(() => {
    let live = true;
    own?.guideStatus?.().then(
      (v) => {
        if (live) setStatus({ of: own, v });
      },
      () => {
        if (live) setStatus({ of: own, v: undefined });
      },
    );
    return () => {
      live = false;
    };
  }, [own]);
  if (own && status?.of !== own) return null;
  const failed = !!status?.v?.error;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        marginHorizontal: wide ? 0 : 16,
        marginBottom: wide ? u.px(12) : 8,
        padding: wide ? u.px(16) : 12,
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
      }}
      testID="tv-no-guide"
    >
      <Text variant="body" tone="ash" style={{ flex: 1, marginRight: wide ? u.px(20) : 8 }}>
        {own ? (failed ? t.noGuideFailed : t.noGuideOne).replace('{name}', own.entry.name) : t.noGuideAny}
      </Text>
      {onOpen ? (
        <Button
          label={own ? (failed ? t.guideWhy : t.guideAdd) : t.openSources}
          focusKey="tv-open-sources"
          testID="tv-open-sources"
          onPress={() => onOpen(own ? { page: 'source', id: own.entry.id, focus: 'src-guide' } : { page: 'sources' })}
        />
      ) : null}
    </View>
  );
}

function DrawerBox({ width, style, children }: { width: number; style: object; children: ReactNode }): ReactElement {
  const enter = useFrom({ x: -width }, DRAWER_MS);
  return (
    <MotionView style={[style, enter as object]} testID="tv-drawer">
      {children}
    </MotionView>
  );
}

/** What is beside the drawer: its layout is the new one at once (the video's box too), and it glides there from where
 *  it was, by the drawer's width, as the drawer opens or closes. */
function Slide({ by, open, children }: { by: number; open: boolean; children: ReactNode }): ReactElement {
  const [at, setAt] = useState({ x: 0, ms: 0 });
  const was = useRef(open);
  useLayoutEffect(() => {
    if (was.current === open) return;
    was.current = open;
    if (!by) return;
    // Where it was drawn before (the drawer pushed it by its width, or no longer does), then on to its place.
    setAt({ x: open ? -by : by, ms: 0 });
    let f = requestAnimationFrame(() => {
      f = requestAnimationFrame(() => setAt({ x: 0, ms: DRAWER_MS }));
    });
    return () => cancelAnimationFrame(f);
  }, [open, by]);
  const slide = useTo({ x: at.x }, at.ms);
  return <MotionView style={[{ flex: 1 }, slide as object]}>{children}</MotionView>;
}

/** Hides a source's group, or shows it again (Settings › Sources › groups lists it). */
function toggleHiddenGroup(sourceId: string, name: string): void {
  const groups = settings.getState().groups;
  const hidden = groups[sourceId]?.hidden ?? [];
  const next = hidden.indexOf(name) >= 0 ? hidden.filter((n) => n !== name) : hidden.concat([name]);
  settings.update({ groups: { ...groups, [sourceId]: { ...groups[sourceId], hidden: next } } });
}

/** Locks a source's group behind the profile's PIN (shut at once), or takes the lock off. */
function setGroupLock(sourceId: string, name: string, on: boolean): void {
  const groups = settings.getState().groups;
  const locked = (groups[sourceId]?.locked ?? []).filter((n) => n !== name);
  if (on) {
    locked.push(name);
    closeGroup(sourceId, name);
  }
  settings.update({ groups: { ...groups, [sourceId]: { ...groups[sourceId], locked } } });
}

/** The category drawer (ARVIO's CategorySidebar): Search, then the categories; OK shows one, a held OK or Menu opens a
 *  group's menu. Focus alone changes nothing. */
function Drawer({
  items,
  chosen,
  focus,
  onPress,
  onLong,
  onExit,
}: {
  items: readonly RailEntry[];
  chosen: string | undefined;
  focus: ReturnType<typeof createListFocus>;
  onPress(e: RailEntry): void;
  onLong(e: RailEntry): void;
  onExit(dir: string): boolean;
}): ReactElement {
  const u = useUi();
  const marked = useState(() => createStore<{ id?: string }>(() => ({ id: chosen })))[0];
  useEffect(() => {
    marked.setState({ id: chosen });
  }, [marked, chosen]);
  const render = useCallback(
    ({ item, focused }: { item: RailEntry; focused: boolean }) => (
      <RailCell entry={item} focused={focused} chosen={marked} />
    ),
    [marked],
  );
  return (
    <FocusList
      items={items}
      itemHeight={liveSizes(u).railRow + cellPad(u)}
      focus={focus}
      inset={ringRoom(u)}
      renderCell={render}
      onPress={onPress}
      onLongPress={onLong}
      onExit={onExit}
      testID="tv-drawer-list"
    />
  );
}

/** The top of the wide screen: the focused programme (or the channel), and the preview on the right (ARVIO's
 *  MiniPlayerRow: GuideProgrammeSummary and VideoCard). It follows the focus once the keys rest. */
function Band({
  rows,
  guides,
  store,
  preview,
  box,
  x0,
  top,
  t,
  lt,
}: {
  rows: Rows;
  guides: ReadonlyMap<string, Guide | null | undefined>;
  store: GridStore;
  preview: Preview;
  box: { left: number; top: number; width: number; height: number };
  /** Where the band starts, in app coordinates (after the menu and the drawer). */
  x0: number;
  top: number;
  t: TvStrings;
  lt: LiveStrings;
}): ReactElement {
  const u = useUi();
  const pt = useStrings(playStrings);
  const lang = useLang();
  const now = useNow();
  const shown = useRested(store, (s) => `${s.pos}|${s.zone === 'epg' ? s.time : ''}`);
  const [posStr, timeStr] = shown.split('|');
  const item = preview.item;
  const playingAt = item ? rows.indexOf(item.sourceId, item.channel) : -1;
  const atPos = useRow(rows, Number(posStr));
  const atPlaying = useRow(rows, playingAt);
  const row = atPos ?? atPlaying;
  const time = timeStr ? Number(timeStr) : now;
  const g = row ? guides.get(row.source.entry.id) : undefined;
  const read = useGuideFor(g, row?.channel.id);
  const progs = useMemo(
    () => (row ? windowOf(g, row.channel.id, time - 6 * 3600, time + 6 * 3600) : undefined),
    // `read`: the row's programmes were read.
    [g, row, time, read],
  );
  const p = progs && progs.length ? progs[programmeAt(progs, time)] : undefined;
  const on = !!p && p.start <= time && p.end > time ? p : timeStr ? p : undefined;
  const live = !!on && on.start <= now && on.end > now;
  const description = useDescription(g, row?.channel.id, on);
  const plate = !preview.video || preview.working;
  const pvLeft = box.left - x0;
  const plateRow = item ? undefined : row;
  const ink = { position: 'absolute' as const, backgroundColor: color.ink };
  return (
    <View style={{ height: top + box.height + u.px(8) }} testID="tv-band">
      {/* The ink around the video box: the VideoSurface is under the transparent screen. */}
      <View style={[ink, { left: 0, right: 0, top: 0, height: box.top }]} />
      <View style={[ink, { left: 0, width: pvLeft, top: box.top, height: box.height }]} />
      <View style={[ink, { left: pvLeft + box.width, right: 0, top: box.top, height: box.height }]} />
      <View style={[ink, { left: 0, right: 0, top: box.top + box.height, bottom: 0 }]} />
      <View
        style={{
          position: 'absolute',
          left: pvLeft,
          top: box.top,
          width: box.width,
          height: box.height,
          borderRadius: u.px(8),
          overflow: 'hidden',
        }}
        testID="tv-preview"
      >
        {plate ? (
          <View
            style={{
              flex: 1,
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
        ) : (
          <View style={[{ position: 'absolute', left: u.px(20), top: u.px(20) }, pe.none]}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingHorizontal: u.px(16),
                paddingVertical: u.px(8),
                borderRadius: u.px(16),
                backgroundColor: scrim(0.67),
              }}
              testID="tv-live-bug"
            >
              <View
                style={{ width: u.px(16), height: u.px(16), borderRadius: u.px(8), backgroundColor: media.ember }}
              />
              <OnMedia.Provider value={true}>
                <Text variant="label" style={{ marginLeft: u.px(12) }}>
                  {t.liveBug}
                </Text>
              </OnMedia.Provider>
            </View>
          </View>
        )}
        {preview.waiting ? (
          <View style={[{ position: 'absolute', left: u.px(14), bottom: u.px(14) }, pe.none]}>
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
            left: u.px(36),
            right: u.width - x0 - pvLeft + u.px(20),
            top: box.top,
            height: box.height,
          }}
          testID="tv-summary"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', height: u.px(60) }}>
            <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(120)} height={u.px(48)} />
            <Text variant="body" tone="ash" numberOfLines={1} style={{ flex: 1, marginLeft: u.px(18) }}>
              {`${row.num}  ${channelLabel(row.channel).name}`}
            </Text>
          </View>
          <Text variant="title" numberOfLines={2} style={{ marginTop: u.px(8) }} testID="tv-title">
            {on ? on.title : channelLabel(row.channel).name}
          </Text>
          <Text variant="body" tone="ash" numberOfLines={1} style={{ marginTop: u.px(8) }}>
            {on
              ? [
                  `${formatTime(on.start, lang)} – ${formatTime(on.end, lang)}`,
                  live ? lt.minLeft.replace('{n}', String(minutesLeft(on, now))) : '',
                ]
                  .filter(Boolean)
                  .join('  ·  ')
              : progs
                ? t.noGuide
                : lt.guideLoading}
          </Text>
          {live ? (
            <View style={{ width: u.px(440), marginTop: u.px(10) }}>
              <Progress value={progressOf(on, now)} height={Math.max(3, u.px(6))} />
            </View>
          ) : null}
          {on && description ? (
            <Text variant="body" numberOfLines={3} style={{ marginTop: u.px(10) }} testID="tv-description">
              {description}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** `pick` of the store, updated once the keys rest: the band does not render on each press. */
function useRested(store: GridStore, pick: (s: GridState) => string): string {
  const [v, setV] = useState(() => pick(store.getState()));
  const fn = useRef(pick);
  fn.current = pick;
  useEffect(() => {
    let cancel = (): void => undefined;
    const off = store.subscribe(() => {
      cancel();
      cancel = atRest(() => setV(fn.current(store.getState())));
    });
    return () => {
      off();
      cancel();
    };
  }, [store]);
  return v;
}

/** Phones (ARVIO's touch layout): the categories page, or a category's page under the preview. */
function PhoneTv(p: {
  page: boolean;
  asGuide: boolean;
  setAsGuide(v: boolean): void;
  label: string;
  rows: Rows;
  listFocus: ReturnType<typeof createListFocus>;
  /** The row to open the list on. */
  pos: number;
  rail: readonly RailEntry[];
  /** The channel that opened last (the categories page's card). */
  recentKey: string | undefined;
  all: LiveIndex;
  catId: string | undefined;
  preview: Preview;
  epg: ReturnType<typeof useGuides>['epg'];
  grid: ReactElement;
  banner: ReactElement | null;
  t: TvStrings;
  lt: LiveStrings;
  onBack(): void;
  onSearch(): void;
  onPick(e: RailEntry): void;
  onCatLong(e: RailEntry): void;
  onRow(row: LiveRow): void;
  onRowLong(row: LiveRow): void;
  onFull(): void;
  numbers: ReactElement;
  overlays: ReactElement;
}): ReactElement {
  const { u, top, bottom } = useFrame();
  const lang = useLang();
  const tag = !p.rows.tag;
  const rows = p.rows;
  const recentRow = useKeptRow(p.recentKey, p.all);
  const items = useMemo(() => slots(rows.length), [rows]);
  const renderRow = useCallback(
    ({ pos, focused }: { pos: number; focused: boolean }) => (
      <RowCell rows={rows} pos={pos} focused={focused} epg={p.epg} tag={tag} />
    ),
    [rows, p.epg, tag],
  );
  const renderStar = useCallback(
    (_x: number, pos: number) => <FavButton rows={rows} pos={pos} lt={p.lt} />,
    [rows, p.lt],
  );
  const onRow = p.onRow,
    onRowLong = p.onRowLong;
  const pressRow = useCallback(
    (_x: number, pos: number) => {
      const r = rows.at(pos);
      if (r) onRow(r);
    },
    [rows, onRow],
  );
  const holdRow = useCallback(
    (_x: number, pos: number) => {
      const r = rows.at(pos);
      if (r) onRowLong(r);
    },
    [rows, onRowLong],
  );
  const head = (
    <View
      style={{
        height: top + BAR_H,
        paddingTop: top,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 8,
        backgroundColor: color.ink,
      }}
    >
      {p.page ? (
        <IconButton icon="arrow-back" label={p.t.back} onPress={p.onBack} testID="tv-back" />
      ) : (
        <View style={{ width: 8 }} />
      )}
      <Text variant="title" numberOfLines={1} style={{ flex: 1, marginLeft: 8 }} accessibilityRole="header">
        {p.page ? p.label : p.t.title}
      </Text>
      <IconButton icon="search" label={p.lt.search} onPress={p.onSearch} testID="tv-search" />
    </View>
  );
  const mini = <MiniPlayer preview={p.preview} onFull={p.onFull} testID="tv-mini" />;
  if (!p.page) {
    const tiles = p.rail.filter(
      (e) => e.kind !== 'group' && (e.kind !== 'all' || e === p.rail.find((x) => x.kind === 'all')),
    );
    const cats = p.rail.filter(
      (e) => e.kind === 'group' || (e.kind === 'all' && p.rail.filter((x) => x.kind === 'all').length > 1),
    );
    return (
      <View style={{ flex: 1 }} testID="screen-tv">
        {head}
        {mini}
        <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: bottom }}>
          <LegendList
            data={cats}
            keyExtractor={(e) => e.id}
            estimatedItemSize={64}
            recycleItems={false}
            style={{ flex: 1 }}
            ListHeaderComponent={
              <View>
                {recentRow ? <ResumeCard row={recentRow} onPress={p.onRow} /> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12, paddingTop: 8 }}>
                  {tiles.map((e) => (
                    <View key={e.id} style={{ width: '50%', padding: 4 }}>
                      <Pressable
                        onPress={() => p.onPick(e)}
                        accessibilityRole="button"
                        style={{
                          height: 72,
                          borderRadius: u.radius.poster,
                          padding: 12,
                          justifyContent: 'space-between',
                          backgroundColor: color.stone,
                          borderWidth: 1,
                          borderColor: veil(0.08),
                        }}
                        testID={`tv-tile-${e.kind}`}
                      >
                        <Icon
                          name={e.kind === 'fav' ? 'star-on' : e.kind === 'recent' ? 'recall' : 'live'}
                          size={20}
                          color={color.accent}
                        />
                        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                          <Text variant="body" numberOfLines={1} style={{ flex: 1, fontWeight: '600' }}>
                            {e.kind === 'all' ? p.lt.allChannels : e.label}
                          </Text>
                          <Text variant="caption" tone="ash">
                            {formatNumber(e.count, lang)}
                          </Text>
                        </View>
                      </Pressable>
                    </View>
                  ))}
                </View>
                <Text variant="label" tone="ash" style={{ paddingHorizontal: 16, paddingTop: 18, paddingBottom: 8 }}>
                  {p.t.categories.toUpperCase()}
                </Text>
              </View>
            }
            renderItem={({ item }: { item: RailEntry }) => (
              <Pressable
                onPress={() => p.onPick(item)}
                onLongPress={() => p.onCatLong(item)}
                accessibilityRole="button"
                style={{
                  height: 58,
                  marginHorizontal: 12,
                  marginBottom: 6,
                  paddingLeft: item.indent ? 28 : 14,
                  paddingRight: 14,
                  flexDirection: 'row',
                  alignItems: 'center',
                  borderRadius: u.radius.poster,
                  backgroundColor: item.id === p.catId ? veil(0.1) : veil(0.04),
                }}
                testID={`tv-cat-${item.id}`}
              >
                <Text
                  variant="body"
                  numberOfLines={1}
                  style={{ flex: 1, fontWeight: item.kind === 'all' ? '700' : '500' }}
                >
                  {item.label}
                </Text>
                {item.lock ? (
                  <View style={{ marginRight: 8 }} testID={`tv-cat-lock-${item.id}`}>
                    <Icon name="lock" size={16} color={color.ash} />
                  </View>
                ) : null}
                <Text variant="caption" tone="ash" style={{ marginRight: 6 }}>
                  {formatNumber(item.count, lang)}
                </Text>
                <Icon name="chevron-right" size={16} color={color.ash} />
              </Pressable>
            )}
          />
        </View>
        {p.overlays}
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }} testID="screen-tv">
      {head}
      {mini}
      <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 40 }}>
          <Text variant="caption" tone="ash" style={{ flex: 1 }}>
            {plural(p.rows.length, lang, p.lt.channels)}
          </Text>
          <Pressable
            onPress={() => p.setAsGuide(!p.asGuide)}
            accessibilityRole="button"
            style={{ paddingVertical: 8, paddingLeft: 12 }}
            testID="tv-view"
          >
            <Text variant="caption" tone="accent" style={{ fontWeight: '700' }}>
              {p.asGuide ? p.t.showList : p.t.showGuide}
            </Text>
          </Pressable>
        </View>
        {p.banner}
        {p.asGuide ? (
          p.grid
        ) : (
          <View style={{ flex: 1 }}>
            {p.rows.length ? (
              <FocusList
                key={p.catId}
                items={items}
                itemHeight={liveSizes(u).row + cellPad(u)}
                focus={p.listFocus}
                initialIndex={p.pos}
                inset={8}
                renderCell={renderRow}
                renderAside={renderStar}
                onPress={pressRow}
                onLongPress={holdRow}
                testID="tv-list"
              />
            ) : (
              <Text variant="body" tone="ash" style={{ padding: 16 }}>
                {p.t.noChannels}
              </Text>
            )}
          </View>
        )}
      </View>
      {p.numbers}
      {p.overlays}
    </View>
  );
}

/** A channel's star on a phone's list (ARVIO's MobileChannelList). */
function FavButton({ rows, pos, lt }: { rows: Rows; pos: number; lt: LiveStrings }): ReactElement {
  const row = useRow(rows, pos);
  const fav = useUser((s) => !!row && !!s.entries[row.key]?.fav);
  return (
    <IconButton
      icon={fav ? 'star-on' : 'star'}
      on={fav}
      label={fav ? lt.removeFavourite : lt.addFavourite}
      size={44}
      focusable={false}
      onPress={() => {
        if (row) toggleFavourite(row);
      }}
      testID={`tv-fav-${pos}`}
    />
  );
}

/** A channel's menu (ARVIO's ChannelContextMenu): watch the programme on now from its start (catch-up), its next show,
 *  favourite, hide its category. A centred dialog. */
function ChannelMenu({
  row,
  guide,
  inFavourites,
  t,
  onClose,
  onRestart,
  onNext,
}: {
  row: LiveRow;
  guide: Guide | null | undefined;
  /** Shown from Favourites: the channel moves in that list (ARVIO's Move up / Move down). */
  inFavourites: boolean;
  t: TvStrings;
  onClose(): void;
  onRestart(p: Programme): void;
  onNext(p: Programme): void;
}): ReactElement {
  const now = nowSec();
  const fav = useUser((s) => !!s.entries[row.key]?.fav);
  useGuideFor(guide, row.channel.id);
  const progs = windowOf(guide, row.channel.id, now - 60, now + 12 * 3600) ?? [];
  const at = programmeAt(progs, now);
  const onAir = at >= 0 && progs[at]!.start <= now && progs[at]!.end > now ? progs[at] : undefined;
  const next = onAir ? progs[at + 1] : at >= 0 && progs[at]!.start > now ? progs[at] : undefined;
  const restart = onAir && (row.channel.catchupDays ?? 0) > 0 ? onAir : undefined;
  return (
    <Dialog title={channelLabel(row.channel).name} focusKey="tv-menu" onClose={onClose} testID="tv-menu">
      {restart ? (
        <Line icon="restart" label={t.menu.restart} onPress={() => onRestart(restart)} testID="tv-menu-restart" />
      ) : null}
      {next ? (
        <Line icon="info" label={`${t.menu.next}: ${next.title}`} onPress={() => onNext(next)} testID="tv-menu-next" />
      ) : null}
      <Line
        icon={fav ? 'star' : 'star-on'}
        label={fav ? t.menu.favRemove : t.menu.favAdd}
        onPress={() => {
          toggleFavourite(row);
          onClose();
        }}
        testID="tv-menu-fav"
      />
      {fav && inFavourites
        ? (
            [
              ['top', t.menu.top, 'tv-menu-top'],
              [-1, t.menu.up, 'tv-menu-up'],
              [1, t.menu.down, 'tv-menu-down'],
            ] as const
          ).map(([to, label, id]) => (
            <Line
              key={id}
              icon={to === 1 ? 'chevron-down' : 'chevron-up'}
              label={label}
              onPress={() => {
                user.moveFavouriteChannel(row.key, to);
                onClose();
              }}
              testID={id}
            />
          ))
        : null}
      {row.channel.group ? (
        <Line
          icon="eye-off"
          label={t.menu.hideGroup}
          onPress={() => {
            toggleHiddenGroup(row.source.entry.id, row.channel.group!);
            onClose();
          }}
          testID="tv-menu-hide"
        />
      ) : null}
    </Dialog>
  );
}

/** A category's menu (ARVIO's CategoryContextMenu): hide it, lock it behind the profile's PIN or take the lock off (not
 *  on a kids profile), or move it in its source's order. */
function CategoryMenu({
  entry,
  rail,
  kids,
  t,
  onClose,
  onLock,
}: {
  entry: RailEntry;
  rail: readonly RailEntry[];
  kids: boolean;
  t: TvStrings;
  onClose(): void;
  onLock(how: 'lock' | 'unlock'): void;
}): ReactElement {
  const groups = useSettings((s) => s.groups);
  const sid = entry.sourceId ?? '';
  const move = (to: 'top' | 1 | -1): void => {
    const order = rail.filter((e) => e.kind === 'group' && e.sourceId === sid).map((e) => e.group!);
    settings.update({ groups: { ...groups, [sid]: { ...groups[sid], order: moveName(order, entry.group!, to) } } });
    onClose();
  };
  return (
    <Dialog title={entry.label} focusKey="tv-cat-menu" onClose={onClose} testID="tv-cat-menu">
      <Line
        icon="eye-off"
        label={t.menu.hideGroup}
        onPress={() => {
          toggleHiddenGroup(sid, entry.group!);
          onClose();
        }}
        testID="tv-cat-menu-hide"
      />
      {kids ? null : entry.lock ? (
        <Line icon="lock" label={t.menu.unlock} onPress={() => onLock('unlock')} testID="tv-cat-menu-unlock" />
      ) : (
        <Line icon="lock" label={t.menu.lock} onPress={() => onLock('lock')} testID="tv-cat-menu-lock" />
      )}
      <Line icon="chevron-up" label={t.menu.top} onPress={() => move('top')} testID="tv-cat-menu-top" />
      <Line icon="chevron-up" label={t.menu.up} onPress={() => move(-1)} testID="tv-cat-menu-up" />
      <Line icon="chevron-down" label={t.menu.down} onPress={() => move(1)} testID="tv-cat-menu-down" />
    </Dialog>
  );
}

/** Locking a group asks the profile's PIN, and this profile has none: Settings › Profiles opens on it (ARVIO's
 *  "Profile PIN required"). */
function NoPinDialog({ t, onClose, onSettings }: { t: TvStrings; onClose(): void; onSettings(): void }): ReactElement {
  const u = useUi();
  const gap = u.stacked ? 10 : u.px(16);
  return (
    <Dialog title={t.lock.noPinTitle} focusKey="tv-nopin" onClose={onClose} testID="tv-nopin">
      <Text variant="body" tone="ash">
        {t.lock.noPin}
      </Text>
      <View style={{ flexDirection: 'row', marginTop: u.stacked ? 20 : u.px(32) }}>
        <View style={{ marginRight: gap }}>
          <Button primary label={t.lock.setPin} focusKey="tv-nopin-set" testID="tv-nopin-set" onPress={onSettings} />
        </View>
        <Button label={t.lock.cancel} focusKey="tv-nopin-cancel" testID="tv-nopin-cancel" onPress={onClose} />
      </View>
    </Dialog>
  );
}

type Programmes = Awaited<ReturnType<typeof searchProgrammes>>;
const NO_PROGS: Programmes = { onNow: [], later: [] };
const NO_MATCH: readonly ChannelMatch[] = [];

/** The channel search (ARVIO's SearchOverlay): a centred panel on wide screens, the whole screen on phones. Channels of
 *  every category, then programmes on now (OK plays them), then later ones (OK opens their schedule), then "Search
 *  everywhere". Typing opens nothing. */
/** Up from the first hit goes back to the field; Left and Right stay in the list. Module-level, so the list's shared
 *  context does not change with each render of the panel. */
const exitHits = (dir: string, pos: number): boolean => {
  if (dir === 'up' && pos === 0) {
    void setFocus(FIELD);
    return true;
  }
  return dir === 'left' || dir === 'right';
};

function SearchPanel({
  sources,
  all,
  onClose,
  onRow,
  onLater,
}: {
  sources: readonly SourceLive[];
  all: LiveIndex;
  onClose(): void;
  onRow(row: LiveRow, list: Rows): void;
  onLater(row: LiveRow, at: number): void;
}): ReactElement {
  const u = useUi();
  const lt = useStrings(liveStrings);
  const [text, setText] = useState('');
  const [query, setQuery] = useState('');
  const [progs, setProgs] = useState<{ q: string; v: Programmes } | undefined>(undefined);
  const [chans, setChans] = useState<{ q: string; v: readonly ChannelMatch[] } | undefined>(undefined);
  const source = useRef({ sources, all });
  source.current = { sources, all };
  const runner = useMemo(
    () =>
      createSearchRunner<Programmes>({
        run: (q, signal) =>
          programmeQuery(q)
            ? searchProgrammes(source.current.sources, source.current.all, q, nowSec(), signal)
            : Promise.resolve(NO_PROGS),
        onQuery: setQuery,
        onResult: (q, out) => setProgs({ q, v: 'value' in out ? out.value : NO_PROGS }),
      }),
    [],
  );
  // Channels: the stored lists, read with pauses (no list in memory).
  const chanRunner = useMemo(
    () =>
      createSearchRunner<readonly ChannelMatch[]>({
        run: (q, signal) => searchChannels(source.current.all, q, LIVE_CHANNELS, signal),
        onQuery: () => undefined,
        onResult: (q, out) => setChans({ q, v: 'value' in out ? out.value : NO_MATCH }),
      }),
    [],
  );
  useEffect(
    () => () => {
      runner.dispose();
      chanRunner.dispose();
    },
    [runner, chanRunner],
  );
  const { epg } = useGuides(sources);
  const channelHits = query && chans && chans.q === query ? chans.v : NO_MATCH;
  const guideAsked = !!query && programmeQuery(query) && sources.some((d) => d.guide !== null);
  const found = guideAsked && progs && progs.q === query ? progs.v : undefined;
  const items = useMemo(() => (query ? liveSearchItems(channelHits, found, query) : []), [channelHits, found, query]);
  const noMatch =
    !!query &&
    !!chans &&
    chans.q === query &&
    !channelHits.length &&
    (!guideAsked || (!!found && !found.onNow.length && !found.later.length));
  const listFocus = useMemo(() => createListFocus('tv-hit'), []);
  const hitRows = useMemo(() => rowsOf(channelHits.map((m) => m.row)), [channelHits]);
  const onNowRows = useMemo(() => rowsOf(found ? found.onNow.map((h) => h.row) : []), [found]);
  const render = useCallback(
    ({ item, pos, focused }: { item: LiveItem; pos: number; focused: boolean }) =>
      isRow(item) ? (
        <ChannelCell row={item} pos={pos} focused={focused} epg={epg} tag />
      ) : 'hit' in item ? (
        <HitCell hit={item.hit} pos={pos} focused={focused} />
      ) : (
        <Everywhere q={item.everywhere} focused={focused} lt={lt} />
      ),
    [epg, lt],
  );
  const press = useCallback(
    (item: LiveItem) => {
      if (isRow(item)) onRow(item, hitRows);
      else if ('hit' in item) {
        const p = item.hit.programme;
        if (p.start <= nowSec()) onRow(item.hit.row, onNowRows);
        else onLater(item.hit.row, p.start);
      } else {
        onClose();
        openSearch({ q: item.everywhere });
      }
    },
    [onRow, onLater, onClose, hitRows, onNowRows],
  );
  const body = (
    <View style={u.stacked ? { flex: 1 } : { height: u.px(880) }}>
      <TextField
        label={lt.searchLive}
        hideLabel
        value={text}
        onChangeText={(v) => {
          setText(v);
          runner.input(v);
          chanRunner.input(v);
        }}
        placeholder={lt.searchLive}
        autoFocus={u.stacked}
        returnKeyType="done"
        focusKey={FIELD}
        testID={FIELD}
      />
      {noMatch ? (
        <Text variant="body" tone="ash" style={{ paddingVertical: u.stacked ? 8 : u.px(12) }} testID="live-no-match">
          {lt.noLiveMatch.replace('{q}', query)}
        </Text>
      ) : null}
      <View style={{ flex: 1 }}>
        {items.length ? (
          <FocusList
            key={query}
            items={items}
            itemHeight={liveSizes(u).row + cellPad(u)}
            focus={listFocus}
            // Room for the ring of a focused row, which grows 3 %.
            inset={u.px(28)}
            renderCell={render}
            onPress={press}
            onExit={exitHits}
            testID="tv-hits"
          />
        ) : null}
      </View>
    </View>
  );
  return u.stacked ? (
    <Sheet size="full" title={lt.railSearch} focusKey="tv-search-panel" onClose={onClose} testID="tv-search-panel">
      {body}
    </Sheet>
  ) : (
    <Dialog focusKey="tv-search-panel" initialFocus={FIELD} onClose={onClose} testID="tv-search-panel">
      {body}
    </Dialog>
  );
}

/** "Search everywhere for …": the last line of the search's list. */
function Everywhere({ q, focused, lt }: { q: string; focused: boolean; lt: LiveStrings }): ReactElement {
  const u = useUi();
  const s = liveSizes(u);
  return (
    <View
      style={{
        height: s.row,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.stacked ? 12 : s.pad,
        borderRadius: s.radius,
        backgroundColor: focused ? veil(0.12) : 'transparent',
      }}
      testID="live-search-everywhere"
    >
      <Icon name="search" size={u.stacked ? 20 : u.px(28)} color={color.ash} />
      <Text variant="body" numberOfLines={1} style={{ marginLeft: u.stacked ? 12 : u.px(16), flex: 1 }}>
        {lt.everywhere.replace('{q}', q)}
      </Text>
    </View>
  );
}

const HOURS = [6, 9, 12, 15, 18, 21];
/** How many of the first rows are looked at for the days the guide covers. */
const PEEK = 20;

/** Phones, "Go to…": Now, or a day and an hour (yesterday only when a channel keeps catch-up; up to the last day the
 *  guide covers, at most 3 days ahead). */
function TimeSheet({
  rows,
  guides,
  t,
  lt,
  onNow,
  onPick,
  onClose,
}: {
  rows: Rows;
  guides: ReadonlyMap<string, Guide | null | undefined>;
  t: TvStrings;
  lt: LiveStrings;
  onNow(): void;
  onPick(start: number): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const now = useNow();
  const list = useMemo(() => {
    // The first rows as far as they are read (they are the ones on screen).
    const peek: LiveRow[] = [];
    for (let i = 0; i < PEEK && i < rows.length; i++) {
      const r = rows.at(i);
      if (r) peek.push(r);
    }
    const covers = (d: number): boolean =>
      peek.some((r) => {
        const g = guides.get(r.source.entry.id);
        return !!g && (g.window(r.channel.id, d, dayStart(d, 1))?.length ?? 0) > 0;
      });
    const out: Array<{ k: number; day: number }> = [];
    if (rows.catchup) out.push({ k: -1, day: dayStart(now, -1) });
    out.push({ k: 0, day: dayStart(now) });
    for (const [k, d] of days(now, 0, 3).slice(1).entries()) {
      if (!covers(d)) break;
      out.push({ k: k + 1, day: d });
    }
    return out;
  }, [rows, guides, now]);
  const gap = 8;
  return (
    <Sheet title={t.goTo} focusKey="time-sheet" onClose={onClose} testID="time-sheet">
      <View style={{ flexDirection: 'row', marginBottom: gap * 2 }}>
        <Button label={t.now} focusKey="time-now" testID="time-now" onPress={onNow} />
      </View>
      {list.map(({ k, day }) => (
        <View key={day} style={{ flexDirection: 'row', marginBottom: gap * 1.5 }}>
          <Text variant="body" style={{ width: 88, paddingTop: 12 }}>
            {dayLabel(day, now, lt, lang)}
          </Text>
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
            {HOURS.map((h) => (
              <Pressable
                key={h}
                accessibilityRole="button"
                accessibilityLabel={`${dayLabel(day, now, lt, lang)} ${formatTime(atHour(day, h), lang)}`}
                onPress={() => onPick(atHour(day, h))}
                style={{
                  height: u.button,
                  minWidth: 64,
                  alignItems: 'center',
                  justifyContent: 'center',
                  marginRight: gap,
                  marginBottom: gap,
                  borderRadius: u.radius.control,
                  backgroundColor: color.stone,
                }}
                testID={`time-${k}-${h}`}
              >
                <Text variant="caption">{formatTime(atHour(day, h), lang)}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </Sheet>
  );
}
