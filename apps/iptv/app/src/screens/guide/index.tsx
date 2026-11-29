// Guide screen (DESIGN §5.3 Guide row, §5.5, §5.6): the programmes of the group selected in Live. The focused programme is
// described in a band on top; below are the day, "Now" and the group, the time ruler and a vertical Legend List of channels.
// The horizontal axis is a 2 h window snapped to 30 min, with the programmes of a row found by binary search in the
// EpgWindow arrays (no nested horizontal scroller); Left and Right past its edge (and RW/FF) move it by 30 min. The
// now-line stands at ~1/3 on open. A phone shows a list of channels with the programme at the selected time and the next.
// Connections: browsing reads only the stored guide (data.epg.window). Earlier programmes of an archive channel are the one
// thing the provider is asked for, and only by pressing OK on the row that offers them. No stream is ever on screen here
// (the shell stops a preview that leaves Live, Player stops its own), so there is no video box.
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Pressable, Text, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { RowFlag, type PlaybackController, type ScreenProps, type SectionView, type SourceId } from '../../contracts';
import { isBlocked, lockNow, useAccess, useHidden } from '../../data/access';
import { useServices } from '../../services';
import { setFocus } from '../../focus';
import { LogoPlate, Progress } from '../../ui/live';
import { usePress } from '../../ui/press';
import { useUi, type Ui } from '../../ui/theme';
import { PinPrompt } from '../access/PinPrompt';
import { entryIndexes, stepChannel, type ListData } from '../live/channels';
import { fmtDay, fmtTime } from '../live/format';
import { useScreenKeys, type KeyInfo } from '../live/keys';
import { buildRail, type RailEntry } from '../live/rail';
import { followSections, indexOfRow, notePlayed, resolveRow, useLiveSession } from '../live/session';
import { liveStrings } from '../live/strings';
import { useNowSec } from '../live/ticker';
import { useUserTick } from '../movies/hooks';
import { useStartPlay } from '../start-play';
import { nowLine, openingStart, shiftStart, SNAP_SEC, TV_WIDTH_SEC } from './grid';
import { groupKey, Groups } from './Groups';
import { GuideRow, rowKey, type GuideCtx } from './Row';
import { cellsOf, createGuideStore, createKeyRate, createRest, createRowFetcher, offersEarlier, programmesToWindow, rowWindow, XMLTV_BACK_SEC, type GuideStore } from './store';
import { guideStrings, nearDay, timing, type GuideStrings } from './strings';
import { bandLogo, headerHeight, rowHeight, styles } from './styles';

const clock = (): number => Math.floor(Date.now() / 1000);
/** The group is shared with Live. */
const applyGroup = (id: string): void => { useLiveSession.setState({ railId: id }); };

export function Screen({ nav, params }: ScreenProps) {
  const { data, locale, target } = useServices();
  const u = useUi(target.deviceClass);
  const t = guideStrings(locale);
  const source = data.activeSource();
  const s = source ? data.section(source, 'live') : undefined;
  if (!source || !s || s.count === 0) return <View testID="screen-guide" style={styles(u).root}><Text style={styles(u).emptyScreen}>{t.noChannels}</Text></View>;
  return <Guide key={source} nav={nav} {...(params ? { params } : {})} source={source} s={s} t={t} u={u} />;
}

