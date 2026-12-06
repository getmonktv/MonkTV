// Live TV pieces shared by TV, Search and the player: the logo plate, the channel name with its provider tag, the
// channel cell, the rail cell, the category sheet, the preview (its state, and the phone's box under the header), the
// last-channel card and the number overlay.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View, type StyleProp, type TextStyle } from 'react-native';
import { useStore } from 'zustand';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { channelLabel } from '@monktv/sources';
import { formatNumber, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import { nav } from '../../nav';
import { player, playStrings, usePlay, usePlayback, useWaiting, type PlayMessage, type Playing } from '../../play';
import { platform, Gradient } from '../../platform';
import { sources, user, useKids, useSources, useUser } from '../../state';
import {
  Chip,
  EmptyState,
  FocusList,
  Icon,
  IconButton,
  Img,
  Inverted,
  MotionView,
  OnMedia,
  Pressable,
  Progress,
  Ring,
  Sheet,
  Text,
  TextField,
  atRest,
  color,
  createListFocus,
  media,
  motion,
  scrim,
  useFrom,
  useLift,
  themed,
  toast,
  usePalette,
  useUi,
  tint,
  veil,
  type Tone,
  type Ui,
  SyncNote,
} from '../../ui';
import { useFrame, useInitialFocus } from '../../shell/screen';
import { openSettings } from '../../shell/sections';
import { useVideoBox, type VideoBox } from '../../shell/video';
import { useGuideFor, useLiveData, useNow, useRow } from './data';
import {
  liveRow,
  matchGroups,
  monogram,
  nowNextOf,
  progressOf,
  type EpgBatcher,
  type LiveRow,
  type NowNext,
  type NumberEntry,
  type RailEntry,
  type Rows,
} from './model';
import type { ProgrammeResult } from '../search/model';
import { strings, type LiveStrings } from './strings';

/** Created styles: react-native-web applies pointerEvents only from StyleSheet.create, not from inline styles. */
export const pe = StyleSheet.create({ none: { pointerEvents: 'none' }, boxNone: { pointerEvents: 'box-none' } });

/** Space PosterGrid leaves above each cell for the ring and the lift. */
export const cellPad = (u: Ui): number => u.ring + u.ringGap + u.lift;

export const sizes = themed((u) => ({
  rail: u.px(340),
  list: u.px(740),
  /** Channel cell height (without cellPad). */
  row: u.stacked ? 72 : u.px(100),
  railRow: u.stacked ? 52 : u.px(60),
  logo: u.stacked ? { width: 64, height: 40 } : { width: u.px(120), height: u.px(72) },
  num: u.stacked ? 28 : u.px(76),
  radius: u.stacked ? 8 : u.px(10),
  pad: u.stacked ? 8 : u.px(20),
}));

/** A channel logo on stone, or its monogram when there is none, until it loads, or when it failed. */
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
  const [loaded, setLoaded] = useState<string | undefined>();
  const onLoad = useCallback(() => setLoaded(uri), [uri]);
  return (
    <View
      style={{
        width,
        height,
        borderRadius: u.radius.poster,
        // Channel logos are mostly white: their plate is always dark.
        backgroundColor: media.stone,
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      {uri && loaded === uri ? null : (
        // Under the logo (a transparent one would show it through, so it goes once the logo is in).
        <View style={MONO}>
          <Text
            variant="caption"
            numberOfLines={1}
            style={{
              color: media.ash,
              fontWeight: '700',
              fontSize: Math.round(height * 0.36),
              lineHeight: Math.round(height * 0.5),
            }}
          >
            {monogram(name)}
          </Text>
        </View>
      )}
      <Img uri={uri} width={Math.round(width * 0.8)} height={Math.round(height * 0.8)} fit="contain" onLoad={onLoad} />
    </View>
  );
});
const MONO = {
  position: 'absolute',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  alignItems: 'center',
  justifyContent: 'center',
} as const;

/** A channel's name without the provider prefix ("IT| AURORA UNO" → AURORA UNO), and the prefix as a small badge
 *  unless every row has it (`tag` false). */
export const ChannelName = memo(function ChannelName({
  name,
  tag = true,
  variant = 'body',
  tone = 'bone',
  bold,
  style,
}: {
  name: string;
  tag?: boolean;
  variant?: 'title' | 'heading' | 'body' | 'caption';
  tone?: Tone;
  bold?: boolean;
  style?: StyleProp<TextStyle>;
}): ReactElement {
  const u = useUi();
  const l = channelLabel(name);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', flexShrink: 1 }}>
      <Text
        variant={variant}
        tone={tone}
        numberOfLines={1}
        style={[{ flexShrink: 1 }, bold ? { fontWeight: '600' } : null, style]}
      >
        {l.name}
      </Text>
      {tag && l.tag ? <Chip label={l.tag} tone="outline" style={{ marginLeft: u.stacked ? 6 : u.px(12) }} /> : null}
    </View>
  );
});

