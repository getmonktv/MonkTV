// Side sheets over the video: channels (left), last channels, the mini-guide, audio and subtitles (right). Only local
// catalog and EPG data. While a sheet is open the screen hands it Up, Down and OK through `keys`.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode, type RefObject } from 'react';
import { Text, View } from 'react-native';
import { LegendList, type LegendListRef } from '@legendapp/list/react-native';
import type { KeyAction, PlaybackController, PlaybackState, SectionView, SourceId } from '../../contracts';
import { nowNextAt } from '../../data/epg-window';
import { useServices } from '../../services';
import type { Ui } from '../../ui/theme';
import { fmtTime } from '../live/format';
import { RoundButton } from './controls';
import type { PlayerStrings } from './strings';
import { optionHeight, styles } from './styles';
import { Pressable } from '../../ui/Pressable';

export type SheetKeys = RefObject<((a: KeyAction) => void) | null>;
interface SheetProps { u: Ui; t: PlayerStrings; onClose(): void }

function Sheet({ u, t, onClose, testID, title, side, children }: SheetProps & { testID: string; title: string; side: 'left' | 'right'; children?: ReactNode }): ReactElement {
  const st = styles(u);
  return (
    <View testID={testID} style={[st.sheet, st[side]]}>
      <View style={st.sheetHead}>
        <Text style={st.sheetTitle} numberOfLines={1}>{title}</Text>
        {u.tv ? null : <RoundButton u={u} bare action={{ id: 'player-sheet-close', icon: 'close', label: t.close, press: onClose }} />}
      </View>
      {children}
    </View>
  );
}

interface ChoiceProps<T> {
  /** A new array when a line changes: lines of the same item are not drawn again. */
  items: readonly T[];
  label(item: T, k: number): string;
  /** The one in use. */
  current: number;
  pick(item: T): void;
  keys: SheetKeys;
}
function Choices<T>({ u, items, label, current, pick, keys }: ChoiceProps<T> & { u: Ui }): ReactElement {
  const st = styles(u);
  const start = Math.max(0, current);
  const [chosen, setChosen] = useState(start);
  const count = items.length, sel = Math.min(chosen, count - 1);
  const list = useRef<LegendListRef>(null);
  const data = useMemo(() => Array.from(items), [items]);
  const move = (k: number): void => {
    if (k < 0 || k >= count || k === sel) return;
    setChosen(k);
    void list.current?.scrollToIndex({ index: k, animated: false, viewPosition: 0.5 })?.catch?.(() => undefined);
  };
  // CH± in the sheet: focus follows the channel that plays.
  const shown = useRef(start);
  useEffect(() => { if (shown.current !== start) { shown.current = start; move(start); } });
  useLayoutEffect(() => {
    keys.current = (a) => {
      if (a === 'up') move(sel - 1);
      else if (a === 'down') move(sel + 1);
      else if (a === 'ok' && sel >= 0) pick(items[sel]!);
    };
    return () => { keys.current = null; };
  });
  return (
    <LegendList
      ref={list}
      style={st.list}
      data={data}
      extraData={`${sel}|${current}`}
      keyExtractor={(_, k) => String(k)}
      getFixedItemSize={() => optionHeight(u)}
      estimatedItemSize={optionHeight(u)}
      initialScrollIndex={start}
      recycleItems={false}
      showsVerticalScrollIndicator={false}
      renderItem={({ item, index: k }) => <Option u={u} k={k} label={label(item, k)} active={k === current} focused={k === sel} onPick={() => pick(item)} />}
    />
  );
}

function Option({ u, k, label, active, focused, onPick }: { u: Ui; k: number; label: string; active: boolean; focused: boolean; onPick(): void }): ReactElement {
  const st = styles(u);
  return (
    <Pressable testID={`player-opt-${k}`} onPress={onPick} accessibilityRole="button" accessibilityLabel={label} dataSet={{ focused: focused ? 1 : 0, active: active ? 1 : 0 }}
      style={({ hovered }) => [st.option, hovered ? st.optionHover : null, focused ? st.focused : null]}>
      <Text style={[st.optionText, focused ? st.textFocused : null, active ? (focused ? st.currentFocused : st.current) : null]} numberOfLines={1}>{active ? `✓ ${label}` : label}</Text>
    </Pressable>
  );
}

