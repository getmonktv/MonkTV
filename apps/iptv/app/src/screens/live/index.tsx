// Live TV screen (DESIGN §5.3 Live row, §5.4, §5.5, §5.11, §5.14): categories · channel list · info pane (design B layout,
// design A colours; chips above the list on a small screen). OK = play, CH± = zap, number entry (≤ 6 digits, '0' = last channel), 'choose feed' picker for variant groups, Back ladder.
// Options come from screen params (the shell maps user prefs to them):
//   numbering: 'provider' | 'group' | 'sequential'   (default provider, or sequential when the source has no numbers)
//   listData:  'array' | 'typed'                      (Array.from copy or the Uint32Array view itself; default LIST_PROBE.liveData)
//   okPreviews: 1                                     ("OK previews first": the first OK plays in the preview pane)
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View, type LayoutChangeEvent } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import { RowFlag, type Rect, type ScreenProps, type SectionView, type SourceId } from '../../contracts';
import { variantKey } from '@tuo/source-core';
import { perSection } from '../../data/section-memo';
import { useServices } from '../../services';
import { LIST_PROBE } from '../../listProbe';
import { FocusContext, getCurrentFocusKey, setFocus, useFocusable } from '../../focus';
import { useUi, type Ui } from '../../ui/theme';
import { ChannelRow, type RowContext } from './ChannelRow';
import { InfoPane } from './InfoPane';
import {
  entryIndexes, findByNumber, groupNumbers, stepChannel, toListData,
  type ListData, type ListDataMode, type NumberingMode,
} from './channels';
import { useScreenKeys, type KeyInfo } from './keys';
import { itemKeyOf } from '../../data/item-key';
import { isBlocked, lockNow, useAccess, useHidden } from '../../data/access';
import { PinPrompt } from '../access/PinPrompt';
import { countText, look, sizes } from './look';
import { buildRail, moveRailId, visibleRail, type RailEntry } from './rail';
import { useSyncStatus, useUserTick } from '../movies/hooks';
import { canZap, useStarter } from '../start-play';
import {
  followPlayback, indexOfKey, keyAt, learnKeys, notePlayed, placeIn, previousChannel, resolveRow, useLiveSession, type LivePlace,
} from './session';
import {
  createEpgBatcher, createLiveStore, NUMBER_COMMIT_MS, NUMBER_MAX_DIGITS, type LiveStore,
} from './store';
import { liveStrings, type LiveStrings } from './strings';

export { liveStrings } from './strings';
export { fmtTime } from './format';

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

export function Screen(p: ScreenProps) {
  const { data, locale, target } = useServices();
  const u = useUi(target.deviceClass);
  useSyncStatus(data);                                  // a new section or another active source
  const version = useUserTick(data.user);
  const t = liveStrings(locale);
  const source = data.activeSource();
  const section = source ? data.section(source, 'live') : undefined;
  if (!source || !section || section.count === 0) {
    return <View testID="screen-live" style={[look(u).root, look(u).emptyScreen]}><Text style={look(u).empty}>{t.noChannels}</Text></View>;
  }
  return <Live key={source} {...p} u={u} source={source} section={section} version={version} t={t} />;
}

interface LiveProps extends ScreenProps { u: Ui; source: SourceId; section: SectionView; /** Counts user-state changes. */ version: number; t: LiveStrings }

