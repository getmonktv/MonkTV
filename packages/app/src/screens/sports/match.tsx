// A game's page (params.event: a SportEvent id), opened by OK on a game that is not on a channel now, or by a held OK
// on any: its sides around the score or the hour, who scored, a star to follow each side; the channels that show it
// (OK plays), will show it or still keep it; then what the sport has: football's line-ups, numbers, moments and table
// (ESPN's summary, asked when the page opens and every minute while it plays), the others' points per period, best
// players, result or fights, which the day's answer already holds.
import { useMemo, useRef, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import type { Side, SportEvent } from '@monktv/catalog';
import { channelLabel, nameAndQuality } from '@monktv/sources';
import { formatDay, formatTime, useLang, useStrings } from '../../i18n';
import { nav, type Params } from '../../nav';
import { playLive, useNow } from '../../live/data';
import { strings as liveStrings } from '../../live/strings';
import { platform } from '../../platform';
import { settings, useSettings } from '../../state';
import {
  tabular,
  BackPage,
  Busy,
  Button,
  Chip,
  Crest,
  EmptyState,
  FocusGroup,
  Focusable,
  Icon,
  Text,
  color,
  font,
} from '../../ui';
import { useHintToast } from '../../shell/hints';
import { openSearch } from '../../shell/sections';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import type { ProgrammeResult } from '../search/model';
import { BestPlayers, Fights, Periods, Result, Stats, Stop, Table, Timeline } from './Blocks';
import { useChannels } from './channels';
import { eventOf, sportsDays, useMatch, useSportsDay } from './data';
import {
  inDay,
  localClock,
  loser,
  offOf,
  onIt,
  scorers,
  sportDay,
  startParts,
  surname,
  tableRows,
  teamKey,
} from './model';
import { meetingName, teamName } from './names';
import { PITCH_RATIO, Pitch } from './Pitch';
import { strings } from './strings';

const DAY_MS = 24 * 3600_000;

export default function MatchScreen({ params, top }: ScreenProps<Params>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const lang = useLang();
  const id = typeof params.event === 'string' ? params.event : '';
  const now = useNow();
  const today = sportDay(now * 1000);
  const known = useStore(sportsDays, (s) => eventOf(s, id));
  // The last it was: a page left open past the day keeps its game.
  const last = useRef(known);
  if (known) last.current = known;
  const e = last.current;
  const day = useSportsDay(today, true, top && (!e || inDay(e, today, true)));
  const soccer = e?.league.sport === 'soccer';
  const { match, failed } = useMatch(e, top && soccer);
  const mine = useMemo(() => (e ? [e] : []), [e]);
  const { found } = useChannels(mine, e && !e.end ? sportDay(e.start) : today, top);
  const teams = useSettings((s) => s.teams);
  const canStar = !!e?.home?.id && !!e.away?.id;
  useHintToast('team-star', t.starHint, canStar && !teams.length);

  const hits = (e && found.get(e.id)) ?? [];
  const ended = e?.state === 'post';
  const off = e?.off === 'postponed' || e?.off === 'canceled';
  const watch = e ? hits.filter((r) => onIt(e, r, now)).slice(0, 3) : [];
  const again = ended ? hits[0] : undefined;
  const later = ended || off || watch.length ? [] : hits.slice(0, 3);
  const search = !!e && !ended && !off && !hits.length && e.start - now * 1000 < DAY_MS;
  // On a phone held upright the pitch is upright; on a tablet, or a phone on its side, it lies lengthways and fits.
  const room = u.width - 2 * u.gutter;
  const along = !u.stacked || room >= 600;
  const width = u.stacked
    ? Math.round(along ? Math.min(room, u.height * 0.9 * PITCH_RATIO) : room)
    : // A wide screen's pitch lies lengthways within 55% of the height, so the score and the pitch show together.
      Math.round(Math.min(u.width - frame.rail - 2 * u.gutter, u.height * 0.55 * PITCH_RATIO));
  const sections = e ? parts(e) : [];
  useInitialFocus(
    watch.length
      ? 'match-watch-0'
      : again
        ? 'match-again'
        : search
          ? 'match-find'
          : sections.length
            ? sections[0]!.stop
            : canStar
              ? 'match-star-home'
              : undefined,
    // Football's first section comes with its summary.
    !!e && (watch.length > 0 || !!again || search || !soccer || !!match || failed),
  );

  if (!e)
    return (
      <BackPage top={frame.top} bottom={frame.bottom} testID="screen-match">
        {day.loaded ? (
          <EmptyState mood="still" title={t.gone} testID="match-gone" />
        ) : (
          <View style={{ alignItems: 'center', paddingTop: u.size(48, 120) }}>
            <Busy size={u.size(88, 176)} />
          </View>
        )}
      </BackPage>
    );

  const { home, away } = e;
  const league = t.leagues[e.league.id] ?? e.league.name;
  const start = Math.round(e.start / 1000);
  const date = formatDay(start, lang, 'short');
  const over = [
    e.league.sport === 'tennis' ? e.meeting : league,
    e.part ? (t.parts[e.part] ?? e.part) : e.round ? (t.rounds[e.round] ?? e.round) : undefined,
    e.league.sport === 'mma' ? e.name : e.venue,
  ];
  const isToday = inDay(e, today, true);
  // Today's game to come: the hour its line-ups usually do, until then.
  const out = start - 3600;
  const lineupsAt = match && e.state === 'pre' && !off && !e.tbd && isToday && now < out ? formatTime(out, lang) : '';
  const hour = e.tbd ? t.tbd : e.end ? '' : formatTime(start, lang);
  // On phones the score lies between the two crests, so each name has half the width; an hour's "PM" is small.
  const laid = u.stacked && !!(home?.logo || away?.logo);
  const parted = startParts(hour);
  const status =
    e.off && e.off !== 'delayed'
      ? offOf(e, t)
      : e.state === 'in'
        ? localClock(e.clock ?? '', lang)
        : ended
          ? [t.final, isToday || e.end ? '' : date].filter(Boolean).join(' · ')
          : [offOf(e, t), isToday && !e.end ? '' : date, home && !e.tbd ? '' : hour].filter(Boolean).join(' · ');
  const goals = home?.score && away?.score ? `${home.score}–${away.score}` : '–';
  const score = (
    <Text
      // "112–108" a size down between a phone's crests.
      variant={laid && e.state !== 'pre' && goals.length > 5 ? 'title' : 'display'}
      numberOfLines={1}
      style={[font('700'), { marginHorizontal: u.size(12, 40), textAlign: 'center', ...tabular }]}
      testID="match-score"
    >
      {e.state !== 'pre' ? goals : off || e.tbd ? '–' : laid ? parted.big : hour}
      {laid && e.state === 'pre' && !off && !e.tbd && parted.small ? (
        <Text variant="caption" tone="ash">{` ${parted.small}`}</Text>
      ) : null}
    </Text>
  );
  return (
    <BackPage top={frame.top} bottom={frame.bottom} testID="screen-match">
      <View style={{ paddingHorizontal: u.gutter }}>
        <View style={{ alignItems: 'center' }}>
          <Text variant="caption" tone="ash" numberOfLines={u.stacked ? 2 : 1} style={{ textAlign: 'center' }}>
            {over.filter(Boolean).join(' · ')}
          </Text>
          {home && away ? (
            <FocusGroup
              focusKey="match-teams"
              style={{
                flexDirection: 'row',
                alignItems: u.stacked ? 'flex-start' : 'center',
                marginTop: u.size(12, 20),
                width: '100%',
              }}
            >
              <Team e={e} side="home" />
              {laid ? null : score}
              <Team e={e} side="away" />
              {laid ? (
                <View
                  pointerEvents="none"
                  style={{ position: 'absolute', top: 0, left: 0, right: 0, height: 56, justifyContent: 'center' }}
                >
                  {score}
                </View>
              ) : null}
            </FocusGroup>
          ) : (
            <Text variant="title" style={{ marginTop: u.size(8, 16), textAlign: 'center' }} testID="match-home">
              {e.meeting ? meetingName(e.meeting, lang) : e.name}
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.size(8, 12) }}>
            {e.state === 'in' && e.off !== 'suspended' ? (
              <Chip label={lt.live} tone="live" style={{ marginRight: u.size(8, 12) }} />
            ) : null}
            {status ? (
              <Text variant="body" tone={e.state === 'in' ? 'bone' : 'ash'} style={tabular} testID="match-status">
                {status}
              </Text>
            ) : null}
          </View>
          {howWon(e).map((x) => (
            <Text key={x} variant="body" style={{ marginTop: u.size(2, 6), textAlign: 'center' }} testID="match-how">
              {x}
            </Text>
          ))}
          {soccer && home && away ? <Marks home={sideMarks(home)} away={sideMarks(away)} /> : null}
        </View>
        {watch.length || again || search ? (
          <FocusGroup
            focusKey="match-actions"
            style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: u.size(16, 32) }}
          >
            {watch.map((r, i) => (
              <View key={r.row.key} style={{ margin: u.size(4, 8), maxWidth: '100%' }}>
                <Button
                  label={channelOf(r)}
                  play
                  primary={i === 0}
                  focusKey={`match-watch-${i}`}
                  testID={`match-watch-${i}`}
                  onPress={() => {
                    nav.push('player');
                    playLive(r.row.source, r.row.channel, { zap: watch.map((c) => c.row) }, 'match');
                  }}
                />
              </View>
            ))}
            {again ? (
              <Button
                label={t.watchAgain}
                play
                primary
                focusKey="match-again"
                testID="match-again"
                onPress={() => {
                  nav.push('player');
                  playLive(
                    again.row.source,
                    again.row.channel,
                    { zap: [again.row], catchup: again.programme },
                    'match',
                  );
                }}
              />
            ) : null}
            {search ? (
              <Button
                label={t.findChannel}
                icon="search"
                focusKey="match-find"
                testID="match-find"
                onPress={() => openSearch({ q: firstWord(e) }, { kind: 'channels' }, true)}
              />
            ) : null}
          </FocusGroup>
        ) : null}
        {later.length ? (
          <Text
            variant="body"
            tone="ash"
            style={{ marginTop: u.size(12, 24), textAlign: 'center' }}
            testID="match-later"
          >
            {t.airsOn.replace('{channel}', later.map(channelOf).join(', '))}
          </Text>
        ) : null}
        <View style={{ alignSelf: 'center', width }}>
          {sections.map((s) => (
            <View key={s.stop} testID="match-section">
              <Text variant="label" tone="ash" style={{ marginTop: u.size(28, 52), marginBottom: u.size(10, 18) }}>
                {s.title}
              </Text>
              {s.body}
            </View>
          ))}
          {soccer && !sections.length && (failed || lineupsAt) ? (
            <Text
              variant="body"
              tone="ash"
              style={{ marginTop: u.size(28, 52), textAlign: 'center' }}
              testID="match-no-lineups"
            >
              {failed ? t.matchFailed : t.noLineups.replace('{t}', lineupsAt)}
            </Text>
          ) : null}
        </View>
      </View>
    </BackPage>
  );

  /** What the sport has to show for it, each with the remote's first stop in it. */
  function parts(e: SportEvent): { title: string; stop: string; body: ReactNode }[] {
    const out: { title: string; stop: string; body: ReactNode }[] = [];
    const add = (title: string, stop: string, body: ReactNode): void => void out.push({ title, stop, body });
    if (match?.lineups)
      add(
        t.lineups,
        'match-lineups',
        <Stop id="match-lineups" bare>
          <Pitch
            home={match.lineups.home}
            away={match.lineups.away}
            homeName={e.home ? teamName(e.home, lang) : ''}
            awayName={e.away ? teamName(e.away, lang) : ''}
            width={width}
            along={along}
          />
        </Stop>,
      );
    // Nothing to say of what neither side did.
    const stats = match?.stats.filter((s) => s.home || s.away);
    if (stats?.length) add(t.stats, 'match-stats', <Stats stats={stats} />);
    if (match?.moments.length) add(t.moments, 'match-moments-0', <Timeline moments={match.moments} />);
    if (match?.table) {
      const ours = [e.home?.id, e.away?.id];
      add(
        t.table,
        'match-table-0',
        <Table id="match-table" heads={t.heads.points} rows={tableRows(match.table, ours)} ours={ours} />,
      );
    }
    if (e.home?.periods && e.away?.periods)
      add(e.league.sport === 'tennis' ? t.sets : t.periods, 'match-periods', <Periods e={e} />);
    if (e.home?.best && e.away?.best) add(t.leaders, 'match-best', <BestPlayers e={e} />);
    if (e.order) add(e.state === 'in' ? t.positions : t.result, 'match-result-0', <Result order={e.order} />);
    if (e.bouts?.length) add(t.fights, 'match-fights-0', <Fights bouts={e.bouts} />);
    return out;
  }

  /** How it was won when not in the normal time, and the score over two legs. */
  function howWon({ how, home, away }: SportEvent): string[] {
    if (!home || !away) return [];
    const with2 = (text: string, a: unknown, b: unknown): string => text.replace('{a}', `${a}`).replace('{b}', `${b}`);
    return [
      // In the order of the score over it; the loser is the ash one.
      how === 'pens' && home.pens !== undefined ? with2(t.wonOnPens, home.pens, away.pens) : how && t.howLong[how],
      home.agg !== undefined && away.agg !== undefined && with2(t.aggregate, home.agg, away.agg),
    ].filter((x): x is string => !!x);
  }

  /** Under a side: who scored and was sent off; before the game, how its last ones went, the oldest first. */
  function sideMarks(s: Side): string[] {
    if (e!.state === 'pre')
      return s.form
        ? [
            [...s.form]
              .reverse()
              .map((r) => t.form[r as 'W'] ?? r)
              .join(' '),
          ]
        : [];
    return scorers(s.goals ?? [], t.marks).concat(
      (s.reds ?? []).filter((r) => r.who).map((r) => `${surname(r.who!)} ${r.clock} ${t.marks.red}`),
    );
  }
}

