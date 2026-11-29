// Guide screen (STRETCH; DESIGN §5.3 Guide row, §5.5, §5.6): EPG grid scoped to the group selected in Live (same rail),
// preview on top, a vertical Legend List of channel rows; the horizontal axis is a window start snapped to 30 min, 2 h wide,
// with programmes per row found by binary search in the EpgWindow arrays (no nested horizontal scroller). The now-line sits at
// ~1/3 on open; every channel is listed, rows without data show one "No information" block; archive channels load "Earlier"
// programmes from data.epg.archive. Up/Down are time-aligned through norigin's onArrowPress; Left/Right past the window edge
// shift it by 30 min. One minute ticker atom moves the now-line.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { LegendList } from '@legendapp/list/react-native';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { RowFlag, type DataClient, type EpgWindow, type ScreenProps, type SectionView, type SourceId } from '../../contracts';
import { isBlocked, lockNow, useAccess, useHidden } from '../../data/access';
import { useServices } from '../../services';
import { PinPrompt } from '../access/PinPrompt';
import { setFocus, useFocusable } from '../../focus';
import { entryIndexes, stepChannel, type ListData } from '../live/channels';
import { fmtDay, fmtTime } from '../live/format';
import { useScreenKeys, type KeyInfo } from '../live/keys';
import { buildRail, type RailEntry } from '../live/rail';
import { notePlayed, resolveRow, useLiveSession } from '../live/session';
import { useUserTick } from '../movies/hooks';
import { useStartPlay } from '../start-play';
import { liveStrings } from '../live/strings';
import { C, styles as live } from '../live/styles';
import { useNowSec } from '../live/ticker';
import { cellBox, channelSlots, nowLine, openingStart, programmeAt, programmesIn, shiftStart, TV_WIDTH_SEC } from './grid';
import { guideStrings, type GuideStrings } from './strings';

export const GUIDE_ROW_H = 56;
const NAME_W = 220;
const BATCH_MS = 60;
/** The XMLTV window keeps now − 2 h (§5.6); earlier than that is archive territory. */
const XMLTV_BACK_SEC = 2 * 3600;

interface RowData { w: EpgWindow; k: number }
interface GuideState {
  start: number;
  focusPos: number;
  /** Time the focus is aligned to (start of the focused programme, clipped to the window). */
  focusTime: number;
  /** EPG per row index for the current window start; `null` = fetched, nothing. */
  rows: Readonly<Record<number, RowData | null>>;
  /** Archive programmes per row index (archive channels, on demand). */
  archive: Readonly<Record<number, EpgWindow>>;
}
type GuideStore = UseBoundStore<StoreApi<GuideState>>;

const EMPTY: EpgWindow = { ch: new Uint32Array(0), start: new Uint32Array(0), stop: new Uint32Array(0), title: [], offsets: new Uint32Array(1) };
function programmesToWindow(i: number, ps: readonly { start: number; stop: number; title: string }[]): EpgWindow {
  const sorted = ps.slice().sort((a, b) => a.start - b.start);
  return { ch: Uint32Array.of(i), start: Uint32Array.from(sorted, (p) => p.start), stop: Uint32Array.from(sorted, (p) => p.stop),
    title: sorted.map((p) => p.title), offsets: Uint32Array.of(0, sorted.length) };
}

/** The data a row draws from: archive programmes when the window is before the XMLTV range and the row has them. */
function rowWindow(st: GuideState, i: number, nowSec: number): RowData | null | undefined {
  const a = st.archive[i];
  if (a && st.start < nowSec - XMLTV_BACK_SEC) return { w: a, k: 0 };
  return st.rows[i];
}

export function Screen({ nav, params }: ScreenProps) {
  const { data, locale } = useServices();
  const t = guideStrings(locale);
  const source = data.activeSource();
  const s = source ? data.section(source, 'live') : undefined;
  if (!source || !s || s.count === 0) return <View testID="screen-guide" style={live.root}><Text style={live.empty}>{t.noChannels}</Text></View>;
  return <Guide nav={nav} {...(params ? { params } : {})} source={source} s={s} t={t} />;
}