function Guide({ nav, source, s, t, u }: ScreenProps & { source: SourceId; s: SectionView; t: GuideStrings; u: Ui }) {
  const { data, playback, keys, locale, marks } = useServices();
  const st = styles(u);
  const host = useRef<View>(null);
  const lt = liveStrings(locale);

  // ── group: Live's rail, scoped to its selection ──
  const { locked, blocked } = useHidden(data, source, s);
  useUserTick(data.user);                                 // the PIN may be set or removed
  const relock = useAccess((a) => a.unlocked) && data.user.pin.isSet();
  const rail = useMemo(() => buildRail({ section: s, source, t: lt, favorites: data.user.favorites(), history: data.user.history(), prefs: data.user.groups(source),
    locked, relock, ...(blocked ? { blocked } : {}) }), [s, source, lt, data, locked, blocked, relock]);
  // Read from the session, not copied: a refresh of the catalogue moves it to the new category index.
  useEffect(() => followSections(data), [data]);
  const railId = useLiveSession((x) => x.railId) ?? 'all';
  const entry = rail.find((e) => e.id === railId) ?? rail.find((e) => e.id === 'all');
  const list: ListData = useMemo(() => Array.from(entryIndexes(s, entry, { favorites: data.user.favorites(), history: data.user.history() }, blocked)), [s, entry?.id, data, blocked]);
  const pinOpen = entry?.kind === 'locked';
  // The groups of a run are one entry, except the one selected in Live.
  const groups = useMemo(() => rail.filter((e) => e.kind !== 'group' || !e.run || e.id === entry?.id), [rail, entry?.id]);
  const [choosing, setChoosing] = useState(false);

  const store = useState<GuideStore>(() => {
    const now = clock(), start = openingStart(now);
    return createGuideStore(start, u.stacked ? now : start);
  })[0];
  const start = store((x) => x.start);
  const latest = useRef({ s, list, choosing });
  latest.current = { s, list, choosing };
  const rows = useRef<LegendListRef | null>(null);
  const reveal = useCallback((index: number) => { void rows.current?.scrollToIndex({ index, animated: false, viewPosition: 0.4 })?.catch?.(() => undefined); }, []);

  // One timer for the focus moves that wait for the next render: the newest one wins, leaving cancels it.
  const focusTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const focusSoon = useCallback((key: () => string) => {
    if (focusTimer.current) clearTimeout(focusTimer.current);
    focusTimer.current = setTimeout(() => void setFocus(key()), 0);
  }, []);
  useEffect(() => () => { if (focusTimer.current) clearTimeout(focusTimer.current); }, []);
  const focusGrid = useCallback((at?: number) => focusSoon(() => {
    const pos = at ?? store.getState().focusPos;
    reveal(pos);
    return rowKey(pos);
  }), [focusSoon, store, reveal]);

  const rest = useMemo(() => createRest(applyGroup), []);
  useEffect(() => rest.cancel, [rest]);
  const onRest = useCallback((e: RailEntry) => { if (e.kind === 'relock') rest.cancel(); else rest.on(e.id); }, [rest]);
  const choose = useCallback((id: string) => {
    rest.cancel();
    applyGroup(id);
    setChoosing(false);
  }, [rest]);
  const onPick = useCallback((e: RailEntry) => {
    if (e.kind === 'relock') {                            // the panel stays open, without the groups that are closed now
      rest.cancel();
      lockNow();
      applyGroup('all');
      focusSoon(() => groupKey('all'));
      return;
    }
    choose(e.id);
    if (e.kind === 'locked') focusSoon(() => 'live-pin-1');
    else if (latest.current.list.length || e.id !== entry?.id) focusGrid();
    else focusSoon(() => 'guide-group');
  }, [choose, rest, focusSoon, focusGrid, entry?.id]);
  const onUnlocked = useCallback(() => { choose('all'); focusGrid(); }, [choose, focusGrid]);
  const openGroups = useCallback(() => setChoosing(true), []);
  const closeGroups = useCallback(() => {
    rest.cancel();
    setChoosing(false);
    focusSoon(() => 'guide-group');
  }, [rest, focusSoon]);

  // ── programmes ──
  const fetcher = useMemo(() => createRowFetcher(data, source, store), [data, source, store]);
  useEffect(() => () => fetcher.drop(), [fetcher]);
  // Before the new list or catalogue is painted, and before its rows ask for their programmes.
  useLayoutEffect(() => { store.setState({ archive: {}, loading: -1 }); }, [s, store]);
  const first = useMemo(() => (s.flags[list[0] ?? 0]! & RowFlag.separator ? Math.max(0, stepChannel(s, list, 0, 1)) : 0), [s, list]);
  useLayoutEffect(() => {
    fetcher.drop();
    store.setState({ rows: {}, focusPos: first });
  }, [list, first, store, fetcher]);
  useEffect(() => {
    if (latest.current.choosing) return;                  // the focus stays on the groups
    // `first`, not focusPos: norigin may focus a new row that has the key of the one focused before.
    if (list.length) focusGrid(first);
  }, [list, first, focusGrid]);

  // epg:window-shifted after the browser painted the commit that moved the window (§6 "EPG window shift"): the passive
  // effect of that commit plus one frame.
  const shownStart = useRef(start);
  useEffect(() => {
    if (shownStart.current === start) return;
    shownStart.current = start;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => marks('epg:window-shifted'));
    else marks('epg:window-shifted');
  }, [start, marks]);

  /** Moves the window and drops its programmes in one update: they are never drawn at other times. */
  const moveTo = useCallback((next: number, focusTime: number) => {
    store.setState(next === store.getState().start ? { focusTime } : { start: next, rows: {}, focusTime });
  }, [store]);
  const shift = useCallback((steps: number, from = store.getState().focusTime) => {
    const next = shiftStart(store.getState().start, steps);
    moveTo(next, Math.max(next, Math.min(from + steps * SNAP_SEC, next + TV_WIDTH_SEC - 1)));
  }, [store, moveTo]);
  const toNow = useCallback(() => {
    const now = clock();
    moveTo(openingStart(now), now);
    if (latest.current.list.length) focusGrid();
  }, [moveTo, focusGrid]);

  // ── play ──
  useEffect(() => {
    const note = (): void => {
      const i = playingIndex(playback, source);
      if (store.getState().playing !== i) store.setState({ playing: i });
    };
    note();
    return playback.on(note);
  }, [playback, source, store]);
  const startPlay = useStartPlay(playback);
  /** False when the row may no longer be opened: the lock closed, or a refresh gave its number to another channel. */
  const same = useCallback((i: number) => data.section(source, 'live') === s && !isBlocked(data, source, 'live', i), [data, source, s]);
  const play = useCallback((i: number) => {
    void startPlay(async (r) => {
      const row = await resolveRow(data, source, i);
      if (!r.current() || !same(i)) return;               // asked again: the row was read meanwhile
      notePlayed(source, i, (latest.current.list as number[]).filter((x) => !(s.flags[x]! & RowFlag.separator)));
      await r.play({ ref: row.ref, row, idx: i });
      if (!r.current()) return;
      r.finish();
      nav.push('player', { idx: i });
    });
  }, [data, source, s, nav, startPlay, same]);
  /** The only request to the provider of this screen: one at a time, never by itself. */
  const loadEarlier = useCallback((i: number) => {
    if (store.getState().loading >= 0) return;
    store.setState({ loading: i });
    const current = (): boolean => latest.current.s === s && store.getState().loading === i;
    void (async () => {
      try {
        const row = await resolveRow(data, source, i);
        if (!host.current || !current() || !same(i)) return;
        const ps = await data.epg.archive(row.ref);
        if (current()) store.setState({ archive: { ...store.getState().archive, [i]: programmesToWindow(i, ps) } });
      } catch { /* OK asks again */ } finally {
        if (current()) store.setState({ loading: -1 });
      }
    })();
  }, [data, source, s, store, same]);
  const onOpen = useCallback((pos: number) => {
    const i = latest.current.list[pos];
    if (i === undefined || s.flags[i]! & RowFlag.separator || !same(i)) return;
    const x = store.getState();
    if (offersEarlier(s, i, x.start, rowWindow(x, i, clock()), clock())) loadEarlier(i);
    else play(i);
  }, [s, store, play, loadEarlier, same]);

  // ── remote ──
  const onFocus = useCallback((pos: number) => {
    if (store.getState().focusPos !== pos) store.setState({ focusPos: pos });
    reveal(pos);
  }, [store, reveal]);
  const onArrow = useCallback((pos: number, dir: string, held: boolean) => {
    const l = latest.current.list;
    if (dir === 'up' || dir === 'down') {
      const to = stepChannel(s, l, pos, dir === 'down' ? 1 : -1);
      if (to >= 0) {
        reveal(to);
        void setFocus(rowKey(to));
      } else if (dir === 'up' && !held) void setFocus('guide-group'); // a held key stops at the first channel
      return;
    }
    const step = dir === 'right' ? 1 : -1;
    const x = store.getState();
    if (u.stacked) { shift(step); return; }
    const rd = rowWindow(x, l[pos]!, clock());
    const { a, b, at } = cellsOf(rd, x.start, x.focusTime);
    const to = at + step;
    if (rd && at >= 0 && to >= a && to < b) store.setState({ focusTime: Math.max(rd.w.start[to]!, x.start) });
    else shift(step, rd && at >= 0 ? Math.max(rd.w.start[at]!, x.start) : x.focusTime);
  }, [s, store, shift, reveal, u.stacked]);
  const toolArrow = useCallback((dir: string) => {
    if (dir !== 'down' || pinOpen || !latest.current.list.length) return true;
    focusGrid();
    return false;
  }, [focusGrid, pinOpen]);

  const rate = useMemo(() => createKeyRate(store), [store]);
  useEffect(() => rate.dispose, [rate]);
  const onKey = useCallback((k: KeyInfo) => {
    rate.note(k.at);
    if (k.action === 'back') {
      if (latest.current.choosing) { closeGroups(); return true; }
      useLiveSession.setState({ returning: true });
      nav.back();
      return true;
    }
    if (k.action !== 'ff' && k.action !== 'rw') return false;
    if (!latest.current.choosing) shift(k.action === 'ff' ? 1 : -1);
    return true;
  }, [nav, shift, rate, closeGroups]);
  useScreenKeys(host, keys, onKey);

  const ctx: GuideCtx = useMemo(() => ({ s, list, store, fetcher, t, u, onFocus, onArrow, onOpen }), [s, list, store, fetcher, t, u, onFocus, onArrow, onOpen]);
  const rowH = rowHeight(u), headerH = headerHeight(u);
  return (
    <View ref={host} testID="screen-guide" style={st.root}>
      <View style={st.body}>
        {pinOpen || u.stacked ? null : <Band ctx={ctx} />}
        <View style={[st.tools, pinOpen ? st.toolsTop : null]}>
          {u.stacked ? null : <Day store={store} t={t} u={u} />}
          <Tool id="guide-now" u={u} label={t.now} onPress={toNow} onArrow={toolArrow} />
          <Tool id="guide-group" u={u} group={t.group} label={entry?.label ?? ''} onPress={openGroups} onArrow={toolArrow}><View style={[st.tri, st.triDown]} /></Tool>
          {/* Mouse: the remote has Left and Right. */}
          {u.tv || u.stacked ? null : <Shift u={u} t={t} shift={shift} onArrow={toolArrow} />}
        </View>
        {pinOpen ? <PinPrompt onUnlocked={onUnlocked} /> : (
          <>
            {u.stacked ? (
              <View style={st.tools}>
                <Shift u={u} t={t} shift={shift} onArrow={toolArrow}><PhoneTime store={store} t={t} u={u} /></Shift>
              </View>
            ) : <Ruler store={store} t={t} u={u} />}
            {list.length === 0 ? <Text style={st.empty}>{t.noChannels}</Text> : (
              <View style={st.rows}>
                <LegendList
                  key={entry?.id}
                  ref={rows}
                  data={list as readonly number[]}
                  keyExtractor={(_, k) => String(k)}
                  getFixedItemSize={(i: number) => (s.flags[i]! & RowFlag.separator ? headerH : rowH)}
                  estimatedItemSize={rowH}
                  recycleItems={false}
                  extraData={ctx}
                  renderItem={({ index }) => <GuideRow pos={index} ctx={ctx} />}
                />
                {u.stacked ? null : <NowLine store={store} u={u} />}
              </View>
            )}
          </>
        )}
      </View>
      {choosing ? <Groups u={u} t={t} entries={groups} selected={entry?.id} onRest={onRest} onPick={onPick} onClose={closeGroups} /> : null}
    </View>
  );
}

