// Live TV screen (DESIGN §5.3 Live row, §5.4, §5.5, §5.11, §5.14): category rail · channel list · preview pane,
// OK = play, CH± = zap, number entry (≤ 6 digits, '0' = last channel), 'choose feed' picker for variant groups, Back ladder.
// Options come from screen params (the shell maps user prefs to them):
//   numbering: 'provider' | 'group' | 'sequential'   (default provider, or sequential when the source has no numbers)
//   listData:  'array' | 'typed'                      (Array.from copy or the Uint32Array view itself; default LIST_PROBE.liveData)
//   okPreviews: 1                                     ("OK previews first": the first OK plays in the preview pane)
import { memo, useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { RowFlag, type DataClient, type Rect, type ScreenProps, type SectionView, type SourceId } from '../../contracts';
import { variantKey } from '@tuo/source-core';
import { useServices } from '../../services';
import { LIST_PROBE } from '../../listProbe';
import { FocusContext, setFocus, useFocusable } from '../../focus';
import { ChannelRow, HEADER_H, ROW_H, type RowContext } from './ChannelRow';
import {
  entryIndexes, findByNumber, groupNumbers, learnKeys, stepChannel, toListData,
  type ListData, type ListDataMode, type NumberingMode,
} from './channels';
import { useScreenKeys, type KeyInfo } from './keys';
import { blockedRows, buildRail, lockedCategories, visibleRail, type RailEntry } from './rail';
import { pinGate } from '../settings/pin';
import { canZap, useStarter } from '../start-play';
import { notePlayed, previousChannel, resolveRow, useLiveSession } from './session';
import {
  createEpgBatcher, createLiveStore, NUMBER_COMMIT_MS, NUMBER_MAX_DIGITS, type LiveStore,
} from './store';
import { liveStrings, type LiveStrings } from './strings';
import { styles } from './styles';
import { useNowSec } from './ticker';
import { fmtTime } from './format';

export { liveStrings } from './strings';
export { fmtTime } from './format';

const RAIL_H = 48;
const afterPaint = (cb: () => void) => {
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(cb, 0));
  else setTimeout(cb, 0);
};

export interface LiveOptions { numbering: NumberingMode; listData: ListDataMode; okPreviews: boolean }
export function liveOptions(params: ScreenProps['params'], s: SectionView): LiveOptions {
  const n = params?.numbering;
  const hasNum = !!s.num && s.num.some((x) => x > 0);
  const numbering: NumberingMode = n === 'group' || n === 'sequential' || n === 'provider' ? n : hasNum ? 'provider' : 'sequential';
  return { numbering: numbering === 'provider' && !hasNum ? 'sequential' : numbering, listData: params?.listData === 'typed' || params?.listData === 'array' ? params.listData : LIST_PROBE.liveData,
    okPreviews: params?.okPreviews === 1 || params?.okPreviews === '1' };
}

/** Re-renders on catalog sync and user-state changes (favorites, history, group prefs). */
function useDataVersion(data: DataClient): number {
  const [v, setV] = useState(0);
  useEffect(() => {
    const bump = () => setV((x) => x + 1);
    const a = data.sync.on(bump);
    const b = data.user.on(bump);
    return () => { a(); b(); };
  }, [data]);
  return v;
}

export function Screen(p: ScreenProps) {
  const { data, locale } = useServices();
  const version = useDataVersion(data);
  const t = liveStrings(locale);
  const source = data.activeSource();
  const section = source ? data.section(source, 'live') : undefined;
  if (!source || !section || section.count === 0) {
    return <View testID="screen-live" style={styles.root}><Text style={styles.empty}>{t.noChannels}</Text></View>;
  }
  return <Live key={source} {...p} source={source} section={section} version={version} t={t} />;
}

interface LiveProps extends ScreenProps { source: SourceId; section: SectionView; version: number; t: LiveStrings }

