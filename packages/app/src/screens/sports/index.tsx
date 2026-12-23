// Sport (the menu's section on wide screens and TVs, the other side of a phone's TV): a day's games and events, from two
// days ago to six ahead, under their competitions; first those of the teams followed, then the competitions with a
// game on, those the user's channels air first. OK plays the channel that shows the game now; any other game, or one
// held, opens its page.
// The rows show at once; the channels fill in as they are found, and the order (yours first) follows once all are.
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Sport, SportEvent } from '@monktv/catalog';
import { formatDay, useLang, useStrings } from '../../i18n';
import { nav, useLatest, usePushed, type Params } from '../../nav';
import { playLive, useNow } from '../../live/data';
import { sizes } from '../../live/parts';
import { strings as liveStrings } from '../../live/strings';
import {
  BackButton,
  Busy,
  Button,
  Chip,
  EmptyState,
  FilterChip,
  FocusGroup,
  FocusList,
  Focusable,
  PageTitle,
  SideArrows,
  Text,
  createListFocus,
  doesFocusableExist,
  focusScrolls,
  font,
  glides,
  offsetToShow,
  setFocus,
  useSideArrows,
} from '../../ui';
import { useSettings } from '../../state';
import { useHintToast } from '../../shell/hints';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { eventsOf, refreshSports, useNext, useSportsDay } from './data';
import { dayAt, onIt, sections, sportDay, sportsOf, type SportSection } from './model';
import { meetingName } from './names';
import { useChannels } from './channels';
import { SportRow } from './Row';
import { strings } from './strings';

/** The days one press away: from two ago to six ahead. */
const BACK = 2,
  AHEAD = 6;

export interface SportsSaved {
  sport?: Sport;
  /** The day shown (its local midnight), when not today. */
  day?: number;
  /** The event focused when the page was left. */
  id?: string;
}