/** A phone's header line's height. */
export const BAR_H = 52;

/** "21:00" today, "Tomorrow 00:30" past midnight (the guide is searched 24 h ahead). */
export function laterAt(start: number, now: number, t: LiveStrings, lang: Lang): string {
  const day = (s: number): string => new Date(s * 1000).toDateString();
  const time = formatTime(start, lang);
  return day(start) === day(now) ? time : t.tomorrowAt.replace('{time}', time);
}

/** A programme found in the guide, as a Live row: its channel's logo, the title, then the channel and "On now" with
 *  its progress, or when it starts. */
export const HitCell = memo(function HitCell({
  hit,
  pos,
  focused,
}: {
  hit: ProgrammeResult;
  pos: number;
  focused: boolean;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const t = useStrings(strings);
  const lang = useLang();
  const now = useNow();
  const p = hit.programme;
  const onAir = p.start <= now && p.end > now;
  const channel = channelLabel(hit.row.channel).name;
  const moved = useLift(u, focused, false) as object;
  return (
    <MotionView
      style={[
        {
          height: sz.row,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: sz.pad,
          borderRadius: sz.radius,
          backgroundColor: focused ? veil(0.1) : 'transparent',
        },
        moved,
      ]}
      testID={`live-hit-${pos}`}
    >
      <View style={{ width: sz.num }} />
      <LogoPlate uri={hit.row.channel.logo} name={hit.row.channel.name} {...sz.logo} />
      <View style={{ flex: 1, marginLeft: u.stacked ? 12 : sz.pad, marginRight: u.stacked ? 4 : u.px(12) }}>
        <Text variant={u.stacked ? 'body' : 'heading'} numberOfLines={1} style={{ fontWeight: '700' }}>
          {p.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 2 : u.px(4) }}>
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
            {onAir ? channel : `${channel} · ${laterAt(p.start, now, t, lang)}`}
          </Text>
          {onAir ? (
            <>
              <Chip label={t.onNowBadge} tone="ember" style={{ marginLeft: u.stacked ? 6 : u.px(12) }} />
              <View style={{ width: u.stacked ? 48 : u.px(120), marginLeft: u.stacked ? 8 : u.px(14) }}>
                <Progress value={progressOf(p, now)} height={u.stacked ? 2 : Math.max(2, u.px(4))} />
              </View>
            </>
          ) : null}
        </View>
      </View>
      <Ring u={u} radius={sz.radius} on={focused} />
    </MotionView>
  );
});

/** A favourite's star: filled in bone when on. */
export function Star({ size, on }: { size: number; on: boolean }): ReactElement {
  return <Icon name={on ? 'star-on' : 'star'} size={size} color={on ? color.bone : color.ash} />;
}

export function toggleFavourite(row: LiveRow): void {
  const c = row.channel;
  user.toggleFavourite(row.key, {
    channel: {
      sourceId: row.source.entry.id,
      id: c.id,
      name: c.name,
      ...(c.logo ? { logo: c.logo } : {}),
      ...(c.number !== undefined ? { number: c.number } : {}),
    },
  });
}

/** The user key of the channel that plays (or opens) live, not catch-up. */
export function usePlayingKey(): string | undefined {
  return usePlay((s) =>
    s.playing && s.playing.kind === 'channel' && !s.playing.catchup ? s.playing.userKey : undefined,
  );
}

/** A grey bar where a line of text will come: the guide is still loading. */
export function LineBar({ width }: { width: number | `${number}%` }): ReactElement {
  const u = useUi();
  return (
    <View
      style={{
        width,
        height: u.stacked ? 10 : u.px(16),
        marginVertical: u.stacked ? 3 : u.px(5),
        borderRadius: 4,
        backgroundColor: color.stone,
      }}
    />
  );
}