function Live({ params, nav, u, source, section: s, version, t }: LiveProps) {
  const services = useServices();
  const { data, playback, marks, keys, locale } = services;
  const st = look(u), size = sizes(u);
  const opts = useMemo(() => liveOptions(params, s), [params, s]);
  const host = useRef<View>(null);
  const listRef = useRef<LegendListRef>(null);
  const railListRef = useRef<LegendListRef>(null);
  const revealRail = useCallback((index: number) => { void railListRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0.4 })?.catch?.(() => {}); }, []);

  useEffect(() => followPlayback(data, playback), [data, playback]);

  // ── rail ──
  const favorites = data.user.favorites();
  const history = data.user.history();
  // Parental locks (§5.3, data/access.ts).
  const unlocked = useAccess((a) => a.unlocked);
  const { locked, blocked } = useHidden(data, source, s);
  const relock = unlocked && data.user.pin.isSet();
  const groupPrefs = data.user.groups(source);
  const [learnt, setLearnt] = useState(0);
  const rail = useMemo(
    () => buildRail({ section: s, source, t, favorites, history, prefs: groupPrefs, locked, indexOf: (k) => indexOfKey(k, s), relock, ...(blocked ? { blocked } : {}) }),
    // favorites/history/prefs changes arrive through data.user.on → version
    [s, source, t, version, locked, blocked, relock, learnt],
  );
  const store = useState<LiveStore>(() => {
    const sess = useLiveSession.getState();
    const id = sess.source === source && sess.railId && rail.some((e) => e.id === sess.railId) ? sess.railId : 'all';
    return createLiveStore({ railId: id, railFocus: Math.max(0, rail.findIndex((e) => e.id === id)) });
  })[0];
  useEffect(() => () => store.getState().dispose(), [store]);
  const expanded = store((st) => st.expanded);
  const shownRail = useMemo(() => visibleRail(rail, expanded), [rail, expanded]);
  const [railStart] = useState(() => shownRail.findIndex((e) => e.id === store.getState().railId));
  const shownRailRef = useRef(shownRail);
  /** The section the store's rail entry, rail position and guide entries belong to. */
  const railOf = useRef({ s, shown: shownRail });
  const storeRail = store((x) => x.railId);
  const railId = moveRailId(railOf.current.s, s, storeRail) ?? 'all';
  const paintedRail = useRef(railId);
  useEffect(() => {
    const { s: old, shown } = railOf.current;
    shownRailRef.current = shownRail;
    railOf.current = { s, shown: shownRail };
    if (old === s) return;
    // A refresh: the same entries, wherever they are now.
    const idOf = (id: string): string => moveRailId(old, s, id) ?? 'all';
    const was = store.getState().railFocus, on = shown[was];
    const pos = Math.max(0, shownRail.findIndex((e) => e.id === (on ? idOf(on.id) : railId)));
    if (idOf(paintedRail.current) === railId) paintedRail.current = railId;
    store.getState().moved(railId, pos, idOf);
    if (store.getState().overlay === 'feed') store.setState({ overlay: 'none' });
    if (pos !== was && getCurrentFocusKey() === `live-rail-${was}`) afterPaint(() => void setFocus(`live-rail-${pos}`));
  }, [s, shownRail, railId, store]);
  const entry = rail.find((e) => e.id === railId) ?? rail.find((e) => e.id === 'all');
  useEffect(() => { useLiveSession.setState({ railId }); }, [railId]);
  // The selected entry is gone (its category was locked, or the PIN opened 'Locked'): All, which is already shown.
  useEffect(() => { if (entry && entry.id !== railId) store.getState().commitRail(entry.id); }, [entry?.id, railId, store]);

  // Learn the indexes of keys this session has not found in this section yet (SectionView has no rid column): the
  // favorites for their mark, History for its list. While rows are blocked both are needed for their counts, which leave
  // out the blocked ones.
  useEffect(() => {
    const wanted = blocked || entry?.kind === 'history' ? favorites.concat(history) : favorites;
    const signal = { aborted: false };
    learnKeys(data, source, s, wanted, signal).then((changed) => { if (changed && !signal.aborted) setLearnt((x) => x + 1); }, () => {});
    return () => { signal.aborted = true; };
  }, [s, entry?.id, version, blocked]);

  useEffect(() => {
    const rows = new Set<number>();
    for (const k of favorites) { const i = indexOfKey(k, s); if (i !== undefined) rows.add(i); }
    const was = store.getState().favorites;
    if (rows.size !== was.size || Array.from(rows).some((i) => !was.has(i))) store.setState({ favorites: rows });
  }, [s, store, version, learnt]);

  // The row of the live channel that plays, wherever it was started.
  useEffect(() => {
    let last: string | undefined, alive = true;
    const see = (): void => {
      const { ref, status } = playback.state();
      const key = ref && ref.kind === 'live' && ref.source === source && status !== 'idle' && status !== 'error' ? itemKeyOf(ref) : undefined;
      if (key === last) return;
      last = key;
      const show = (): void => { if (alive && last === key) store.setState({ playing: key ? indexOfKey(key, s) : undefined }); };
      show();
      if (key && indexOfKey(key, s) === undefined) learnKeys(data, source, s, [key], { aborted: false }).then(show, () => undefined);
    };
    see();
    const off = playback.on(see);
    return () => { alive = false; off(); };
  }, [data, playback, source, s, store]);

  // ── list ──
  // Rebuilt on a rail change, a new section or a lock change only; sync phases and user-state events touch the
  // list only for the Favorites/History entries (their keys are the list).
  const byKey = entry?.kind === 'favorites' || entry?.kind === 'history';
  const keysVersion = byKey ? version : 0, keysLearnt = byKey ? learnt : 0;
  const indexes = useMemo(() => entryIndexes(s, entry, { favorites, history }, blocked),
    [s, entry?.id, keysVersion, keysLearnt, blocked]);
  const list: ListData = useMemo(() => toListData(indexes, opts.listData), [indexes, opts.listData]);
  const groupNums = useMemo(() => (opts.numbering === 'group' ? groupNumbers(s, list) : undefined), [opts.numbering, s, list]);
  const listRefState = useRef(list);
  listRefState.current = list;

  const epg = useMemo(() => createEpgBatcher({ nowNext: (idx) => data.epg.nowNext(source, idx), stored: (idx, from, to) => data.epg.window(source, idx, from, to) }, store,
    (i) => !!(s.flags[i]! & (RowFlag.separator | RowFlag.noEpg))), [data, source, store, s]);
  useEffect(() => () => epg.dispose(), [epg]);

  // nav:category-painted after the list for a newly committed rail entry has painted (not on data refreshes)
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
  const playIndex = useCallback((i: number, fromList: boolean) => (s.flags[i]! & RowFlag.separator || isBlocked(data, source, 'live', i) ? undefined : starter.start(async (r) => {
    const row = await resolveRow(data, source, i);
    if (!r.current() || isBlocked(data, source, 'live', i)) return; // the lock may close while the row is read
    // A refresh during the read: the answer may be another channel, and the old index means nothing any more.
    if (data.section(source, 'live') !== s) return;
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

  /** A refresh moved the rows and the focused one is still looked up: no press means anything until then. */
  const moving = useRef(false);
  const onPress = useCallback((pos: number) => {
    if (moving.current) return;
    const i = listRefState.current[pos];
    if (i !== undefined) void playIndex(i, true);
  }, [playIndex]);
  const reveal = useCallback((pos: number) => { void listRef.current?.scrollToIndex({ index: pos, animated: false, viewPosition: 0.4 })?.catch?.(() => {}); }, []);
  const onFocusRow = useCallback((pos: number) => {
    moving.current = false;
    const x = store.getState();
    if (x.focused !== pos || x.pane !== 'list') store.setState({ focused: pos, pane: 'list' });
    const idx = listRefState.current[pos];
    if (idx !== undefined) useLiveSession.setState({ place: { source, section: s, idx } });
    reveal(pos);
  }, [store, source, s, reveal]);

  const ctx: RowContext = useMemo(() => ({ u, s, list, mode: opts.numbering, ...(groupNums ? { groupNums } : {}), store, epg, t, onPress, onFocus: onFocusRow }),
    [u, s, list, opts.numbering, groupNums, store, epg, t, onPress, onFocusRow]);

  // initial focus: the channel focused last, when this list has it; after returning from the player, emit
  // nav:back-focused once the list row is focused
  const [start] = useState(() => {
    const { place } = useLiveSession.getState();
    const idx = place && place.source === source ? placeIn(place, s) : undefined;
    const at = idx === undefined ? 0 : Math.max(0, (list as readonly number[]).indexOf(idx));
    return s.flags[list[at] ?? 0]! & RowFlag.separator ? Math.max(0, stepChannel(s, list, at, 1)) : at;
  });
  useEffect(() => {
    store.setState({ focused: start });
    afterPaint(() => {
      void setFocus(`live-ch-${listRefState.current === list ? start : store.getState().focused}`);
      if (useLiveSession.getState().returning) { useLiveSession.setState({ returning: false }); marks('nav:back-focused'); }
    });
  }, []);

  // A new rail entry resets the focus to position 0; when that row is a group header (not focusable), move it to the first
  // channel, so OK and the focus style land on a real row. After a refresh the focus stays on its channel.
  const shownList = useRef<{ s: SectionView; list: ListData } | undefined>(undefined);
  useEffect(() => {
    const old = shownList.current;
    shownList.current = { s, list };
    if (!old) return undefined;
    const was = store.getState().focused;
    const focus = (p: number): void => {
      const key = `live-ch-${store.getState().focused}`;
      if (store.getState().focused !== p) store.setState({ focused: p });
      if (old.s === s || getCurrentFocusKey() !== key) return;
      reveal(p);
      afterPaint(() => { if (store.getState().focused === p) void setFocus(`live-ch-${p}`); });
    };
    let p = Math.min(was, Math.max(0, list.length - 1));   // a relock shortens the list
    const place: LivePlace | undefined = old.s !== s && old.list[was] !== undefined ? { source, section: old.s, idx: old.list[was]! } : undefined;
    const find = (): number => {
      const idx = place && placeIn(place, s);
      return idx === undefined ? -1 : (list as readonly number[]).indexOf(idx);
    };
    let pending = false;
    const at = find();
    if (at >= 0) p = at;
    else {
      const key = place && keyAt(place.section, place.idx);
      if (key && indexOfKey(key, s) === undefined) {
        pending = moving.current = true;
        const done = (): void => {
          if (!pending || !moving.current) return;        // a newer list, or the user moved on
          pending = moving.current = false;
          const to = find();
          if (to >= 0) focus(to);
        };
        learnKeys(data, source, s, [key], { aborted: false }).then(done, done);
      }
    }
    const row = list[p];
    if (row !== undefined && s.flags[row]! & RowFlag.separator) {
      const n = stepChannel(s, list, p, 1);
      if (n >= 0) p = n;
    }
    focus(p);
    return () => { if (pending) pending = moving.current = false; };
  }, [list, s]);
  // The lock closed: what was picked or typed before may be hidden now. (`blocked` also changes with every new section.)
  useEffect(() => {
    if (unlocked) return;
    clearDigits();
    if (store.getState().overlay === 'feed') store.setState({ overlay: 'none' });
  }, [unlocked]);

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
    const i = findByNumber(opts.numbering, Number(d), s, listRefState.current, blocked);
    if (i === undefined) { setNotFound(true); setTimeout(() => setNotFound(false), 1500); return; }
    void playIndex(i, false);
  }, [store, clearDigits, opts.numbering, s, playIndex, blocked]);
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
    const v = variantsOf(s, i).filter((x) => !blocked || !blocked[x]);
    if (v.length < 2) return false;
    setFeeds(v);
    store.setState({ overlay: 'feed' });
    return true;
  }, [store, s, blocked]);

  // ── parental PIN (the 'locked' and 'relock' rail entries) ──
  const toAll = useCallback((focus: () => string) => {
    store.getState().commitRail('all');
    afterPaint(() => void setFocus(focus()));
  }, [store]);
  const onUnlocked = useCallback(() => toAll(() => `live-ch-${store.getState().focused}`), [toAll, store]);
  const onRelock = useCallback(() => {
    lockNow();
    toAll(() => `live-rail-${Math.max(0, shownRailRef.current.findIndex((e) => e.id === 'all'))}`);
  }, [toAll]);
  const pinOpen = entry?.kind === 'locked';

  // ── keys ──
  const onKey = useCallback((k: KeyInfo): boolean => {
    const st = store.getState();
    st.noteKey(k.at);
    if (k.digit !== undefined && pinOpen) return false;      // PinPrompt reads them
    if (k.digit !== undefined && st.overlay === 'none') {
      if (!st.digits && k.digit === 0) {
        const last = previousChannel(source, blocked);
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
  }, [store, source, playIndex, clearDigits, commitDigits, zap, openFeeds, nav, pinOpen, blocked]);
  useScreenKeys(host, keys, onKey);

  const onPreviewLayout = useCallback((_e: LayoutChangeEvent) => {
    void measurePreview().then((r) => { if (r && playback.state().layout === 'preview') playback.layout('preview', r); });
  }, [measurePreview, playback]);


  const { ref: railRef, focusKey: railKey } = useFocusable({ focusKey: 'live-rail', saveLastFocusedChild: true, trackChildren: true });
  const { ref: listPaneRef, focusKey: listKey } = useFocusable({ focusKey: 'live-list', saveLastFocusedChild: true });

  const info = (
    <InfoPane u={u} source={source} s={s} list={list} mode={opts.numbering} {...(groupNums ? { groupNums } : {})} store={store} t={t}
      previews={opts.okPreviews} box={previewBox} onBoxLayout={onPreviewLayout} />
  );
  return (
    <View ref={host} testID="screen-live" style={st.root}>
      <FocusContext.Provider value={railKey}>
        <View ref={railRef} style={st.rail} accessibilityLabel={t.categoriesLabel}>
          <LegendList
            key={u.stacked ? 'chips' : `rail-${size.rail}`}
            ref={railListRef}
            horizontal={u.stacked}
            {...(railStart > 0 ? { initialScrollIndex: { index: railStart, viewPosition: 0.4 } } : {})}
            showsHorizontalScrollIndicator={false}
            style={u.stacked ? st.chipRow : st.fill}
            data={shownRail}
            keyExtractor={(_, i) => String(i)}
            getFixedItemSize={() => size.rail}
            estimatedItemSize={size.rail}
            recycleItems={false}
            renderItem={({ item, index }) => <RailItem u={u} entry={item} pos={index} store={store} t={t} locale={locale} onRelock={onRelock} onReveal={revealRail} />}
          />
        </View>
      </FocusContext.Provider>
      {u.stacked ? info : <View style={st.railGap} />}
      <FocusContext.Provider value={listKey}>
        <View ref={listPaneRef} style={st.list} accessibilityLabel={t.channelsLabel}>
          {pinOpen ? <PinPrompt onUnlocked={onUnlocked} /> : list.length === 0 ? <Text style={st.empty}>{t.noChannels}</Text> : (
            <LegendList
              // Category swap as a keyed remount (default) or a data change (§5.5 list probe). Fixed sizes follow the scale.
              key={`${LIST_PROBE.swap === 'remount' ? entry?.id : 'list'}:${size.row}`}
              ref={listRef}
              style={st.fill}
              // The channel to return to may be far down: it must be mounted to take the focus.
              {...(start > 0 && !shownList.current ? { initialScrollIndex: { index: start, viewPosition: 0.4 } } : {})}
              data={list as readonly number[]}
              keyExtractor={(_, i) => String(i)}
              getFixedItemSize={(i: number) => (s.flags[i]! & RowFlag.separator ? size.header : size.row)}
              estimatedItemSize={size.row}
              recycleItems={LIST_PROBE.recycle}
              extraData={ctx}
              renderItem={({ index }) => <ChannelRow pos={index} ctx={ctx} />}
            />
          )}
        </View>
      </FocusContext.Provider>
      {u.stacked ? null : info}
      <NumberEntry u={u} store={store} s={s} list={list} mode={opts.numbering} notFound={notFound} blocked={blocked} t={t} />
      <FeedPicker u={u} store={store} s={s} feeds={blocked ? feeds.filter((i) => !blocked[i]) : feeds} t={t} onPick={(i) => { store.setState({ overlay: 'none' }); void playIndex(i, false); }} />
    </View>
  );
}

const rowsByVariant = perSection((s) => {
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
  return byKey;
});
/** Rows sharing the focused row's live variant key (FHD/HEVC/RAW feeds of one channel), provider order. Built on demand. */
export function variantsOf(s: SectionView, i: number): number[] {
  const key = variantKey(s.name(i));
  return key ? rowsByVariant(s).get(key) ?? [i] : [i];
}

const RailItem = memo(function RailItem({ u, entry, pos, store, t, locale, onRelock, onReveal }: {
  u: Ui; entry: RailEntry; pos: number; store: LiveStore; t: LiveStrings; locale: 'it' | 'en'; onRelock(): void; onReveal(pos: number): void;
}) {
  const css = look(u);
  const focused = store((st) => st.pane === 'rail' && st.railFocus === pos);
  const selected = store((st) => st.railId === entry.id);
  const open = store((st) => entry.kind === 'run' && st.expanded.has(entry.id.slice(4)));
  const { ref } = useFocusable({
    focusKey: `live-rail-${pos}`,
    onFocus: () => {
      onReveal(pos);
      store.setState({ pane: 'rail' });
      if (entry.kind === 'run' || entry.kind === 'relock') store.setState({ railFocus: pos });
      else store.getState().focusRail(pos, entry.id);
    },
    onEnterPress: () => {
      if (entry.kind === 'relock') onRelock();
      else if (entry.kind === 'run') {
        const run = entry.id.slice(4);
        const next = new Set(store.getState().expanded);
        if (next.has(run)) next.delete(run); else next.add(run);
        store.setState({ expanded: next });
      } else {
        store.getState().commitRail(entry.id);
        // After the new list rendered (its focus fix-up above runs in that commit's effects).
        afterPaint(() => void setFocus(entry.kind === 'locked' ? 'live-pin-1' : `live-ch-${store.getState().focused}`));
      }
    },
  });
  const count = entry.kind === 'run' ? (open ? t.collapse : `${t.expand} ${countText(entry.count, locale)}`)
    : entry.kind === 'relock' || (entry.kind === 'locked' && !entry.count) ? '' : countText(entry.count, locale);
  return (
    <Pressable ref={ref} testID={`live-rail-${entry.id}`} accessibilityRole="button"
      style={({ hovered }) => [css.railItem, selected && css.railSelected, focused ? css.focused : hovered ? css.hover : null]}
      onPress={() => { if (entry.kind === 'relock') onRelock(); else store.getState().commitRail(entry.id); }}>
      {selected && !focused ? <View style={css.railBar} /> : null}
      <Text style={[css.railText, entry.kind === 'group' && entry.run ? css.railIndent : null, selected && css.railTextSelected, focused && css.on]} numberOfLines={1}>{entry.label}</Text>
      {count ? <Text style={[css.count, focused && css.on2]}>{count}</Text> : null}
    </Pressable>
  );
});

function NumberEntry({ u, store, s, list, mode, notFound, blocked, t }: { u: Ui; store: LiveStore; s: SectionView; list: ListData; mode: NumberingMode; notFound: boolean; blocked: Uint8Array | undefined; t: LiveStrings }) {
  const st = look(u);
  const digits = store((x) => x.digits);
  if (!digits && !notFound) return null;
  const i = digits ? findByNumber(mode, Number(digits), s, list, blocked) : undefined;
  return (
    <View testID="live-number" style={st.entry}>
      <Text style={st.digits}>{digits}</Text>
      <Text testID="live-number-name" style={st.digitsName} numberOfLines={1}>{i !== undefined ? s.name(i) : notFound || digits ? t.numberNotFound : ''}</Text>
    </View>
  );
}

function FeedPicker({ u, store, s, feeds, t, onPick }: { u: Ui; store: LiveStore; s: SectionView; feeds: readonly number[]; t: LiveStrings; onPick: (i: number) => void }) {
  const st = look(u);
  const open = store((x) => x.overlay === 'feed');
  useEffect(() => { if (open) afterPaint(() => void setFocus('live-feed-0')); }, [open]);
  if (!open) return null;
  return (
    <View testID="live-feeds" style={st.overlay}>
      <View style={st.dialog}>
        <Text style={st.dialogTitle}>{t.chooseFeed}</Text>
        <ScrollView>{feeds.map((i, k) => <FeedOption key={i} u={u} k={k} label={s.name(i)} onPick={() => onPick(i)} />)}</ScrollView>
      </View>
    </View>
  );
}

function FeedOption({ u, k, label, onPick }: { u: Ui; k: number; label: string; onPick: () => void }) {
  const st = look(u);
  const { ref, focused } = useFocusable({ focusKey: `live-feed-${k}`, onEnterPress: onPick });
  return (
    <Pressable ref={ref} testID={`live-feed-${k}`} onPress={onPick} style={({ hovered }) => [st.option, focused ? st.focused : hovered ? st.hover : null]}>
      <Text style={[st.optionText, focused ? st.on : null]}>{label}</Text>
    </Pressable>
  );
}
