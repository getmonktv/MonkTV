// Sport (from TV's categories): today's games and events of many competitions, playing first, then to come, then
// ended; in each, those the user's channels air first. A row shows the score or the start, the sides (or the event),
// the competition and the channel that airs it, found in the user's own guides. OK plays that channel as TV does (one
// stream, nothing asked before); held, the other channels that air it. A game no guide names opens Search on it.
import { memo, useEffect, useMemo, useState, type ReactElement } from 'react';
import { ScrollView, View } from 'react-native';
import type { Sport, SportEvent } from '@monktv/catalog';
import { formatTime, useLang, useStrings } from '../../i18n';
import { nav, useLatest, usePushed, type Params } from '../../nav';
import { nowSec, playLive, useLive, useNow } from '../../live/data';
import { LogoPlate, sizes } from '../../live/parts';
import { strings as liveStrings } from '../../live/strings';
import { ChannelName } from '../../live/parts';
import {
  BackButton,
  Busy,
  Chip,
  EmptyState,
  FilterChip,
  FocusGroup,
  FocusList,
  Inverted,
  Line,
  MotionView,
  PageTitle,
  Ring,
  Sheet,
  Text,
  color,
  createListFocus,
  font,
  useLift,
} from '../../ui';
import { openSearch } from '../../shell/sections';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import type { ProgrammeResult } from '../search/model';
import { refreshSports, useSportsDay } from './data';
import { channelsFor, dayOrder, sportsOf, today } from './model';
import { strings } from './strings';

interface SportsSaved {
  sport?: Sport;
  focus?: number;
}

type Found = ReadonlyMap<string, readonly ProgrammeResult[]>;
const NONE: Found = new Map();
const AHEAD_MS = 12 * 3600_000;

/** The channels that air each event that plays or starts within 12 hours, found once per hour, per day's events and
 *  per guide (one event after another, so a slow TV keeps its keys). `done`: the first search ended. */
function useChannels(events: readonly SportEvent[]): { found: Found; done: boolean } {
  const { data, all } = useLive();
  const now = useNow();
  const want = events.filter(
    (e) => !e.off && (e.state === 'in' || (e.state === 'pre' && e.start - now * 1000 < AHEAD_MS)),
  );
  const guides = data.sources.filter((d) => d.guide).map((d) => d.source.entry.id);
  const key = `${want.map((e) => e.id).join()}|${Math.floor(now / 3600)}|${guides.join()}`;
  const latest = useLatest({ want, data, all });
  const [state, setState] = useState<{ key?: string; found: Found }>({ found: NONE });
  useEffect(() => {
    const { want: list, data: d, all: a } = latest.current;
    if (!guides.length || !list.length) {
      setState({ key, found: NONE });
      return undefined;
    }
    const ctl = new AbortController();
    void (async () => {
      const found = new Map<string, readonly ProgrammeResult[]>();
      for (const e of list) {
        const hits = await channelsFor(e, d.sources, a, nowSec(), ctl.signal);
        if (ctl.signal.aborted) return;
        if (hits.length) found.set(e.id, hits);
      }
      setState({ key, found });
    })().catch(() => undefined);
    return () => ctl.abort();
  }, [key]);
  return { found: state.found, done: state.key !== undefined };
}