function Live({ params, nav, source, section: s, version, t }: LiveProps) {
  const services = useServices();
  const { data, playback, marks, keys } = services;
  const opts = useMemo(() => liveOptions(params, s), [params, s]);
  const host = useRef<View>(null);
  const listRef = useRef<LegendListRef>(null);

  // ── rail ──
  const favorites = data.user.favorites();
  const history = data.user.history();
  // Parental locks (§5.3): Settings-locked and adult categories stay hidden until the PIN is entered in this session.
  const unlocked = useLiveSession((st) => !!st.unlocked);
  const groupPrefs = data.user.groups(source);
  const lockKey = `${unlocked ? 1 : 0}|${groupPrefs.locked.join(',')}`;
  const locked = useMemo(() => lockedCategories(s, groupPrefs, unlocked), [s, s.rev, lockKey]);
  const blocked = useMemo(() => blockedRows(s, locked), [s, s.rev, locked]);
  const rail = useMemo(
    () => buildRail({ section: s, source, t, favorites, history, prefs: groupPrefs, locked, ...(blocked ? { blocked } : {}) }),
    // favorites/history/prefs changes arrive through data.user.on → version
    [s, s.rev, source, t, version, locked, blocked],
  );
  const store = useState<LiveStore>(() => {
    const sess = useLiveSession.getState();
    const id = sess.source === source && sess.railId && rail.some((e) => e.id === sess.railId) ? sess.railId : 'all';
    return createLiveStore({ railId: id, railFocus: Math.max(0, rail.findIndex((e) => e.id === id)) });
  })[0];
  useEffect(() => () => store.getState().dispose(), [store]);
  const expanded = store((st) => st.expanded);
  const shownRail = useMemo(() => visibleRail(rail, expanded), [rail, expanded]);
  const railId = store((st) => st.railId);
  const entry = rail.find((e) => e.id === railId) ?? rail.find((e) => e.id === 'all');
  useEffect(() => { useLiveSession.setState({ railId }); }, [railId]);

  // Favorites/History: learn the indexes of keys this session has not resolved yet (SectionView has no rid column).
  const [learnt, setLearnt] = useState(0);
  useEffect(() => {
    if (entry?.kind !== 'favorites' && entry?.kind !== 'history') return undefined;
    const signal = { aborted: false };
    learnKeys(data, source, s, entry.kind === 'favorites' ? favorites : history, signal).then((changed) => { if (changed && !signal.aborted) setLearnt((x) => x + 1); }, () => {});
    return () => { signal.aborted = true; };
  }, [entry?.id, version]);

  // ── list ──
  // Rebuilt on a rail change, a new section revision or a lock change only; sync phases and user-state events touch the
  // list only for the Favorites/History entries (their keys are the list).
  const keysVersion = entry?.kind === 'favorites' || entry?.kind === 'history' ? version : 0;
  const indexes = useMemo(() => entryIndexes(s, entry, { favorites, history }, blocked),
    [s, s.rev, entry?.id, keysVersion, learnt, blocked]);
  const list: ListData = useMemo(() => toListData(indexes, opts.listData), [indexes, opts.listData]);
  const groupNums = useMemo(() => (opts.numbering === 'group' ? groupNumbers(s, list) : undefined), [opts.numbering, s, list]);
  const listRefState = useRef(list);
  listRefState.current = list;

  const epg = useMemo(() => createEpgBatcher((idx) => data.epg.nowNext(source, idx), store,
    (i) => !!(s.flags[i]! & (RowFlag.separator | RowFlag.noEpg))), [data, source, store, s]);
  useEffect(() => () => epg.dispose(), [epg]);

  // nav:category-painted after the list for a newly committed rail entry has painted (not on data refreshes)
  const paintedRail = useRef(railId);
  useEffect(() => {
    if (paintedRail.current === railId) return;
    paintedRail.current = railId;
    afterPaint(() => marks('nav:category-painted'));
  }, [list, railId, marks]);

  // ── playback ──
  // The preview box in viewport coordinates (the player layer is position:fixed), measured on the video area itself.
  const previewRect = useRef<Rect | undefined>(undefined);
  const previewBox = useRef<View>(null);
  const measurePreview = useCallback(() => new Promise<Rect | undefined>((resolve) => {
    const v = previewBox.current as unknown as { measureInWindow?(cb: (x: number, y: number, w: number, h: number) => void): void } | null;
    if (!v || typeof v.measureInWindow !== 'function') { resolve(undefined); return; }
    v.measureInWindow((x, y, width, height) => {
      const r = width > 0 && height > 0 ? { x, y, width, height } : undefined;
      if (r) previewRect.current = r;
      resolve(r);
    });
  }), []);
  const starter = useStarter(playback);
  const playIndex = useCallback((i: number, fromList: boolean) => (s.flags[i]! & RowFlag.separator ? undefined : starter.start(async (r) => {
    const row = await resolveRow(data, source, i);
    if (!r.current()) return;
    const st = playback.state();
    const playingThis = st.ref && st.ref.source === row.ref.source && String(st.ref.rid) === String(row.ref.rid) && st.status !== 'error' && st.status !== 'idle';
    const l = listRefState.current;
    const zapList: number[] = [];
    if (fromList) for (let p = 0; p < l.length; p++) { const x = l[p]!; if (!(s.flags[x]! & RowFlag.separator)) zapList.push(x); }
    // History is recorded by the PlaybackController for every live play.
    notePlayed(source, i, fromList ? zapList : undefined);
    if (opts.okPreviews && !(playingThis && st.layout === 'preview')) {
      if (!playingThis) await r.play({ ref: row.ref, row, idx: i });
      await r.turn();
      if (!r.current()) return;
      const box = await measurePreview();
      await r.turn();
      if (r.current()) playback.layout('preview', box ?? previewRect.current);
      return;
    }
    if (!playingThis) await r.play({ ref: row.ref, row, idx: i });
    await r.turn();
    if (!r.current()) return;
    r.finish();
    nav.push('player', opts.okPreviews ? { idx: i, preview: 1 } : { idx: i });
  })), [data, source, s, playback, opts.okPreviews, nav, starter]);

  const onPress = useCallback((pos: number) => {
    const i = listRefState.current[pos];
    if (i !== undefined) void playIndex(i, true);
  }, [playIndex]);
  const onFocusRow = useCallback((pos: number) => {
    const st = store.getState();
    if (st.focused !== pos || st.pane !== 'list') store.setState({ focused: pos, pane: 'list' });
    useLiveSession.setState({ livePos: pos });
    void listRef.current?.scrollToIndex({ index: pos, animated: false, viewPosition: 0.4 })?.catch?.(() => {});
  }, [store]);

  const ctx: RowContext = useMemo(() => ({ s, list, mode: opts.numbering, ...(groupNums ? { groupNums } : {}), store, epg, t, onPress, onFocus: onFocusRow }),
    [s, list, opts.numbering, groupNums, store, epg, t, onPress, onFocusRow]);

  // initial focus; after returning from the player, emit nav:back-focused once the list row is focused
  useEffect(() => {
    const sess = useLiveSession.getState();
    const start = Math.min(Math.max(0, sess.livePos ?? 0), Math.max(0, list.length - 1));
    const pos = s.flags[list[start] ?? 0]! & RowFlag.separator ? Math.max(0, stepChannel(s, list, start, 1)) : start;
    store.setState({ focused: pos });
    afterPaint(() => {
      void setFocus(`live-ch-${pos}`);
      if (useLiveSession.getState().returning) { useLiveSession.setState({ returning: false }); marks('nav:back-focused'); }
    });
  }, []);

  // A new rail entry resets the focus to position 0; when that row is a group header (not focusable), move it to the first
  // channel, so OK and the focus style land on a real row.
  const firstList = useRef(true);
  useEffect(() => {
    if (firstList.current) { firstList.current = false; return; }
    const p = Math.min(store.getState().focused, Math.max(0, list.length - 1));
    const at = list[p];
    if (at !== undefined && s.flags[at]! & RowFlag.separator) {
      const n = stepChannel(s, list, p, 1);
      if (n >= 0) store.setState({ focused: n });
    }
  }, [list]);

  // ── number entry ──
  const digitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [notFound, setNotFound] = useState(false);
  const clearDigits = useCallback(() => {
    if (digitTimer.current) clearTimeout(digitTimer.current);
    digitTimer.current = undefined;
    store.setState({ digits: '' });
  }, [store]);
  const commitDigits = useCallback(() => {
    const d = store.getState().digits;
    clearDigits();
    if (!d) return;
    const i = findByNumber(opts.numbering, Number(d), s, listRefState.current);
    if (i === undefined) { setNotFound(true); setTimeout(() => setNotFound(false), 1500); return; }
    void playIndex(i, false);
  }, [store, clearDigits, opts.numbering, s, playIndex]);
  /** CH±: a newer action than the digits typed before it, when it can act. */
  const zap = useCallback((d: 1 | -1) => {
    if (canZap(playback)) clearDigits();
    starter.zap(d);
  }, [playback, clearDigits, starter]);
  useEffect(() => () => { if (digitTimer.current) clearTimeout(digitTimer.current); }, []);

  // ── feed picker ──
  const [feeds, setFeeds] = useState<readonly number[]>([]);
  const openFeeds = useCallback(() => {
    const st = store.getState();
    const i = listRefState.current[st.focused];
    if (i === undefined) return false;
    const v = variantsOf(s, i);
    if (v.length < 2) return false;
    setFeeds(v);
    store.setState({ overlay: 'feed' });
    return true;
  }, [store, s]);

  // ── parental PIN (the 'locked' rail entry) ──
  const [pin, setPin] = useState('');
  const [pinMsg, setPinMsg] = useState<string | undefined>(undefined);
  const gate = useMemo(() => pinGate(data.user.pin), [data]);
  const pinDigit = useCallback((d: number) => {
    if (!data.user.pin.isSet()) { setPinMsg(t.pinNotSet); return; }
    const next = (pin + String(d)).slice(0, 4);
    setPin(next);
    if (next.length < 4) return;
    void gate.verify(next).then((r) => {
      setPin('');
      if (r.ok) { setPinMsg(undefined); useLiveSession.setState({ unlocked: true }); store.getState().commitRail('all'); }
      else setPinMsg(r.reason === 'locked' ? t.pinLockedOut : t.pinWrong);
    });
  }, [data, pin, gate, store, t]);
  const pinOpen = entry?.kind === 'locked';

  // ── keys ──
  const onKey = useCallback((k: KeyInfo): boolean => {
    const st = store.getState();
    st.noteKey(k.at);
    if (k.digit !== undefined && pinOpen) { pinDigit(k.digit); return true; }
    if (k.digit !== undefined && st.overlay === 'none') {
      if (!st.digits && k.digit === 0) {
        const last = previousChannel(source);
        if (last !== undefined) void playIndex(last, false);
        return true;
      }
      if (st.digits.length >= NUMBER_MAX_DIGITS) return true;
      store.setState({ digits: st.digits + String(k.digit) });
      if (digitTimer.current) clearTimeout(digitTimer.current);
      digitTimer.current = setTimeout(commitDigits, NUMBER_COMMIT_MS);
      return true;
    }
    switch (k.action) {
      case 'ok':
        if (st.digits) { commitDigits(); return true; }
        return false;                                   // norigin onEnterPress plays the focused row
      case 'chUp': zap(1); return true;
      case 'chDown': zap(-1); return true;
      case 'green': case 'info': return st.overlay === 'none' ? openFeeds() : false;
      case 'guide': nav.push('guide'); return true;
      case 'back': {
        if (st.digits) { clearDigits(); return true; }
        if (st.overlay !== 'none') { store.setState({ overlay: 'none' }); afterPaint(() => void setFocus(`live-ch-${store.getState().focused}`)); return true; }
        if (st.pane === 'list') { store.setState({ pane: 'rail' }); void setFocus(`live-rail-${store.getState().railFocus}`); return true; }
        nav.back();
        return true;
      }
      default: return false;
    }
  }, [store, source, playIndex, clearDigits, commitDigits, zap, openFeeds, nav, pinOpen, pinDigit]);
  useScreenKeys(host, keys, onKey);

  const onPreviewLayout = useCallback((_e: LayoutChangeEvent) => {
    void measurePreview().then((r) => { if (r && playback.state().layout === 'preview') playback.layout('preview', r); });
  }, [measurePreview, playback]);


  const { ref: railRef, focusKey: railKey } = useFocusable({ focusKey: 'live-rail', saveLastFocusedChild: true, trackChildren: true });
  const { ref: listPaneRef, focusKey: listKey } = useFocusable({ focusKey: 'live-list', saveLastFocusedChild: true });

  return (
    <View ref={host} testID="screen-live" style={styles.root}>
      <FocusContext.Provider value={railKey}>
        <View ref={railRef} style={styles.rail} accessibilityLabel={t.categoriesLabel}>
          <LegendList
            data={shownRail}
            keyExtractor={(_, i) => String(i)}
            getFixedItemSize={() => RAIL_H}
            estimatedItemSize={RAIL_H}
            recycleItems={false}
            renderItem={({ item, index }) => <RailItem entry={item} pos={index} store={store} t={t} />}
          />
        </View>
      </FocusContext.Provider>
      <FocusContext.Provider value={listKey}>
        <View ref={listPaneRef} style={styles.list} accessibilityLabel={t.channelsLabel}>
          {pinOpen ? <PinPane t={t} entered={pin.length} message={data.user.pin.isSet() ? pinMsg : t.pinNotSet} onDigit={pinDigit} /> : list.length === 0 ? <Text style={styles.empty}>{t.noChannels}</Text> : (
            <LegendList
              // Category swap as a keyed remount (default) or a data change (§5.5 list probe).
              key={LIST_PROBE.swap === 'remount' ? entry?.id : 'list'}
              ref={listRef}
              data={list as readonly number[]}
              keyExtractor={(_, i) => String(i)}
              getFixedItemSize={(i: number) => (s.flags[i]! & RowFlag.separator ? HEADER_H : ROW_H)}
              estimatedItemSize={ROW_H}
              recycleItems={LIST_PROBE.recycle}
              extraData={ctx}
              renderItem={({ index }) => <ChannelRow pos={index} ctx={ctx} />}
            />
          )}
        </View>
      </FocusContext.Provider>
      <View style={[styles.preview, opts.okPreviews ? styles.previewOpen : null]}>
        <PreviewPane s={s} list={list} store={store} t={t} preview={opts.okPreviews} box={previewBox} onBoxLayout={onPreviewLayout} />
      </View>
      <NumberEntry store={store} s={s} list={list} mode={opts.numbering} notFound={notFound} t={t} />
      <FeedPicker store={store} s={s} feeds={feeds} t={t} onPick={(i) => { store.setState({ overlay: 'none' }); void playIndex(i, false); }} />
    </View>
  );
}