function Guide({ nav, source, s, t }: ScreenProps & { source: SourceId; s: SectionView; t: GuideStrings }) {
  const { data, playback, keys, locale, marks } = useServices();
  const host = useRef<View>(null);
  const lt = liveStrings(locale);
  const nowSec = useNowSec();

  // same rail as Live, scoped to its selection
  const { locked, blocked } = useHidden(data, source, s);
  useUserTick(data.user);                                 // the PIN may be set or removed
  const relock = useAccess((a) => a.unlocked) && data.user.pin.isSet();
  const rail = useMemo(() => buildRail({ section: s, source, t: lt, favorites: data.user.favorites(), history: data.user.history(), prefs: data.user.groups(source),
    locked, relock, ...(blocked ? { blocked } : {}) }), [s, source, lt, data, locked, blocked, relock]);
  const [railId, setRailId] = useState(() => useLiveSession.getState().railId ?? 'all');
  const entry = rail.find((e) => e.id === railId) ?? rail.find((e) => e.id === 'all');
  const list: ListData = useMemo(() => Array.from(entryIndexes(s, entry, { favorites: data.user.favorites(), history: data.user.history() }, blocked)), [s, entry?.id, data, blocked]);
  const pinOpen = entry?.kind === 'locked';
  const pickRail = useCallback((id: string) => { setRailId(id); useLiveSession.setState({ railId: id }); }, []);
  const onUnlocked = useCallback(() => pickRail('all'), [pickRail]);
  const onRelock = useCallback(() => {
    lockNow();
    pickRail('all');
    setTimeout(() => void setFocus('guide-rail-all'), 0);
  }, [pickRail]);
  const railShown = useMemo(() => {
    const own = (e: RailEntry): boolean => e.kind === 'locked' || e.kind === 'relock';
    return rail.filter((e) => !own(e) && (e.kind !== 'group' || !e.run)).slice(0, 60).concat(rail.filter(own));
  }, [rail]);
  const listRef = useRef(list);
  listRef.current = list;

  const store = useState<GuideStore>(() => create<GuideState>(() => ({
    start: openingStart(Math.floor(Date.now() / 1000)), focusPos: 0, focusTime: Math.floor(Date.now() / 1000), rows: {}, archive: {},
  })))[0];
  const start = store((st) => st.start);

  // batch window fetch for mounted rows, per window start
  const fetcher = useMemo(() => createRowFetcher(data, source, store), [data, source, store]);
  useEffect(() => () => fetcher.dispose(), [fetcher]);
  useEffect(() => { store.setState({ rows: {} }); }, [start, list, store]);
  // epg:window-shifted after the browser painted the commit that moved the window (§6 "EPG window shift"): the passive
  // effect of that commit plus one frame.
  const shownStart = useRef(start);
  useEffect(() => {
    if (shownStart.current === start) return;
    shownStart.current = start;
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => marks('epg:window-shifted'));
    else marks('epg:window-shifted');
  }, [start, marks]);

  const shift = useCallback((steps: number) => {
    const st = store.getState();
    const next = shiftStart(st.start, steps);
    store.setState({ start: next, focusTime: Math.max(next, Math.min(st.focusTime + steps * 1800, next + TV_WIDTH_SEC - 1)) });
    // archive channels: "Earlier" programmes for the focused row once the window leaves the XMLTV range
    const i = listRef.current[st.focusPos];
    if (i !== undefined && next < Math.floor(Date.now() / 1000) - XMLTV_BACK_SEC && s.flags[i]! & RowFlag.archive && !store.getState().archive[i]) {
      void resolveRow(data, source, i).then((row) => data.epg.archive(row.ref)).then((ps) => {
        store.setState({ archive: { ...store.getState().archive, [i]: programmesToWindow(i, ps) } });
      }, () => {});
    }
  }, [store, data, source, s]);

  const startPlay = useStartPlay(playback);
  const play = useCallback((pos: number) => {
    const i = listRef.current[pos];
    if (i === undefined || s.flags[i]! & RowFlag.separator || isBlocked(data, source, 'live', i)) return;
    void startPlay(async (r) => {
      const row = await resolveRow(data, source, i);
      if (!r.current() || isBlocked(data, source, 'live', i)) return; // the lock may close while the row is read
      notePlayed(source, i, (listRef.current as number[]).filter((x) => !(s.flags[x]! & RowFlag.separator)));
      await r.play({ ref: row.ref, row, idx: i });
      if (!r.current()) return;
      r.finish();
      nav.push('player', { idx: i });
    });
  }, [data, source, s, nav, startPlay]);

  const onKey = useCallback((k: KeyInfo) => {
    if (k.action === 'back') { useLiveSession.setState({ returning: true }); nav.back(); return true; }
    if (k.action === 'ff') { shift(1); return true; }
    if (k.action === 'rw') { shift(-1); return true; }
    return false;
  }, [nav, shift]);
  useScreenKeys(host, keys, onKey);

  useEffect(() => {
    const first = s.flags[list[0] ?? 0]! & RowFlag.separator ? Math.max(0, stepChannel(s, list, 0, 1)) : 0;
    store.setState({ focusPos: first });
    if (!list.length) return undefined;                   // empty, or the PIN: the rail keeps the focus
    const tm = setTimeout(() => void setFocus(`guide-${first}-0`), 0);
    return () => clearTimeout(tm);
  }, [list, s, store]);

  const ctx: GuideCtx = useMemo(() => ({ s, list, store, fetcher, t, shift, play }), [s, list, store, fetcher, t, shift, play]);
  const line = nowLine(nowSec, start);

  return (
    <View ref={host} testID="screen-guide" style={styles.root}>
      <GuidePreview ctx={ctx} />
      <View style={styles.body}>
        <View style={styles.rail}>
          {railShown.map((e) => (
            <RailButton key={e.id} id={e.id} label={e.label} selected={e.id === entry?.id} onRest={e.kind === 'relock' ? undefined : () => pickRail(e.id)}
              onPick={e.kind === 'relock' ? onRelock : () => {
                pickRail(e.id);
                if (e.kind === 'locked') setTimeout(() => void setFocus('live-pin-1'), 0);
              }} />
          ))}
        </View>
        {pinOpen ? <PinPrompt onUnlocked={onUnlocked} /> : <View style={styles.grid}>
          <View style={styles.timeline}>
            <Text testID="guide-label" style={[styles.chName, { color: C.dim }]}>{start < nowSec - XMLTV_BACK_SEC ? `${t.earlier} · ${fmtDay(start)}` : `${t.title} · ${fmtDay(start)}`}</Text>
            <View style={styles.timelineTrack}>
              {[0, 1, 2, 3].map((q) => <Text key={q} style={[styles.tick, { left: `${q * 25}%` }]}>{fmtTime(start + q * 1800)}</Text>)}
            </View>
          </View>
          {list.length === 0 ? <Text style={live.empty}>{t.noChannels}</Text> : (
            <View style={styles.rows}>
              <LegendList
                data={list as readonly number[]}
                keyExtractor={(_, i) => String(i)}
                getFixedItemSize={() => GUIDE_ROW_H}
                estimatedItemSize={GUIDE_ROW_H}
                recycleItems={false}
                extraData={ctx}
                renderItem={({ index }) => <GuideRow pos={index} ctx={ctx} />}
              />
              {line !== undefined ? (
                <View pointerEvents="none" style={styles.lineTrack}>
                  <View testID="guide-now-line" style={[styles.nowLine, { left: `${line * 100}%` }]} dataSet={{ frac: line.toFixed(4) }} />
                </View>
              ) : null}
            </View>
          )}
        </View>}
      </View>
    </View>
  );
}

