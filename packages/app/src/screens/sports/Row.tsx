// One event of Sport's list, of a fixed height: when it is (or its minute, or how it ended), its two sides one under
// the other with their crests and scores, on wide screens what each did (scorers, points per period, games per set),
// and the channel that airs it. A race shows its session and who leads, a golf tournament its leaders.
import { memo, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Side, SportEvent } from '@monktv/catalog';
import { formatDay, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import { ChannelName, LogoPlate, sizes } from '../../live/parts';
import { Crest, Inverted, MotionView, Ring, Text, color, font, tabular, useLift, useUi, type Ui } from '../../ui';
import type { ProgrammeResult } from '../search/model';
import { clockParts, localClock, loser, offOf, scorers, startParts, surname } from './model';
import { teamName } from './names';
import { strings } from './strings';

type T = (typeof strings)['en'];
const pair = (text: string, a: unknown, b: unknown): string => text.replace('{a}', String(a)).replace('{b}', String(b));

/** The first column: a start and what goes under it, the clock, or "Final" and how it was won. `quiet`: a word, not a
 *  number to find at a glance. */
function timeOf(
  e: SportEvent,
  when: 'today' | 'other' | 'next',
  t: T,
  lang: Lang,
): { big: string; small?: string | undefined; quiet?: boolean } {
  const start = Math.round(e.start / 1000);
  const full = formatTime(start, lang);
  const hour = startParts(full);
  const round = e.round && (t.rounds[e.round] ?? e.round);
  const legs = e.home?.agg !== undefined && e.away?.agg !== undefined && pair(t.aggRow, e.home.agg, e.away.agg);
  const off = offOf(e, t);
  if (e.state === 'in') {
    // A fight card has no clock.
    if (!e.clock) return { big: hour.big, small: off ?? hour.small };
    const { big, small } = clockParts(e.clock);
    const half = /^(HT|Half ?time)$/i.test(big);
    return {
      big: half ? t.halftime : localClock(big, lang),
      small: off ? off : small ? localClock(small, lang) : legs || round,
    };
  }
  if (e.state === 'post') {
    const how = off ? off : e.how === 'pens' ? t.how.pens : legs || (e.how ? t.how[e.how] : round);
    return { big: when === 'today' || e.end ? t.final : full, small: how, quiet: true };
  }
  if (off) return { big: full, small: off, quiet: true };
  if (e.end) return { big: formatDay(start, lang, 'day'), quiet: true };
  if (e.tbd) return { big: t.tbd, quiet: true };
  if (when === 'next') return { big: formatDay(start, lang, 'day'), small: full };
  const night = new Date(e.start).getHours() < 6 ? t.night : '';
  return { big: hour.big, small: hour.small || night || round };
}

/** The event's name where its sides do not say it: a race's session, a golf tournament. */
const titleOf = (e: SportEvent, t: T): string => (e.part ? (t.parts[e.part] ?? e.part) : e.name);

/** The width of a period's points. */
const PERIOD = 46;
/** Whether a game's periods fit beside its score: all of them or none, as some would not add up to it. The room is
 *  what the time, the crest, the name, the score, the channel and their margins (1126 design px) leave of the row. */
function periodsFit(e: SportEvent, u: Ui): boolean {
  const n = Math.max(e.home?.periods?.length ?? 0, e.away?.periods?.length ?? 0);
  return n * u.px(PERIOD) <= u.width - u.rail - 2 * u.gutter - 2 * sizes(u).pad - u.px(1126);
}

/** What a side did, in the room a wide screen has. */
function Detail({ s, u, periods }: { s: Side; u: Ui; periods: boolean }): ReactElement | null {
  const t = useStrings(strings);
  if (s.periods)
    return !periods ? null : (
      <View style={{ flexDirection: 'row' }}>
        {s.periods.map((p, i) => (
          <Text key={i} variant="caption" tone="ash" style={{ width: u.px(PERIOD), textAlign: 'right', ...tabular }}>
            {p}
          </Text>
        ))}
      </View>
    );
  const did = scorers(s.goals ?? [], t.marks).concat(
    (s.reds ?? []).filter((r) => r.who).map((r) => `${surname(r.who!)} ${r.clock} ${t.marks.red}`),
  );
  return did.length ? (
    <Text variant="caption" tone="ash" numberOfLines={1}>
      {did.join(', ')}
    </Text>
  ) : null;
}

export const SportRow = memo(function SportRow({
  e,
  pos,
  focused,
  found,
  when,
  plates,
}: {
  e: SportEvent;
  pos: number;
  focused: boolean;
  found: readonly ProgrammeResult[] | undefined;
  /** The list's day is today or another one; or this is a followed team's next game, days away. */
  when: 'today' | 'other' | 'next';
  /** Some row of the list has a channel: a phone keeps its place in all, so the scores are one column. */
  plates: boolean;
}): ReactElement {
  const u = useUi();
  const sz = sizes(u);
  const t = useStrings(strings);
  const lang = useLang();
  const moved = useLift(u, focused, false) as object;
  const time = timeOf(e, when, t, lang);
  const variant = u.stacked ? 'body' : 'heading';
  const lost = loser(e);
  const fit = periodsFit(e, u);
  const side = (s: Side, which: 'home' | 'away'): ReactElement => {
    const tone = lost === which ? 'ash' : 'bone';
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Crest uri={s.logo} size={u.size(20, 32)} />
        <Text
          variant={variant}
          tone={tone}
          numberOfLines={1}
          style={[font('600'), u.stacked ? { flex: 1 } : { width: u.px(400) }, { marginLeft: u.size(8, 12) }]}
          testID={`sports-${which}-${pos}`}
        >
          {teamName(s, lang)}
        </Text>
        {/* A phone keeps no place for the score of a game to come: long names need it. */}
        {u.stacked && e.state === 'pre' ? null : (
          <View
            style={{
              width: u.size(s.pens === undefined ? 34 : 54, 100),
              flexDirection: 'row',
              alignItems: 'baseline',
              justifyContent: 'flex-end',
            }}
          >
            {s.pens === undefined ? null : (
              <Text
                variant="caption"
                tone="ash"
                style={{ marginRight: u.size(4, 8), ...tabular }}
              >{`(${s.pens})`}</Text>
            )}
            {/* One line however the rows around it differ: a game to come has no score. */}
            <Text variant={variant} tone={tone} style={[font('700'), tabular]} testID={`sports-score-${which}-${pos}`}>
              {s.score ?? ''}
            </Text>
          </View>
        )}
        {u.stacked ? null : (
          <View style={{ flex: 1, marginLeft: u.px(32) }}>
            <Detail s={s} u={u} periods={fit} />
          </View>
        )}
      </View>
    );
  };
  const ch = found?.[0];
  const leaders = e.order
    // A phone's channel leaves room for two names.
    ?.slice(0, u.stacked && ch ? 2 : 3)
    .map((o, i) => [e.end ? '' : i + 1, surname(o.who), o.score].filter(Boolean).join(' '))
    .join(e.end ? ', ' : ' · ');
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
        <View style={{ width: u.size(72, 150) }}>
          <Text
            // A word, or a long clock ("Lap 31/58"), a size down.
            variant={time.quiet || time.big.length > 6 ? 'caption' : variant}
            tone={time.quiet ? 'ash' : 'bone'}
            numberOfLines={time.small ? 1 : 2}
            style={[time.quiet ? null : font('700'), tabular]}
            testID={`sports-time-${pos}`}
          >
            {time.big}
          </Text>
          {time.small ? (
            <Text variant="caption" tone="ash" numberOfLines={1} style={tabular}>
              {time.small}
            </Text>
          ) : null}
        </View>
        <View style={{ flex: 1, marginRight: u.size(12, 20) }}>
          {e.home && e.away ? (
            <>
              {side(e.home, 'home')}
              {side(e.away, 'away')}
            </>
          ) : (
            <>
              <Text variant={variant} numberOfLines={1} style={font('600')} testID={`sports-home-${pos}`}>
                {titleOf(e, t)}
              </Text>
              {leaders ? (
                <Text variant="caption" tone="ash" numberOfLines={1} style={tabular} testID={`sports-order-${pos}`}>
                  {leaders}
                </Text>
              ) : null}
            </>
          )}
        </View>
        {ch ? (
          <View style={{ flexDirection: 'row', alignItems: 'center' }} testID={`sports-channel-of-${pos}`}>
            <LogoPlate uri={ch.row.channel.logo} name={ch.row.channel.name} {...sz.logo} />
            {u.stacked ? null : (
              <View style={{ marginLeft: sz.pad, width: u.px(240) }}>
                <ChannelName name={ch.row.channel.name} tag={false} variant="body" bold />
                {found!.length > 1 ? (
                  <Text variant="caption" tone="ash" numberOfLines={1}>
                    {t.more.replace('{n}', String(found!.length - 1))}
                  </Text>
                ) : null}
              </View>
            )}
          </View>
        ) : plates && u.stacked && e.home ? (
          <View style={{ width: sz.logo.width }} />
        ) : null}
      </Inverted.Provider>
      <Ring u={u} radius={sz.radius} on={focused} />
    </MotionView>
  );
});
