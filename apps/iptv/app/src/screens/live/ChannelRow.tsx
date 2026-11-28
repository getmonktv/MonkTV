// One channel list cell (DESIGN §5.3, §5.4, §5.5): number, logo (initials placeholder), name, now title + progress.
// Re-renders only when its own `focused === pos` selector flips, its now/next entry changes, or the minute ticks.
import { memo, useEffect, useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { RowFlag } from '../../contracts';
import type { SectionView } from '../../contracts';
import { useFocusable } from '../../focus';
import { channelNumber, initials, type ListData, type NumberingMode } from './channels';
import type { EpgBatcher, LiveStore } from './store';
import type { LiveStrings } from './strings';
import { useNowSec } from './ticker';
import { styles } from './styles';

export const ROW_H = 64;
export const HEADER_H = 40;

export interface RowContext {
  s: SectionView; list: ListData; mode: NumberingMode; groupNums?: Uint32Array;
  store: LiveStore; epg: EpgBatcher; t: LiveStrings;
  onPress(pos: number): void; onFocus(pos: number): void;
}

/** Test probe: called on every cell render with its list position. */
export const cellRenderProbe: { current?: (pos: number) => void } = {};

export const ChannelRow = memo(function ChannelRow({ pos, ctx }: { pos: number; ctx: RowContext }) {
  const i = ctx.list[pos]!;
  if (ctx.s.flags[i]! & RowFlag.separator) return <SeparatorRow name={ctx.s.name(i)} />;
  return <Channel pos={pos} i={i} ctx={ctx} />;
});

function SeparatorRow({ name }: { name: string }) {
  const label = name.replace(/^[\s\-=_*~#.•★⭐]+|[\s\-=_*~#.•★⭐]+$/gu, '') || name;
  return (
    <View style={styles.header}>
      <Text accessibilityRole="header" style={styles.headerText} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Channel({ pos, i, ctx }: { pos: number; i: number; ctx: RowContext }) {
  cellRenderProbe.current?.(pos);
  const { s, store, epg, t } = ctx;
  const focused = store((st) => st.focused === pos);
  const nn = store((st) => st.epg[i]);
  const { ref } = useFocusable({ focusKey: `live-ch-${pos}`, onFocus: () => ctx.onFocus(pos), onEnterPress: () => ctx.onPress(pos) });
  const nowSec = useNowSec();
  useEffect(() => { epg.want(i); }, [epg, i]);
  useEffect(() => { if (nn?.now && nn.now.stop <= nowSec) epg.expire(i); }, [epg, i, nn, nowSec]);
  const name = s.name(i);
  const num = channelNumber(ctx.mode, s, ctx.list, pos, ctx.groupNums);
  const now = nn?.now && nn.now.start <= nowSec && nn.now.stop > nowSec ? nn.now : undefined;
  const progress = now ? Math.min(1, Math.max(0, (nowSec - now.start) / Math.max(1, now.stop - now.start))) : 0;
  const archive = !!(s.flags[i]! & RowFlag.archive);
  return (
    <Pressable
      ref={ref}
      testID={`live-row-${pos}`}
      // `data-focus` mirrors the rendered focus style (norigin sets its own `data-focused` on the node it focuses).
      dataSet={{ focus: focused ? 1 : 0 }}
      accessibilityLabel={num ? `${num} ${name}` : name}
      onPress={() => ctx.onPress(pos)}
      style={[styles.row, focused && styles.rowFocused]}
    >
      <Text style={styles.num}>{num ?? ''}</Text>
      <Logo src={s.icon(i)} name={name} store={store} />
      <View style={styles.rowBody}>
        <Text style={styles.name} numberOfLines={1}>{name}{archive ? '  ⟲' : ''}</Text>
        <Text style={styles.now} numberOfLines={1}>{now ? now.title : nn === null ? t.noInfo : ''}</Text>
        {now ? <View style={styles.bar}><View style={[styles.barFill, { width: `${Math.round(progress * 100)}%` }]} /></View> : null}
      </View>
    </Pressable>
  );
}

/**
 * Logo with an initials placeholder. While a key repeats faster than 8 Hz (`store.fast`), a cell whose image is not shown yet
 * keeps the placeholder and sets the src only after LOGO_REST_MS of rest; a cell already showing its logo never subscribes.
 */
export function Logo({ src, name, store }: { src: string | undefined; name: string; store: LiveStore }) {
  const [ready, setReady] = useState<string | undefined>(() => (store.getState().fast ? undefined : src));
  const [failed, setFailed] = useState<string | undefined>(undefined);
  const hold = store((st) => (ready === src ? false : st.fast));
  useEffect(() => { if (!hold && ready !== src) setReady(src); }, [hold, ready, src]);
  if (src && ready === src && failed !== src) {
    return <Image testID="live-logo" source={{ uri: src }} style={styles.logo} resizeMode="contain" onError={() => setFailed(src)} />;
  }
  return <View testID="live-logo-placeholder" style={[styles.logo, styles.logoPh]}><Text style={styles.logoText}>{initials(name)}</Text></View>;
}
