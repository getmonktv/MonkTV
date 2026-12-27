// TV: live channels and their guide on one screen.
// Wide (TV, desktop, tablet): a category drawer (Favourites, Recent, each source and its groups) that pushes the screen
// when it opens; on top the focused programme with the preview on the right; under them the guide (channel column and
// programmes).
// Remote: the screen opens on the drawer; OK on a category shows it and goes to its channels, Right goes to them; Left
// or Back on the channel column opens the drawer again; Right goes to the programme on now, Left and Right go programme
// by programme (Left from the first one that can play goes back to the channel), Up and Down keep the time; Back
// returns to the channel. OK on a channel (or on the programme on now) plays it in the preview; on the one that plays
// it goes full screen with the same stream. OK on a past programme the channel keeps plays its catch-up full screen; on
// any other one it shows the channel's schedule at it. A held OK or Menu opens the channel's menu; on a category, the
// category's. Digits pick a channel by number, FF and RW move the time, Info shows the schedule.
// Searching is Search's: its button searches everything; a phone's page pulled down searches Channels, from a
// category's page that category, its channels first (shell/scope.ts, shell/pull.tsx).
// Phones: the words TV | Sport on top (ui/WordSwitch, as Browse's Film | Series): TV is the categories page (the last
// channel, All, Favourites, Recent, then every category), Sport the day's games (screens/sports), each page kept as it
// was left; a category's page (its channels, or their guide: a finger drags the time) opens under the preview, without
// the words. Sport shows no video: switching to it stops the preview, as any page without video does. Focus,
// scrolling, the drawer, the menus and typing never open a stream: only OK or a tap on a channel.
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
import { LegendList } from '@legendapp/list/react-native';
import { createStore } from 'zustand/vanilla';
import type { DragX, DragXOptions } from '@monktv/platform/types';
import {
  channelLabel,
  nameAndQuality,
  type Guide,
  type GuideStatus,
  type Programme,
  type Source,
} from '@monktv/sources';
import { formatNumber, formatSpan, formatTime, plural, timeLeft, useLang, useStrings } from '../../i18n';
import { nav, useBack, useKey, useLatest, type Params } from '../../nav';
import { cannotPlay, player, playStrings, usePlay } from '../../play';
import { platform } from '../../platform';
import { SCREEN_FOCUS, useFrame, type ScreenProps } from '../../shell/screen';
import { useHintToast } from '../../shell/hints';
import { PinDialog } from '../../shell/Profiles';
import { openSettings } from '../../shell/sections';
import { useSearchScope } from '../../shell/scope';
import { usePullSearch } from '../../shell/pull';
import { closeGroup, openGroup, profiles, settings, useKids, user, useUser } from '../../state';
import { moveName, toggleHidden } from '../../state/settings';
import {
  tabular,
  Appear,
  BackButton,
  font,
  Button,
  Chip,
  Dialog,
  DialogActions,
  FocusList,
  Icon,
  Line,
  OnMedia,
  Pressable,
  Progress,
  Pulse,
  Skel,
  SyncNote,
  ringRoom,
  Sheet,
  Text,
  atRest,
  color,
  createListFocus,
  type ListFocus,
  doesFocusableExist,
  focusIfLost,
  focusScrolls,
  getCurrentFocusKey,
  setFocus,
  useUi,
  RowList,
  type RowListRef,
  MotionView,
  useFrom,
  useTo,
  pe,
  linePitch,
  WordPage,
  WordSwitch,
  wordSwitchHeight,
  type WordOption,
} from '../../ui';
import {
  nowSec,
  favouriteKeys,
  playLive,
  playsAlready,
  startLive,
  useDescription,
  useGuideFor,
  useProgrammes,
  windowOf,
  useGuides,
  useKeptRow,
  useLive,
  useNow,
  useRow,
} from '../../live/data';
import {
  GLIDE_STOP,
  RANGE_SEC,
  atHour,
  clampStart,
  followStart,
  dayProgrammes,
  dayStart,
  days,
  glide,
  inSpan,
  inWindow,
  kept,
  nowLine,
  okAction,
  openingStart,
  programmeAt,
  programmeShown,
  revealStart,
  shiftStart,
  spanOf,
  windowSec,
} from '../../live/grid';
import {
  createNumberEntry,
  findByNumber,
  placeIn,
  readRow,
  programmeMinutesLeft,
  progressOf,
  type LiveIndex,
  type LiveRow,
  type RailEntry,
  type Rows,
} from '../../live/model';
import {
  BAR_H,
  RowCell,
  EmptyLive,
  LineBar,
  LogoPlate,
  MiniPlayer,
  NumberOverlay,
  ResumeCard,
  useRailCell,
  fill,
  sizes as liveSizes,
  toggleFavourite,
  useMiniBox,
  usePreview,
  type Preview,
} from '../../live/parts';
import { Schedule, dayName } from '../../live/Schedule';
import { strings as liveStrings, type LiveStrings } from '../../live/strings';
import { shellStrings } from '../../shell/strings';
import {
  GridSkeleton,
  GuideRow,
  NowLine,
  Ruler,
  rowKey,
  sizes,
  type GridState,
  type GridStore,
  type RowCtx,
} from './Epg';
import { strings, type TvStrings } from './strings';
import { strings as sportStrings } from '../sports/strings';
import SportsScreen, { type SportsSaved } from '../sports';