export default function SportsScreen({
  saved,
  save,
  top,
  room,
}: ScreenProps<Params, SportsSaved> & {
  /** A phone's TV | Sport: the words' band above it (its height from the screen's top), which names the page. */
  room?: number | undefined;
}): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const lang = useLang();
  // The section's root (the menu) has no Back; opened from TV's categories it has.
  const pushed = usePushed();
  const now = useNow();
  const today = sportDay(now * 1000);
  const days = useMemo(() => Array.from({ length: BACK + AHEAD + 1 }, (_, i) => dayAt(today, i - BACK)), [today]);
  // Undefined: today, whatever day that becomes.
  const [picked, setPicked] = useState(saved?.day);
  const day = picked !== undefined && days.includes(picked) ? picked : today;
  const isToday = day === today;
  const data = useSportsDay(day, isToday, top);
  const events = useMemo(() => eventsOf(data.byLeague, day, isToday), [data.byLeague, day, isToday]);
  const { found, settled } = useChannels(events, day, top);
  const [sport, setSport] = useState<Sport | undefined>(saved?.sport);
  // The sport chosen keeps its chip on a day without it.
  const sports = useMemo(() => {
    const some = sportsOf(events);
    return sport && !some.includes(sport) ? [...some, sport] : some;
  }, [events, sport]);
  const teams = useSettings((s) => s.teams);
  const followed = useMemo(() => new Set(teams), [teams]);
  const next = useNext(teams, today, top && isToday);
  const list = useMemo(
    () =>
      sections(
        events.filter((e) => !sport || e.league.sport === sport),
        {
          teams: followed,
          onYours: (e) => !!settled.get(e.id)?.length,
          next: isToday && (!sport || sport === 'soccer') ? next : [],
        },
      ),
    [events, sport, settled, followed, next, isToday],
  );
  const shown = useMemo(() => list.flatMap((s) => s.events), [list]);
  const plates = shown.some((e) => !!found.get(e.id)?.length);
  const heads = useMemo(() => new Map(list.map((s) => [s.events[0]!.id, s])), [list]);
  const upcoming = useMemo(() => new Set(list.find((s) => s.kind === 'next')?.events), [list]);

  const focus = useMemo(() => createListFocus('sports'), []);
  // The event focused, not its place: when the rows reorder (a search ended, a game started), focus stays on it.
  const focusedId = useRef(saved?.id);
  const shownNow = useLatest(shown);
  useEffect(
    () =>
      focus.subscribe((f) => {
        if (f.focused >= 0) focusedId.current = shownNow.current[f.focused]?.id;
      }),
    [focus],
  );
  useEffect(() => {
    const f = focus.getState().focused;
    const at = shown.findIndex((e) => e.id === focusedId.current);
    if (f >= 0 && at >= 0 && at !== f) focus.want(at);
  }, [shown]);

  const sz = sizes(u);
  const heading = u.size(36, 64);
  // Another day or sport starts from its top.
  const [back, setBack] = useState(saved?.id);
  const first = Math.max(
    0,
    shown.findIndex((e) => e.id === back),
  );
  const anew = (): void => {
    setBack(undefined);
    focusedId.current = undefined;
    focus.setState({ focused: -1 });
  };
  const dayKey = (d: number): string => `sports-day-${days.indexOf(d) - BACK}`;
  useInitialFocus(
    shown.length ? `sports-${first}` : data.failed || data.noFootball ? 'sports-retry' : dayKey(day),
    data.loaded,
  );

  const leave = (e: SportEvent): void => save({ ...(sport ? { sport } : {}), ...(isToday ? {} : { day }), id: e.id });
  const open = (e: SportEvent): void => {
    leave(e);
    nav.push('match', { event: e.id });
  };
  useHintToast('sports-hold', u.tv ? t.hintTv : t.hint, plates);
  const press = (e: SportEvent): void => {
    const hits = (found.get(e.id) ?? []).filter((r) => onIt(e, r, now));
    const r = hits[0];
    if (!r) return open(e);
    leave(e);
    nav.push('player');
    playLive(r.row.source, r.row.channel, { zap: hits.map((x) => x.row) }, 'sports');
  };

  const title = (s: SportSection): string => {
    if (s.kind !== 'league') return s.kind === 'yours' ? t.yours : t.next;
    const e = s.events[0]!;
    const league = t.leagues[e.league.id] ?? e.league.name;
    if (!e.meeting) return league;
    return e.league.sport === 'tennis' ? e.meeting : `${league} · ${meetingName(e.meeting, lang)}`;
  };
  const dayPad = u.size(9, 16);
  const near = [lt.yesterday, lt.today, lt.tomorrow];
  const dayRow = (
    <Strip
      focusKey="sports-days"
      chosen={dayKey(day)}
      // Its first word on the page's edge.
      inset={u.stacked ? u.gutter - dayPad : 0}
      pad={u.stacked ? 0 : u.size(6, 10)}
      align="end"
      items={days.map((d, i) => ({
        key: dayKey(d),
        draw: (onFocus) => (
          <Focusable
            focusKey={dayKey(d)}
            testID={dayKey(d)}
            role="tab"
            selected={d === day}
            ringRadius={u.radius.chip}
            lift={false}
            onFocus={onFocus}
            onPress={() => {
              if (d === day) return;
              setPicked(d === today ? undefined : d);
              anew();
            }}
            style={{ height: u.size(44, 56), justifyContent: 'center', paddingHorizontal: dayPad }}
          >
            <Text variant="heading" tone={d === day ? 'bone' : 'ash'} style={font(d === day ? '700' : '500')}>
              {near[i - BACK + 1] ?? formatDay(d / 1000, lang, 'day')}
            </Text>
          </Focusable>
        ),
      }))}
    />
  );
  const chip = (s: Sport | undefined): string => `sports-chip-${s ?? 'all'}`;
  const chips = sports.length > 1 || sport ? [undefined, ...sports] : [];
  // A phone's list runs under the bar (its `end`); anything else stays above it.
  const under = u.stacked && !data.failed && shown.length > 0;
  return (
    <View
      style={{
        flex: 1,
        paddingTop: room ?? frame.top + u.size(8, 48),
        paddingBottom: under ? 0 : frame.bottom + u.size(0, 40),
      }}
      testID="screen-sports"
    >
      {room === undefined ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }}>
          {u.tv || !pushed ? null : <BackButton testID="sports-back" />}
          {u.stacked ? (
            // A phone's page with Back: a plain heading level with the button.
            <Text variant="heading" accessibilityRole="header" style={{ flex: 1, marginLeft: pushed ? 8 : 0 }}>
              {t.title}
            </Text>
          ) : (
            <PageTitle title={t.title} right={dayRow} style={{ flex: 1, marginLeft: u.tv || !pushed ? 0 : 8 }} />
          )}
        </View>
      ) : null}
      {room === undefined && !u.stacked ? null : dayRow}
      {chips.length ? (
        <Strip
          focusKey="sports-chips"
          chosen={chip(sport)}
          inset={u.gutter}
          pad={u.size(4, 20)}
          items={chips.map((s) => ({
            key: chip(s),
            draw: (onFocus) => (
              <FilterChip
                id={chip(s)}
                label={s ? t.sports[s] : t.all}
                on={s === sport}
                onFocus={onFocus}
                onPress={() => {
                  setSport(s);
                  anew();
                }}
              />
            ),
          }))}
        />
      ) : null}
      {data.failed || (data.noFootball && !shown.length) ? (
        <EmptyState
          mood="one-eye-open"
          title={data.failed ? t.failed : t.noFootball}
          action={{
            label: t.retry,
            focusKey: 'sports-retry',
            testID: 'sports-retry',
            onPress: () => refreshSports(day),
          }}
          testID="sports-failed"
        />
      ) : !data.loaded && !shown.length ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID="sports-loading">
          <Busy size={u.size(88, 176)} />
        </View>
      ) : !shown.length ? (
        <EmptyState mood="still" title={t.empty} testID="sports-empty" />
      ) : (
        <FocusList
          key={`${day}|${sport ?? ''}`}
          items={shown}
          itemHeight={(e) => sz.row + u.focusRoom + (heads.has(e.id) ? heading : 0)}
          focus={focus}
          // A row's own padding brings its text to the gutter.
          inset={u.gutter - (u.stacked ? sz.pad : 0)}
          end={under ? frame.bottom : 0}
          initialIndex={first}
          onExit={(dir) => {
            // Under the last row: the credit, nothing to stop at, unless football is asked again there.
            if (dir === 'down') return !data.noFootball;
            // Up from the first row: the sport chosen, else the day.
            const up = [chip(sport), dayKey(day)].find((k) => doesFocusableExist(k));
            if (dir !== 'up' || !up) return false;
            void setFocus(up);
            return true;
          }}
          renderAbove={(e) => {
            const s = heads.get(e.id);
            return s ? (
              <View
                style={{
                  height: heading,
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  paddingHorizontal: sz.pad,
                  paddingBottom: u.size(4, 8),
                }}
              >
                <Text
                  variant="label"
                  tone="ash"
                  numberOfLines={1}
                  style={{ flexShrink: 1 }}
                  testID={`sports-head-${s.id}`}
                >
                  {title(s)}
                </Text>
                {s.events.some((x) => x.state === 'in') ? (
                  <Chip label={lt.live} tone="live" style={{ marginLeft: u.size(8, 14), alignSelf: 'flex-end' }} />
                ) : null}
              </View>
            ) : null;
          }}
          renderCell={({ item, pos, focused }) => (
            <SportRow
              e={item}
              pos={pos}
              focused={focused}
              found={found.get(item.id)}
              plates={plates}
              when={upcoming.has(item) ? 'next' : isToday ? 'today' : 'other'}
            />
          )}
          onPress={press}
          onLongPress={open}
          footer={
            <View style={{ paddingHorizontal: sz.pad, paddingVertical: u.size(16, 24) }}>
              {data.noFootball ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.size(16, 24) }}>
                  <Text variant="body" style={{ marginRight: u.size(12, 24) }}>
                    {t.noFootball}
                  </Text>
                  <Button
                    label={t.retry}
                    focusKey="sports-retry"
                    testID="sports-retry"
                    onPress={() => {
                      refreshSports(day);
                      // The button goes: the remote is back on the last game.
                      if (focusScrolls()) focus.want(shown.length - 1);
                    }}
                  />
                </View>
              ) : null}
              <Text variant="caption" tone="ash">
                {t.credit}
              </Text>
            </View>
          }
          testID="sports-list"
        />
      )}
    </View>
  );
}

