// The parts of a game's page under its score: the numbers of both sides, what happened, the points per period or set,
// the table, a race's result, a card's fights. Read, not pressed: with a remote each is one stop, in pieces when it is
// taller than the screen shows.
import type { ReactElement, ReactNode } from 'react';
import { View } from 'react-native';
import type { MatchStat, Moment, SportEvent, TableRow } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { Crest, Ring, Text, color, font, tabular, usePress, useUi } from '../../ui';
import { surname, timeline } from './model';
import { teamName } from './names';
import { strings } from './strings';

/** A stop of the remote with nothing to press: the page brings it into view. `bare`: it has its own edge (the pitch);
 *  else the ring keeps off the text. */
export function Stop({ id, bare, children }: { id: string; bare?: boolean; children: ReactNode }): ReactElement {
  const u = useUi();
  const { ref, focused } = usePress({ focusKey: id });
  const x = bare ? 0 : u.size(8, 20),
    y = bare ? 0 : u.size(2, 6);
  return (
    <View ref={ref} testID={id}>
      {children}
      {/* The ring's own box, not the stop's: two stops that overlap have no way down from one to the other. */}
      <View style={{ position: 'absolute', top: -y, bottom: -y, left: -x, right: -x, pointerEvents: 'none' }}>
        <Ring u={u} radius={u.radius.poster} on={focused} />
      </View>
    </View>
  );
}

/** `list` in the fewest pieces that fit most of a screen, rows of `row` px. */
function pieces<X>(list: readonly X[], row: number, height: number): X[][] {
  const per = Math.ceil(list.length / Math.ceil((list.length * row) / (height * 0.8)));
  return list.length
    ? Array.from({ length: Math.ceil(list.length / per) }, (_, i) => list.slice(i * per, (i + 1) * per))
    : [];
}

/** One line of both sides: what each has at the ends, its name between. */
function Versus({ home, label, away }: { home: ReactNode; label: string; away: ReactNode }): ReactElement {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'baseline' }}>
      <Text variant="body" numberOfLines={1} style={[font('700'), { flex: 1, ...tabular }]}>
        {home}
      </Text>
      <Text variant="body" tone="ash" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="body" numberOfLines={1} style={[font('700'), { flex: 1, textAlign: 'right', ...tabular }]}>
        {away}
      </Text>
    </View>
  );
}