const variantCache = new WeakMap<SectionView, { rev: number; byKey: Map<string, number[]> }>();
/** Rows sharing the focused row's live variant key (FHD/HEVC/RAW feeds of one channel), provider order. Built on demand. */
export function variantsOf(s: SectionView, i: number): number[] {
  let c = variantCache.get(s);
  if (!c || c.rev !== s.rev) {
    const byKey = new Map<string, number[]>();
    const order = s.order('provider');
    for (let k = 0; k < order.length; k++) {
      const x = order[k]!;
      if (s.flags[x]! & RowFlag.separator) continue;
      const key = variantKey(s.name(x));
      if (!key) continue;
      const a = byKey.get(key);
      if (a) a.push(x); else byKey.set(key, [x]);
    }
    c = { rev: s.rev, byKey };
    variantCache.set(s, c);
  }
  const key = variantKey(s.name(i));
  return key ? c.byKey.get(key) ?? [i] : [i];
}

const RailItem = memo(function RailItem({ entry, pos, store, t }: { entry: RailEntry; pos: number; store: LiveStore; t: LiveStrings }) {
  const focused = store((st) => st.pane === 'rail' && st.railFocus === pos);
  const selected = store((st) => st.railId === entry.id);
  const open = store((st) => entry.kind === 'run' && st.expanded.has(entry.id.slice(4)));
  const { ref } = useFocusable({
    focusKey: `live-rail-${pos}`,
    onFocus: () => {
      store.setState({ pane: 'rail' });
      if (entry.kind === 'run') store.setState({ railFocus: pos });
      else store.getState().focusRail(pos, entry.id);
    },
    onEnterPress: () => {
      if (entry.kind === 'run') {
        const run = entry.id.slice(4);
        const next = new Set(store.getState().expanded);
        if (next.has(run)) next.delete(run); else next.add(run);
        store.setState({ expanded: next });
      } else {
        store.getState().commitRail(entry.id);
        // After the new list rendered (its focus fix-up above runs in that commit's effects).
        afterPaint(() => void setFocus(`live-ch-${store.getState().focused}`));
      }
    },
  });
  return (
    <Pressable ref={ref} testID={`live-rail-${entry.id}`} style={[styles.railItem, focused && styles.railFocused, selected && styles.railSelected]}
      onPress={() => store.getState().commitRail(entry.id)}>
      <Text style={styles.railText} numberOfLines={1}>{entry.kind === 'group' && entry.run ? `  ${entry.label}` : entry.label}</Text>
      <Text style={styles.railCount}>{entry.kind === 'run' ? (open ? t.collapse : `${t.expand} ${entry.count}`) : entry.count}</Text>
    </Pressable>
  );
});