/** `cat`: open on this category's channels (Search). */
type TvParams = Params & { cat?: string };

interface TvSaved {
  /** The category shown. */
  cat?: string;
  pos?: number;
  /** The channel at `pos`: Recent may change its order meanwhile. */
  place?: ReturnType<Rows['where']>;
  start?: number;
  time?: number;
  zone?: GridState['zone'];
  /** The guide was at now when left (`atNow`): it is at now when it comes back. */
  atNow?: boolean;
  /** Phones: a category's page (else the categories), as its guide (else its channel list). */
  page?: boolean;
  guide?: boolean;
  /** Phones: the side shown (TV or Sport) and Sport's own place. */
  side?: Side;
  sport?: SportsSaved;
}
type Side = 'tv' | 'sport';

const DRAWER = 'tv-cat';
/** Where the programme on at a time, or the nearest one, is looked for around it. */
const NEAR_SEC = 6 * 3600;

/** Builds without touch (TVs): no drag. */
const noDrag = (_o: DragXOptions): DragX => ({ handlers: {}, scrollStyle: undefined, scrollEnabled: undefined });
const useDragX = platform.useDragX ?? noDrag;

type Menu = { kind: 'channel'; row: LiveRow } | { kind: 'cat'; entry: RailEntry } | undefined;
/** The profile's PIN asked for a locked group: to open it this session, to lock it, or to take its lock off; 'nopin':
 *  the profile has none to ask. */
type LockAsk = { kind: 'open' | 'lock' | 'unlock'; entry: RailEntry } | { kind: 'nopin' } | undefined;

/** TV; on a phone, TV | Sport: both sides in one place, each mounted once shown and kept. */
export default function TvScreen(props: ScreenProps<TvParams, TvSaved>): ReactElement {
  const frame = useFrame();
  const shell = useStrings(shellStrings);
  const phone = frame.u.stacked;
  const [side, setSide] = useState<Side>(props.saved?.side ?? 'tv');
  const sport = phone && side === 'sport';
  const [opened, setOpened] = useState(sport);
  if (sport && !opened) setOpened(true);
  // The words show over the categories, not over a category's page.
  const [inPage, setInPage] = useState(false);
  const video = usePlay((s) => !!s.playing) && !sport;
  // A page without video stops what plays (shell/App.tsx), in the same commit.
  useLayoutEffect(() => {
    if (!sport) return;
    const p = player.getState();
    if (p.playing || p.working || p.zapping || p.failure) void player.stop();
  }, [sport]);
  // Each side saves into one entry, keeping the other's place.
  const kept = useRef<TvSaved>(props.saved ?? {});
  const { save } = props;
  const saveTv = useCallback(
    (s: TvSaved) => {
      kept.current = { ...kept.current, ...s, side: 'tv' };
      save(kept.current);
    },
    [save],
  );
  const saveSport = useCallback(
    (s: SportsSaved) => {
      kept.current = { ...kept.current, sport: s, side: 'sport' };
      save(kept.current);
    },
    [save],
  );
  const options = useMemo(
    (): WordOption<Side>[] => [
      { id: 'tv', label: shell.sections.tv, testID: 'tv-to-tv' },
      { id: 'sport', label: shell.sections.sports, testID: 'tv-to-sport' },
    ],
    [shell],
  );
  const room = phone ? wordSwitchHeight(frame.u, frame.top) : undefined;
  return (
    <View style={{ flex: 1 }}>
      <WordPage shown={!sport} testID="tv-side-tv">
        <Channels {...props} save={saveTv} top={props.top && !sport} room={room} onPage={setInPage} />
      </WordPage>
      {phone && opened ? (
        <WordPage shown={sport} testID="tv-side-sport">
          <SportsScreen params={{}} saved={props.saved?.sport} save={saveSport} top={props.top && sport} room={room} />
        </WordPage>
      ) : null}
      {phone && !(inPage && !sport) ? (
        <WordSwitch<Side>
          options={options}
          value={side}
          onChange={setSide}
          top={frame.top}
          hard={video}
          testID="tv-switch"
        />
      ) : null}
    </View>
  );
}

/** Calls `tick` as the clock moves; draws nothing, so the screen does not render again with it. */
function Clock({ tick }: { tick(): void }): null {
  const now = useNow();
  useEffect(tick, [now, tick]);
  return null;
}

