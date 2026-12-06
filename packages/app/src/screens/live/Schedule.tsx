// One channel's schedule, in a sheet (Live, the Guide and Search): its days, the chosen programme with its one action,
// and the day's programmes. Opening it opens nothing. Touch: a tap picks a programme, a tap on the picked one (or the
// button) acts. Remote: the focused programme is described once the keys rest, OK acts, Back closes.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View } from 'react-native';
import { channelLabel, type Guide, type Programme } from '@monktv/sources';
import { formatDay, formatTime, useLang, useStrings, type Lang } from '../../i18n';
import { useUser } from '../../state';
import {
  Button,
  Chip,
  FocusGroup,
  FocusList,
  Focusable,
  IconButton,
  Pressable,
  Sheet,
  Text,
  atRest,
  color,
  createListFocus,
  themed,
  useUi,
  surface,
  veil,
  type Ui,
} from '../../ui';
import { dayStart, days, kept, nearDay, programmeAt } from './grid';
import { useDescription, useLoadedGuide, useNow } from './data';
import type { LiveRow } from './model';
import { LineBar, LogoPlate, toggleFavourite } from './parts';
import { strings, type LiveStrings } from './strings';

export interface ScheduleProps {
  row: LiveRow;
  /** Undefined while it loads; null when there is none. */
  guide: Guide | null | undefined;
  /** The start of the programme to open at; else the one on air, else the first of today. */
  at?: number;
  /** The channel plays live now (its action is full screen). */
  playing: boolean;
  /** Watch the channel live, or `catchup` from its start. The host decides where (a preview, or the player). */
  onWatch(row: LiveRow, catchup?: Programme): void;
  onClose(): void;
}

/** Days before and after today that the sheet looks for in the guide. */
const SPAN = 7;

const sz = themed((u) => ({
  row: u.stacked ? 56 : u.px(84),
  time: u.stacked ? 78 : u.px(150),
  gap: u.stacked ? 12 : u.px(20),
  logo: u.stacked ? { width: 56, height: 34 } : { width: u.px(96), height: u.px(58) },
}));

export const dayName = (d: number, now: number, t: LiveStrings, lang: Lang): string => {
  const near = nearDay(d, now);
  return near ? t[near] : formatDay(d, lang, 'short');
};

/** The days the guide has programmes for on this channel, a week either way (today always). */
export function scheduleDays(guide: Guide | null | undefined, id: string, now: number): number[] {
  const today = dayStart(now);
  return days(now, SPAN, SPAN).filter(
    (d) => d === today || (!!guide && (guide.window(id, d, dayStart(d, 1))?.length ?? 0) > 0),
  );
}

/** What a programme's action does: its catch-up when it ended and the channel keeps it, else the channel live. */
export const catchupOf = (row: LiveRow, p: Programme | undefined, now: number): Programme | undefined =>
  p && p.end <= now && kept(row.channel, p, now) ? p : undefined;

