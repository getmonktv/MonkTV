// Sport (the menu's section on wide screens and TVs, the other side of a phone's TV): a day's games and events, from two
// days ago to six ahead, under their competitions; first those of the teams followed, then the competitions followed,
// then those with a game on, those the user's channels air first. One row of chips narrows it to what plays now or to a
// sport, a second one the sport to a competition, whose line has its star and its table. OK plays the channel that shows
// the game now; any other game, or one held, opens its page.
// The rows show at once; the channels fill in as they are found, and the order (yours first) follows once all are.
import { useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import { type League, type Sport, type SportEvent } from '@monktv/catalog';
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
  Icon,
  Pressable,
  PageTitle,
  SideArrows,
  Text,
  color,
  createListFocus,
  doesFocusableExist,
  focusScrolls,
  font,
  glides,
  offsetToShow,
  setFocus,
  tabular,
  useSideArrows,
} from '../../ui';
import { useSettings } from '../../state';
import { useHintToast } from '../../shell/hints';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { eventsOf, refreshSports, useNext, useNextDay, useSportsDay } from './data';
import { LeagueMark, sportIcon, toggleLeague } from './Mark';
import { dayAt, leaguesOf, onIt, sections, sportDay, sportsOf, type SportSection } from './model';
import { meetingName } from './names';
import { useChannels } from './channels';
import { SportRow } from './Row';
import { strings } from './strings';

/** The days one press away: from two ago to six ahead. */
const BACK = 2,
  AHEAD = 6;

const TABLE = 'sports-table';

export interface SportsSaved {
  sport?: Sport;
  /** The competition chosen (its id). */
  league?: string;
  /** Only what plays now, of every sport. */
  live?: boolean;
  /** The day shown (its local midnight), when not today. */
  day?: number;
  /** What was focused when the page was left: an event, or the chip of the competition's table. */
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
  // Undefined: today, whatever day that becomes.
  const [picked, setPicked] = useState(saved?.day);
  const days = useMemo(() => {
    const near = Array.from({ length: BACK + AHEAD + 1 }, (_, i) => dayAt(today, i - BACK));
    // A competition's next day may be further on: it is there while chosen.
    return picked !== undefined && picked > near[near.length - 1]! ? [...near, picked] : near;
  }, [today, picked]);
  const day = picked !== undefined && days.includes(picked) ? picked : today;
  const isToday = day === today;
  const data = useSportsDay(day, isToday, top);
  const events = useMemo(() => eventsOf(data.byLeague, day, isToday), [data.byLeague, day, isToday]);
  const { found, settled } = useChannels(events, day, top);
  const [sport, setSport] = useState<Sport | undefined>(saved?.sport);
  const [leagueId, setLeagueId] = useState(saved?.league);
  const [live, setLive] = useState(!!saved?.live);
  const teams = useSettings((s) => s.teams);
  const leagues = useSettings((s) => s.leagues);
  const followed = useMemo(() => new Set(teams), [teams]);
  const mine = useMemo(() => new Set(leagues), [leagues]);
  const next = useNext(teams, today, top && isToday);
  // The sport's competitions: those of the day, those followed, the one chosen.
  const leaguesHere = useMemo(
    () =>
      sport
        ? leaguesOf(
            events.filter((e) => e.league.sport === sport),
            new Set(leagueId ? [...leagues, leagueId] : leagues),
            (l) => l.sport === sport,
          )
        : [],
    [events, sport, leagues, leagueId],
  );
  // The only one there is needs no choosing.
  const league =
    leaguesHere.length === 1 ? leaguesHere[0]!.league : leaguesHere.find((x) => x.league.id === leagueId)?.league;
  const playing = events.filter((e) => e.state === 'in').length;
  // Only while something plays: it never empties the list.
  const liveOn = live && playing > 0;
  const passes = (e: SportEvent): boolean =>
    league ? e.league.id === league.id : sport ? e.league.sport === sport : !liveOn || e.state === 'in';
  const list = useMemo(
    () =>
      sections(events.filter(passes), {
        teams: followed,
        leagues: mine,
        onYours: (e) => !!settled.get(e.id)?.length,
        next:
          isToday && !liveOn && (!sport || sport === 'soccer')
            ? next.filter((e) => !league || e.league.id === league.id)
            : [],
      }),
    [events, sport, league, liveOn, settled, followed, mine, next, isToday],
  );
  const shown = useMemo(() => list.flatMap((s) => s.events), [list]);
  const plates = shown.some((e) => !!found.get(e.id)?.length);
  const heads = useMemo(() => {
    // One competition alone: its line above names it.
    const named = league && list.length === 1 && !list[0]!.events[0]!.meeting;
    return new Map(named ? [] : list.map((s) => [s.events[0]!.id, s]));
  }, [list, league]);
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
  const [back, setBack] = useState(saved?.id);
  const first = Math.max(
    0,
    shown.findIndex((e) => e.id === back),
  );
  /** Another choice starts from its top. */
  const anew = (): void => {
    setBack(undefined);
    focusedId.current = undefined;
    focus.setState({ focused: -1 });
  };
  const dayKey = (d: number): string => `sports-day-${days.indexOf(d) - BACK}`;
  useInitialFocus(
    saved?.id === TABLE
      ? TABLE
      : shown.length
        ? `sports-${first}`
        : data.failed || data.noFootball
          ? 'sports-retry'
          : dayKey(day),
    data.loaded,
  );

