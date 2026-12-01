// One channel of the Guide. The row is the only focusable part: the programme at the focused time is the white one, so Left,
// Right and a window shift never unmount what has the focus. Cells are memoized: a key press draws two of them again.
import { memo, useEffect, useState, type ReactElement } from 'react';
import { Text, View } from 'react-native';
import { RowFlag, type SectionView } from '../../contracts';
import { useFocusable } from '../../focus';
import { LogoPlate, Progress } from '../../ui/live';
import type { Ui } from '../../ui/theme';
import type { ListData } from '../../features/live/channels';
import { fmtTime } from '../../lib/time';
import { useNowSec } from '../../lib/now';
import { cellBox, separatorLabel, TV_WIDTH_SEC } from './grid';
import { cellsOf, offersEarlier, rowWindow, type GuideStore, type RowFetcher } from './store';
import type { GuideStrings } from './strings';
import { logoSize, styles } from './styles';
import { Pressable } from '../../ui/Pressable';

export interface GuideCtx {
  s: SectionView; list: ListData; store: GuideStore; fetcher: RowFetcher; t: GuideStrings; u: Ui;
  onFocus(pos: number): void;
  onArrow(pos: number, direction: string, held: boolean): void;
  /** OK or a click: plays the channel, or loads the earlier programmes the row offers. */
  onOpen(pos: number): void;
}

export const rowKey = (pos: number): string => `guide-${pos}-0`;

interface Pressed { pressedKeys?: Record<string, number> }
const held = (d: Pressed | undefined, key: string): boolean => (d?.pressedKeys?.[key] ?? 1) > 1;

export const GuideRow = memo(function GuideRow({ pos, ctx }: { pos: number; ctx: GuideCtx }): ReactElement | null {
  const i = ctx.list[pos];
  if (i === undefined) return null;
  if (!(ctx.s.flags[i]! & RowFlag.separator)) return <Channel pos={pos} i={i} ctx={ctx} />;
  const st = styles(ctx.u);
  return <View style={st.header}><Text accessibilityRole="header" style={st.headerText} numberOfLines={1}>{separatorLabel(ctx.s.name(i))}</Text></View>;
});

function Channel({ pos, i, ctx }: { pos: number; i: number; ctx: GuideCtx }): ReactElement {
  const { s, list, store, fetcher, t, u } = ctx;
  const st = styles(u);
  const start = store((x) => x.start);
  const nowSec = useNowSec();
  const rd = store((x) => rowWindow(x, i, nowSec));
  const loading = store((x) => x.loading === i);
  // `list`: after a change of group or catalogue the same row asks again.
  useEffect(() => { if (rd === undefined) fetcher.want(i); }, [fetcher, i, rd, start, list]);
  const { ref, focused } = useFocusable({
    focusKey: rowKey(pos),
    onFocus: () => ctx.onFocus(pos),
    // A held OK repeats: only its first press counts.
    onEnterPress: (_p: object, d: Pressed) => { if (!held(d, 'enter')) ctx.onOpen(pos); },
    onArrowPress: (dir: string, _p: object, d: Pressed) => { ctx.onArrow(pos, dir, held(d, dir)); return false; },
  });
  // Only the focused row (every row on a phone) follows the selected time.
  const time = store((x) => (focused || u.stacked ? x.focusTime : -1));
  const { a, b, at } = cellsOf(rd, start, time);
  const older = offersEarlier(s, i, start, rd, nowSec);
  const none = rd === undefined ? '' : loading ? t.loading : older ? t.loadEarlier : t.noInfo;

  if (u.stacked) {
    return (
      <View ref={ref} testID={`guide-row-${pos}`} style={st.row}>
        <Card pos={pos} i={i} ctx={ctx} focused={focused} none={none} nowSec={nowSec} {...(rd && at >= 0 ? {
          title: rd.w.title[at] ?? '', start: rd.w.start[at]!, stop: rd.w.stop[at]!,
          ...(at + 1 < b ? { next: `${fmtTime(rd.w.start[at + 1]!)} ${rd.w.title[at + 1] ?? ''}` } : {}),
        } : {})} />
      </View>
    );
  }
  const cells: ReactElement[] = [];
  if (rd) {
    for (let j = a; j < b; j++) {
      const from = rd.w.start[j]!, to = rd.w.stop[j]!;
      const box = cellBox(from, to, start);
      cells.push(<Cell key={from} id={`guide-cell-${pos}-${j - a}`} pos={pos} ctx={ctx} title={rd.w.title[j] ?? ''} from={from} to={to}
        left={box.left} width={box.width} when={to <= nowSec ? 'past' : from <= nowSec ? 'now' : 'next'} on={focused && j === at} />);
    }
  }
  return (
    <View ref={ref} testID={`guide-row-${pos}`} style={st.row}>
      <ChannelName i={i} ctx={ctx} />
      <View style={st.track}>
        {cells.length ? cells
          : <Cell id={`guide-noinfo-${pos}`} pos={pos} ctx={ctx} title={none} from={start} to={start + TV_WIDTH_SEC} left={0} width={1} when="none" on={focused} />}
      </View>
    </View>
  );
}