export function Schedule({ row, guide: all, at, playing, onWatch, onClose }: ScheduleProps): ReactElement {
  const u = useUi();
  const s = sz(u);
  const t = useStrings(strings);
  const lang = useLang();
  const now = useNow();
  const id = row.channel.id;
  // Loading until the page of the guide with this channel's programmes is read.
  const guide = useLoadedGuide(all, id);
  const today = dayStart(now);
  const dayList = useMemo(() => scheduleDays(guide, id, now), [guide, id, today]);
  const [day, setDay] = useState(() => dayStart(at ?? now));
  const progs = useMemo(() => (guide ? (guide.window(id, day, dayStart(day, 1)) ?? []) : []), [guide, id, day]);
  const onAirAt = day === today ? progs.findIndex((p) => p.start <= now && p.end > now) : -1;
  const [picked, setPicked] = useState<number | undefined>(undefined);
  const first = useRef(at);
  const fallback = (): number => {
    if (first.current !== undefined) {
      const i = progs.findIndex((p) => p.start === first.current);
      if (i >= 0) return i;
    }
    return onAirAt >= 0 ? onAirAt : Math.max(0, programmeAt(progs, now));
  };
  const sel = progs.length ? Math.min(progs.length - 1, picked ?? fallback()) : -1;
  // The guide has nothing at all for this channel: said once, like a source without a guide.
  const none = guide === null || (!!guide && dayList.length === 1 && day === today && !progs.length);
  const p = sel >= 0 ? progs[sel] : undefined;

  const focus = useMemo(() => createListFocus('schedule-p'), []);
  const pick = useCallback((i: number) => {
    first.current = undefined;
    setPicked(i);
  }, []);
  const showDay = (d: number): void => {
    first.current = undefined;
    setPicked(undefined);
    setDay(d);
  };
  const act = useCallback(
    (x: Programme | undefined) => {
      const c = catchupOf(row, x, now);
      if (c) onWatch(row, c);
      else onWatch(row);
    },
    [now, row, onWatch],
  );
  // Remote: the focused programme is described at rest; touch: the first tap picks, the second acts.
  const rest = useRef<() => void>(() => undefined);
  useEffect(() => () => rest.current(), []);
  const onFocusItem = useCallback(
    (_x: Programme, i: number) => {
      rest.current();
      rest.current = atRest(() => pick(i));
    },
    [pick],
  );
  const latest = useRef({ sel, act, progs });
  latest.current = { sel, act, progs };
  const onPress = useCallback(
    (x: Programme, i: number) => {
      if (i === latest.current.sel) latest.current.act(x);
      else pick(i);
    },
    [pick],
  );
  const renderCell = useCallback(
    ({ item, pos, focused }: { item: Programme; pos: number; focused: boolean }) => (
      <ProgrammeRow p={item} focused={focused} chosen={pos === sel} row={row} now={now} u={u} t={t} lang={lang} />
    ),
    [row, now, u, t, lang, sel],
  );
  const toNow = (): void => {
    first.current = undefined;
    setDay(today);
    setPicked(undefined);
    requestAnimationFrame(() => {
      const i = latest.current.progs.findIndex((x) => x.start <= now && x.end > now);
      if (i >= 0) focus.want(i);
    });
  };

  const fav = useUser((st) => !!st.entries[row.key]?.fav);
  const label = channelLabel(row.channel);
  const height = u.stacked ? Math.round(u.height * 0.85) - 110 : undefined;
  const showNowPill = onAirAt < 0 ? day !== today && dayList.indexOf(today) >= 0 : sel !== onAirAt;

  return (
    <Sheet
      title={`${row.num}  ${label.name}`}
      focusKey="schedule"
      onClose={onClose}
      testID="schedule"
      // No programme (no guide, or not loaded yet): Watch, so OK plays the channel.
      initialFocus={sel >= 0 ? `schedule-p-${sel}` : 'schedule-action'}
    >
      <View style={height ? { height } : { flex: 1 }}>
        <FocusGroup
          focusKey="schedule-head"
          style={{ flexDirection: 'row', alignItems: 'center', marginBottom: s.gap }}
        >
          <LogoPlate uri={row.channel.logo} name={row.channel.name} {...s.logo} />
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', marginLeft: s.gap }}>
            {label.tag ? <Chip label={label.tag} tone="outline" style={{ marginRight: s.gap / 2 }} /> : null}
            <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
              {row.channel.group ? `${row.source.entry.name} · ${row.channel.group}` : row.source.entry.name}
            </Text>
          </View>
          <IconButton
            icon={fav ? 'star-on' : 'star'}
            on={fav}
            label={fav ? t.removeFavourite : t.addFavourite}
            onPress={() => toggleFavourite(row)}
            focusKey="schedule-fav"
            testID="schedule-fav"
          />
        </FocusGroup>
        {dayList.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flexGrow: 0, marginBottom: s.gap }}>
            <FocusGroup focusKey="schedule-days" style={{ flexDirection: 'row', padding: u.ring + u.ringGap }}>
              {dayList.map((d, i) => (
                <Focusable
                  key={d}
                  focusKey={`schedule-day-${i}`}
                  testID={`schedule-day-${i}`}
                  role="tab"
                  checked={d === day}
                  label={dayName(d, now, t, lang)}
                  ringRadius={u.radius.control}
                  lift={false}
                  onPress={() => showDay(d)}
                  style={{
                    height: u.stacked ? u.button : u.px(52),
                    justifyContent: 'center',
                    paddingHorizontal: u.stacked ? 14 : u.px(24),
                    marginRight: u.stacked ? 8 : u.px(12),
                    borderRadius: u.radius.control,
                    backgroundColor: d === day ? color.bone : color.stone,
                  }}
                >
                  <Text variant="caption" style={{ color: d === day ? color.ink : color.bone, fontWeight: '600' }}>
                    {dayName(d, now, t, lang)}
                  </Text>
                </Focusable>
              ))}
            </FocusGroup>
          </ScrollView>
        ) : null}
        <Panel
          p={p}
          guide={guide}
          none={none}
          row={row}
          playing={playing}
          now={now}
          u={u}
          t={t}
          lang={lang}
          onAct={() => act(p)}
        />
        {guide === undefined ? (
          <View style={{ marginTop: s.gap }} testID="schedule-loading">
            {[0, 1, 2, 3, 4, 5].map((k) => (
              <View key={k} style={{ height: s.row, justifyContent: 'center', opacity: 1 - k * 0.14 }}>
                <LineBar width="70%" />
              </View>
            ))}
          </View>
        ) : !none && !progs.length ? (
          <Text variant="body" tone="ash" style={{ marginTop: s.gap }} testID="schedule-empty">
            {t.schedule.dayEmpty}
          </Text>
        ) : (
          <View style={{ flex: 1, marginTop: s.gap }}>
            <FocusList
              key={day}
              items={progs}
              itemHeight={s.row}
              focus={focus}
              renderCell={renderCell}
              onPress={onPress}
              onFocusItem={onFocusItem}
              testID="schedule-list"
              {...(sel > 0 ? { initialIndex: sel } : {})}
            />
            {showNowPill ? (
              <View style={{ position: 'absolute', bottom: s.gap, alignSelf: 'center' }}>
                <Pressable
                  onPress={toNow}
                  accessibilityRole="button"
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    height: u.stacked ? u.button : u.px(52),
                    paddingHorizontal: u.stacked ? 16 : u.px(28),
                    borderRadius: u.radius.control,
                    backgroundColor: color.bone,
                  }}
                  testID="schedule-now"
                >
                  <Text variant="caption" style={{ color: color.ink, fontWeight: '700' }}>{`↑ ${t.schedule.now}`}</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        )}
      </View>
    </Sheet>
  );
}