  const leave = (id: string): void =>
    save({
      ...(sport ? { sport } : {}),
      ...(league ? { league: league.id } : {}),
      live,
      ...(isToday ? {} : { day }),
      id,
    });
  const open = (e: SportEvent): void => {
    leave(e.id);
    nav.push('match', { event: e.id });
  };
  useHintToast('sports-hold', u.tv ? t.hintTv : t.hint, plates);
  useHintToast('league-star', t.leagueHint, !!league && !leagues.length);
  const press = (e: SportEvent): void => {
    const hits = (found.get(e.id) ?? []).filter((r) => onIt(e, r, now));
    const r = hits[0];
    if (!r) return open(e);
    leave(e.id);
    nav.push('player');
    playLive(r.row.source, r.row.channel, { zap: hits.map((x) => x.row) }, 'sports');
  };

  const nameOf = (l: League): string => t.leagues[l.id] ?? l.name;
  const title = (s: SportSection): string => {
    if (s.kind !== 'league') return s.kind === 'yours' ? t.yours : t.next;
    const e = s.events[0]!;
    const name = nameOf(e.league);
    if (!e.meeting) return name;
    if (e.league.sport === 'tennis') return e.meeting;
    const meeting = meetingName(e.meeting, lang);
    return league ? meeting : `${name} · ${meeting}`;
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
              {near[i - BACK + 1] ?? formatDay(d / 1000, lang, i > BACK + AHEAD ? 'short' : 'day')}
            </Text>
          </Focusable>
        ),
      }))}
    />
  );
  const choose = (of: Sport | undefined, l?: League, playingNow = false): void => {
    setSport(of);
    setLeagueId(l?.id);
    setLive(playingNow);
    anew();
  };
  const chip = (id: string): string => `sports-chip-${id}`;
  // The same row whatever is chosen; the sport chosen stays on a day without it.
  const sports = sportsOf(events);
  const chips: ChipOf[] = [
    { id: chip('all'), label: t.all, on: !sport && !liveOn, onPress: () => choose(undefined) },
    ...(playing
      ? [
          {
            id: chip('live'),
            icon: 'playing' as const,
            label: lt.live,
            count: playing,
            on: liveOn,
            onPress: () => choose(undefined, undefined, true),
          },
        ]
      : []),
    ...(sport && !sports.includes(sport) ? [...sports, sport] : sports).map((s) => ({
      id: chip(s),
      icon: sportIcon(s),
      label: t.sports[s],
      on: s === sport,
      onPress: () => choose(s),
    })),
  ];
  const leagueChips: ChipOf[] =
    leaguesHere.length > 1
      ? [
          { id: chip('leagues'), label: t.allLeagues, on: !league, quiet: true, onPress: () => choose(sport) },
          ...leaguesHere.map(({ league: l, count }) => ({
            id: chip(l.id),
            ...(l.logo ? { crest: l.logo } : { icon: sportIcon(l.sport) }),
            label: nameOf(l),
            count: count || undefined,
            on: l === league,
            quiet: true,
            onPress: () => choose(sport, l),
          })),
        ]
      : [];
  const chosen = chip(sport ?? (liveOn ? 'live' : 'all'));
  const chosenLeague = chip(league?.id ?? 'leagues');
  const starred = !!league && mine.has(league.id);
  const nextDay = useNextDay(top && data.loaded && !shown.length ? league : undefined, day);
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
      {events.length || sport ? (
        <Strip
          focusKey="sports-chips"
          chosen={chosen}
          inset={u.gutter}
          pad={u.size(4, 20)}
          items={chips.map((c) => ({ key: c.id, draw: (onFocus) => <FilterChip {...c} onFocus={onFocus} /> }))}
        />
      ) : null}
      {leagueChips.length ? (
        <Strip
          // Another sport's competitions start from their first.
          key={sport}
          focusKey="sports-leagues"
          chosen={chosenLeague}
          // Its first word on the page's edge.
          inset={u.gutter - u.size(12, 14)}
          pad={u.size(0, 6)}
          items={leagueChips.map((c) => ({ key: c.id, draw: (onFocus) => <FilterChip {...c} onFocus={onFocus} /> }))}
        />
      ) : null}
      {league ? (
        <FocusGroup
          focusKey="sports-league"
          preferred="sports-star"
          // In line with the games' text.
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingLeft: u.gutter + (u.stacked ? 0 : sz.pad),
            paddingRight: u.gutter,
            marginTop: u.size(4, 14),
            marginBottom: u.size(0, 10),
          }}
        >
          <View style={{ marginRight: u.size(8, 14) }}>
            <LeagueMark league={league} size={u.size(22, 34)} />
          </View>
          <Text
            variant="heading"
            accessibilityRole="header"
            numberOfLines={1}
            style={u.stacked ? { flex: 1 } : { flexShrink: 1, marginRight: u.px(20) }}
            testID="sports-league-name"
          >
            {nameOf(league)}
          </Text>
          {/* A chip row's own margins are outside. */}
          <View style={{ flexDirection: 'row', marginRight: -u.size(8, 10), marginBottom: -u.size(0, 10) }}>
            <FilterChip
              id="sports-star"
              icon={starred ? 'star-on' : 'star'}
              a11y={(starred ? t.unfollow : t.follow).replace('{team}', nameOf(league))}
              onPress={() => toggleLeague(league.id)}
            />
            {league.table ? (
              <FilterChip
                id={TABLE}
                icon="list"
                label={t.table}
                onPress={() => {
                  leave(TABLE);
                  nav.push('league', { league: league.id });
                }}
              />
            ) : null}
          </View>
        </FocusGroup>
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
        <EmptyState
          mood="still"
          title={t.empty}
          testID="sports-empty"
          {...(nextDay
            ? {
                action: {
                  label: formatDay(nextDay / 1000, lang),
                  icon: 'calendar' as const,
                  focusKey: 'sports-next',
                  testID: 'sports-next',
                  onPress: () => {
                    // The button goes: the remote waits on the competition.
                    if (focusScrolls()) void setFocus('sports-star');
                    setPicked(nextDay);
                    anew();
                  },
                },
              }
            : {})}
        />
      ) : (
        <FocusList
          key={[day, sport, league?.id, liveOn].join('|')}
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
            // Up from the first row: what is right above it.
            const up = ['sports-star', chosenLeague, chosen, dayKey(day)].find((k) => doesFocusableExist(k));
            if (dir !== 'up' || !up) return false;
            void setFocus(up);
            return true;
          }}
          renderAbove={(e) => {
            const s = heads.get(e.id);
            if (!s) return null;
            const of = s.kind === 'league' ? e.league : undefined;
            const mark = u.size(22, 34);
            return (
              <Pressable
                // Touch and a mouse only: the remote has the rows above.
                disabled={!of || !!league || u.tv}
                accessibilityRole="header"
                wash={false}
                onPress={() => of && choose(of.sport, of)}
                testID={`sports-open-${s.id}`}
                style={{
                  height: heading,
                  flexDirection: 'row',
                  alignItems: 'flex-end',
                  paddingHorizontal: sz.pad,
                  paddingBottom: u.size(4, 8),
                }}
              >
                <View style={{ marginRight: u.size(8, 14) }}>
                  {of ? (
                    <LeagueMark league={of} size={mark} />
                  ) : (
                    <Icon name={s.kind === 'yours' ? 'star-on' : 'calendar'} size={mark} color={color.bone} />
                  )}
                </View>
                <Text variant="heading" numberOfLines={1} style={{ flexShrink: 1 }} testID={`sports-head-${s.id}`}>
                  {title(s)}
                </Text>
                {s.events.length > 1 ? (
                  <Text variant="heading" tone="ash" style={[font('500'), { marginLeft: u.size(6, 12), ...tabular }]}>
                    {s.events.length}
                  </Text>
                ) : null}
                {s.events.some((x) => x.state === 'in') ? (
                  <Chip label={lt.live} tone="live" style={{ marginLeft: u.size(8, 14), alignSelf: 'flex-end' }} />
                ) : null}
                {of && !league && !u.tv ? (
                  <View style={{ marginLeft: u.size(6, 12), marginBottom: u.size(4, 8) }}>
                    <Icon name="chevron-right" size={u.size(14, 22)} color={color.ash} />
                  </View>
                ) : null}
              </Pressable>
            );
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

type ChipOf = Omit<Parameters<typeof FilterChip>[0], 'onFocus'>;

/** A sideways row of controls (the days, the chips): the focused one comes into view whole, as does the chosen one, where
 *  the focus enters. */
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
  // Another choice, or a chip that came before it.
  useEffect(() => show(chosen, true), [chosen, items.length]);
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
              if (key === chosen) show(key, false);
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