/** The programme line of a channel: on air (title, progress, then the next), to come, no guide, or loading. */
function EpgLines({ nn, now }: { nn: NowNext | undefined; now: number }): ReactElement {
  const u = useUi();
  const lang = useLang();
  const t = useStrings(strings);
  if (nn === undefined || nn === 'loading') return <LineBar width="60%" />;
  const p = nn && nn.now && nn.now.end > now ? nn.now : undefined;
  if (!p)
    return (
      <Text variant="caption" tone="ash" numberOfLines={1} style={{ opacity: 0.6 }}>
        {t.noGuideShort}
      </Text>
    );
  const onAir = p.start <= now;
  const next = onAir ? nn && nn.next : undefined;
  return (
    <>
      <Text variant="caption" numberOfLines={1}>
        {onAir ? p.title : `${formatTime(p.start, lang)}  ${p.title}`}
      </Text>
      {onAir ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 3 : u.px(4) }}>
          <View style={{ width: u.stacked ? 64 : u.px(160) }}>
            <Progress value={progressOf(p, now)} height={u.stacked ? 2 : Math.max(2, u.px(4))} />
          </View>
          {next ? (
            <Text
              variant="caption"
              tone="ash"
              numberOfLines={1}
              style={{ flex: 1, marginLeft: u.stacked ? 8 : u.px(14) }}
            >{`${formatTime(next.start, lang)} ${next.title}`}</Text>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

export interface ChannelCellProps {
  row: LiveRow;
  pos: number;
  focused: boolean;
  epg: EpgBatcher;
  /** Live on wide screens: the row the pane describes keeps a stone fill while the focus is in the pane. */
  described?: StoreApi<{ zone: string; pane: number }>;
  /** Show the provider tag (false when every row has the same one). */
  tag: boolean;
}

const never = createStore<{ zone: string; pane: number }>(() => ({ zone: '', pane: -1 }));

/** The cell of row `pos` of `rows`: the channel once its page is read, a blank cell of the same size until then. */
export function RowCell(p: Omit<ChannelCellProps, 'row'> & { rows: Rows; pos: number }): ReactElement {
  const row = useRow(p.rows, p.pos);
  const u = useUi();
  if (row)
    return (
      <ChannelCell
        row={row}
        pos={p.pos}
        focused={p.focused}
        epg={p.epg}
        tag={p.tag}
        {...(p.described ? { described: p.described } : {})}
      />
    );
  return (
    <View
      style={{
        height: sizes(u).row,
        borderRadius: sizes(u).radius,
        backgroundColor: p.focused ? color.bone : 'transparent',
      }}
    />
  );
}

/** One channel: number, logo, name, the programme on air with its progress and the next one. Fixed height. */
export const ChannelCell = memo(function ChannelCell({
  row,
  pos,
  focused,
  epg,
  described = never,
  tag,
}: ChannelCellProps): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const t = useStrings(strings);
  const playing = usePlay(
    (s) => !!s.playing && s.playing.kind === 'channel' && !s.playing.catchup && s.playing.userKey === row.key,
  );
  const fav = useUser((s) => !!s.entries[row.key]?.fav);
  const nn = useStore(epg.store, (s) => s.epg[row.key]);
  const now = useNow();
  const selected = useStore(described, (s) => s.zone === 'pane' && s.pane === pos);
  // Mounted: read (again) in the next batch; unmounted: forgotten by refresh.
  useEffect(() => {
    epg.want(row);
    return () => epg.drop(row.key);
  }, [epg, row]);
  // The programme ended: ask again (one batch for every row whose programme ended).
  const ends = nn && nn !== 'loading' && nn.now ? nn.now.end : 0;
  useEffect(() => {
    if (ends && ends <= now) epg.want(row);
  }, [epg, row, ends, now]);
  const moved = useLift(u, focused, false) as object;
  return (
    <MotionView
      style={[
        {
          height: sz.row,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: sz.pad,
          borderRadius: sz.radius,
          backgroundColor: focused ? color.bone : selected ? color.stone : 'transparent',
        },
        moved,
      ]}
      testID={`live-row-${pos}`}
    >
      <Inverted.Provider value={focused}>
        {playing ? (
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: sz.row * 0.2,
              bottom: sz.row * 0.2,
              width: Math.max(3, u.px(4)),
              borderRadius: 4,
              backgroundColor: color.accent,
            }}
          />
        ) : null}
        <Text
          variant={u.stacked ? 'caption' : 'heading'}
          tone={playing ? 'bone' : 'ash'}
          numberOfLines={1}
          style={{ width: sz.num, textAlign: u.stacked ? 'center' : 'left' }}
        >
          {String(row.num)}
        </Text>
        <LogoPlate uri={row.channel.logo} name={row.channel.name} {...sz.logo} />
        <View style={{ flex: 1, marginLeft: u.stacked ? 12 : sz.pad, marginRight: u.stacked ? 4 : u.px(12) }}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <ChannelName name={row.channel.name} tag={tag} variant={u.stacked ? 'body' : 'heading'} bold />
            {playing ? <Chip label={t.live} tone="ember" style={{ marginLeft: u.stacked ? 6 : u.px(12) }} /> : null}
          </View>
          <View style={{ marginTop: u.stacked ? 2 : u.px(2) }} testID={`live-epg-${pos}`}>
            <EpgLines nn={nn} now={now} />
          </View>
        </View>
        {fav && !u.stacked ? <Star size={u.px(26)} on /> : null}
      </Inverted.Provider>
      <Ring u={u} radius={sz.radius} on={focused} />
    </MotionView>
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
  const moved = useLift(u, focused, false) as object;
  return (
    <MotionView
      style={[
        {
          height: sz.railRow,
          flexDirection: 'row',
          alignItems: 'center',
          paddingLeft: sz.pad + (entry.indent ? (u.stacked ? 16 : u.px(24)) : 0),
          paddingRight: sz.pad,
          borderRadius: sz.radius,
          // The focus is the inverted card (as ARVIO's category sidebar); the chosen one keeps its accent.
          backgroundColor: focused ? color.bone : selected ? tint(0.12) : 'transparent',
        },
        moved,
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
            backgroundColor: color.accent,
          }}
        />
      ) : null}
      {entry.kind === 'search' ? (
        <View style={{ marginRight: u.stacked ? 10 : u.px(16) }}>
          <Icon
            name="search"
            size={u.stacked ? 18 : u.px(28)}
            color={focused ? color.ink : selected ? color.accent : color.ash}
          />
        </View>
      ) : null}
      <Text
        variant="body"
        tone={focused ? 'ink' : selected ? 'accent' : 'ash'}
        numberOfLines={1}
        style={{ flex: 1, fontWeight: selected ? '700' : '500' }}
      >
        {entry.label}
      </Text>
      {entry.lock ? (
        <View style={{ marginLeft: u.stacked ? 8 : u.px(12) }} testID={`live-rail-lock-${entry.id}`}>
          <Icon name="lock" size={u.stacked ? 16 : u.px(24)} color={focused ? color.ink : color.ash} />
        </View>
      ) : null}
      {entry.kind === 'search' ? null : (
        <Text variant="caption" tone={focused ? 'ink' : 'ash'} style={{ marginLeft: u.px(12) }}>
          {formatNumber(entry.count, lang)}
        </Text>
      )}
      <Ring u={u} radius={sz.radius} on={focused} />
    </MotionView>
  );
});

