// Live pieces shared with the Guide: logo plate, the channel cell, the rail cell and the group sheet.
import { memo, useCallback, useEffect, useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { formatNumber, formatTime, useLang, useStrings } from '../../i18n';
import { usePlay } from '../../play';
import { useUser } from '../../state';
import {
  Chip,
  EmptyState,
  FocusList,
  Icon,
  Img,
  Pressable,
  Progress,
  Ring,
  Sheet,
  Text,
  color,
  createListFocus,
  lifted,
  themed,
  useUi,
  veil,
  type Ui,
} from '../../ui';
import { nav } from '../../nav';
import { useFrame, useInitialFocus } from '../../shell/screen';
import { useNow } from './data';
import { progressOf, type EpgBatcher, type LiveRow, type RailEntry } from './model';
import { strings } from './strings';

/** Space PosterGrid leaves above each cell for the ring and the lift. */
export const cellPad = (u: Ui): number => u.ring + u.ringGap + u.lift;

export const sizes = themed((u) => ({
  rail: u.px(340),
  list: u.px(740),
  /** Channel cell height (without cellPad). */
  row: u.stacked ? 64 : u.px(100),
  railRow: u.stacked ? 52 : u.px(60),
  logo: u.stacked ? { width: 64, height: 40 } : { width: u.px(120), height: u.px(72) },
  num: u.stacked ? 0 : u.px(76),
  radius: u.stacked ? 8 : u.px(10),
  pad: u.stacked ? 12 : u.px(20),
}));

/** A channel logo on stone, or its name when there is none (or until the keys rest). */
export const LogoPlate = memo(function LogoPlate({
  uri,
  name,
  width,
  height,
}: {
  uri: string | undefined;
  name: string;
  width: number;
  height: number;
}): ReactElement {
  const u = useUi();
  return (
    <View
      style={{
        width,
        height,
        borderRadius: u.radius.poster,
        backgroundColor: color.stone,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {uri ? null : (
        <Text variant="caption" tone="ash" numberOfLines={2} style={{ textAlign: 'center', paddingHorizontal: 4 }}>
          {name}
        </Text>
      )}
      <Img uri={uri} width={Math.round(width * 0.8)} height={Math.round(height * 0.8)} fit="contain" />
    </View>
  );
});

/** A favourite's star: filled in bone when on. */
export function Star({ size, on }: { size: number; on: boolean }): ReactElement {
  return <Icon name={on ? 'star-on' : 'star'} size={size} color={on ? color.bone : color.ash} />;
}

/** The user key of the channel that plays (or opens) live, not catch-up. */
export function usePlayingKey(): string | undefined {
  return usePlay((s) =>
    s.playing && s.playing.kind === 'channel' && !s.playing.catchup ? s.playing.userKey : undefined,
  );
}

export interface ChannelCellProps {
  row: LiveRow;
  pos: number;
  focused: boolean;
  epg: EpgBatcher;
  /** Live: the row the pane describes keeps a stone fill while the focus is in the pane. */
  described: StoreApi<{ zone: string; pane: number }>;
}

/** One channel: number, logo, name, the programme on air with its progress. Fixed height. */
export const ChannelCell = memo(function ChannelCell({
  row,
  pos,
  focused,
  epg,
  described,
}: ChannelCellProps): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const lang = useLang();
  const t = useStrings(strings);
  const playing = usePlay(
    (s) => !!s.playing && s.playing.kind === 'channel' && !s.playing.catchup && s.playing.userKey === row.key,
  );
  const fav = useUser((s) => !!s.entries[row.key]?.fav);
  const nn = useStore(epg.store, (s) => s.epg[row.key]);
  const now = useNow();
  const selected = useStore(described, (s) => s.zone === 'pane' && s.pane === pos);
  useEffect(() => {
    if (nn === undefined) epg.want(row);
  }, [epg, row, nn]);
  // The programme ended: ask again (one batch for every row whose programme ended).
  useEffect(() => {
    if (nn && nn.now && nn.now.end <= now) epg.want(row);
  }, [epg, row, nn, now]);
  const p = nn && nn.now && nn.now.end > now ? nn.now : undefined;
  const onAir = p && p.start <= now ? p : undefined;
  // No guide: the line stays empty (the pane says it once, for the channel the user looks at).
  const line = onAir ? onAir.title : p ? `${formatTime(p.start, lang)}  ${p.title}` : '';
  return (
    <View
      style={[
        {
          height: sz.row,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: sz.pad,
          borderRadius: sz.radius,
          backgroundColor: focused ? veil(0.1) : selected ? color.stone : 'transparent',
        },
        lifted(u, focused),
      ]}
      testID={`live-row-${row.key}`}
    >
      {sz.num ? (
        <Text variant="heading" tone={playing ? 'bone' : 'ash'} numberOfLines={1} style={{ width: sz.num }}>
          {String(row.num)}
        </Text>
      ) : null}
      <LogoPlate uri={row.channel.logo} name={row.channel.name} {...sz.logo} />
      <View style={{ flex: 1, marginLeft: sz.pad, marginRight: u.stacked ? 8 : u.px(12) }}>
        <Text variant={u.stacked ? 'body' : 'heading'} numberOfLines={1} style={{ fontWeight: '600' }}>
          {row.channel.name}
        </Text>
        <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: u.stacked ? 2 : u.px(4) }}>
          {line}
        </Text>
        {onAir ? (
          <View style={{ marginTop: u.stacked ? 6 : u.px(8), width: '70%' }}>
            <Progress value={progressOf(onAir, now)} height={u.stacked ? 2 : Math.max(2, u.px(4))} />
          </View>
        ) : null}
      </View>
      {playing ? <Chip label={t.live} tone="ember" /> : null}
      {fav && !u.stacked ? (
        <View style={{ marginLeft: u.px(14) }}>
          <Star size={u.px(26)} on />
        </View>
      ) : null}
      <Ring u={u} radius={sz.radius} on={focused} />
    </View>
  );
});