const Cell = memo(function Cell(p: {
  id: string; pos: number; ctx: GuideCtx; title: string; from: number; to: number; left: number; width: number; when: 'past' | 'now' | 'next' | 'none'; on: boolean;
}): ReactElement {
  const st = styles(p.ctx.u);
  const short = p.width < 0.09;                           // about 10 minutes: no room for the times
  const dim = p.when === 'past' || p.when === 'none';
  return (
    // `data-focus` mirrors the drawn focus.
    <Pressable testID={p.id} dataSet={{ focus: p.on ? 1 : 0, when: p.when }} focusable={false} onPress={() => p.ctx.onOpen(p.pos)}
      style={({ hovered }) => [st.cell, short ? st.cellShort : null, dim ? st.cellPast : p.when === 'now' ? st.cellNow : null,
        { left: `${p.left * 100}%`, right: `${(1 - p.left - p.width) * 100}%` }, hovered ? st.hover : null, p.on ? st.focused : null]}>
      <Text style={[st.cellTitle, dim ? st.dim : null, p.on ? st.onFocus : null]} numberOfLines={1}>{p.title}</Text>
      {p.when === 'none' || short ? null
        : <Text style={[st.cellTime, dim ? st.dim : null, p.on ? st.onFocus2 : null]} numberOfLines={1}>{`${fmtTime(p.from)}–${fmtTime(p.to)}`}</Text>}
    </Pressable>
  );
});

/** True once the logo may load: at once, or after the held key that brought the row here. It never goes back. */
function useLogoReady(store: GuideStore): boolean {
  const [ready, setReady] = useState(() => !store.getState().fast);
  const wait = store((x) => !ready && x.fast);
  useEffect(() => { if (!ready && !wait) setReady(true); }, [ready, wait]);
  return ready;
}

const ChannelName = memo(function ChannelName({ i, ctx }: { i: number; ctx: GuideCtx }): ReactElement {
  const { s, store, u } = ctx;
  const st = styles(u);
  const playing = store((x) => x.playing === i);
  const ready = useLogoReady(store);
  return (
    <View style={st.name}>
      <Text style={[st.num, playing ? st.playing : null]} numberOfLines={1}>{s.num?.[i] ? String(s.num[i]) : ''}</Text>
      <LogoPlate u={u} src={s.icon(i)} name={s.name(i)} wait={!ready} {...logoSize(u)} />
      <Text style={[st.nameText, playing ? st.playing : null]} numberOfLines={1}>{s.name(i)}</Text>
    </View>
  );
});

function Card(p: {
  pos: number; i: number; ctx: GuideCtx; focused: boolean; none: string; nowSec: number; title?: string; start?: number; stop?: number; next?: string;
}): ReactElement {
  const { s, store, u } = p.ctx;
  const { start, stop, focused } = p;
  const st = styles(u);
  const playing = store((x) => x.playing === p.i);
  const ready = useLogoReady(store);
  const known = start !== undefined && stop !== undefined;
  return (
    <Pressable testID={known ? `guide-cell-${p.pos}-0` : `guide-noinfo-${p.pos}`} accessibilityRole="button" focusable={false} dataSet={{ focus: focused ? 1 : 0 }}
      onPress={() => p.ctx.onOpen(p.pos)} style={({ pressed }) => [st.card, pressed ? st.hover : null, focused ? st.focused : null]}>
      <LogoPlate u={u} src={s.icon(p.i)} name={s.name(p.i)} wait={!ready} {...logoSize(u)} />
      <View style={st.cardText}>
        <Text style={[st.cardName, focused ? st.onFocus2 : playing ? st.playing : null]} numberOfLines={1}>{`${s.num?.[p.i] ? `${s.num[p.i]} · ` : ''}${s.name(p.i)}`}</Text>
        <Text style={[known ? st.cardTitle : st.cardNext, focused ? st.onFocus : null]} numberOfLines={1}>{known ? `${fmtTime(start)} ${p.title}` : p.none}</Text>
        {known && start <= p.nowSec && stop > p.nowSec
          ? <Progress u={u} value={(p.nowSec - start) / Math.max(1, stop - start)} height={3} onFocus={focused} />
          : null}
        {p.next ? <Text style={[st.cardNext, focused ? st.onFocus2 : null]} numberOfLines={1}>{p.next}</Text> : null}
      </View>
    </Pressable>
  );
}