interface GuideCtx { s: SectionView; list: ListData; store: GuideStore; fetcher: RowFetcher; t: GuideStrings; shift(steps: number): void; play(pos: number): void }

function createRowFetcher(data: DataClient, source: SourceId, store: GuideStore) {
  const pending = new Set<number>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  const flush = () => {
    timer = undefined;
    const st = store.getState();
    const idx = [...pending].filter((i) => !(i in st.rows));
    pending.clear();
    if (!idx.length) return;
    const from = st.start, to = st.start + TV_WIDTH_SEC;
    data.epg.window(source, idx, from, to).then((w) => {
      if (disposed || store.getState().start !== from) return;
      const slots = channelSlots(w);
      const rows: Record<number, RowData | null> = { ...store.getState().rows };
      for (const i of idx) {
        const k = slots.get(i);
        rows[i] = k === undefined || w.offsets[k] === w.offsets[k + 1] ? null : { w, k };
      }
      store.setState({ rows });
    }, () => {});
  };
  return {
    want(i: number) { pending.add(i); if (timer) clearTimeout(timer); timer = setTimeout(flush, BATCH_MS); },
    dispose() { disposed = true; if (timer) clearTimeout(timer); },
  };
}
type RowFetcher = ReturnType<typeof createRowFetcher>;