export default function SportsScreen({ saved, save }: ScreenProps<Params, SportsSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const day = useSportsDay();
  // The section's root (the menu) has no Back; opened from TV's categories it has.
  const pushed = usePushed();
  const now = useNow();
  // The day's events, picked again each hour (the scores' answers re-render on their own).
  const hour = Math.floor(now / 3600);
  const events = useMemo(() => {
    const out: SportEvent[] = [];
    for (const list of day.byLeague.values()) for (const e of list) if (today(e, hour * 3600_000)) out.push(e);
    return out;
  }, [day.byLeague, hour]);
  const { found, done } = useChannels(events);
  const sports = useMemo(() => sportsOf(events), [events]);
  const [sport, setSport] = useState<Sport | undefined>(saved?.sport);
  const shown = useMemo(
    () =>
      dayOrder(
        events.filter((e) => !sport || e.league.sport === sport),
        (e) => !!found.get(e.id)?.length,
      ),
    [events, sport, found],
  );
  const focus = useMemo(() => createListFocus('sports'), []);
  const [choices, setChoices] = useState<SportEvent | undefined>();

  const sz = sizes(u);
  const heading = u.size(32, 56);
  const firsts = useMemo(
    () => new Set(shown.filter((e, i) => i === 0 || shown[i - 1]!.state !== e.state).map((e) => e.id)),
    [shown],
  );
  const loaded = day.at > 0 || day.byLeague.size > 0;
  const ready = loaded && done;
  useInitialFocus(shown.length ? `sports-${Math.min(saved?.focus ?? 0, shown.length - 1)}` : undefined, ready);

  const play = (r: ProgrammeResult, list: readonly ProgrammeResult[]): void => {
    save({ ...(sport ? { sport } : {}), focus: focus.getState().focused });
    nav.push('player');
    playLive(r.row.source, r.row.channel, { zap: list.map((x) => x.row) }, 'sports');
  };
  const press = (e: SportEvent): void => {
    const hits = found.get(e.id);
    if (hits?.length) return play(hits[0]!, hits);
    // No guide names it: Search on its first side (or the competition), across channels and programmes.
    openSearch({ q: e.home?.short ?? e.league.words?.[0] ?? e.league.name }, { kind: 'channels' });
  };

  const chips = sports.length > 1 ? [undefined, ...sports] : [];
  return (
    <View
      style={{ flex: 1, paddingTop: frame.top + u.size(8, 48), paddingBottom: frame.bottom }}
      testID="screen-sports"
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }}>
        {u.tv || !pushed ? null : <BackButton testID="sports-back" />}
        <PageTitle title={t.title} style={{ flex: 1, marginLeft: u.tv || !pushed ? 0 : 8 }} />
      </View>
      {chips.length ? (
        <FocusGroup focusKey="sports-chips">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: u.gutter, paddingVertical: u.size(10, 20) }}
          >
            {chips.map((s) => (
              <View key={s ?? 'all'} style={{ marginRight: u.size(8, 12) }}>
                <FilterChip
                  id={`sports-chip-${s ?? 'all'}`}
                  label={s ? t.sports[s] : t.all}
                  on={s === sport}
                  onPress={() => {
                    setSport(s);
                    focus.setState({ focused: -1 });
                  }}
                />
              </View>
            ))}
          </ScrollView>
        </FocusGroup>
      ) : null}
      {day.failed && !events.length ? (
        <EmptyState
          mood="one-eye-open"
          title={t.failed}
          action={{ label: t.retry, focusKey: 'sports-retry', testID: 'sports-retry', onPress: refreshSports }}
          testID="sports-failed"
        />
      ) : !ready ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID="sports-loading">
          <Busy size={u.size(88, 176)} />
          {loaded ? (
            <Text variant="body" tone="ash" style={{ marginTop: u.size(12, 24) }}>
              {t.finding}
            </Text>
          ) : null}
        </View>
      ) : !shown.length ? (
        <EmptyState mood="still" title={t.empty} testID="sports-empty" />
      ) : (
        <View style={{ flex: 1 }}>
          <FocusList
            items={shown}
            itemHeight={(e) => sz.row + u.focusRoom + (firsts.has(e.id) ? heading : 0)}
            focus={focus}
            inset={u.gutter}
            initialIndex={saved?.focus}
            renderAbove={(e) =>
              firsts.has(e.id) ? (
                <Text variant="label" tone="ash" style={{ height: heading, paddingTop: u.size(8, 16) }}>
                  {e.state === 'in' ? t.live : e.state === 'pre' ? t.later : t.ended}
                </Text>
              ) : null
            }
            renderCell={({ item, pos, focused }) => (
              <EventCell e={item} pos={pos} focused={focused} found={found.get(item.id)} />
            )}
            onPress={press}
            onLongPress={(e) => (found.get(e.id)?.length ?? 0) > 1 && setChoices(e)}
            testID="sports-list"
          />
          <Text variant="caption" tone="ash" style={{ paddingHorizontal: u.gutter, paddingTop: u.size(4, 8) }}>
            {t.credit}
          </Text>
        </View>
      )}
      {choices ? (
        <Sheet
          title={eventName(choices)}
          focusKey="sports-channels"
          onClose={() => setChoices(undefined)}
          testID="sports-channels"
        >
          {(found.get(choices.id) ?? []).map((r, i, list) => (
            <Line
              key={r.row.key}
              label={r.row.channel.name}
              note={r.programme.title}
              focusKey={`sports-channel-${i}`}
              testID={`sports-channel-${i}`}
              onPress={() => {
                setChoices(undefined);
                play(r, list);
              }}
            />
          ))}
        </Sheet>
      ) : null}
    </View>
  );
}