/** Row index of the live channel that plays (known once a screen has read its row), else -1. */
function playingIndex(playback: PlaybackController, source: SourceId): number {
  const p = playback.state();
  if (!p.live || !p.ref || p.ref.kind !== 'live' || p.ref.source !== source || p.status === 'idle' || p.status === 'error') return -1;
  return indexOfRow(p.row) ?? -1;
}

/** The focused programme. Its channel and its programme come from the same row, so they always match. */
const Band = memo(function Band({ ctx }: { ctx: GuideCtx }): ReactElement {
  const { s, list, store, t, u } = ctx;
  const st = styles(u);
  const nowSec = useNowSec();
  const pos = store((x) => x.focusPos);
  const i = list[pos];
  const start = store((x) => x.start);
  const time = store((x) => x.focusTime);
  const rd = store((x) => (i === undefined ? undefined : rowWindow(x, i, nowSec)));
  const fast = store((x) => x.fast);
  if (i === undefined) return <View testID="guide-preview" style={st.band} />;
  const { at } = cellsOf(rd, start, time);
  const p = rd && at >= 0 ? { title: rd.w.title[at] ?? '', start: rd.w.start[at]!, stop: rd.w.stop[at]! } : undefined;
  const name = s.name(i);
  const num = s.num?.[i] ? String(s.num[i]) : '';
  const older = offersEarlier(s, i, start, rd, nowSec);
  const about = p ? [num, name, timing(t, p.start, p.stop, nowSec)] : [num];
  return (
    <View testID="guide-preview" style={st.band}>
      <LogoPlate u={u} src={s.icon(i)} name={name} wait={fast} {...bandLogo(u)} />
      <View style={st.bandText}>
        <Text testID="guide-channel" style={st.channel} numberOfLines={1}>{about.filter((x) => x).join(' · ')}</Text>
        <Text style={st.heading} numberOfLines={1}>{p ? p.title : name}</Text>
        <View style={st.line}>
          <Text style={st.times} numberOfLines={1}>{p ? `${fmtTime(p.start)}–${fmtTime(p.stop)}` : rd === undefined ? '' : t.noInfo}</Text>
          {p && p.start <= nowSec && p.stop > nowSec
            ? <View style={st.progress}><Progress u={u} value={(nowSec - p.start) / Math.max(1, p.stop - p.start)} height={Math.max(3, u.px(6))} testID="guide-progress" /></View>
            : null}
        </View>
        <View style={st.hints}>
          <View style={st.keycap}><Text style={st.keycapText}>OK</Text></View><Text style={st.hint}>{older ? t.hintEarlier : t.hintWatch}</Text>
          <View style={st.keycap}><View style={[st.tri, st.triLeft]} /><View style={st.keyGap} /><View style={[st.tri, st.triRight]} /></View><Text style={st.hint}>{t.hintTime}</Text>
        </View>
      </View>
    </View>
  );
});