/** The chosen programme: when, how long is left, what it is, and its one action. */
function Panel({
  p,
  guide,
  none,
  row,
  playing,
  now,
  u,
  t,
  lang,
  onAct,
}: {
  p: Programme | undefined;
  guide: Guide | null | undefined;
  /** No programme at all for this channel. */
  none: boolean;
  row: LiveRow;
  playing: boolean;
  now: number;
  u: Ui;
  t: LiveStrings;
  lang: Lang;
  onAct(): void;
}): ReactElement | null {
  const s = sz(u);
  const description = useDescription(guide, row.channel.id, p);
  const box = {
    padding: s.gap,
    borderRadius: u.radius.panel,
    ...surface(),
  };
  if (guide === undefined)
    return (
      <View style={box}>
        <Text variant="body" tone="ash">
          {t.guideLoading}
        </Text>
      </View>
    );
  const onAir = !!p && p.start <= now && p.end > now;
  const past = !!p && p.end <= now;
  const keep = !!p && kept(row.channel, p, now);
  const label = !p
    ? t.schedule.watch
    : onAir
      ? playing
        ? t.full
        : t.schedule.watch
      : keep
        ? t.schedule.catchup
        : t.schedule.watchLive;
  const icon = onAir && playing ? 'expand' : keep ? 'recall' : 'play';
  const when = p ? `${formatTime(p.start, lang)}–${formatTime(p.end, lang)}` : '';
  const note = !p
    ? none
      ? t.noGuide
      : ''
    : onAir
      ? `${when} · ${t.schedule.left.replace('{n}', String(Math.max(1, Math.ceil((p.end - now) / 60))))}`
      : past
        ? `${when} · ${t.schedule.ended}`
        : t.schedule.startsAt.replace('{time}', formatTime(p.start, lang));
  return (
    <View style={box} testID="schedule-panel">
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        {onAir ? <Chip label={t.schedule.onNow} tone="ember" style={{ marginRight: s.gap / 2 }} /> : null}
        {note ? (
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
            {note}
          </Text>
        ) : null}
      </View>
      {p ? (
        <Text
          variant={u.stacked ? 'heading' : 'title'}
          numberOfLines={2}
          style={{ marginTop: u.stacked ? 6 : u.px(10) }}
        >
          {p.title}
        </Text>
      ) : null}
      {p && description ? (
        <Text variant="body" tone="ash" numberOfLines={4} style={{ marginTop: u.stacked ? 4 : u.px(8) }}>
          {description}
        </Text>
      ) : null}
      {past && !keep ? (
        <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 6 : u.px(10) }}>
          {t.schedule.noCatchup}
        </Text>
      ) : null}
      <View style={{ flexDirection: 'row', marginTop: s.gap }}>
        <Button primary icon={icon} label={label} focusKey="schedule-action" testID="schedule-action" onPress={onAct} />
      </View>
    </View>
  );
}