/** The favourite toggle beside a channel on touch screens. */
export const StarButton = memo(function StarButton({
  row,
  onStar,
}: {
  row: LiveRow;
  onStar(row: LiveRow): void;
}): ReactElement {
  const t = useStrings(strings);
  const fav = useUser((s) => !!s.entries[row.key]?.fav);
  return (
    <Pressable
      onPress={() => onStar(row)}
      accessibilityRole="button"
      accessibilityLabel={fav ? t.removeFavourite : t.addFavourite}
      hitSlop={8}
      style={{ width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }}
      testID={`live-star-${row.key}`}
    >
      <Star size={22} on={fav} />
    </Pressable>
  );
});

/** One rail entry: its name and count; the chosen one is bright with a bar. */
export const RailCell = memo(function RailCell({
  entry,
  focused,
  chosen,
}: {
  entry: RailEntry;
  focused: boolean;
  chosen: StoreApi<{ id?: string }>;
}): ReactElement {
  const u = useUi();
  // A store, not a prop: a new choice re-renders the two cells it concerns (the list keeps rendered rows).
  const selected = useStore(chosen, (s) => s.id === entry.id);
  const sz = sizes(u);
  const lang = useLang();
  return (
    <View
      style={[
        {
          height: sz.railRow,
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: sz.pad + (entry.indent ? u.px(24) : 0),
          paddingRight: sz.pad,
          borderRadius: sz.radius,
          backgroundColor: focused ? veil(0.1) : selected ? veil(0.05) : 'transparent',
        },
        lifted(u, focused),
      ]}
      testID={`live-rail-${entry.id}`}
      aria-selected={selected}
    >
      {selected ? (
        <View
          style={{
            position: 'absolute',
            left: 0,
            top: sz.railRow * 0.25,
            bottom: sz.railRow * 0.25,
            width: Math.max(3, u.px(4)),
            borderRadius: 4,
            backgroundColor: color.bone,
          }}
        />
      ) : null}
      <Text
        variant="body"
        tone={selected || focused ? 'bone' : 'ash'}
        numberOfLines={1}
        style={{ flex: 1, fontWeight: selected ? '700' : '500' }}
      >
        {entry.label}
      </Text>
      <Text variant="caption" tone="ash" style={{ marginLeft: u.px(12) }}>
        {formatNumber(entry.count, lang)}
      </Text>
      <Ring u={u} radius={sz.radius} on={focused} />
    </View>
  );
});