/** The team numbers, each with a bar split between the sides. */
export function Stats({ stats }: { stats: readonly MatchStat[] }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  return (
    <Stop id="match-stats">
      {stats.map((s, i) => {
        const show = (n: number): string => (s.id === 'possession' ? `${Math.round(n)}%` : String(n));
        const share = s.home / (s.home + s.away);
        return (
          <View key={s.id} style={{ marginTop: i ? u.size(10, 18) : 0 }} testID="match-stat">
            <Versus home={show(s.home)} label={t.statNames[s.id]} away={show(s.away)} />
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
      })}
    </Stop>
  );
}

/** Basketball: each side's best at points, rebounds and assists. */
export function BestPlayers({ e }: { e: SportEvent }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  return (
    <Stop id="match-best">
      {(['points', 'rebounds', 'assists'] as const).map((k, i) => {
        const h = e.home?.best?.[k],
          a = e.away?.best?.[k];
        return (
          <View key={k} style={{ marginTop: i ? u.size(8, 14) : 0 }}>
            <Versus
              home={h ? `${h.value} ${surname(h.who)}` : ''}
              label={t.best[k]}
              away={a ? `${surname(a.who)} ${a.value}` : ''}
            />
          </View>
        );
      })}
    </Stop>
  );
}

/** What happened, the minutes down the middle, each side's on its own half. A period is one stop. */
export function Timeline({ moments }: { moments: readonly Moment[] }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const extra = (m: Moment): string => {
    const other = m.also && surname(m.also);
    if (m.kind === 'goal') return other ? t.assist.replace('{name}', other) : '';
    if (m.kind === 'sub') return other ? t.inFor.replace('{name}', other) : '';
    return t.kinds[m.kind];
  };
  return (
    <View>
      {timeline(moments).map((period, i) => (
        <View key={i}>
          {i ? <View style={{ height: 1, marginVertical: u.size(8, 14), backgroundColor: color.hairline }} /> : null}
          <Stop id={`match-moments-${i}`}>
            {period.map(({ m, score }, j) => {
              const home = m.side === 'home';
              const more = extra(m);
              const what = (
                <View
                  style={{
                    flex: 1,
                    flexDirection: u.stacked ? 'column' : home ? 'row-reverse' : 'row',
                    alignItems: u.stacked ? (home ? 'flex-end' : 'flex-start') : 'baseline',
                  }}
                >
                  <Text variant="body" numberOfLines={1} style={[score ? font('700') : null, tabular]}>
                    {[m.kind === 'sub' ? '↑' : '', surname(m.who), score].filter(Boolean).join(' ')}
                  </Text>
                  {more ? (
                    <Text
                      variant="caption"
                      tone="ash"
                      numberOfLines={1}
                      style={u.stacked ? null : { flexShrink: 1, marginHorizontal: u.px(14) }}
                    >
                      {more}
                    </Text>
                  ) : null}
                </View>
              );
              return (
                <View
                  key={j}
                  style={{
                    minHeight: u.size(30, 44),
                    paddingVertical: u.size(3, 0),
                    flexDirection: 'row',
                    alignItems: 'center',
                  }}
                  testID="match-moment"
                >
                  {home ? what : <View style={{ flex: 1 }} />}
                  <Text
                    variant="caption"
                    tone="ash"
                    style={{ width: u.size(64, 120), textAlign: 'center', ...tabular }}
                  >
                    {m.clock}
                  </Text>
                  {home ? <View style={{ flex: 1 }} /> : what}
                </View>
              );
            })}
          </Stop>
        </View>
      ))}
    </View>
  );
}

/** Both sides' points in each period (tennis: games in each set), the total last. */
export function Periods({ e }: { e: SportEvent }): ReactElement {
  const u = useUi();
  const lang = useLang();
  // At baseball's half inning, or when the home side needs no last one, one side has a period less.
  const n = Math.max(e.home!.periods!.length, e.away!.periods!.length);
  const cell = u.size(n > 6 ? 20 : 30, 56);
  return (
    <Stop id="match-periods">
      {[e.home!, e.away!].map((s, i) => (
        <View key={i} style={{ height: u.size(36, 52), flexDirection: 'row', alignItems: 'center' }}>
          <Crest uri={s.logo} size={u.size(20, 32)} />
          <Text variant="body" numberOfLines={1} style={[font('600'), { flex: 1, marginLeft: u.size(8, 12) }]}>
            {teamName(s, lang)}
          </Text>
          {Array.from({ length: n }, (_, j) => (
            <Text key={j} variant="body" tone="ash" style={{ width: cell, textAlign: 'right', ...tabular }}>
              {s.periods?.[j] ?? ''}
            </Text>
          ))}
          <Text variant="body" style={[font('700'), { width: cell + u.size(14, 28), textAlign: 'right', ...tabular }]}>
            {s.score}
          </Text>
        </View>
      ))}
    </Stop>
  );
}

/** A table under its heads (undefined rows are left out: "…"), the teams of `ours` bold. `read`: a page of its own, not
 *  a game's: every name and what decides the order in the text colour. */
export function Table({
  id,
  heads: names,
  rows: table,
  ours,
  read,
}: {
  id: string;
  heads: readonly string[];
  rows: readonly (TableRow | undefined)[];
  ours: readonly (string | undefined)[];
  read?: boolean;
}): ReactElement {
  const u = useUi();
  const lang = useLang();
  const row = u.size(34, 44);
  const num = { width: u.size(38, 72), textAlign: 'right' as const, ...tabular };
  const heads = (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'flex-end',
        paddingBottom: u.size(4, 8),
        marginBottom: u.size(4, 8),
        borderBottomWidth: 1,
        borderColor: color.hairline,
      }}
    >
      {names.map((h) => (
        <Text key={h} variant="caption" tone="ash" style={num}>
          {h}
        </Text>
      ))}
    </View>
  );
  return (
    <View>
      {pieces(table, row, u.height).map((rows, i) => (
        <Stop key={i} id={`${id}-${i}`}>
          {i ? null : heads}
          {rows.map((r, j) => {
            const mine = !!r && ours.includes(r.id);
            const tone = mine ? 'bone' : 'ash';
            const weight = mine ? font('700') : null;
            return (
              <View key={j} style={{ height: row, flexDirection: 'row', alignItems: 'center' }} testID={`${id}-row`}>
                <Text variant="body" tone={tone} style={[weight, { width: u.size(28, 52), ...tabular }]}>
                  {r ? r.rank : '…'}
                </Text>
                {r ? (
                  <>
                    <Crest uri={r.logo} size={u.size(18, 28)} />
                    <Text
                      variant="body"
                      tone={read ? 'bone' : tone}
                      numberOfLines={1}
                      style={[weight, { flex: 1, marginLeft: u.size(8, 14) }]}
                    >
                      {teamName({ name: r.name, short: r.name }, lang)}
                    </Text>
                    {r.cells.map((n, k) => {
                      const main = read && k === r.cells.length - 1;
                      return (
                        <Text
                          key={k}
                          variant="body"
                          tone={main ? 'bone' : tone}
                          style={[main ? font('700') : weight, num]}
                        >
                          {n}
                        </Text>
                      );
                    })}
                  </>
                ) : null}
              </View>
            );
          })}
        </Stop>
      ))}
    </View>
  );
}