const GuideRow = memo(function GuideRow({ pos, ctx }: { pos: number; ctx: GuideCtx }) {
  const { s, list, store, fetcher, t } = ctx;
  const i = list[pos]!;
  const start = store((st) => st.start);
  const nowSec = useNowSec();
  const rd = store((st) => rowWindow(st, i, nowSec));
  const sep = !!(s.flags[i]! & RowFlag.separator);
  useEffect(() => { if (!sep && rd === undefined) fetcher.want(i); }, [fetcher, i, rd, sep, start]);
  if (sep) return <View style={[live.header, { height: GUIDE_ROW_H }]}><Text accessibilityRole="header" style={live.headerText}>{s.name(i).replace(/^[\s\-=*~#.]+|[\s\-=*~#.]+$/g, '')}</Text></View>;
  const end = start + TV_WIDTH_SEC;
  const range = rd ? programmesIn(rd.w, rd.k, start, end) : ([0, 0] as [number, number]);
  const cells: ReactElement[] = [];
  if (rd) {
    for (let j = range[0]; j < range[1]; j++) {
      const box = cellBox(rd.w.start[j]!, rd.w.stop[j]!, start);
      cells.push(<ProgCell key={j} pos={pos} n={j - range[0]} last={j === range[1] - 1} ctx={ctx} title={rd.w.title[j] ?? ''}
        startSec={rd.w.start[j]!} stopSec={rd.w.stop[j]!} left={box.left} width={box.width} />);
    }
  }
  if (!cells.length) {
    cells.push(<ProgCell key="none" pos={pos} n={0} last ctx={ctx} title={rd === undefined ? '' : t.noInfo} startSec={start} stopSec={end} left={0} width={1} empty />);
  }
  return (
    <View testID={`guide-row-${pos}`} style={styles.row}>
      <Text style={styles.chName} numberOfLines={1}>{s.num?.[i] ? `${s.num[i]} ` : ''}{s.name(i)}</Text>
      <View style={styles.track}>{cells}</View>
    </View>
  );
});

function ProgCell({ pos, n, last, ctx, title, startSec, stopSec, left, width, empty }: {
  pos: number; n: number; last: boolean; ctx: GuideCtx; title: string; startSec: number; stopSec: number; left: number; width: number; empty?: boolean;
}) {
  const { store, s, list } = ctx;
  const { ref, focused } = useFocusable({
    focusKey: `guide-${pos}-${n}`,
    onFocus: () => {
      const st = store.getState();
      store.setState({ focusPos: pos, focusTime: Math.max(startSec, st.start) });
    },
    onEnterPress: () => ctx.play(pos),
    onArrowPress: (dir) => {
      if (dir === 'left' && n === 0) { ctx.shift(-1); return false; }
      if (dir === 'right' && last) { ctx.shift(1); return false; }
      if (dir !== 'up' && dir !== 'down') return true;
      const target = stepChannel(s, list, pos, dir === 'down' ? 1 : -1);
      if (target < 0) return false;
      void setFocus(`guide-${target}-${alignedCell(store.getState(), list[target]!, store.getState().focusTime)}`);
      return false;
    },
  });
  return (
    <Pressable ref={ref} testID={empty ? `guide-noinfo-${pos}` : `guide-cell-${pos}-${n}`} onPress={() => ctx.play(pos)}
      style={[styles.cell, { left: `${left * 100}%`, width: `${width * 100}%` }, focused && live.rowFocused]}>
      <Text style={styles.cellTitle} numberOfLines={1}>{title}</Text>
      {!empty ? <Text style={styles.cellTime} numberOfLines={1}>{`${fmtTime(startSec)}–${fmtTime(stopSec)}`}</Text> : null}
    </Pressable>
  );
}

/** Cell order (within the window) of row `i` at time `t`; 0 when the row has no data yet. */
export function alignedCell(st: GuideState, i: number, t: number): number {
  const rd = st.rows[i];
  if (!rd) return 0;
  const [a, b] = programmesIn(rd.w, rd.k, st.start, st.start + TV_WIDTH_SEC);
  const j = programmeAt(rd.w, a, b, t);
  return j < 0 ? 0 : j - a;
}

function GuidePreview({ ctx }: { ctx: GuideCtx }) {
  const { s, list, store } = ctx;
  const pos = store((st) => st.focusPos);
  const t = store((st) => st.focusTime);
  const i = list[pos];
  const rd = store((st) => (i === undefined ? undefined : st.rows[i]));
  if (i === undefined) return <View style={styles.preview} />;
  let line = '';
  if (rd) {
    const [a, b] = programmesIn(rd.w, rd.k, t, t + 1);
    if (b > a) line = `${fmtTime(rd.w.start[a]!)}–${fmtTime(rd.w.stop[a]!)}  ${rd.w.title[a] ?? ''}`;
  }
  return (
    <View testID="guide-preview" style={styles.preview}>
      <View style={styles.previewVideo} />
      <View style={{ flex: 1, paddingLeft: 16 }}>
        <Text style={live.title} numberOfLines={1}>{s.name(i)}</Text>
        <Text style={live.sub} numberOfLines={2}>{line || (rd === null ? ctx.t.noInfo : '')}</Text>
      </View>
    </View>
  );
}

/** `onRest`: focus that rests on it picks it ('lock again' needs a press). */
function RailButton({ id, label, selected, onPick, onRest }: { id: string; label: string; selected: boolean; onPick: () => void; onRest: (() => void) | undefined }) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const { ref, focused } = useFocusable({
    focusKey: `guide-rail-${id}`,
    onFocus: () => { if (timer.current) clearTimeout(timer.current); timer.current = onRest ? setTimeout(onRest, 200) : undefined; },
    onEnterPress: onPick,
  });
  return (
    <Pressable ref={ref} testID={`guide-rail-${id}`} onPress={onPick} style={[live.railItem, focused && live.railFocused, selected && live.railSelected]}>
      <Text style={live.railText} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg },
  preview: { height: 180, flexDirection: 'row', padding: 16, backgroundColor: C.pane },
  previewVideo: { height: 148, aspectRatio: 16 / 9, backgroundColor: '#000' },
  body: { flex: 1, flexDirection: 'row' },
  rail: { width: 240, backgroundColor: C.pane, overflow: 'hidden' },
  grid: { flex: 1 },
  timeline: { height: 32, flexDirection: 'row' },
  timelineTrack: { flex: 1, position: 'relative' },
  tick: { position: 'absolute', top: 6, color: C.dim, fontSize: 13 },
  rows: { flex: 1, position: 'relative' },
  row: { height: GUIDE_ROW_H, flexDirection: 'row' },
  lineTrack: { position: 'absolute', left: NAME_W, right: 0, top: 0, bottom: 0 },
  chName: { width: NAME_W, color: C.text, fontSize: 15, paddingHorizontal: 12, alignSelf: 'center' },
  track: { flex: 1, position: 'relative' },
  cell: { position: 'absolute', top: 2, bottom: 2, paddingHorizontal: 8, justifyContent: 'center', backgroundColor: C.bar, borderRightWidth: 1, borderRightColor: C.bg },
  cellTitle: { color: C.text, fontSize: 14 },
  cellTime: { color: C.dim, fontSize: 12 },
  nowLine: { position: 'absolute', top: 0, bottom: 0, width: 2, backgroundColor: C.accent },
});