function Channels({
  params,
  saved,
  save,
  top,
  room,
  onPage,
}: ScreenProps<TvParams, TvSaved> & {
  /** Phones: the words' band over the categories page (its height from the screen's top). */
  room: number | undefined;
  onPage(open: boolean): void;
}): ReactElement {
  useState(startLive);
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const kids = useKids();
  // A category opened from Search shows its channels.
  const asked = saved ? undefined : params.cat;
  const { data, all, rail, entry, rows, recent, choose } = useLive(saved?.cat ?? asked, true);
  const sportT = useStrings(sportStrings);
  // Sport heads the categories: today's games, each opening the channel that airs it (its own page).
  const cats = useMemo<RailEntry[]>(
    () => (rail.length ? [{ id: 'sport', kind: 'sport', label: sportT.title, count: 0 }, ...rail] : rail),
    [rail, sportT],
  );
  const catId = entry?.id;
  const { guides, epg } = useGuides(data.sources);
  const sz = sizes(u);
  const wide = !u.stacked;

  // ── Layout: the drawer pushes the screen; the timeline keeps its scale and shows less time ──
  // Wide: open on a fresh visit that asked no category; closed when coming back (from full screen), and where it would
  // leave the guide too little room (a small tablet).
  const roomy = u.width - frame.rail - sz.drawer >= u.px(1080);
  const [drawer, setDrawer] = useState(() => wide && roomy && !saved && !params.cat);
  const [page, setPage] = useState(() => !!saved?.page || !!asked);
  useEffect(() => onPage(page), [page, onPage]);
  /** A phone's band under the status bar: the words' over the categories, else the bar with Back and the name. */
  const bar = room !== undefined && !page ? room - frame.top : BAR_H;
  // A phone's page pulled down: Search in Channels, from a category's page in that category ("Channels · Sport").
  useSearchScope(entry && page ? { kind: 'channels', cat: entry.id, catName: entry.label } : undefined);
  const pull = usePullSearch({ top });
  const [asGuide, setAsGuide] = useState(() => !!saved?.guide);
  const left = wide ? frame.rail + (drawer ? sz.drawer : 0) + sz.side : 0;
  const timeline = u.width - left - (wide ? sz.side : 0) - sz.name - 1 - sz.edge;
  const win = windowSec(timeline, sz.ppm);
  const pps = timeline / win;
  const lead = sz.lead / pps;

  const store = useState<GridStore>(() => {
    const now = nowSec();
    let start = saved?.start ?? openingStart(now, lead);
    if (saved?.atNow) start = followStart(start, now, win, lead);
    start = clampStart(start, now, win);
    const at = placeIn(rows, saved?.place);
    return createStore<GridState>(() => ({
      start,
      win,
      ...spanOf(start, win),
      pos: at >= 0 ? at : (saved?.pos ?? 0),
      time: saved?.atNow ? now : (saved?.time ?? now),
      zone: saved?.zone ?? 'ch',
    }));
  })[0];
  useEffect(() => {
    const x = store.getState();
    if (win !== x.win) store.setState({ win, ...spanOf(x.start, win) });
  }, [store, win]);
  const latest = useLatest({ rows, guides, rail: cats, catId, all });
  const list = useRef<RowListRef>(null);
  const placed = useRef(false);
  const reveal = useCallback((pos: number) => {
    list.current?.reveal(pos, !placed.current);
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
  /** The row each category was left on. */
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
      return moveTo(start, inWindow(x.time + (start - x.start), start, x.win));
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
  /** Whether the guide was at now at `t`: the window showed it, with the ring on a channel or on the programme on air
   *  (not on one the user went to). */
  const atNow = useCallback(
    (t: number): boolean => {
      const x = store.getState();
      if (nowLine(t, x.start, x.win) === undefined) return false;
      if (x.zone === 'ch') return true;
      const row = latest.current.rows.at(x.pos);
      const progs = row ? progsOf(row, x.time - NEAR_SEC, x.time + NEAR_SEC) : [];
      const p = progs[programmeAt(progs, x.time)];
      return !!p && p.start <= t && p.end > t;
    },
    [store, progsOf],
  );
  // The clock: a guide at now stays there, so OK never starts the replay of what has just ended.
  const followed = useRef(nowSec());
  /** Brings a guide that was at now to now: at each tick (Clock), and before what it shows is acted on. */
  const follow = useCallback(() => {
    const was = followed.current,
      now = nowSec();
    if (now <= was) return;
    followed.current = now;
    const x = store.getState();
    if (atNow(was)) moveTo(followStart(x.start, now, x.win, lead), now);
  }, [store, atNow, moveTo, lead]);
  /** Right on a channel: the programme on now, else the nearest one (the window shows it). False when the row has
   *  none. */
  const enterGuide = useCallback(
    (pos: number): boolean => {
      const row = latest.current.rows.at(pos);
      const now = nowSec();
      const progs = row ? progsOf(row, now - NEAR_SEC, now + NEAR_SEC) : [];
      const p = progs[programmeAt(progs, now)];
      if (!p) return false;
      const x = store.getState();
      const start = followStart(x.start, now, x.win, lead);
      if (programmeShown(progs, now, start, x.win)) moveTo(start, now);
      else {
        // Nothing listed in the hours in view: the window goes where the programme is.
        const to = revealStart(p, start, now, x.win);
        moveTo(to, Math.max(p.start, to));
      }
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
      const tt = inWindow(x.time, x.start, x.win);
      const now = nowSec();
      // All the guide goes over: a block or a hole may last half a day.
      const progs = progsOf(row, now - RANGE_SEC, now + RANGE_SEC);
      const at = programmeAt(progs, tt);
      const to = at >= 0 ? progs[at + dir] : undefined;
      if (!to) return dir > 0;
      if (dir < 0 && to.end <= now && !kept(row.channel, to, now)) return false;
      const start = revealStart(to, x.start, now, x.win);
      moveTo(start, Math.max(to.start, start));
      return true;
    },
    [store, moveTo, progsOf],
  );

  // ── The finger: the time follows it sideways, then glides ──
  const ppsRef = useLatest(pps);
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
    const time = inWindow(x.time, x.start, x.win);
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
    follow();
    const x = store.getState();
    save({
      cat: latest.current.catId,
      pos: x.pos,
      place: latest.current.rows.where(x.pos),
      start: x.start,
      time: x.time,
      zone: x.zone,
      atNow: atNow(nowSec()),
      page,
      guide: asGuide,
    });
  }, [save, store, follow, atNow, page, asGuide]);
  const full = useCallback(() => {
    leave();
    nav.push('player');
  }, [leave]);
  const [schedule, setSchedule] = useState<{ row: LiveRow; at?: number } | undefined>(undefined);
  /** Plays `row` in the preview, or goes full screen when it plays already; a catch-up full screen. One open; the
   *  newest press wins. */
  const watch = useCallback(
    (row: LiveRow, catchup?: Programme, zap?: Rows) => {
      const here = !catchup && playsAlready(row.key);
      if (here || catchup) full();
      if (here) return;
      const shown = latest.current.rows;
      const list = zap ?? (shown.indexOf(row.source.entry.id, row.channel) >= 0 ? shown : [row]);
      playLive(row.source, row.channel, { zap: list, catchup }, 'tv');
    },
    [full],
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
      if (!p) follow();
      const x = store.getState();
      const prog = p ?? progsOf(row, x.time - NEAR_SEC, x.time + NEAR_SEC).find((q) => q.end > x.time);
      if (p) store.setState({ pos, time: Math.max(p.start, x.start) });
      const a = okAction(row.channel, prog, nowSec());
      if ('info' in a) setSchedule({ row, at: prog?.start });
      else watch(row, a.play === 'catchup' ? prog : undefined);
    },
    [store, watch, follow, progsOf, wide, drawer],
  );

  // ── Menus ──
  const [menu, setMenu] = useState<Menu>(undefined);
  const openMenu = useCallback((pos: number) => {
    const row = latest.current.rows.at(pos);
    if (row) setMenu({ kind: 'channel', row });
  }, []);

  // ── The drawer ──
  const drawerFocus = useMemo(() => createListFocus(DRAWER), []);
  const [lockAsk, setLockAsk] = useState<LockAsk>(undefined);
  /** The profile's PIN for a locked group (none: the dialog that says to set one). */
  const askLock = useCallback((kind: 'open' | 'lock' | 'unlock', e: RailEntry) => {
    setLockAsk(profiles.now().pin ? { kind, entry: e } : { kind: 'nopin' });
  }, []);
  const focusDrawer = useCallback(() => {
    const { rail: r, catId: id } = latest.current;
    const at = r.findIndex((e) => e.id === id);
    drawerFocus.want(Math.max(0, at));
  }, [drawerFocus]);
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
      if (e.kind === 'sport') {
        nav.push('sports');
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
        // A TV's pointer moves the focus by hovering: the guide stays under it.
        if (focusScrolls()) reveal(pos);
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
      const f = findNumber(n);
      return f && readRow(f);
    },
    [findNumber],
  );
  const numbers = useMemo(
    () =>
      createNumberEntry({
        commit: (n) => {
          const f = findNumber(n);
          if (!f) return false;
          if (f.at >= 0 && wide) focusRow(f.at);
          void readRow(f).then((r) => {
            if (r) watch(r, undefined, f.zap());
          });
          return true;
        },
        recall: () => player.recall(),
      }),
    [findNumber, focusRow, watch, wide],
  );
  useEffect(() => () => numbers.dispose(), [numbers]);
  const overlay = !!menu || !!schedule || !!lockAsk;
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
        const item = cats[Number(cur.slice(DRAWER.length + 1))];
        if (item?.kind === 'group') setMenu({ kind: 'cat', entry: item });
        return true;
      }
    }
    return false;
  });

  // ── Back: digits, the guide's zone, the drawer, then the shell ──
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
  });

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
  useHintToast('tv-hold', u.tv ? t.holdHintTv : t.holdHint, ready);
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
      else {
        const at = saved?.pos === undefined ? target() : store.getState().pos;
        focusRow(Math.min(latest.current.rows.length - 1, at), saved?.zone ?? 'ch');
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [ready]);
  // Another category: back to its remembered row. The same one in another order (Recent, once a channel opens): the
  // focus stays on its channel, so OK on the one that plays goes full screen.
  const was = useRef({ catId, rows });
  useEffect(() => {
    const before = was.current;
    was.current = { catId, rows };
    if (before.catId !== catId) {
      store.setState({ pos: target(), zone: 'ch' });
      if (!wide) list.current?.reveal(0, true);
      return;
    }
    if (before.rows === rows) return;
    const { pos, zone } = store.getState();
    const at = placeIn(rows, before.rows.where(pos));
    if (at < 0 || at === pos) return;
    if (catId) remembered.current.set(catId, at);
    if ((getCurrentFocusKey() ?? '').startsWith('tv-row-')) focusRow(at, zone);
    else store.setState({ pos: at });
  }, [catId, rows, store, target, wide, focusRow]);
  const listFocus = useMemo(() => createListFocus('tv-list'), []);
  // A menu or a sheet closed over a row that is gone: the focus goes back somewhere useful.
  useEffect(() => {
    if (!overlay && wide) focusIfLost?.(rowKey(store.getState().pos));
  }, [overlay, wide, store]);

  // ── The preview: the band's video card on wide screens, at the top of a phone's page ──
  const miniBox = useMiniBox(!wide && (page || !!player.getState().playing), bar);
  const bandTop = frame.top + u.px(40);
  const videoBox = {
    left: u.width - u.px(28) - sz.video.width,
    top: bandTop + u.px(2),
    width: sz.video.width,
    height: sz.video.height,
  };
  const preview = usePreview(wide ? videoBox : miniBox);

  const renderRow = useCallback((pos: number) => <GuideRow rows={rows} pos={pos} ctx={ctx} />, [rows, ctx]);
  // The rows replace their skeleton with a fade; rows that were there already (Back) show at once.
  const skeleton = useRef(false);
  const [sheet, setSheet] = useState(false);

  // ── Overlays ──
  const overlays = (
    <>
      {menu?.kind === 'channel' ? (
        <ChannelMenu
          row={menu.row}
          guide={guides.get(menu.row.source.entry.id)}
          inFavourites={catId === 'fav'}
          t={t}
          lt={lt}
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
          title={t.lock.enter}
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
          at={schedule.at}
          playing={preview.item?.userKey === schedule.row.key && preview.video}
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
          <View style={{ height: bar }} />
          {page ? (
            <>
              <Ruler store={store} width={timeline} />
              <GridSkeleton rows={fill(u.height - frame.top - bar, sz.row).length} />
            </>
          ) : (
            <View style={{ flex: 1, paddingHorizontal: 12 }}>
              {lines(u.height - frame.top - bar, 64, 'tv-loading', u.width - 24, u.radius.poster)}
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
    return <EmptyLive t={lt} hidden={hidden?.source.entry.id} testID="screen-tv" />;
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
      <Clock tick={follow} />
      <Ruler store={store} width={timeline} onNow={toNow} onDay={wide ? undefined : () => setSheet(true)} />
      <View style={{ height: 1, backgroundColor: color.hairline }} />
      <View style={{ flex: 1 }} testID="tv-rows">
        {/* Under the rows: their texts are drawn over it. */}
        <NowLine store={store} />
        <Appear after={skeleton.current} style={{ flex: 1 }}>
          {rows.length ? (
            <RowList
              ref={list}
              count={rows.length}
              row={sz.row}
              renderRow={renderRow}
              onAhead={rows.prefetch}
              initialPos={store.getState().pos}
              // Room for the first and the last row's ring, which the list would clip.
              pad={ringRoom(u)}
              end={wide ? 0 : frame.bottom}
              style={[{ flex: 1 }, drag.scrollStyle]}
              scrollProps={pull.handlers}
              scrollEnabled={drag.scrollEnabled}
            />
          ) : (
            <Text variant="body" tone="ash" style={{ padding: wide ? u.px(24) : 16 }}>
              {lt.emptyGroup}
            </Text>
          )}
        </Appear>
      </View>
    </View>
  );

  if (!wide) {
    return (
      <PhoneTv
        page={page}
        bar={bar}
        asGuide={asGuide}
        setAsGuide={setAsGuide}
        label={label}
        rows={rows}
        listFocus={listFocus}
        pos={store.getState().pos}
        rail={cats}
        recentKey={!preview.item ? recent[0] : undefined}
        all={all}
        catId={catId}
        preview={preview}
        epg={epg}
        grid={grid}
        pull={pull}
        banner={banner}
        t={t}
        lt={lt}
        onBack={() => setPage(false)}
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
            borderRightColor: color.hairline,
          }}
        >
          <Drawer
            items={cats}
            chosen={catId}
            focus={drawerFocus}
            onPress={pick}
            onLong={onCatLong}
            onExit={onDrawerExit}
          />
        </DrawerBox>
      ) : null}
      <Slide by={sz.drawer} open={drawer}>
        <Band
          rows={rows}
          guides={guides}
          store={store}
          preview={preview}
          box={videoBox}
          x0={frame.rail + (drawer ? sz.drawer : 0)}
          top={bandTop}
          lt={lt}
        />
        <View style={{ flex: 1, paddingHorizontal: sz.side, paddingBottom: sz.bottom, backgroundColor: color.ink }}>
          {banner}
          {!u.tv ? (
            <Pressable
              onPress={() => setDrawer(!drawer)}
              accessibilityRole="button"
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                paddingVertical: u.px(8),
                paddingLeft: sz.edge + sz.pad,
              }}
              testID="tv-categories"
            >
              <Text variant="heading" numberOfLines={1}>
                {label}
              </Text>
              <Icon name={drawer ? 'chevron-left' : 'chevron-right'} size={u.px(28)} color={color.ash} />
            </Pressable>
          ) : !drawer ? (
            // A TV with the drawer closed still says which category the guide shows.
            <Text
              variant="heading"
              numberOfLines={1}
              style={{ paddingVertical: u.px(8), paddingLeft: sz.edge + sz.pad }}
              testID="tv-category-title"
            >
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

/** The drawer's slide, 260 ms. */
const DRAWER_MS = 260;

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
        {own && failed ? t.noGuideFailed : t.noGuide}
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

/** The drawer slides in from the left as it opens. */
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

/** Locks a source's group behind the profile's PIN (shut at once), or takes the lock off. */
function setGroupLock(sourceId: string, name: string, on: boolean): void {
  if (on) closeGroup(sourceId, name);
  settings.editGroups(sourceId, (p) => ({
    ...p,
    locked: (p?.locked ?? []).filter((n) => n !== name).concat(on ? [name] : []),
  }));
}

/** The category drawer: the categories; OK shows one, a held OK or Menu opens a group's menu. Focus alone
 *  changes nothing. */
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
  focus: ListFocus;
  onPress(e: RailEntry): void;
  onLong(e: RailEntry): void;
  onExit(dir: string): boolean;
}): ReactElement {
  const u = useUi();
  const render = useRailCell(chosen);
  return (
    <FocusList
      items={items}
      itemHeight={liveSizes(u).railRow + u.focusRoom}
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

/** The top of the wide screen: the focused programme (or the channel), and the preview on the right. It follows the
 *  focus once the keys rest. */
function Band({
  rows,
  guides,
  store,
  preview,
  box,
  x0,
  top,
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
  const progs = useProgrammes(g, row?.channel.id, time - NEAR_SEC, time + NEAR_SEC);
  const p = progs && progs.length ? progs[programmeAt(progs, time)] : undefined;
  const on = !!p && p.start <= time && p.end > time ? p : timeStr ? p : undefined;
  const live = !!on && on.start <= now && on.end > now;
  const name = row ? nameAndQuality(channelLabel(row.channel).name).name : '';
  const description = useDescription(g, row?.channel.id, on);
  const plate = !preview.video || preview.working;
  const pvLeft = box.left - x0;
  /** Little room beside the preview: the programme's words take fewer lines. */
  const narrow = pvLeft < u.px(640);
  const grid = sizes(u);
  /** The channel on the plate: the one that plays, else the focused one. */
  const plated = item ? item.channel : row?.channel;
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

                numberOfLines={4}
                style={{ textAlign: 'center' }}
                testID="live-failure"
              >
                {cannotPlay(pt, preview.codec) ?? pt.toasts[preview.stopped] ?? pt.toasts.unknown}
              </Text>
            ) : plated ? (
              <LogoPlate uri={plated.logo} name={plated.name} width={u.px(200)} height={u.px(120)} />
            ) : null}
          </View>
        ) : (
          <View style={[{ position: 'absolute', left: u.px(20), top: u.px(20) }, pe.none]}>
            <Chip label={lt.live} tone="live" testID="tv-live-bug" />
          </View>
        )}
        {preview.waiting ? (
          <View style={[{ position: 'absolute', left: u.px(14), bottom: u.px(14) }, pe.none]}>
            <OnMedia.Provider value={true}>
              <Chip label={lt.waiting} tone="note" />
            </OnMedia.Provider>
          </View>
        ) : null}
      </View>
      {row ? (
        <View
          style={{
            position: 'absolute',
            // In line with the guide's texts under it.
            left: grid.side + grid.edge + grid.pad,
            right: u.width - x0 - pvLeft + u.px(20),
            top: box.top,
            height: box.height,
          }}
          testID="tv-summary"
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', height: u.px(60) }}>
            <LogoPlate uri={row.channel.logo} name={row.channel.name} width={u.px(120)} height={u.px(48)} />
            <Text variant="body" tone="ash" numberOfLines={1} style={{ flex: 1, marginLeft: u.px(18) }}>
              {on ? `${row.num}  ${name}` : String(row.num)}
            </Text>
          </View>
          <Text
            variant="title"
            numberOfLines={pvLeft < u.px(400) ? 1 : 2}
            style={{ marginTop: u.px(8) }}
            testID="tv-title"
          >
            {on ? on.title : name}
          </Text>
          {on ? (
            <Text variant="body" tone="ash" numberOfLines={1} style={[tabular, { marginTop: u.px(8) }]}>
              {[formatSpan(on.start, on.end, lang), live ? timeLeft(programmeMinutesLeft(on, now), lang) : '']
                .filter(Boolean)
                .join(' · ')}
            </Text>
          ) : progs ? null : (
            <View style={{ marginTop: u.px(14) }}>
              <LineBar width="60%" />
            </View>
          )}
          {live ? (
            <View style={{ width: u.px(440), marginTop: u.px(10) }}>
              <Progress value={progressOf(on, now)} height={Math.max(3, u.px(6))} />
            </View>
          ) : null}
          {on && description ? (
            <Text variant="body" numberOfLines={narrow ? 2 : 3} style={{ marginTop: u.px(10) }} testID="tv-description">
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
  const fn = useLatest(pick);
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

/** Phones: the categories page, or a category's page under the preview. */
function PhoneTv(p: {
  page: boolean;
  /** The band under the status bar: Back and the page's name, or the room the words take over the categories. */
  bar: number;
  asGuide: boolean;
  setAsGuide(v: boolean): void;
  label: string;
  rows: Rows;
  listFocus: ListFocus;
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
  /** Pulled down from its top (either page), Search: `usePullSearch`. */
  pull: ReturnType<typeof usePullSearch>;
  banner: ReactElement | null;
  t: TvStrings;
  lt: LiveStrings;
  onBack(): void;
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
  const pull = p.pull;
  const renderRow = useCallback(
    ({ pos, focused }: { pos: number; focused: boolean }) => (
      <RowCell rows={rows} pos={pos} focused={focused} epg={p.epg} tag={tag} />
    ),
    [rows, p.epg, tag],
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
  const head = !p.page ? (
    <View style={{ height: top + p.bar, backgroundColor: color.ink }} />
  ) : (
    <View
      style={{
        height: top + p.bar,
        paddingTop: top,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.gutter,
        backgroundColor: color.ink,
      }}
    >
      <BackButton onPress={p.onBack} testID="tv-back" />
      <Text variant="heading" numberOfLines={1} accessibilityRole="header" style={{ flex: 1, marginLeft: 8 }}>
        {p.label}
      </Text>
    </View>
  );
  const mini = <MiniPlayer preview={p.preview} onFull={p.onFull} testID="tv-mini" />;
  if (!p.page) {
    const alls = p.rail.filter((x) => x.kind === 'all');
    // Sport is the words' other side, not a tile.
    const tiles = p.rail.filter((e) => e.kind !== 'group' && e.kind !== 'sport' && (e.kind !== 'all' || e === alls[0]));
    const cats = p.rail.filter((e) => e.kind === 'group' || (e.kind === 'all' && alls.length > 1));
    return (
      <View style={{ flex: 1 }} testID="screen-tv">
        {head}
        {mini}
        <View style={{ flex: 1, backgroundColor: color.ink }}>
          <LegendList
            data={cats}
            keyExtractor={(e) => e.id}
            estimatedItemSize={52}
            recycleItems={false}
            style={{ flex: 1 }}
            {...pull.handlers}
            ListHeaderComponent={
              // Below the words' band and its fade.
              <View style={{ paddingTop: 16 }}>
                {recentRow ? <ResumeCard row={recentRow} onPress={p.onRow} /> : null}
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 }}>
                  {tiles.map((e) => (
                    <View key={e.id} style={{ width: tiles.length === 1 ? '100%' : '50%', padding: 4 }}>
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
                          borderColor: color.hairline,
                        }}
                        testID={`tv-tile-${e.kind}`}
                      >
                        <Icon
                          name={e.kind === 'fav' ? 'star-on' : e.kind === 'recent' ? 'recall' : 'live'}
                          size={20}
                          color={color.bone}
                        />
                        <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
                          <Text variant="body" numberOfLines={1} style={{ flex: 1, ...font('600') }}>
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
                  {p.lt.categories.toUpperCase()}
                </Text>
              </View>
            }
            // The rows run under the bar, the last one rests above it.
            ListFooterComponent={<View style={{ height: bottom }} />}
            renderItem={({ item }: { item: RailEntry }) => (
              <Pressable
                onPress={() => p.onPick(item)}
                onLongPress={() => p.onCatLong(item)}
                accessibilityRole="button"
                style={{
                  height: 52,
                  paddingLeft: u.gutter + (item.indent ? 14 : 0),
                  paddingRight: u.gutter,
                  flexDirection: 'row',
                  alignItems: 'center',
                  backgroundColor: item.id === p.catId ? color.cardFocus : 'transparent',
                }}
                testID={`tv-cat-${item.id}`}
              >
                <View
                  style={{
                    position: 'absolute',
                    left: u.gutter + (item.indent ? 14 : 0),
                    right: 0,
                    bottom: 0,
                    height: 1,
                    backgroundColor: color.hairline,
                  }}
                />
                <Text variant="body" numberOfLines={1} style={{ flex: 1, ...font('500') }}>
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
        {pull.cue}
        {p.overlays}
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }} testID="screen-tv">
      {head}
      {mini}
      <View style={{ flex: 1, backgroundColor: color.ink, paddingBottom: rows.length ? 0 : bottom }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, height: 44 }}>
          <Text variant="caption" tone="ash" style={{ flex: 1 }}>
            {plural(p.rows.length, lang, p.lt.channels)}
          </Text>
          <Pressable
            onPress={() => p.setAsGuide(!p.asGuide)}
            accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', height: 44, paddingLeft: 16 }}
            testID="tv-view"
          >
            <Icon name={p.asGuide ? 'list' : 'calendar'} size={18} color={color.bone} />
            <Text variant="caption" style={[font('700'), { marginLeft: 6 }]}>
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
                rows={rows.length}
                onAhead={rows.prefetch}
                itemHeight={liveSizes(u).row + u.focusRoom}
                focus={p.listFocus}
                initialIndex={p.pos}
                inset={8}
                end={bottom}
                renderCell={renderRow}
                onPress={pressRow}
                onLongPress={holdRow}
                scroll={pull.handlers}
                testID="tv-list"
              />
            ) : (
              pull.area(
                <Text variant="body" tone="ash" style={{ padding: 16 }}>
                  {p.lt.emptyGroup}
                </Text>,
              )
            )}
          </View>
        )}
      </View>
      {pull.cue}
      {p.numbers}
      {p.overlays}
    </View>
  );
}

/** Move to the top, up and down in a list of `count`: only the ways it can go from `at`. */
function MoveLines({
  at,
  count,
  t,
  id,
  onMove,
}: {
  at: number;
  count: number;
  t: TvStrings;
  id: string;
  onMove(to: 'top' | 1 | -1): void;
}): ReactElement {
  return (
    <>
      {at > 0 ? (
        <>
          <Line icon="chevron-up" label={t.menu.top} onPress={() => onMove('top')} testID={`${id}-top`} />
          <Line icon="chevron-up" label={t.menu.up} onPress={() => onMove(-1)} testID={`${id}-up`} />
        </>
      ) : null}
      {at < count - 1 ? (
        <Line icon="chevron-down" label={t.menu.down} onPress={() => onMove(1)} testID={`${id}-down`} />
      ) : null}
    </>
  );
}

/** A channel's menu: watch the programme on now from its start (catch-up), its next show, favourite, hide its category.
 *  A centred dialog. */
function ChannelMenu({
  row,
  guide,
  inFavourites,
  t,
  lt,
  onClose,
  onRestart,
  onNext,
}: {
  row: LiveRow;
  guide: Guide | null | undefined;
  /** Shown from Favourites: the channel moves in that list (Move up / Move down). */
  inFavourites: boolean;
  t: TvStrings;
  lt: LiveStrings;
  onClose(): void;
  onRestart(p: Programme): void;
  onNext(p: Programme): void;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const now = nowSec();
  const fav = useUser((s) => !!s.entries[row.key]?.fav);
  const favs = favouriteKeys();
  useGuideFor(guide, row.channel.id);
  const [onAir, after] = guide?.nowNext(row.channel.id, now) ?? [];
  const next = after && after.start < now + 12 * 3600 ? after : undefined;
  const restart = onAir && (row.channel.catchupDays ?? 0) > 0 ? onAir : undefined;
  return (
    <Dialog
      title={channelLabel(row.channel).name}
      focusKey="tv-menu"
      onClose={onClose}
      testID="tv-menu"
      peek={linePitch(u)}
    >
      {restart ? (
        <Line icon="restart" label={t.menu.restart} onPress={() => onRestart(restart)} testID="tv-menu-restart" />
      ) : null}
      {next ? (
        <Line
          icon="calendar"
          label={`${formatTime(next.start, lang)}  ${next.title}`}
          onPress={() => onNext(next)}
          testID="tv-menu-next"
        />
      ) : null}
      <Line
        icon={fav ? 'star-on' : 'star'}
        label={fav ? lt.removeFavourite : lt.addFavourite}
        onPress={() => {
          toggleFavourite(row);
          onClose();
        }}
        testID="tv-menu-fav"
      />
      {fav && inFavourites ? (
        <MoveLines
          at={favs.indexOf(row.key)}
          count={favs.length}
          t={t}
          id="tv-menu"
          onMove={(to) => {
            user.moveFavouriteChannel(row.key, to);
            onClose();
          }}
        />
      ) : null}
      {row.channel.group ? (
        <Line
          icon="eye-off"
          label={t.menu.hideGroup}
          value={row.channel.group}
          onPress={() => {
            settings.editGroups(row.source.entry.id, (g) => toggleHidden(g, row.channel.group!));
            onClose();
          }}
          testID="tv-menu-hide"
        />
      ) : null}
    </Dialog>
  );
}

/** A category's menu: hide it, lock it behind the profile's PIN or take the lock off (not on a kids profile), or move
 *  it in its source's order. */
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
  const u = useUi();
  const sid = entry.sourceId ?? '';
  const order = rail.filter((e) => e.kind === 'group' && e.sourceId === sid).map((e) => e.group!);
  const move = (to: 'top' | 1 | -1): void => {
    settings.editGroups(sid, (g) => ({ ...g, order: moveName(order, entry.group!, to) }));
    onClose();
  };
  return (
    <Dialog title={entry.label} focusKey="tv-cat-menu" onClose={onClose} testID="tv-cat-menu" peek={linePitch(u)}>
      <Line
        icon="eye-off"
        label={t.menu.hideGroup}
        onPress={() => {
          settings.editGroups(sid, (g) => toggleHidden(g, entry.group!));
          onClose();
        }}
        testID="tv-cat-menu-hide"
      />
      {kids ? null : entry.lock ? (
        <Line icon="lock" label={t.menu.unlock} onPress={() => onLock('unlock')} testID="tv-cat-menu-unlock" />
      ) : (
        <Line icon="lock" label={t.menu.lock} onPress={() => onLock('lock')} testID="tv-cat-menu-lock" />
      )}
      <MoveLines at={order.indexOf(entry.group!)} count={order.length} t={t} id="tv-cat-menu" onMove={move} />
    </Dialog>
  );
}

/** Locking a group asks the profile's PIN, and this profile has none: Settings › Profiles opens on it. */
function NoPinDialog({ t, onClose, onSettings }: { t: TvStrings; onClose(): void; onSettings(): void }): ReactElement {
  const st = useStrings(shellStrings);
  return (
    <Dialog title={t.lock.noPinTitle} focusKey="tv-nopin" onClose={onClose} testID="tv-nopin">
      <DialogActions>
        <Button primary label={t.lock.setPin} focusKey="tv-nopin-set" testID="tv-nopin-set" onPress={onSettings} />
        <Button label={st.cancel} focusKey="tv-nopin-cancel" testID="tv-nopin-cancel" onPress={onClose} />
      </DialogActions>
    </Dialog>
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
      peek.some((r) => dayProgrammes(guides.get(r.source.entry.id), r.channel.id, d).length > 0);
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
        <Button label={lt.schedule.now} focusKey="time-now" testID="time-now" onPress={onNow} />
      </View>
      {list.map(({ k, day }) => (
        <View key={day} style={{ flexDirection: 'row', marginBottom: gap * 1.5 }}>
          <Text variant="body" style={{ width: 88, paddingTop: 12 }}>
            {dayName(day, now, lt, lang)}
          </Text>
          <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap' }}>
            {HOURS.map((h) => (
              <Pressable
                key={h}
                accessibilityRole="button"
                accessibilityLabel={`${dayName(day, now, lt, lang)} ${formatTime(atHour(day, h), lang)}`}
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
                <Text variant="caption" style={tabular}>
                  {formatTime(atHour(day, h), lang)}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>
      ))}
    </Sheet>
  );
}
