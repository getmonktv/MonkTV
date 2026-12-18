// A game's page (params.event: a SportEvent id), opened by a held OK on Sport, or OK on a game no guide names: the
// score or the start, the channels that air it (OK plays, as Sport does; none: Search on it), then for football the
// line-ups on a pitch, the numbers and what happened (goals, cards, changes), from ESPN's summary asked when the page
// opens and every minute while it plays.
import { useMemo, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Moment, SportEvent } from '@monktv/catalog';
import { nameAndQuality } from '@monktv/sources';
import { formatTime, useLang, useStrings } from '../../i18n';
import { nav, type Params } from '../../nav';
import { playLive } from '../../live/data';
import { strings as liveStrings } from '../../live/strings';
import { BackPage, Busy, Button, Chip, FocusGroup, Line, Text, color, font } from '../../ui';
import { openSearch } from '../../shell/sections';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { channelsKnown } from './channels';
import { eventOf, useMatch, useSportsDay } from './data';
import { localClock } from './model';
import { Pitch } from './Pitch';
import { strings } from './strings';

export default function MatchScreen({ params, top }: ScreenProps<Params>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const lang = useLang();
  const id = typeof params.event === 'string' ? params.event : '';
  const day = useSportsDay(top);
  const e = eventOf(day, id);
  const { match, failed } = useMatch(e, top);
  const channels = useMemo(() => (e ? (channelsKnown(e.id) ?? []).slice(0, 3) : []), [e]);
  useInitialFocus(channels.length ? 'match-watch-0' : 'match-find', !!e);

  if (!e)
    return (
      <BackPage top={frame.top} bottom={frame.bottom} testID="screen-match">
        <View style={{ alignItems: 'center', paddingTop: u.size(48, 120) }}>
          <Busy size={u.size(88, 176)} />
        </View>
      </BackPage>
    );

  const league = t.leagues[e.league.id] ?? e.league.name;
  const scored = e.state !== 'pre' && e.home?.score !== undefined && e.away?.score !== undefined;
  const status = e.off
    ? t.off[e.off]
    : e.state === 'in'
      ? localClock(e.clock ?? '', lang)
      : e.state === 'post'
        ? t.final
        : formatTime(Math.round(e.start / 1000), lang);
  const soccer = e.league.sport === 'soccer';
  // A wide screen's pitch lies lengthways within 55% of the height, so the score and the pitch show together.
  const width = u.stacked
    ? u.width - 2 * u.gutter
    : Math.round(Math.min(u.width - frame.rail - 2 * u.gutter, (u.height * 0.55 * 105) / 68));
  const section = (title: string): ReactElement => (
    <Text variant="label" tone="ash" style={{ marginTop: u.size(24, 48), marginBottom: u.size(8, 16) }}>
      {title}
    </Text>
  );
  const sideName = (s: Moment['side']): string => (s === 'home' ? e.home?.short : e.away?.short) ?? '';

  return (
    <BackPage top={frame.top} bottom={frame.bottom} testID="screen-match">
      <View style={{ paddingHorizontal: u.gutter }}>
        {/* The competition, then the sides around the score (or the start). */}
        <View style={{ alignItems: 'center' }}>
          <Text variant="caption" tone="ash" numberOfLines={1}>
            {e.part ? `${league} · ${t.parts[e.part] ?? e.part}` : league}
          </Text>
          {e.home && e.away ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(8, 16), width: '100%' }}>
              <Text variant="title" numberOfLines={2} style={{ flex: 1, textAlign: 'right' }} testID="match-home">
                {u.stacked ? e.home.short : e.home.name}
              </Text>
              <Text
                variant="display"
                style={[font('700'), { marginHorizontal: u.size(16, 40), fontVariant: ['tabular-nums'] }]}
                testID="match-score"
              >
                {scored ? `${e.home.score}–${e.away.score}` : '–'}
              </Text>
              <Text variant="title" numberOfLines={2} style={{ flex: 1 }} testID="match-away">
                {u.stacked ? e.away.short : e.away.name}
              </Text>
            </View>
          ) : (
            <Text variant="title" style={{ marginTop: u.size(8, 16), textAlign: 'center' }} testID="match-home">
              {e.name}
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(6, 12) }}>
            {e.state === 'in' && e.off !== 'suspended' ? (
              <Chip label={lt.live} tone="live" style={{ marginRight: u.size(8, 12) }} />
            ) : null}
            <Text variant="body" tone={e.state === 'in' ? 'bone' : 'ash'} testID="match-status">
              {status}
            </Text>
          </View>
        </View>
        {/* Where to watch it. */}
        <FocusGroup
          focusKey="match-actions"
          style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: u.size(16, 32) }}
        >
          {channels.length ? (
            channels.map((r, i) => (
              <View key={r.row.key} style={{ margin: u.size(4, 8) }}>
                <Button
                  label={t.watchOn.replace('{channel}', nameAndQuality(r.row.channel.name).name)}
                  play={i === 0}
                  primary={i === 0}
                  focusKey={`match-watch-${i}`}
                  testID={`match-watch-${i}`}
                  onPress={() => {
                    nav.push('player');
                    playLive(r.row.source, r.row.channel, { zap: channels.map((c) => c.row) }, 'match');
                  }}
                />
              </View>
            ))
          ) : (
            <Button
              label={t.findChannel}
              icon="search"
              focusKey="match-find"
              testID="match-find"
              onPress={() => openSearch({ q: firstWord(e) }, { kind: 'channels' }, true)}
            />
          )}
        </FocusGroup>
        {soccer ? (
          <View style={{ alignItems: 'center' }}>
            {section(t.lineups)}
            {match?.lineups ? (
              <Pitch
                home={match.lineups.home}
                away={match.lineups.away}
                homeName={e.home?.short ?? ''}
                awayName={e.away?.short ?? ''}
                width={width}
              />
            ) : (
              <Text variant="body" tone="ash" testID="match-no-lineups">
                {failed ? t.matchFailed : match ? t.noLineups : ''}
              </Text>
            )}
          </View>
        ) : null}
        {match?.stats.length ? (
          <View style={{ alignSelf: 'center', width }}>
            {section(t.stats)}
            {match.stats.map((s) => (
              <StatBar
                key={s.id}
                label={t.statNames[s.id]}
                home={s.home}
                away={s.away}
                percent={s.id === 'possession'}
              />
            ))}
          </View>
        ) : null}
        {match?.moments.length ? (
          <View style={{ alignSelf: 'center', width }}>
            {section(t.moments)}
            <FocusGroup focusKey="match-moments">
              {match.moments.map((m, i) => (
                <Line
                  key={i}
                  label={m.who}
                  note={`${m.kind === 'sub' && m.also ? t.inFor.replace('{name}', m.also) : t.kinds[m.kind]} · ${sideName(m.side)}`}
                  value={m.clock}
                  icon={m.kind === 'goal' || m.kind === 'penalty' || m.kind === 'own-goal' ? 'sport' : undefined}
                  onPress={() => undefined}
                  focusKey={`match-moment-${i}`}
                  testID={`match-moment-${i}`}
                />
              ))}
            </FocusGroup>
          </View>
        ) : null}
      </View>
    </BackPage>
  );
}