/** A rail list's renderCell, `chosenId` marked through a store: a new choice re-renders the two cells it concerns. */
export function useRailCell(chosenId: string | undefined): (a: { item: RailEntry; focused: boolean }) => ReactElement {
  const chosen = useState(() => createStore<{ id?: string }>(() => ({ id: chosenId })))[0];
  useEffect(() => {
    chosen.setState({ id: chosenId });
  }, [chosen, chosenId]);
  return useCallback(({ item, focused }) => <RailCell entry={item} focused={focused} chosen={chosen} />, [chosen]);
}

/** A rail's choice: `later` applies the focused entry once the focus rests on it (motion.railRestMs), `now` (OK) at
 *  once; each drops the one still waiting. */
export function useRailRest(apply: (id: string) => void): { later(id: string): void; now(id: string): void } {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fn = useRef(apply);
  fn.current = apply;
  useEffect(() => () => clearTimeout(timer.current), []);
  return useMemo(
    () => ({
      later(id) {
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = undefined;
          fn.current(id);
        }, motion.railRestMs);
      },
      now(id) {
        clearTimeout(timer.current);
        timer.current = undefined;
        fn.current(id);
      },
    }),
    [],
  );
}

/** Where the remote is on a channel list: `cur`, the focused (or last focused) position; `pane`, the position the pane
 *  describes. */
export interface ListUi {
  cur: number;
  pane: number;
  zone: 'rail' | 'list' | 'pane';
}
/** A channel list's ListUi: `pane` follows `cur` once the keys rest, in a commit of its own (at once on touch), so a key
 *  press re-renders two cells, never the pane. */
export function useListUi(init: () => ListUi): StoreApi<ListUi> {
  const ui = useState(() => createStore<ListUi>(init))[0];
  useEffect(() => {
    let cancel = (): void => undefined;
    const off = ui.subscribe((st, prev) => {
      if (st.cur === prev.cur) return;
      cancel();
      cancel = atRest(() => {
        if (ui.getState().pane !== ui.getState().cur) ui.setState({ pane: ui.getState().cur });
      });
    });
    return () => {
      off();
      cancel();
    };
  }, [ui]);
  return ui;
}