const stay = (): boolean => true;

/** The rail entries in a sheet (phones, and the Guide's group button). The chosen one has the focus when it opens. */
export function GroupSheet({
  entries,
  selected,
  title,
  onPick,
  onClose,
}: {
  entries: readonly RailEntry[];
  selected: string | undefined;
  title: string;
  onPick(e: RailEntry): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const focus = useMemo(() => createListFocus('group'), []);
  const chosen = useMemo(() => createStore<{ id?: string }>(() => ({ id: selected })), [selected]);
  const rowH = sz.railRow + cellPad(u);
  const at = Math.max(
    0,
    entries.findIndex((e) => e.id === selected),
  );
  // After the sheet focused its first child.
  useEffect(() => {
    const raf = requestAnimationFrame(() => focus.want(at));
    return () => cancelAnimationFrame(raf);
  }, [focus, at]);
  const renderCell = useCallback(
    ({ item, focused }: { item: RailEntry; focused: boolean }) => (
      <RailCell entry={item} focused={focused} chosen={chosen} />
    ),
    [chosen],
  );
  const onPress = useCallback((e: RailEntry) => onPick(e), [onPick]);
  return (
    <Sheet title={title} focusKey="group-sheet" onClose={onClose} testID="group-sheet">
      <View style={u.stacked ? { height: Math.min(entries.length * rowH, u.height * 0.6) } : { flex: 1 }}>
        <FocusList
          items={entries}
          itemHeight={rowH}
          focus={focus}
          renderCell={renderCell}
          onPress={onPress}
          onExit={stay}
          testID="group-list"
          initialIndex={at}
        />
      </View>
    </Sheet>
  );
}

/** No channels yet: loading (the first sync), or what to do. */
export function EmptyLive({
  loading,
  title,
  emptyTitle,
  emptyBody,
  addSource,
  loadingText,
  testID,
}: {
  loading: boolean;
  title: string;
  emptyTitle: string;
  emptyBody: string;
  addSource: string;
  loadingText: string;
  testID: string;
}): ReactElement {
  const { u, top, bottom } = useFrame();
  useInitialFocus(loading ? undefined : 'live-add');
  const box = {
    flex: 1,
    backgroundColor: color.ink,
    paddingTop: top + (u.stacked ? 16 : u.px(56)),
    paddingBottom: bottom,
  };
  if (!loading) {
    return (
      <View style={box} testID={testID}>
        <EmptyState
          title={emptyTitle}
          body={emptyBody}
          action={{
            label: addSource,
            icon: 'plus',
            focusKey: 'live-add',
            testID: 'live-add',
            onPress: () => nav.push('settings'),
          }}
        />
      </View>
    );
  }
  return (
    <View style={box} testID={testID}>
      <EmptyState title={title} body={loadingText}>
        <View
          style={{ marginTop: u.stacked ? 20 : u.px(40), width: u.stacked ? undefined : u.px(740) }}
          testID="live-loading"
        >
          {[0, 1, 2, 3, 4].map((k) => (
            <View
              key={k}
              style={{
                height: u.stacked ? 56 : u.px(88),
                borderRadius: sizes(u).radius,
                backgroundColor: color.stone,
                marginBottom: u.stacked ? 10 : u.px(16),
                opacity: 1 - k * 0.16,
              }}
            />
          ))}
        </View>
      </EmptyState>
    </View>
  );
}