export function ChannelSheet({ s, title, list, current, onPick, testID, side, keys, ...p }: SheetProps & {
  s: SectionView; title: string; list: readonly number[]; current: number | undefined; onPick(i: number): void; testID: string; side: 'left' | 'right'; keys: SheetKeys;
}): ReactElement {
  return (
    <Sheet {...p} testID={testID} title={title} side={side}>
      {list.length ? (
        <Choices u={p.u} keys={keys} items={list} current={current === undefined ? -1 : list.indexOf(current)} pick={onPick}
          label={(i) => `${s.num?.[i] || ''} ${s.name(i)}`.trim()} />
      ) : <Text style={styles(p.u).empty}>{p.t.noChannels}</Text>}
    </Sheet>
  );
}

interface TrackOption { id: string | null; label: string }
export function TrackSheet({ kind, st, playback, keys, ...p }: SheetProps & {
  kind: 'audio' | 'text'; st: Pick<PlaybackState, 'tracks' | 'selection'>; playback: PlaybackController; keys: SheetKeys;
}): ReactElement {
  const { t } = p;
  const current = kind === 'audio' ? st.selection.audio : st.selection.text;
  const tracks = st.tracks[kind];
  const options = useMemo<TrackOption[]>(() => [
    ...(kind === 'text' ? [{ id: null, label: t.off }] : []),
    ...tracks.map((x, k) => ({ id: x.id, label: x.label || x.language || `${t.track} ${k + 1}` })),
  ], [kind, tracks, t]);
  const pick = ({ id }: TrackOption): void => {
    if (kind === 'audio' && id !== null) playback.selectAudio(id);
    if (kind === 'text') playback.selectText(id);
    p.onClose();
  };
  return (
    <Sheet {...p} testID={`player-${kind}`} title={kind === 'audio' ? t.audio : t.subtitles} side="right">
      {options.length
        ? <Choices u={p.u} keys={keys} items={options} current={options.findIndex((o) => o.id === current)} pick={pick} label={(o) => o.label} />
        : <Text style={styles(p.u).empty}>{t.noTracks}</Text>}
    </Sheet>
  );
}

/** Now and next of the channel and its neighbours. Nothing to choose. */
export function MiniGuide({ s, source, idx, list, ...p }: SheetProps & { s: SectionView; source: SourceId; idx: number | undefined; list: readonly number[] }): ReactElement {
  const { data } = useServices();
  const st = styles(p.u);
  const rows = useMemo(() => {
    const at = idx === undefined ? -1 : list.indexOf(idx);
    if (at < 0) return idx === undefined ? [] : [idx];
    return list.slice(Math.max(0, at - 2), at + 3);
  }, [list, idx]);
  const [w, setW] = useState<Awaited<ReturnType<typeof data.epg.nowNext>> | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    if (rows.length) data.epg.nowNext(source, rows).then((x) => { if (alive) setW(x); }, () => {});
    return () => { alive = false; };
  }, [data, source, rows]);
  return (
    <Sheet {...p} testID="player-guide" title={p.t.miniGuide} side="right">
      {rows.map((i, k) => {
        const { now, next } = w ? nowNextAt(w, k) : {};
        const line = !w ? '' : now ? `${fmtTime(now.start)} ${now.title}${next ? `  ·  ${fmtTime(next.start)} ${next.title}` : ''}` : p.t.noInfo;
        return (
          <View key={i} style={[st.guideRow, i === idx ? st.guideCurrent : null]}>
            <Text style={[st.optionText, i === idx ? st.current : null]} numberOfLines={1}>{s.name(i)}</Text>
            <Text style={st.guideLine} numberOfLines={2}>{line}</Text>
          </View>
        );
      })}
    </Sheet>
  );
}