const stay = (): boolean => true;
const FILTER_FROM = 12;

/** The rail entries in a sheet (phones, and the Guide's category button): full height on phones with a filter at the
 *  top when the list is long, and a way to hide or reorder the groups. The chosen one has the focus when it opens. */
export function GroupSheet({
  entries,
  selected,
  onPick,
  onClose,
}: {
  entries: readonly RailEntry[];
  selected: string | undefined;
  onPick(e: RailEntry): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const t = useStrings(strings);
  const kids = useKids();
  const [q, setQ] = useState('');
  const shown = useMemo(() => matchGroups(entries, q), [entries, q]);
  const focus = useMemo(() => createListFocus('group'), []);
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
  const renderCell = useRailCell(selected);
  const onPress = useCallback((e: RailEntry) => onPick(e), [onPick]);
  const sid = entries.find((e) => e.id === selected)?.sourceId ?? entries.find((e) => e.sourceId)?.sourceId;
  const gap = u.stacked ? 12 : u.px(24);
  return (
    <Sheet title={t.categories} focusKey="group-sheet" onClose={onClose} testID="group-sheet" size="full">
      {entries.length > FILTER_FROM ? (
        <TextField
          label={t.filterCategories}
          hideLabel
          value={q}
          onChangeText={setQ}
          placeholder={t.filterCategories}
          focusKey="group-filter"
          testID="group-filter"
        />
      ) : null}
      {shown.length ? (
        <View style={{ flex: 1, marginHorizontal: u.stacked ? -8 : 0 }}>
          <FocusList
            key={q ? 'q' : 'all'}
            items={shown}
            itemHeight={rowH}
            focus={focus}
            renderCell={renderCell}
            onPress={onPress}
            onExit={stay}
            testID="group-list"
            {...(q ? {} : { initialIndex: at })}
          />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          <Text variant="body" tone="ash" testID="group-none">
            {t.noCategoryMatch.replace('{q}', q.trim())}
          </Text>
          <Pressable
            onPress={() => {
              onClose();
              nav.reset('search', { q: q.trim() });
            }}
            accessibilityRole="link"
            style={{ paddingVertical: gap }}
            testID="group-everywhere"
          >
            <Text variant="body">{`↗ ${t.everywhere.replace('{q}', q.trim())}`}</Text>
          </Pressable>
        </View>
      )}
      {sid && !kids ? (
        <Pressable
          onPress={() => {
            onClose();
            openSettings({ page: 'groups', id: sid });
          }}
          accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 0 : gap, minHeight: u.button }}
          testID="group-manage"
        >
          <Icon name="settings" size={u.stacked ? 18 : u.px(28)} color={color.ash} />
          <Text variant="body" tone="ash" style={{ marginLeft: u.stacked ? 10 : u.px(16) }}>
            {t.manageGroups}
          </Text>
        </Pressable>
      ) : null}
    </Sheet>
  );
}

/** No channels: what to do; while a source syncs (its first channels are not stored yet), how far it is. */
export function EmptyLive({
  icon,
  title,
  body,
  addSource,
  loading,
  testID,
}: {
  icon: 'live' | 'guide';
  title: string;
  body: string;
  addSource: string;
  /** The title while a source syncs. */
  loading: string;
  testID: string;
}): ReactElement {
  const { u, top, bottom } = useFrame();
  // A kids profile adds no source.
  const kids = useKids();
  const syncing = useSources((s) => !!s.syncing);
  useInitialFocus('live-add');
  if (syncing)
    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          backgroundColor: color.ink,
          paddingTop: top,
          paddingBottom: bottom + (u.stacked ? 48 : u.px(96)),
          paddingHorizontal: u.gutter,
        }}
        testID={testID}
      >
        <Text
          variant="title"
          accessibilityRole="header"
          style={{ textAlign: 'center', marginBottom: u.stacked ? 16 : u.px(32) }}
        >
          {loading}
        </Text>
        <SyncNote testID="live-sync" />
      </View>
    );
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: color.ink,
        paddingTop: top + (u.stacked ? 16 : u.px(56)),
        paddingBottom: bottom,
      }}
      testID={testID}
    >
      <EmptyState
        icon={icon}
        title={title}
        body={body}
        {...(kids
          ? {}
          : {
              action: {
                label: addSource,
                icon: 'plus' as const,
                focusKey: 'live-add',
                testID: 'live-add',
                onPress: () => openSettings({ page: 'add' }),
              },
            })}
      />
    </View>
  );
}