/** A race's order or a golf tournament's leaders. */
export function Result({ order }: { order: NonNullable<SportEvent['order']> }): ReactElement {
  const u = useUi();
  const row = u.size(34, 44);
  // Golf: the same score is the same place.
  const placed = order.map((o, i) => ({
    ...o,
    place: o.score ? order.findIndex((x) => x.score === o.score) + 1 : i + 1,
  }));
  return (
    <View>
      {pieces(placed, row, u.height).map((rows, i) => (
        <Stop key={i} id={`match-result-${i}`}>
          {rows.map((o, j) => (
            <View key={j} style={{ height: row, flexDirection: 'row', alignItems: 'center' }}>
              <Text variant="body" tone="ash" style={{ width: u.size(28, 52), ...tabular }}>
                {o.place}
              </Text>
              <Text variant="body" numberOfLines={1} style={[o.place <= 3 ? font('700') : null, { flex: 1 }]}>
                {surname(o.who)}
              </Text>
              <Text variant="body" style={[font('700'), tabular]}>
                {o.score}
              </Text>
            </View>
          ))}
        </Stop>
      ))}
    </View>
  );
}

/** A card's fights, the main event first; who lost in text2. */
export function Fights({ bouts }: { bouts: NonNullable<SportEvent['bouts']> }): ReactElement {
  const u = useUi();
  const row = u.size(34, 48);
  return (
    <View>
      {pieces([...bouts].reverse(), row, u.height).map((rows, i) => (
        <Stop key={i} id={`match-fights-${i}`}>
          {rows.map(({ home, away }, j) => (
            <View key={j} style={{ height: row, flexDirection: 'row', alignItems: 'center' }}>
              <Text
                variant="body"
                tone={away.winner ? 'ash' : 'bone'}
                numberOfLines={1}
                style={[home.winner ? font('700') : null, { flex: 1, textAlign: 'right' }]}
              >
                {home.short}
              </Text>
              <Text variant="body" tone="ash" style={{ width: u.size(32, 64), textAlign: 'center' }}>
                –
              </Text>
              <Text
                variant="body"
                tone={home.winner ? 'ash' : 'bone'}
                numberOfLines={1}
                style={[away.winner ? font('700') : null, { flex: 1 }]}
              >
                {away.short}
              </Text>
            </View>
          ))}
        </Stop>
      ))}
    </View>
  );
}