interface TimeProps { store: GuideStore; t: GuideStrings; u: Ui }

const Day = memo(function Day({ store, t, u }: TimeProps): ReactElement {
  const nowSec = useNowSec();
  const start = store((x) => x.start);
  return <Text style={styles(u).day} numberOfLines={1}>{nearDay(t, start, nowSec) ?? fmtDay(start)}</Text>;
});

const PhoneTime = memo(function PhoneTime({ store, t, u }: TimeProps): ReactElement {
  const st = styles(u);
  const nowSec = useNowSec();
  const time = store((x) => x.focusTime);
  return (
    <View style={st.phoneTime}>
      <Text testID="guide-label" style={st.phoneTimeText} numberOfLines={1}>{`${nearDay(t, time, nowSec) ?? fmtDay(time)} · ${fmtTime(time)}`}</Text>
    </View>
  );
});

const Ruler = memo(function Ruler({ store, t, u }: TimeProps): ReactElement {
  const st = styles(u);
  const nowSec = useNowSec();
  const start = store((x) => x.start);
  const line = nowLine(nowSec, start);
  return (
    <View style={st.ruler}>
      <Text testID="guide-label" style={st.rulerDay} numberOfLines={1}>{start < nowSec - XMLTV_BACK_SEC ? `${t.earlier} · ${fmtDay(start)}` : fmtDay(start)}</Text>
      <View style={st.rulerTrack}>
        {[0, 1, 2, 3].map((q) => <View key={q} style={[st.tick, { left: `${q * 25}%` }]}><Text style={st.tickText}>{fmtTime(start + q * SNAP_SEC)}</Text></View>)}
        {line === undefined ? null : <View style={[st.nowChip, { left: `${line * 100}%` }]}><Text style={st.nowChipText}>{fmtTime(nowSec)}</Text></View>}
      </View>
    </View>
  );
});