/** A sideways row of controls (the days, the sports): the focused one comes into view whole, and the chosen one is
 *  where the focus enters. */
function Strip({
  items,
  chosen,
  focusKey,
  inset,
  pad = 0,
  align,
}: {
  items: readonly { key: string; draw(onFocus: () => void): ReactNode }[];
  chosen: string;
  focusKey: string;
  inset: number;
  /** Above and below; at the title's side only room for the focus ring. */
  pad?: number;
  /** On wide screens, a row shorter than its room sits at its end. */
  align?: 'end';
}): ReactElement {
  const { u } = useFrame();
  const row = useRef<ScrollViewInstance>(null);
  const side = useSideArrows(row);
  const boxes = useRef(new Map<string, { x: number; w: number }>());
  /** Scrolls only as far as needed. */
  const show = (key: string, moves: boolean): void => {
    const b = boxes.current.get(key),
      v = side.view;
    if (!b || !v.width) return;
    const to = offsetToShow(v.x, v.width, b.x, b.w, u.gutter);
    if (Math.abs(to - v.x) < 1) return;
    v.x = to;
    row.current?.scrollTo({ x: to, animated: moves && glides() });
  };
  const end = align === 'end' && !u.stacked;
  return (
    <FocusGroup
      focusKey={focusKey}
      preferred={chosen}
      style={end ? { flex: 1, marginLeft: u.px(48), marginVertical: -pad } : undefined}
    >
      <ScrollView
        ref={row}
        horizontal
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={64}
        onLayout={side.onLayout}
        onScroll={side.onScroll}
        onContentSizeChange={(w: number) => {
          side.onContentSizeChange(w);
          // A day chosen far along, on the way back to the page.
          show(chosen, false);
        }}
        contentContainerStyle={{
          paddingHorizontal: inset,
          paddingVertical: pad,
          ...(end ? { flexGrow: 1, justifyContent: 'flex-end' } : {}),
        }}
      >
        {items.map(({ key, draw }) => (
          <View
            key={key}
            onLayout={(e) => {
              boxes.current.set(key, { x: e.nativeEvent.layout.x, w: e.nativeEvent.layout.width });
            }}
          >
            {draw(() => {
              if (focusScrolls()) show(key, true);
            })}
          </View>
        ))}
      </ScrollView>
      <SideArrows state={side} inset={inset} />
    </FocusGroup>
  );
}
