// A competition's page (params.league: its id), opened by "Table" on Sport: its name, a star to follow it, and its
// table, or one per group, conference or championship. Asked when it opens.
import { useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { LEAGUES, type Standings } from '@monktv/catalog';
import { useStrings } from '../../i18n';
import type { Params } from '../../nav';
import { useSettings } from '../../state';
import { BackPage, Busy, EmptyState, Focusable, Icon, Text, color } from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Table } from './Blocks';
import { useStandings } from './data';
import { LeagueMark, toggleLeague } from './Mark';
import { strings } from './strings';

export default function LeagueScreen({ params, top }: ScreenProps<Params>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const league = LEAGUES.find((l) => l.id === params.league);
  const [again, setAgain] = useState(0);
  const { table, failed } = useStandings(top ? league : undefined, again);
  const [last, setLast] = useState<Standings>();
  if (table && table !== last) setLast(table);
  const teams = useSettings((s) => s.teams);
  const on = useSettings((s) => !!league && s.leagues.includes(league.id));
  useInitialFocus('league-star', !!league);
  const shown = table ?? last;
  const groups = shown?.groups ?? [];
  // The teams the user follows stand out: football's ids are the same in every competition.
  const of = `${league?.sport === 'soccer' ? 'soccer' : league?.id}/`;
  const ours = teams.filter((k) => k.startsWith(of)).map((k) => k.slice(of.length));
  const name = league ? (t.leagues[league.id] ?? league.name) : '';
  const wide = u.width - frame.rail - 2 * u.gutter;
  const two = !u.stacked && groups.length > 1;
  const gap = u.px(80);
  const width = u.stacked ? wide : two ? (wide - gap) / 2 : Math.min(wide, u.px(1100));
  const titleOf = (g: string): string =>
    t.groups[g] ?? g.replace(/^(?:Group|Pool) (\S+)$/, (_, n: string) => t.group.replace('{n}', n));
  return (
    <BackPage top={frame.top} bottom={frame.bottom} testID="screen-league">
      <View style={{ paddingHorizontal: u.gutter, alignItems: 'center' }}>
        {league ? (
          <Focusable
            focusKey="league-star"
            testID="league-star"
            label={(on ? t.unfollow : t.follow).replace('{team}', name)}
            selected={on}
            ringRadius={u.radius.control}
            onPress={() => toggleLeague(league.id)}
            style={{
              flexDirection: u.stacked ? 'column' : 'row',
              alignItems: 'center',
              paddingVertical: u.size(4, 8),
              paddingHorizontal: u.size(8, 16),
            }}
          >
            <LeagueMark league={league} size={u.size(48, 88)} />
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                ...(u.stacked ? { marginTop: 8 } : { marginLeft: u.px(28) }),
              }}
            >
              <Text variant="title" accessibilityRole="header" numberOfLines={2} style={{ flexShrink: 1 }}>
                {name}
              </Text>
              <View style={{ marginLeft: u.size(8, 18) }}>
                <Icon name={on ? 'star-on' : 'star'} size={u.size(20, 32)} color={on ? color.bone : color.ash} />
              </View>
            </View>
          </Focusable>
        ) : null}
        {shown?.season ? (
          <Text variant="caption" tone="ash" style={{ marginTop: u.size(2, 6) }}>
            {shown.season}
          </Text>
        ) : null}
        {failed && !groups.length ? (
          <EmptyState
            inline
            mood="one-eye-open"
            title={t.tableFailed}
            style={{ marginTop: u.size(48, 96) }}
            action={{
              label: t.retry,
              focusKey: 'league-retry',
              testID: 'league-retry',
              onPress: () => setAgain((n) => n + 1),
            }}
            testID="league-failed"
          />
        ) : shown && !groups.length ? (
          <EmptyState
            inline
            mood="still"
            title={t.noTable}
            style={{ marginTop: u.size(48, 96) }}
            testID="league-empty"
          />
        ) : !shown ? (
          <View style={{ paddingTop: u.size(48, 120) }}>
            <Busy size={u.size(88, 176)} />
          </View>
        ) : (
          <View
            style={{
              flexDirection: u.stacked ? 'column' : 'row',
              flexWrap: u.stacked ? 'nowrap' : 'wrap',
              justifyContent: two ? 'space-between' : 'center',
              width: '100%',
            }}
          >
            {groups.map((g, i) => (
              <View key={g.name} style={{ width, marginTop: u.size(28, 52) }}>
                {groups.length > 1 ? (
                  <Text variant="heading" style={{ marginBottom: u.size(4, 8) }}>
                    {titleOf(g.name)}
                  </Text>
                ) : null}
                <Table id={`league-table-${i}`} heads={t.heads[shown.kind]} rows={g.rows} ours={ours} read />
              </View>
            ))}
          </View>
        )}
      </View>
    </BackPage>
  );
}