/** Content that replaces a skeleton fades in (once, when it mounts); content that was there already shows at once. */
export function FadeIn({ on, children }: { on: boolean; children: ReactNode }): ReactElement {
  const enter = useFrom(on ? { opacity: 0 } : undefined, motion.fadeMs);
  return <MotionView style={[{ flex: 1 }, enter as object]}>{children}</MotionView>;
}

/** As many skeleton lines as fill `height`. */
export const fill = (height: number, line: number): number[] =>
  Array.from({ length: Math.max(1, Math.ceil(height / line)) }, (_x, k) => k);

// ── The preview ──

export interface Preview {
  /** The live channel in the preview: what plays or opens, else what just failed. */
  item?: Extract<Playing, { kind: 'channel' }>;
  /** Its user key. */
  playingKey?: string;
  /** The video shows in the box (it opens or plays). */
  video: boolean;
  /** Opening (or the account question is asked). */
  working: boolean;
  /** It buffers for more than 3 s. */
  waiting: boolean;
  /** Why it stopped: the controller's failure, or a drop while it played. */
  stopped?: PlayMessage;
  /** The system closed it (hidden, background): it opens again only on a tap. */
  closed: boolean;
}

/** The state of the live preview, the video in `box` while it shows, and the screen kept awake meanwhile. */
export function usePreview(box: VideoBox | undefined): Preview {
  const playing = usePlay((s) => s.playing);
  const working = usePlay((s) => s.working);
  const failure = usePlay((s) => s.failure);
  const status = usePlayback((s) => s.status);
  const dropped = usePlayback((s) => (s.status === 'failed' ? s.failure?.reason : undefined));
  const p = playing ?? failure?.item;
  const item = p && p.kind === 'channel' && !p.catchup ? p : undefined;
  const live = !!playing && playing === item;
  const broken = live && !working && !!dropped;
  const closed = live && !working && !failure && status === 'idle';
  const video = live && !failure && !broken && !closed;
  const stopped =
    failure && failure.item === item && item ? failure.message : broken ? player.message(dropped!) : undefined;
  const waiting = useWaiting(video && !working && status === 'buffering');
  useVideoBox(video ? box : undefined);
  const awake = video && (working || status === 'playing' || status === 'buffering' || status === 'opening');
  useEffect(() => {
    if (!awake) return undefined;
    platform.keepAwake(true);
    return () => platform.keepAwake(false);
  }, [awake]);
  return {
    ...(item ? { item, playingKey: item.userKey } : {}),
    video,
    working: working && !!item,
    waiting,
    ...(stopped ? { stopped } : {}),
    closed,
  };
}

/** Opens the preview's channel again (Try again, Play again). */
function replay(item: Extract<Playing, { kind: 'channel' }>, onFail?: (m: PlayMessage) => void): void {
  void sources.get(item.sourceId).then((source) => {
    if (!source) return;
    void player.playChannel(source, item.channel).then((out) => {
      if (!out.ok && 'message' in out) onFail?.(out.message);
    });
  });
}

/** The preview's height on a phone: 16:9 of the width, at most 45% of the screen. */
const miniHeight = (u: Ui): number => Math.round(Math.min((u.width * 9) / 16, u.height * 0.45));

const HIDE_MS = 4000;

/** The phone's preview at the top of Live and the Guide: the video (or why it stopped) with its channel, its programme
 *  and Favourite, Full screen and Stop. A tap on the video goes full screen; the controls fade after 4 s, and a tap
 *  brings them back. */