const NowLine = memo(function NowLine({ store, u }: { store: GuideStore; u: Ui }): ReactElement | null {
  const st = styles(u);
  const nowSec = useNowSec();
  const line = nowLine(nowSec, store((x) => x.start));
  if (line === undefined) return null;
  return <View style={st.lineTrack}><View testID="guide-now-line" style={[st.nowLine, { left: `${line * 100}%` }]} dataSet={{ frac: line.toFixed(4) }} /></View>;
});

interface ToolProps { id: string; u: Ui; label: string; group?: string; icon?: ReactNode; children?: ReactNode; onPress(): void; onArrow(dir: string): boolean }
const Tool = memo(function Tool({ id, u, label, group, icon, children, onPress, onArrow }: ToolProps): ReactElement {
  const st = styles(u);
  const { ref, focused, hovered, hoverIn, hoverOut } = usePress({ onPress, focusKey: id, onArrow });
  return (
    <Pressable ref={ref} testID={id} accessibilityRole="button" accessibilityLabel={group ? `${group}: ${label}` : label} onPress={onPress} onHoverIn={hoverIn} onHoverOut={hoverOut}
      style={[st.tool, group ? st.toolGroup : null, hovered ? st.hover : null, focused ? st.focused : null]}>
      {icon ?? (
        <>
          {group && !u.stacked ? <Text style={[st.toolDim, focused ? st.onFocus2 : null]}>{group}</Text> : null}
          <Text style={[st.toolText, focused ? st.onFocus : null]} numberOfLines={1}>{label}</Text>
        </>
      )}
      {children}
    </Pressable>
  );
});

function Shift({ u, t, shift, onArrow, children }: { u: Ui; t: GuideStrings; shift(steps: number): void; onArrow(dir: string): boolean; children?: ReactNode }): ReactElement {
  const st = styles(u);
  const before = useCallback(() => shift(-1), [shift]);
  const after = useCallback(() => shift(1), [shift]);
  return (
    <>
      <Tool id="guide-before" u={u} label={t.before} onPress={before} onArrow={onArrow} icon={<View style={[st.tri, st.triLeft]} />} />
      {children}
      <Tool id="guide-after" u={u} label={t.after} onPress={after} onArrow={onArrow} icon={<View style={[st.tri, st.triRight]} />} />
    </>
  );
}