const channelOf = (r: ProgrammeResult): string => nameAndQuality(channelLabel(r.row.channel).name).name;

/** What Search looks for when no guide names the game: its first side as people call it, or the competition. */
const firstWord = (e: SportEvent): string =>
  (e.league.sport !== 'mma' && e.home && surname(teamName(e.home, 'en'))) || e.league.words?.[0] || e.league.name;

/** The scorers of both sides, each under its own. */
function Marks({ home, away }: { home: string[]; away: string[] }): ReactElement | null {
  const { u } = useFrame();
  if (!home.length && !away.length) return null;
  const column = (list: string[], textAlign: 'left' | 'right'): ReactElement => (
    <View style={{ flex: 1 }}>
      {list.map((x) => (
        <Text key={x} variant="caption" tone="ash" style={{ textAlign, ...tabular }}>
          {x}
        </Text>
      ))}
    </View>
  );
  return (
    <View style={{ flexDirection: 'row', width: '100%', marginTop: u.size(10, 16) }} testID="match-marks">
      {column(home, 'right')}
      <View style={{ width: u.size(28, 80) }} />
      {column(away, 'left')}
    </View>
  );
}

/** A side of the header: its crest, its name and the star that follows it (OK or a tap on any of them). */
function Team({ e, side }: { e: SportEvent; side: 'home' | 'away' }): ReactElement {
  const { u } = useFrame();
  const t = useStrings(strings);
  const lang = useLang();
  const s = e[side]!;
  const key = teamKey(e, s);
  const on = useSettings((x) => !!key && x.teams.includes(key));
  const name = teamName(s, lang);
  const first = side === 'home';
  // The names and their stars mirror each other around the score.
  const outside = first && !u.stacked;
  const label = (
    <View
      style={{
        flexDirection: outside ? 'row-reverse' : 'row',
        alignItems: 'center',
        justifyContent: u.stacked ? 'center' : 'flex-start',
        flexShrink: 1,
        ...(u.stacked ? { marginTop: 8 } : {}),
      }}
    >
      <Text
        // A phone's half fits a word of 13 letters.
        variant={!u.stacked ? 'title' : /\S{14}/.test(name) ? 'body' : 'heading'}
        tone={loser(e) === side ? 'ash' : 'bone'}
        numberOfLines={2}
        style={{ flexShrink: 1, textAlign: u.stacked ? 'center' : first ? 'right' : 'left' }}
        testID={`match-${side}`}
      >
        {name}
      </Text>
      {key ? (
        <View style={outside ? { marginRight: u.size(6, 14) } : { marginLeft: u.size(6, 14) }}>
          <Icon name={on ? 'star-on' : 'star'} size={u.size(18, 30)} color={on ? color.bone : color.ash} />
        </View>
      ) : null}
    </View>
  );
  // One side without one keeps its place: the two names stay level.
  const crest = e.home?.logo || e.away?.logo ? <Crest uri={s.logo} size={u.size(48, 88)} /> : null;
  const gap = crest && !u.stacked ? <View style={{ width: u.px(28) }} /> : null;
  const style = {
    flexDirection: u.stacked ? ('column' as const) : ('row' as const),
    alignItems: 'center' as const,
    justifyContent: u.stacked ? ('flex-start' as const) : first ? ('flex-end' as const) : ('flex-start' as const),
    paddingVertical: u.size(4, 8),
    paddingHorizontal: u.size(4, 12),
  };
  const body = u.stacked ? (
    <>
      {crest}
      {label}
    </>
  ) : first ? (
    <>
      {label}
      {gap}
      {crest}
    </>
  ) : (
    <>
      {crest}
      {gap}
      {label}
    </>
  );
  return (
    <View style={{ flex: 1, alignItems: u.stacked ? 'center' : first ? 'flex-end' : 'flex-start' }}>
      {key ? (
        <Focusable
          focusKey={`match-star-${side}`}
          testID={`match-star-${side}`}
          label={(on ? t.unfollow : t.follow).replace('{team}', name)}
          selected={on}
          ringRadius={u.radius.control}
          style={style}
          onPress={() => {
            platform.haptic?.('select');
            const { teams } = settings.getState();
            settings.update({ teams: on ? teams.filter((x) => x !== key) : [...teams, key] });
          }}
        >
          {body}
        </Focusable>
      ) : (
        <View style={style}>{body}</View>
      )}
    </View>
  );
}