export function MiniPlayer({
  preview,
  onFull,
  testID,
}: {
  preview: Preview;
  onFull(): void;
  testID: string;
}): ReactElement | null {
  const u = useUi();
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const data = useLiveData();
  const now = useNow();
  const item = preview.item;
  // Its programmes are read from the guide's storage.
  useGuideFor(
    item ? data.sources.find((x) => x.source.entry.id === item.sourceId)?.guide : undefined,
    item?.channel.id,
  );
  const fav = useUser((s) => (item ? !!s.entries[item.userKey]?.fav : false));
  const [shown, setShown] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const touch = useCallback(() => {
    setShown(true);
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(false), HIDE_MS);
  }, []);
  const plays = preview.video && !preview.working;
  useEffect(() => {
    if (plays) touch();
    else {
      if (timer.current !== undefined) clearTimeout(timer.current);
      setShown(true);
    }
    return () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    };
  }, [plays, touch]);
  if (!item) return null;
  const h = miniHeight(u);
  const w = Math.round(Math.min(u.width, (h * 16) / 9));
  const d = data.sources.find((x) => x.source.entry.id === item.sourceId);
  const row = d ? liveRow(d.source, item.channel) : undefined;
  const num = row && row.pos >= 0 ? row.num : item.channel.number;
  const guide = d?.guide;
  const nn = nowNextOf(guide, item.channel.id, now);
  const onAir = nn && nn !== 'loading' && nn.now && nn.now.start <= now && nn.now.end > now ? nn.now : undefined;
  const plate = !plays || preview.stopped !== undefined;
  const again = (): void => replay(item, (m) => toast(pt[m], 'error'));
  const btn = 44;
  // Over video (or its plate): the media palette, in every theme.
  return (
    <OnMedia.Provider value={true}>
      <View style={{ height: h, backgroundColor: plate ? media.stone : 'transparent' }} testID={testID}>
        {plate ? (
          <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 24 }}>
            {preview.stopped !== undefined ? (
              <>
                <Text
                  variant="body"
                  tone="ember"
                  numberOfLines={3}
                  style={{ textAlign: 'center' }}
                  testID="live-failure"
                >
                  {pt[preview.stopped]}
                </Text>
                <View style={{ flexDirection: 'row', marginTop: 14 }}>
                  <View style={{ marginRight: 16 }}>
                    <IconButton icon="play" label={t.tryAgain} onPress={again} testID={`${testID}-retry`} />
                  </View>
                  <IconButton
                    icon="close"
                    label={t.stop}
                    onPress={() => void player.stop()}
                    testID={`${testID}-stop`}
                  />
                </View>
              </>
            ) : (
              <>
                <LogoPlate uri={item.channel.logo} name={item.channel.name} width={112} height={68} />
                {preview.closed ? (
                  <Pressable
                    onPress={again}
                    accessibilityRole="button"
                    style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}
                    testID={`${testID}-resume`}
                  >
                    <Icon name="play" size={20} color={media.bone} />
                    <Text variant="body" style={{ marginLeft: 8 }}>
                      {t.resume}
                    </Text>
                  </Pressable>
                ) : (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 14 }}>
                    <ActivityIndicator color={media.bone} />
                    <Text variant="caption" tone="ash" style={{ marginLeft: 10 }}>
                      {t.opening.replace('{name}', channelLabel(item.channel).name)}
                    </Text>
                  </View>
                )}
              </>
            )}
          </View>
        ) : (
          <Pressable
            style={{ position: 'absolute', left: (u.width - w) / 2, top: 0, width: w, height: h }}
            onPress={() => (shown ? onFull() : touch())}
            accessibilityRole="button"
            accessibilityLabel={t.full}
            testID={`${testID}-video`}
          />
        )}
        {preview.waiting && plays ? (
          <View
            style={{
              position: 'absolute',
              top: 10,
              alignSelf: 'center',
              paddingHorizontal: 12,
              paddingVertical: 4,
              borderRadius: u.radius.pill,
              backgroundColor: scrim(0.7),
            }}
            testID={`${testID}-waiting`}
          >
            <Text variant="caption">{t.waiting}</Text>
          </View>
        ) : null}
        {preview.stopped === undefined && (shown || plate) ? (
          <View style={[{ position: 'absolute', left: 0, right: 0, bottom: 0 }, pe.boxNone]}>
            {plate ? null : (
              <Gradient
                colors={[scrim(0), scrim(0.85)]}
                direction="down"
                style={{ position: 'absolute', left: 0, right: 0, top: -24, bottom: 0 }}
              />
            )}
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingBottom: 8 }}>
              <View style={{ flex: 1, marginRight: 8 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Chip label={t.live} tone="ember" style={{ marginRight: 8 }} />
                  {num !== undefined ? (
                    <Text variant="body" tone="ash" style={{ marginRight: 6 }}>
                      {String(num)}
                    </Text>
                  ) : null}
                  <ChannelName name={item.channel.name} bold />
                </View>
                {onAir ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 4 }}>
                    <Text variant="caption" numberOfLines={1} style={{ flexShrink: 1, marginRight: 8 }}>
                      {onAir.title}
                    </Text>
                    <View style={{ width: 56 }}>
                      <Progress value={progressOf(onAir, now)} height={2} />
                    </View>
                  </View>
                ) : null}
              </View>
              <IconButton
                overVideo
                icon={fav ? 'star-on' : 'star'}
                on={fav}
                label={fav ? t.removeFavourite : t.addFavourite}
                size={btn}
                onPress={() => {
                  touch();
                  if (row) toggleFavourite(row);
                }}
                testID={`${testID}-fav`}
              />
              <View style={{ width: 8 }} />
              <IconButton
                overVideo
                icon="expand"
                label={t.full}
                size={btn}
                onPress={onFull}
                testID={`${testID}-full`}
              />
              <View style={{ width: 8 }} />
              <IconButton
                overVideo
                icon="close"
                label={t.stop}
                size={btn}
                onPress={() => void player.stop()}
                testID={`${testID}-stop`}
              />
            </View>
          </View>
        ) : null}
      </View>
    </OnMedia.Provider>
  );
}