const eventName = (e: SportEvent): string => (e.home && e.away ? `${e.home.short} – ${e.away.short}` : e.name);

/** One event: the score or the start, the sides, the competition, the channel that airs it. Fixed height. */
const EventCell = memo(function EventCell({
  e,
  pos,
  focused,
  found,
}: {
  e: SportEvent;
  pos: number;
  focused: boolean;
  found: readonly ProgrammeResult[] | undefined;
}): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const sz = sizes(u);
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const lang = useLang();
  const moved = useLift(u, focused, false) as object;
  const scored = e.state !== 'pre' && !e.off && e.home?.score !== undefined && e.away?.score !== undefined;
  const big = scored ? `${e.home!.score}–${e.away!.score}` : formatTime(Math.round(e.start / 1000), lang);
  const small = e.off ? t.off : e.state === 'in' ? (e.clock ?? '') : e.state === 'post' ? t.final : '';
  const ch = found?.[0];
  return (
    <MotionView
      style={[
        {
          height: sz.row,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: sz.pad,
          borderRadius: sz.radius,
          backgroundColor: focused ? color.bone : 'transparent',
        },
        moved,
      ]}
      testID={`sports-row-${pos}`}
    >
      <Inverted.Provider value={focused}>
        <View style={{ width: u.size(64, 128), alignItems: 'center' }}>
          <Text
            variant={u.stacked ? 'body' : 'heading'}
            numberOfLines={1}
            style={[font('700'), { fontVariant: ['tabular-nums'] }]}
            testID={`sports-big-${pos}`}
          >
            {big}
          </Text>
          {small ? (
            <Text variant="caption" tone={e.state === 'in' ? 'bone' : 'ash'} numberOfLines={1}>
              {small}
            </Text>
          ) : null}
        </View>
        <View style={{ flex: 1, marginLeft: sz.pad, marginRight: u.size(4, 12) }}>
          <Text
            variant={u.stacked ? 'body' : 'heading'}
            numberOfLines={1}
            style={font('600')}
            testID={`sports-name-${pos}`}
          >
            {eventName(e)}
          </Text>
          <Text variant="caption" tone="ash" numberOfLines={1}>
            {e.part ? `${e.league.name} · ${e.part}` : e.league.name}
          </Text>
        </View>
        {e.state === 'in' && !e.off ? <Chip label={lt.live} tone="live" style={{ marginRight: sz.pad }} /> : null}
        {ch ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }} testID={`sports-channel-of-${pos}`}>
            <LogoPlate uri={ch.row.channel.logo} name={ch.row.channel.name} {...sz.logo} />
            {u.stacked ? null : (
              <View style={{ marginLeft: sz.pad, maxWidth: u.px(280) }}>
                <ChannelName name={ch.row.channel.name} tag={false} variant="body" bold />
              </View>
            )}
            {found!.length > 1 ? (
              <Text variant="caption" tone="ash" style={{ marginLeft: u.size(6, 12) }}>
                {t.more.replace('{n}', String(found!.length - 1))}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Inverted.Provider>
      <Ring u={u} radius={sz.radius} on={focused} />
    </MotionView>
  );
});