function PreviewPane({ s, list, store, t, preview, box, onBoxLayout }: {
  s: SectionView; list: ListData; store: LiveStore; t: LiveStrings; preview: boolean;
  box: RefObject<View | null>; onBoxLayout: (e: LayoutChangeEvent) => void;
}) {
  const pos = store((st) => st.focused);
  const i = list[pos];
  const nn = store((st) => (i === undefined ? undefined : st.epg[i]));
  const nowSec = useNowSec();
  if (i === undefined) return null;
  const now = nn?.now && nn.now.stop > nowSec ? nn.now : undefined;
  return (
    <View testID="live-preview">
      {preview ? <View ref={box} testID="live-preview-video" style={styles.previewVideo} accessibilityLabel={t.preview} onLayout={onBoxLayout} /> : null}
      <Text style={styles.title} numberOfLines={2}>{s.name(i)}</Text>
      <Text style={styles.sub} numberOfLines={2}>{now ? `${fmtTime(now.start)}–${fmtTime(now.stop)}  ${now.title}` : nn === null ? t.noInfo : ''}</Text>
      {nn?.next ? <Text style={styles.sub} numberOfLines={1}>{`${fmtTime(nn.next.start)}  ${nn.next.title}`}</Text> : null}
      <Text style={styles.sub}>{preview ? t.previewHint : t.pressOk}</Text>
    </View>
  );
}

