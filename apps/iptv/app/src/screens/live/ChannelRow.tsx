// One channel list cell (DESIGN §5.3, §5.4, §5.5): number, logo, name with its marks, the current programme with the time
// left. Re-renders only when its own selector flips (focused, playing, favourite), its guide entry changes, or the minute
// ticks. Its height is fixed (look.ts sizes).
import { memo, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { RowFlag } from '../../contracts';
import type { SectionView } from '../../contracts';
import { useFocusable } from '../../focus';
import { LogoPlate, Progress } from '../../ui/live';
import type { Ui } from '../../ui/theme';
import { channelNumber, type ListData, type NumberingMode } from '../../features/live/channels';
import { fmtTime } from '../../lib/time';
import { look, minutesLeft, progressOf, sizes } from './look';
import type { EpgBatcher, LiveStore } from './store';
import type { LiveStrings } from '../../features/live/strings';
import { useNowSec } from '../../lib/now';
import { Pressable } from '../../ui/Pressable';

export interface RowContext {
  u: Ui; s: SectionView; list: ListData; mode: NumberingMode; groupNums?: Uint32Array;
  store: LiveStore; epg: EpgBatcher; t: LiveStrings;
  onPress(pos: number): void; onFocus(pos: number): void;
}

/** Test probe: called on every cell render with its list position. */
export const cellRenderProbe: { current?: (pos: number) => void } = {};

export const ChannelRow = memo(function ChannelRow({ pos, ctx }: { pos: number; ctx: RowContext }) {
  const i = ctx.list[pos]!;
  if (ctx.s.flags[i]! & RowFlag.separator) return <SeparatorRow u={ctx.u} name={ctx.s.name(i)} />;
  return <Channel pos={pos} i={i} ctx={ctx} />;
});

function SeparatorRow({ u, name }: { u: Ui; name: string }) {
  const st = look(u);
  const label = name.replace(/^[\s\-=_*~#.•★⭐]+|[\s\-=_*~#.•★⭐]+$/gu, '') || name;
  return (
    <View style={st.header}>
      <Text accessibilityRole="header" style={st.headerText} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Channel({ pos, i, ctx }: { pos: number; i: number; ctx: RowContext }) {
  cellRenderProbe.current?.(pos);
  const { u, s, store, epg, t } = ctx;
  const st = look(u);
  // Only one place has the focus: while it is in the categories, the list only remembers its row.
  const focused = store((x) => x.pane === 'list' && x.focused === pos);
  const playing = store((x) => x.playing === i);
  const favorite = store((x) => x.favorites.has(i));
  const nn = store((x) => x.epg[i]);
  const { ref } = useFocusable({ focusKey: `live-ch-${pos}`, onFocus: () => ctx.onFocus(pos), onEnterPress: () => ctx.onPress(pos) });
  const nowSec = useNowSec();
  useEffect(() => { epg.want(i); }, [epg, i]);
  useEffect(() => { if (nn?.now && nn.now.stop <= nowSec) epg.expire(i, nowSec); }, [epg, i, nn, nowSec]);
  const name = s.name(i);
  const num = channelNumber(ctx.mode, s, ctx.list, pos, ctx.groupNums);
  const shown = nn?.now && nn.now.stop > nowSec ? nn.now : undefined;
  const now = shown && shown.start <= nowSec ? shown : undefined;
  // Between two programmes: when the next one starts.
  const line = now ? now.title : shown ? `${fmtTime(shown.start)}  ${shown.title}` : nn === null ? t.noInfo : '';
  const on = focused ? st.on : null, on2 = focused ? st.on2 : null;
  const accent = playing ? (focused ? st.playingOn : st.playing) : null;
  return (
    <Pressable
      ref={ref}
      testID={`live-row-${pos}`}
      // `data-focus` mirrors the rendered focus style (norigin sets its own `data-focused` on the node it focuses).
      dataSet={{ focus: focused ? 1 : 0, playing: playing ? 1 : 0 }}
      accessibilityLabel={num ? `${num} ${name}` : name}
      onPress={() => ctx.onPress(pos)}
      style={({ hovered }) => [st.row, focused ? st.focused : hovered ? st.hover : null]}
    >
      <Text style={[st.number, on2, accent]} numberOfLines={1}>{num ?? ''}</Text>
      <Logo u={u} src={s.icon(i)} name={name} store={store} />
      <View style={st.body}>
        <View style={st.line}>
          <Text style={[st.name, on, accent]} numberOfLines={1}>{name}</Text>
          {favorite ? <Text style={[st.mark, on2]} accessibilityLabel={t.favorite}>♥</Text> : null}
          {s.flags[i]! & RowFlag.archive ? (
            <View style={[st.clock, focused ? st.clockOn : null]} accessibilityLabel={t.archive}>
              <View style={[st.hand, focused ? st.handOn : null]} />
              <View style={[st.handShort, focused ? st.handOn : null]} />
            </View>
          ) : null}
        </View>
        <View style={st.line}>
          <Text style={[st.now, nn === null ? st.noGuide : null, on2]} numberOfLines={1}>{line}</Text>
          {now ? <Text style={[st.left, on2]}>{`${minutesLeft(now.stop, nowSec)} min`}</Text> : null}
          {now ? <View style={st.rowBar}><Progress u={u} value={progressOf(now, nowSec)} onFocus={focused} /></View> : null}
        </View>
      </View>
    </Pressable>
  );
}

/**
 * The channel's logo plate. While a key repeats faster than 8 Hz (`store.fast`), a cell whose image is not shown yet keeps
 * the name and sets the src only after LOGO_REST_MS of rest; a cell already showing its logo never subscribes.
 */
function Logo({ u, src, name, store }: { u: Ui; src: string | undefined; name: string; store: LiveStore }) {
  const [ready, setReady] = useState<string | undefined>(() => (store.getState().fast ? undefined : src));
  const hold = store((x) => (ready === src ? false : x.fast));
  useEffect(() => { if (!hold && ready !== src) setReady(src); }, [hold, ready, src]);
  const { width, height } = sizes(u).logo;
  return <LogoPlate u={u} src={src} name={name} width={width} height={height} wait={ready !== src} testID="live-logo" />;
}