/** One programme of the day: its time and title; past ones ash, the one on air with an ember bar and "on now", kept
 *  ones with ↺. */
export function ProgrammeRow({
  p,
  focused,
  chosen,
  row,
  now,
  u,
  t,
  lang,
}: {
  p: Programme;
  focused: boolean;
  chosen: boolean;
  row: LiveRow;
  now: number;
  u: Ui;
  t: LiveStrings;
  lang: Lang;
}): ReactElement {
  const s = sz(u);
  const onAir = p.start <= now && p.end > now;
  const past = p.end <= now;
  const keep = past && kept(row.channel, p, now);
  return (
    <View
      style={{
        height: s.row,
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: u.stacked ? 10 : u.px(16),
        borderRadius: u.radius.panel,
        backgroundColor: focused ? veil(0.1) : chosen ? veil(0.05) : 'transparent',
      }}
    >
      {onAir ? (
        <>
          <View
            style={{
              position: 'absolute',
              left: 0,
              top: s.row * 0.2,
              bottom: s.row * 0.2,
              width: Math.max(3, u.px(4)),
              borderRadius: 4,
              backgroundColor: color.ember,
            }}
          />
          <View style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 1, backgroundColor: veil(0.3) }} />
          <Text
            variant="caption"
            tone="ash"
            style={{
              position: 'absolute',
              right: u.stacked ? 10 : u.px(16),
              top: u.stacked ? 2 : u.px(4),
              fontSize: 11,
            }}
          >
            {t.schedule.nowAt.replace('{time}', formatTime(now, lang))}
          </Text>
        </>
      ) : null}
      <Text variant="body" tone={past ? 'ash' : 'bone'} style={{ width: s.time }}>
        {formatTime(p.start, lang)}
      </Text>
      <Text
        variant="body"
        tone={past ? 'ash' : 'bone'}
        numberOfLines={1}
        style={{ flex: 1, fontWeight: onAir || chosen ? '600' : '400' }}
      >
        {p.title}
      </Text>
      {onAir ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: s.gap / 2 }}>
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: color.ember, marginRight: 6 }} />
          <Text variant="caption">{t.schedule.onNow}</Text>
        </View>
      ) : keep ? (
        <Text variant="caption" tone="ash" style={{ marginLeft: s.gap / 2 }}>{`↺ ${t.schedule.catchup}`}</Text>
      ) : null}
    </View>
  );
}