/** What Search looks for when no guide names the game: its first side, or the competition. */
const firstWord = (e: SportEvent): string => e.home?.short ?? e.league.words?.[0] ?? e.league.name;

/** One number of both sides: the values at the ends, the name between, and a bar split between them. */
function StatBar({
  label,
  home,
  away,
  percent,
}: {
  label: string;
  home: number;
  away: number;
  percent: boolean;
}): ReactElement {
  const { u } = useFrame();
  const total = home + away;
  const share = total > 0 ? home / total : 0.5;
  const show = (n: number): string => (percent ? `${Math.round(n)}%` : String(n));
  return (
    <View style={{ marginBottom: u.size(10, 18) }} testID="match-stat">
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="body" style={[font('700'), { width: u.size(48, 80), fontVariant: ['tabular-nums'] }]}>
          {show(home)}
        </Text>
        <Text variant="body" tone="ash" numberOfLines={1} style={{ flex: 1, textAlign: 'center' }}>
          {label}
        </Text>
        <Text
          variant="body"
          style={[font('700'), { width: u.size(48, 80), textAlign: 'right', fontVariant: ['tabular-nums'] }]}
        >
          {show(away)}
        </Text>
      </View>
      <View
        style={{
          flexDirection: 'row',
          height: u.size(4, 6),
          borderRadius: 3,
          overflow: 'hidden',
          marginTop: u.size(4, 8),
          backgroundColor: color.line2,
        }}
      >
        <View style={{ flex: share, backgroundColor: color.bone }} />
        <View style={{ flex: 1 - share }} />
      </View>
    </View>
  );
}