/** The video box of the phone preview, in app coordinates: `below` the status bar (under a header line). */
export function useMiniBox(on: boolean, below = 0): VideoBox | undefined {
  const { u, top } = useFrame();
  if (!on) return undefined;
  const height = miniHeight(u);
  const width = Math.round(Math.min(u.width, (height * 16) / 9));
  return { left: Math.round((u.width - width) / 2), top: top + below, width, height };
}

/** The last channel watched, one tap away, while nothing plays. Nothing opens before the tap. */
export function ResumeCard({ row, onPress }: { row: LiveRow; onPress(row: LiveRow): void }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  return (
    <Pressable
      onPress={() => onPress(row)}
      accessibilityRole="button"
      accessibilityLabel={`${t.lastChannel}: ${row.channel.name}`}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        height: 72,
        marginHorizontal: 16,
        marginBottom: 8,
        paddingHorizontal: 12,
        borderRadius: u.radius.panel,
        backgroundColor: color.stone,
      }}
      testID="live-resume"
    >
      <LogoPlate uri={row.channel.logo} name={row.channel.name} width={64} height={40} />
      <View style={{ flex: 1, marginLeft: 12 }}>
        <Text variant="caption" tone="ash" style={{ textTransform: 'uppercase', letterSpacing: 0.5 }}>
          {`↺ ${t.lastChannel}`}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text variant="body" tone="ash" style={{ marginRight: 6 }}>
            {String(row.num)}
          </Text>
          <ChannelName name={row.channel.name} bold />
        </View>
      </View>
      <Icon name="play" size={22} color={color.bone} />
    </Pressable>
  );
}

/** Typed digits and the channel they match, a number no channel has, or the channel CH± is about to open. */
export function NumberOverlay({
  entry,
  find,
  top,
}: {
  entry: NumberEntry;
  /** The channel a number reaches, read from its list. */
  find(n: number): Promise<LiveRow | undefined> | undefined;
  top: number;
}): ReactElement | null {
  const u = useUi();
  // Over the player it is on media (dark in Light too), like its text.
  const p = usePalette();
  const t = useStrings(strings);
  const digits = useStore(entry.store, (s) => s.digits);
  const missing = useStore(entry.store, (s) => s.missing);
  const zapping = usePlay((s) => s.zapping);
  const [found, setFound] = useState<{ digits: string; name: string } | undefined>(undefined);
  useEffect(() => {
    if (!digits) return undefined;
    let on = true;
    void Promise.resolve(find(Number(digits))).then((row) => {
      if (on) setFound({ digits, name: row ? channelLabel(row.channel).name : '' });
    });
    return () => {
      on = false;
    };
  }, [digits, find]);
  let big = '',
    name = '';
  if (digits) {
    big = digits;
    name = found && found.digits === digits ? found.name : '';
  } else if (missing) {
    big = missing;
    name = t.noNumber.replace('{n}', missing);
  } else if (zapping) {
    big = zapping.channel.number !== undefined ? String(zapping.channel.number) : '';
    name = channelLabel(zapping.channel).name;
  } else return null;
  return (
    <View
      style={[
        {
          position: 'absolute',
          top,
          right: u.stacked ? 16 : u.gutter,
          minWidth: u.stacked ? 120 : u.px(260),
          alignItems: 'flex-end',
          paddingVertical: u.stacked ? 10 : u.px(20),
          paddingHorizontal: u.stacked ? 16 : u.px(32),
          borderRadius: u.radius.panel,
          backgroundColor: p.stone,
          zIndex: 20,
        },
        pe.none,
      ]}
      testID="live-number"
    >
      {big ? <Text variant="display">{big}</Text> : null}
      <Text
        variant="body"
        tone={missing && !digits ? 'ember' : 'ash'}
        numberOfLines={1}
        style={{ maxWidth: u.stacked ? 220 : u.px(520) }}
      >
        {name}
      </Text>
    </View>
  );
}