/** PIN entry for the 'locked' rail entry: remote digits or the on-screen keypad (mouse/touch). */
function PinPane({ t, entered, message, onDigit }: { t: LiveStrings; entered: number; message: string | undefined; onDigit: (d: number) => void }) {
  return (
    <View testID="live-pin" style={styles.pinPane}>
      <Text style={styles.dialogTitle}>{t.pinTitle}</Text>
      <Text style={styles.sub}>{t.pinHint}</Text>
      <Text testID="live-pin-dots" style={styles.numberDigits}>{'●'.repeat(entered) + '○'.repeat(4 - entered)}</Text>
      {message ? <Text testID="live-pin-message" style={styles.sub}>{message}</Text> : null}
      <View style={styles.keypad}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map((d) => <PinKey key={d} d={d} onDigit={onDigit} />)}
      </View>
    </View>
  );
}

function PinKey({ d, onDigit }: { d: number; onDigit: (d: number) => void }) {
  const { ref, focused } = useFocusable({ focusKey: `live-pin-${d}`, onEnterPress: () => onDigit(d) });
  return (
    <Pressable ref={ref} testID={`live-pin-${d}`} onPress={() => onDigit(d)} style={[styles.pinKey, focused && styles.rowFocused]}>
      <Text style={styles.optionText}>{String(d)}</Text>
    </Pressable>
  );
}

function NumberEntry({ store, s, list, mode, notFound, t }: { store: LiveStore; s: SectionView; list: ListData; mode: NumberingMode; notFound: boolean; t: LiveStrings }) {
  const digits = store((st) => st.digits);
  if (!digits && !notFound) return null;
  const i = digits ? findByNumber(mode, Number(digits), s, list) : undefined;
  return (
    <View testID="live-number" style={styles.numberBox}>
      <Text style={styles.numberDigits}>{digits}</Text>
      <Text testID="live-number-name" style={styles.numberName} numberOfLines={1}>{i !== undefined ? s.name(i) : notFound || digits ? t.numberNotFound : ''}</Text>
    </View>
  );
}

function FeedPicker({ store, s, feeds, t, onPick }: { store: LiveStore; s: SectionView; feeds: readonly number[]; t: LiveStrings; onPick: (i: number) => void }) {
  const open = store((st) => st.overlay === 'feed');
  useEffect(() => { if (open) afterPaint(() => void setFocus('live-feed-0')); }, [open]);
  if (!open) return null;
  return (
    <View testID="live-feeds" style={styles.overlay}>
      <View style={styles.dialog}>
        <Text style={styles.dialogTitle}>{t.chooseFeed}</Text>
        {feeds.map((i, k) => <FeedOption key={i} k={k} label={s.name(i)} onPick={() => onPick(i)} />)}
      </View>
    </View>
  );
}

function FeedOption({ k, label, onPick }: { k: number; label: string; onPick: () => void }) {
  const { ref, focused } = useFocusable({ focusKey: `live-feed-${k}`, onEnterPress: onPick });
  return (
    <Pressable ref={ref} testID={`live-feed-${k}`} onPress={onPick} style={[styles.option, focused && styles.rowFocused]}>
      <Text style={styles.optionText}>{label}</Text>
    </Pressable>
  );
}
