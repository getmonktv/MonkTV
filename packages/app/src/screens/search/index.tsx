// Search: one text field for everything. Channels of the user's sources (ranked: number, name, start, word, contains),
// programmes of their guides on now and in the next 24 h, categories, then titles from the catalog as a poster grid.
// OK or a tap on a channel or a programme on now plays it full screen (Search has no preview); a programme to come shows
// its channel's schedule; a category opens TV on its channels; a title opens its page. Typing waits 300 ms of rest; a new
// query aborts the previous ones. An empty field shows the recent searches and what is trending. Wide screens: the
// heading ("Search everything": Movies, Series and TV search only their own), the field and the live sections in a
// column on the left, the grid on the right. Phones: one page that scrolls; on an iPhone it is a page pushed from Home
// (`openSearch`), with Back beside the heading.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import type { Catalog, PersonHit, Title } from '@monktv/catalog';
import { channelLabel, type Programme } from '@monktv/sources';
import { platform } from '../../platform';
import { formatTime, plural, useLang, useStrings, type Lang } from '../../i18n';
import { nav, usePushed, type Params } from '../../nav';
import { player, playStrings } from '../../play';
import { cachedRows } from '../home/model';
import { openTitle, playable, profiles, recentKey, useCatalog, useSources } from '../../state';
import { liveChoice, nowSec, startLive, useLive, useNow } from '../live/data';
import {
  matchChannels,
  matchGroups,
  nowNextOf,
  progressOf,
  type LiveRow,
  type RailEntry,
  type SourceLive,
} from '../live/model';
import { ChannelName, FadeIn, LineBar, LogoPlate } from '../live/parts';
import { Schedule } from '../live/Schedule';
import { strings as liveStrings, type LiveStrings } from '../live/strings';
import { nearDay } from '../live/grid';
import {
  BackButton,
  Button,
  FocusGroup,
  Focusable,
  Icon,
  PhoneInput,
  Poster,
  posterOf,
  PosterGrid,
  Progress,
  Pulse,
  Row,
  ScrollPage,
  Skel,
  Text,
  TextField,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  ringRoom,
  setFocus,
  themed,
  toast,
  useUi,
  type CardItem,
  type GridCellArgs,
  type Size,
  type Ui,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import {
  CHANNEL_LIMIT,
  MIN_CATALOG,
  createRecent,
  createSearchRunner,
  programmeQuery,
  searchProgrammes,
  type Outcome,
  type ProgrammeResult,
} from './model';
import { strings } from './strings';

const FIELD = 'search-field';
const SIDE = 'search-side';
const GRID = 'search-t';
const RECENT = 'search-r';

/** Recent searches, kept in kv: the profile in use's own (read again when the screen opens for another profile). */
const recent = createRecent(platform.kv, () => recentKey(profiles.getState().current));

/** The last answer, so Back from a title shows the same grid at once (and the saved focus finds its cell). Another
 *  profile starts without it. */
/** What a query found in the catalog: titles, and people with what they are known for (as ARVIO). */
type Found = { titles: Title[]; people: PersonHit[] };
let lastResult: { catalog: Catalog; q: string; found: Found } | undefined;
profiles.subscribe((s, was) => {
  if (s.current !== was.current) lastResult = undefined;
});

interface Saved {
  q: string;
  focus?: string;
}

type Programmes = { onNow: ProgrammeResult[]; later: ProgrammeResult[] };
type Section = 'ch' | 'now' | 'later' | 'g';

/** What shows while the field is empty: the trending titles Home loaded (loaded here when Home has not yet). */
function useTrending(catalog: Catalog, active: boolean): readonly Title[] {
  const [titles, setTitles] = useState<readonly Title[]>(() => fromHome(catalog));
  useEffect(() => {
    if (!active) return undefined;
    const known = fromHome(catalog);
    if (known.length) {
      setTitles(known);
      return undefined;
    }
    const row = catalog.rows()[0];
    if (!row) return undefined;
    const ctl = new AbortController();
    row.load(1, ctl.signal).then(
      (x) => {
        if (!ctl.signal.aborted) setTitles(x.slice(0, TRENDING));
      },
      () => undefined,
    );
    return () => ctl.abort();
  }, [catalog, active]);
  return titles;
}
const TRENDING = 18;
function fromHome(catalog: Catalog): readonly Title[] {
  const rows = cachedRows(catalog);
  for (const r of catalog.rows()) {
    const d = rows[r.id];
    if (d && d.titles.length) return d.titles.slice(0, TRENDING);
  }
  return NONE;
}

// ── Pieces ──

const styles = themed((u) => {
  const s = u.stacked;
  const caption = u.type.caption.lineHeight as number;
  const lineH = s ? 60 : u.px(96);
  // Phones: the columns fill the width.
  const cols = s ? Math.max(1, Math.floor((u.width - 32 + u.gap) / (u.poster.width + u.gap))) : 0;
  const cellW = s ? Math.floor((u.width - 32 - (cols - 1) * u.gap) / cols) : u.poster.width;
  const cell: Size = { width: cellW, height: Math.round(cellW * 1.5) };
  return {
    cols,
    cell,
    gridRow: cell.height + (s ? 6 : u.px(12)) + caption * 2 + u.ring + u.ringGap + u.lift + (s ? 16 : u.px(28)),
    side: u.px(640),
    inset: s ? 16 : u.ring + u.ringGap + u.px(12),
    top: s ? 16 : u.px(72),
    head: { marginTop: s ? 12 : u.px(24), marginBottom: s ? 6 : u.px(12) },
    note: { marginTop: s ? 4 : u.px(8), marginBottom: s ? 12 : u.px(16) },
    line: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      minHeight: lineH,
      paddingHorizontal: s ? 8 : u.px(16),
      borderRadius: u.radius.panel,
      marginBottom: s ? 2 : u.px(6),
    },
    logo: { width: Math.round((lineH * 0.7 * 16) / 9), height: Math.round(lineH * 0.7) },
    gap: s ? 12 : u.px(20),
    recent: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      height: u.button,
      paddingHorizontal: s ? 8 : u.px(16),
      borderRadius: u.radius.panel,
      marginBottom: s ? 2 : u.px(6),
    },
  };
});

/** A poster in the grid with its name, year and kind under it. */
const PosterCell = memo(function PosterCell({
  title,
  focused,
  u,
  kind,
  size,
}: {
  title: Title;
  focused: boolean;
  u: Ui;
  kind: string;
  size: Size;
}): ReactElement {
  return (
    <Poster name={title.name} image={title.poster} width={size.width} height={size.height} focused={focused}>
      <Text
        variant="caption"
        tone={focused ? 'bone' : 'ash'}
        numberOfLines={1}
        style={{ marginTop: u.stacked ? 6 : u.px(12) }}
      >
        {title.name}
      </Text>
      <View style={{ flexDirection: 'row' }}>
        {title.year ? (
          <Text variant="caption" tone="ash" style={{ marginRight: u.stacked ? 8 : u.px(16) }}>
            {String(title.year)}
          </Text>
        ) : null}
        <Text variant="caption" tone="ash">
          {kind}
        </Text>
      </View>
    </Poster>
  );
});

/** A line of a live section: a logo, then two lines of text. */
function LiveLine({
  id,
  label,
  logo,
  onPress,
  children,
}: {
  id: string;
  label: string;
  logo: { uri: string | undefined; name: string };
  onPress(): void;
  children: ReactNode;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  return (
    <Focusable focusKey={id} ringRadius={u.radius.panel} style={st.line} label={label} onPress={onPress} testID={id}>
      <LogoPlate uri={logo.uri} name={logo.name} {...st.logo} />
      <View style={{ flex: 1, marginLeft: st.gap, paddingVertical: u.stacked ? 6 : u.px(8) }}>{children}</View>
    </Focusable>
  );
}

/** A channel: number and name (with its provider tag), and what is on now. */
const ChannelLine = memo(function ChannelLine({
  row,
  pos,
  guide,
  source,
  onPress,
}: {
  row: LiveRow;
  pos: number;
  guide: SourceLive['guide'];
  /** The source's name, when there are several. */
  source?: string;
  onPress(pos: number): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const now = useNow();
  const nn = nowNextOf(guide, row.channel.id, now);
  const p = nn && nn !== 'loading' && nn.now && nn.now.start <= now && nn.now.end > now ? nn.now : undefined;
  return (
    <LiveLine
      id={`search-ch-${pos}`}
      label={row.channel.name}
      logo={{ uri: row.channel.logo, name: row.channel.name }}
      onPress={() => onPress(pos)}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="body" tone="ash" style={{ marginRight: u.stacked ? 6 : u.px(12) }}>
          {String(row.num)}
        </Text>
        <ChannelName name={row.channel.name} bold />
        {source ? (
          <Text
            variant="caption"
            tone="ash"
            numberOfLines={1}
            style={{ marginLeft: u.stacked ? 6 : u.px(12), flexShrink: 1 }}
          >
            {`· ${source}`}
          </Text>
        ) : null}
      </View>
      {nn === 'loading' ? (
        <LineBar width="50%" />
      ) : p ? (
        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
            {t.nowLine.replace('{title}', p.title)}
          </Text>
          <View style={{ width: u.stacked ? 40 : u.px(80), marginLeft: u.stacked ? 8 : u.px(14) }}>
            <Progress value={progressOf(p, now)} height={2} />
          </View>
        </View>
      ) : null}
    </LiveLine>
  );
});

/** A programme found in a guide: on now (its channel, until when, progress) or later (day and time, its channel). */
function ProgrammeLine({
  r,
  id,
  lt,
  lang,
  onPress,
}: {
  r: ProgrammeResult;
  id: string;
  lt: LiveStrings;
  lang: Lang;
  onPress(): void;
}): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const now = useNow();
  const p = r.programme;
  const near = nearDay(p.start, now);
  const when = `${near ? lt[near] : ''} ${formatTime(p.start, lang)}`.trim();
  return (
    <LiveLine id={id} label={p.title} logo={{ uri: r.row.channel.logo, name: r.row.channel.name }} onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="body" numberOfLines={1} style={{ flexShrink: 1, fontWeight: '600' }}>
          {r.onAir ? p.title : `${when} · ${p.title}`}
        </Text>
        {r.also ? (
          <Text variant="caption" tone="ash" style={{ marginLeft: u.stacked ? 6 : u.px(12) }}>
            {t.also.replace('{n}', String(r.also))}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
          {`${r.row.num} ${channelLabel(r.row.channel).name}${r.onAir ? ` · ${t.until.replace('{time}', formatTime(p.end, lang))}` : ''}`}
        </Text>
        {r.onAir ? (
          <View style={{ width: u.stacked ? 40 : u.px(80), marginLeft: u.stacked ? 8 : u.px(14) }}>
            <Progress value={progressOf(p, now)} height={2} />
          </View>
        ) : null}
      </View>
    </LiveLine>
  );
}

function RecentLine({ q, pos, onPress }: { q: string; pos: number; onPress(q: string): void }): ReactElement {
  const u = useUi();
  const st = styles(u);
  return (
    <Focusable
      focusKey={`${RECENT}-${pos}`}
      ringRadius={u.radius.panel}
      style={st.recent}
      label={q}
      onPress={() => onPress(q)}
      testID={`${RECENT}-${pos}`}
    >
      <View style={{ marginRight: u.stacked ? 12 : u.px(20) }}>
        <Icon name="search" size={u.stacked ? 18 : u.px(28)} color={color.ash} />
      </View>
      <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>
        {q}
      </Text>
    </Focusable>
  );
}

/** One row of posters pulsing in the grid's places while the catalog answers. */
function Skeletons({ u, cols, inset, size }: { u: Ui; cols: number; inset: number; size: Size }): ReactElement {
  const cells: ReactElement[] = [];
  for (let k = 0; k < cols; k++) {
    cells.push(<Skel key={k} w={size.width} h={size.height} r={u.radius.poster} style={{ marginRight: u.gap }} />);
  }
  return (
    <Pulse
      style={{ flexDirection: 'row', paddingLeft: inset, paddingTop: u.ring + u.ringGap + u.lift, overflow: 'hidden' }}
      testID="search-loading"
    >
      {cells}
    </Pulse>
  );
}

// ── Screen ──

export default function Search({ params, saved, save }: ScreenProps<Params, Saved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const st = styles(u);
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const pt = useStrings(playStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const recents = useStore(recent, (s) => s.list);
  useEffect(() => {
    void recent.load();
  }, []);

  // ── Query: `text` is the field, `query` what was searched (after the rest) ──
  const start = saved?.q ?? (typeof params.q === 'string' ? params.q : '');
  const [text, setText] = useState(start);
  const textNow = useRef(text);
  textNow.current = text;
  const [query, setQuery] = useState(() => start.trim());
  const [result, setResult] = useState<{ q: string; outcome: Outcome<Found> } | undefined>(() =>
    lastResult && lastResult.catalog === catalog && lastResult.q === start.trim()
      ? { q: lastResult.q, outcome: { value: lastResult.found } }
      : undefined,
  );
  const runner = useMemo(
    () =>
      createSearchRunner<Found>({
        // One request: people come from the same answer as the titles.
        run: (q, signal) =>
          q.length < MIN_CATALOG
            ? Promise.resolve({ titles: [], people: [] })
            : Promise.all([catalog.search(q, signal), catalog.searchPeople(q, signal).catch(() => [])]).then(
                ([titles, people]) => ({ titles, people }),
              ),
        onQuery: setQuery,
        onResult: (q, outcome) => {
          if ('value' in outcome) lastResult = { catalog, q, found: outcome.value };
          setResult({ q, outcome });
        },
      }),
    [catalog],
  );

  // ── Sections: phones show 3 lines each, wide screens 6 (categories 5); "Show all" opens one in place ──
  const [open, setOpen] = useState<Partial<Record<Section, true>>>({});
  const cap = (s: Section): number => (open[s] ? Infinity : s === 'g' ? (u.stacked ? 3 : 5) : u.stacked ? 3 : 6);

  // ── Live: channels, categories and the guides, once a query needs them ──
  const none = !useSources((s) => s.entries.some((e) => e.enabled && playable(e)));
  useEffect(() => {
    if (query && !none) startLive();
  }, [query, none]);
  const live = useLive();
  const liveNow = useRef(live);
  liveNow.current = live;
  const [progs, setProgs] = useState<{ q: string; outcome: Outcome<Programmes> } | undefined>(undefined);
  const progRunner = useMemo(
    () =>
      createSearchRunner<Programmes>({
        run: (q, signal) =>
          programmeQuery(q)
            ? searchProgrammes(liveNow.current.data.sources, liveNow.current.all, q, nowSec(), signal)
            : Promise.resolve({ onNow: [], later: [] }),
        onQuery: () => undefined,
        onResult: (q, outcome) => setProgs({ q, outcome }),
      }),
    [],
  );
  // The guides changed (one arrived, a sync): the programmes are searched again.
  const guides = live.data.sources.map((d) => (d.guide === undefined ? 'u' : d.guide ? 'g' : 'n')).join('');
  useEffect(() => {
    const q = textNow.current.trim();
    if (q) progRunner.now(q);
  }, [guides, live.all, progRunner]);
  useEffect(() => {
    const q = textNow.current.trim();
    if (q && !(lastResult && lastResult.catalog === catalog && lastResult.q === q)) runner.now(q);
    return () => runner.dispose();
  }, [runner, catalog]);
  useEffect(() => () => progRunner.dispose(), [progRunner]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
      progRunner.input(v);
      setOpen({});
    },
    [runner, progRunner],
  );
  const search = useCallback(
    (q: string) => {
      if (!q) return;
      recent.add(q);
      runner.now(q);
      progRunner.now(q);
    },
    [runner, progRunner],
  );
  const onSubmit = useCallback(() => search(textNow.current.trim()), [search]);
  // A phrase spoken, or typed on a phone, is searched at once, as if typed here and submitted.
  const searchNow = useCallback(
    (q: string) => {
      onChangeText(q);
      search(q.trim());
    },
    [onChangeText, search],
  );

  // ── Results ──
  const shown = result && 'value' in result.outcome ? result.outcome.value : undefined;
  const current = !!result && result.q === query;
  const trending = useTrending(catalog, !query);
  const titles: readonly Title[] = !query ? trending : query.length >= MIN_CATALOG && shown ? shown.titles : NONE;
  const people: readonly PersonHit[] = query && query.length >= MIN_CATALOG && shown ? shown.people : NO_PEOPLE;
  const failed = current && !!result && 'failed' in result.outcome;
  const loading = query.length >= MIN_CATALOG && !current;
  // The grid that replaces the skeleton fades in; one shown again (Back) is there at once.
  const skeleton = useRef(false);
  if (loading) skeleton.current = true;
  const channels = useMemo(
    () => (query && live.data.loaded ? matchChannels(live.all.rows, query, CHANNEL_LIMIT) : []),
    [live.data.loaded, live.all, query],
  );
  const categories = useMemo(
    () =>
      query
        ? matchGroups(
            live.rail.filter((e) => e.kind === 'group'),
            query,
          )
        : [],
    [live.rail, query],
  );
  const withGuide = live.data.sources.some((d) => d.guide !== null);
  const guideAsked = !!query && programmeQuery(query) && withGuide && !none;
  const progsNow = progs && progs.q === query && 'value' in progs.outcome ? progs.outcome.value : undefined;
  const searchingGuide = guideAsked && (!progsNow || !live.data.loaded);
  const onNow = guideAsked && progsNow ? progsNow.onNow : [];
  const later = guideAsked && progsNow ? progsNow.later : [];
  const liveDone = none || (live.data.loaded && !searchingGuide);
  const titlesDone = query.length < MIN_CATALOG || current;
  const nothing =
    !!query &&
    liveDone &&
    titlesDone &&
    !failed &&
    !channels.length &&
    !categories.length &&
    !onNow.length &&
    !later.length &&
    !titles.length &&
    !people.length;

  // ── Focus ──
  const gridFocus = useMemo(() => createListFocus(GRID), []);
  const back = saved?.focus;
  const backPos = back && back.indexOf(`${GRID}-`) === 0 ? Number(back.slice(GRID.length + 1)) : -1;
  // The side column's ScrollPage centres the focused line only once it knows its own height.
  const [laid, setLaid] = useState(u.stacked);
  useInitialFocus(backPos >= 0 ? undefined : (back ?? FIELD), laid);
  const restored = useRef(backPos < 0);
  useEffect(() => {
    if (restored.current || !titles.length) return;
    restored.current = true;
    gridFocus.want(Math.min(backPos, titles.length - 1));
  }, [titles, gridFocus, backPos]);
  // What had the focus went away with the results: the nearest thing that is still there.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      const cur = getCurrentFocusKey();
      if (!cur || doesFocusableExist(cur) || (cur !== SCREEN_FOCUS && cur.indexOf('search-') !== 0)) return;
      const n = Number(cur.slice(cur.lastIndexOf('-') + 1));
      const prefix = cur.slice(0, cur.lastIndexOf('-'));
      if (prefix === GRID && titles.length) gridFocus.want(Math.min(n, titles.length - 1));
      else if (n > 0 && doesFocusableExist(`${prefix}-0`)) {
        let k = n - 1;
        while (k > 0 && !doesFocusableExist(`${prefix}-${k}`)) k--;
        void setFocus(`${prefix}-${k}`);
      } else void setFocus(FIELD);
    });
    return () => cancelAnimationFrame(raf);
  }, [titles, channels, onNow, later, categories, recents, gridFocus]);
  // A recent search was picked: its first result takes the focus when it comes.
  const jump = useRef(false);
  useEffect(() => {
    if (!jump.current || !current) return;
    jump.current = false;
    if (channels.length) void setFocus('search-ch-0');
    else if (titles.length) gridFocus.want(0);
  }, [current, titles, channels, gridFocus]);

  // ── Actions ──
  const leave = useCallback(() => {
    const focus = getCurrentFocusKey();
    save({ q: textNow.current, ...(focus && focus.indexOf('search-') === 0 ? { focus } : {}) });
  }, [save]);
  const latest = useRef({ query, channels, people });
  latest.current = { query, channels, people };
  const showTitle = useCallback(
    (title: Title) => {
      recent.add(latest.current.query);
      leave();
      openTitle(title);
      nav.push('title', { id: title.id });
    },
    [leave],
  );
  /** Full screen: Search has no preview. */
  const playRow = useCallback(
    (row: LiveRow, list: readonly LiveRow[], catchup?: Programme) => {
      recent.add(latest.current.query);
      leave();
      nav.push('player');
      void player.playChannel(row.source, row.channel, { zap: list, catchup }).then((out) => {
        if (!out.ok && 'message' in out && nav.top().screen === 'search') toast(pt[out.message], 'error');
      });
    },
    [leave, pt],
  );
  const playChannel = useCallback(
    (pos: number) => {
      const list = latest.current.channels.map((m) => m.row);
      const row = list[pos];
      if (row) playRow(row, list);
    },
    [playRow],
  );
  const [schedule, setSchedule] = useState<ProgrammeResult | undefined>(undefined);
  const openCategory = (e: RailEntry): void => {
    recent.add(latest.current.query);
    liveChoice.setState({ railId: e.id });
    nav.reset('tv', { cat: e.id });
  };
  const pickRecent = useCallback(
    (q: string) => {
      jump.current = true;
      setText(q);
      runner.now(q);
      progRunner.now(q);
    },
    [runner, progRunner],
  );
  const onPressCell = useCallback((title: Title) => showTitle(title), [showTitle]);
  const onPressPerson = useCallback(
    (rowId: string, pos: number) => {
      const p = latest.current.people.find((x) => `person-${x.id}` === rowId);
      const title = p?.knownFor[pos];
      if (title) showTitle(title);
    },
    [showTitle],
  );
  const noop = useCallback(() => undefined, []);
  // People the query names (as ARVIO): a row each of what they are known for, after the titles.
  const peopleRows = people.length ? (
    <View testID="search-people">
      {people.map((p) => (
        <Row
          key={p.id}
          id={`person-${p.id}`}
          focusPrefix={`search-person-${p.id}`}
          title={p.name}
          shape="poster"
          items={personCards(p)}
          inset={st.inset}
          mounted
          images
          onFocusItem={noop}
          onPressItem={onPressPerson}
        />
      ))}
    </View>
  ) : undefined;
  const renderCell = useCallback(
    ({ item, focused }: GridCellArgs<Title>) => (
      <PosterCell
        title={item}
        focused={focused}
        u={u}
        size={st.cell}
        kind={item.type === 'series' ? t.series : t.movie}
      />
    ),
    [u, st, t],
  );
  const onExit = useCallback(
    (dir: 'up' | 'down' | 'left' | 'right') => {
      if (u.stacked) return false;
      if (dir === 'left') void setFocus(SIDE);
      else if (dir === 'up') void setFocus(FIELD);
      else if (dir === 'down' && latest.current.people[0]) void setFocus(`row-person-${latest.current.people[0].id}`);
      // Right and Down at the edge: stay.
      return true;
    },
    [u.stacked],
  );

  // ── Layout ──
  const pushed = usePushed() && !u.tv;
  const title = (
    <Text
      variant="title"
      numberOfLines={1}
      accessibilityRole="header"
      style={pushed ? { flex: 1 } : { marginBottom: u.stacked ? 12 : u.px(24) }}
      testID="search-title"
    >
      {t.title}
    </Text>
  );
  const heading = pushed ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: u.stacked ? 12 : u.px(24) }}>
      <View style={{ marginRight: u.stacked ? 8 : u.px(24) }}>
        <BackButton />
      </View>
      {title}
    </View>
  ) : (
    title
  );
  const field = (
    <TextField
      label={t.title}
      hideLabel
      value={text}
      onChangeText={onChangeText}
      placeholder={t.placeholder}
      focusKey={FIELD}
      testID="search-input"
      onSubmit={onSubmit}
      onVoice={searchNow}
    />
  );
  // Android TV: the query typed on a phone is searched as if submitted here.
  const phone = platform.phoneInput ? (
    <View style={{ flexDirection: 'row', marginBottom: u.px(24) }}>
      <PhoneInput
        title={t.title}
        fields={[{ id: 'q', label: t.placeholder }]}
        onValues={(v) => {
          const q = (v.q ?? '').trim();
          if (q) searchNow(q);
        }}
        focusKey="search-phone"
      />
    </View>
  ) : null;
  const recentList = recents.length ? (
    <View testID="search-recent">
      <Text variant="heading" accessibilityRole="header" style={st.head}>
        {t.recent}
      </Text>
      {recents.map((q, i) => (
        <RecentLine key={q} q={q} pos={i} onPress={pickRecent} />
      ))}
      <View style={{ flexDirection: 'row', marginTop: u.stacked ? 12 : u.px(24) }}>
        <Button
          label={t.clearRecent}
          focusKey="search-clear"
          onPress={() => {
            recent.clear();
            void setFocus(FIELD);
          }}
          testID="search-clear"
        />
      </View>
    </View>
  ) : null;
  const many = live.data.sources.length > 1;
  const guideOf = (row: LiveRow): SourceLive['guide'] =>
    live.data.sources.find((d) => d.source === row.source)?.guide ?? null;
  const more = (s: Section, n: number): ReactElement | null =>
    n > cap(s) ? (
      <Focusable
        focusKey={`search-${s}-more`}
        testID={`search-${s === 'now' ? 'onnow' : s}-more`}
        ringRadius={u.radius.panel}
        style={[st.recent, { marginBottom: u.stacked ? 4 : u.px(8) }]}
        onPress={() => setOpen((o) => ({ ...o, [s]: true }))}
      >
        <Text variant="body" tone="ash">
          {t.showAll.replace('{n}', String(n))}
        </Text>
      </Focusable>
    ) : null;
  const head = (label: string): ReactElement => (
    <Text variant="heading" accessibilityRole="header" style={st.head}>
      {label}
    </Text>
  );
  const channelSection = channels.length ? (
    <View key="ch" testID="search-channels">
      {head(t.channels)}
      {channels.slice(0, cap('ch')).map((m, i) => (
        <ChannelLine
          key={m.row.key}
          row={m.row}
          pos={i}
          guide={guideOf(m.row)}
          {...(many ? { source: m.row.source.entry.name } : {})}
          onPress={playChannel}
        />
      ))}
      {more('ch', channels.length)}
    </View>
  ) : null;
  const nowSection = searchingGuide ? (
    <View key="now" testID="search-onnow">
      {head(t.onNow)}
      <Text variant="body" tone="ash">
        {t.searchingGuide}
      </Text>
      <LineBar width="80%" />
      <LineBar width="60%" />
    </View>
  ) : onNow.length ? (
    <View key="now" testID="search-onnow">
      {head(t.onNow)}
      {onNow.slice(0, cap('now')).map((r, i) => (
        <ProgrammeLine
          key={`${r.row.key}|${r.programme.start}`}
          r={r}
          id={`search-now-${i}`}
          lt={lt}
          lang={lang}
          onPress={() =>
            playRow(
              r.row,
              onNow.map((x) => x.row),
            )
          }
        />
      ))}
      {more('now', onNow.length)}
    </View>
  ) : null;
  const laterSection =
    !searchingGuide && later.length ? (
      <View key="later" testID="search-later">
        {head(t.later)}
        {later.slice(0, cap('later')).map((r, i) => (
          <ProgrammeLine
            key={`${r.row.key}|${r.programme.start}`}
            r={r}
            id={`search-later-${i}`}
            lt={lt}
            lang={lang}
            onPress={() => setSchedule(r)}
          />
        ))}
        {more('later', later.length)}
      </View>
    ) : null;
  const categorySection = categories.length ? (
    <View key="g" testID="search-categories">
      {head(t.categories)}
      {categories.slice(0, cap('g')).map((e, i) => (
        <Focusable
          key={e.id}
          focusKey={`search-g-${i}`}
          testID={`search-g-${i}`}
          ringRadius={u.radius.panel}
          style={st.recent}
          label={e.label}
          onPress={() => openCategory(e)}
        >
          <Text variant="body" numberOfLines={1} style={{ flex: 1 }}>{`▸ ${e.label}`}</Text>
          <Text variant="caption" tone="ash">
            {plural(e.count, lang, t.channelCount)}
          </Text>
        </Focusable>
      ))}
      {more('g', categories.length)}
    </View>
  ) : null;
  // Channels first when one is a sure hit (its number or its name); else the programmes first.
  const sure = !!channels.length && channels[0]!.rank <= 1;
  const sections = sure
    ? [channelSection, nowSection, laterSection, categorySection]
    : [nowSection, laterSection, channelSection, categorySection];
  const titleNote = nothing ? t.noResults.replace('{q}', query) : failed ? t.catalogDown : undefined;
  const titleHead = !query
    ? titles.length
      ? t.trending
      : t.hint
    : query.length >= MIN_CATALOG && !nothing && !failed && (titles.length || loading)
      ? t.titles
      : undefined;
  const retry = failed ? (
    <View style={{ flexDirection: 'row', marginBottom: st.gap }}>
      <Button label={t.retry} focusKey="search-retry" testID="search-retry" onPress={() => runner.now(query)} />
    </View>
  ) : null;
  const scheduleSheet = schedule ? (
    <Schedule
      row={schedule.row}
      guide={guideOf(schedule.row)}
      at={schedule.programme.start}
      playing={false}
      onWatch={(row, catchup) => {
        setSchedule(undefined);
        playRow(row, [row], catchup);
      }}
      onClose={() => setSchedule(undefined)}
    />
  ) : null;

  if (u.stacked) {
    const cols = st.cols;
    const pad = { paddingHorizontal: u.gutter };
    const header = (
      <View style={{ paddingTop: frame.top + st.top }}>
        <View style={pad}>
          {heading}
          {field}
        </View>
        {!query ? (
          <View style={pad}>
            {recentList}
            <Text
              variant={titles.length ? 'heading' : 'body'}
              tone={titles.length ? 'bone' : 'ash'}
              accessibilityRole="header"
              style={st.head}
            >
              {titleHead}
            </Text>
          </View>
        ) : (
          <View style={pad}>
            {sections}
            {titleNote ? (
              <Text variant="body" tone="ash" style={st.note} testID="search-note">
                {titleNote}
              </Text>
            ) : null}
            {retry}
            {titleHead ? head(titleHead) : null}
            {loading && !titles.length ? <Skeletons u={u} cols={cols} inset={0} size={st.cell} /> : null}
          </View>
        )}
      </View>
    );
    return (
      <View style={{ flex: 1, paddingBottom: frame.bottom }} testID="screen-search">
        <PosterGrid
          items={titles}
          cols={cols}
          cellWidth={st.cell.width}
          rowHeight={st.gridRow}
          focus={gridFocus}
          inset={st.inset}
          renderCell={renderCell}
          imageOf={posterOf}
          onPress={onPressCell}
          onExit={onExit}
          header={header}
          {...(peopleRows ? { footer: peopleRows } : {})}
          testID="search-grid"
        />
        {scheduleSheet}
      </View>
    );
  }

  const areaW = u.width - frame.rail - st.side;
  const cols = Math.max(1, Math.floor((areaW - st.inset - u.gutter + u.gap) / (u.poster.width + u.gap)));
  return (
    <View
      style={{ flex: 1, flexDirection: 'row', paddingTop: frame.top + st.top, paddingBottom: frame.bottom }}
      testID="screen-search"
    >
      <FocusGroup focusKey={SIDE} style={{ width: st.side }}>
        <View
          style={{ flex: 1 }}
          onLayout={() => {
            if (!laid) setLaid(true);
          }}
        >
          <ScrollPage
            contentStyle={{
              paddingLeft: u.gutter,
              paddingRight: u.px(24),
              paddingBottom: u.px(48),
            }}
          >
            {heading}
            {field}
            {phone}
            {!query ? recentList : sections}
          </ScrollPage>
        </View>
      </FocusGroup>
      <View style={{ flex: 1 }}>
        {/* Lines up with the heading. */}
        <View style={{ paddingTop: ringRoom(u), paddingLeft: st.inset }}>
          {titleHead ? (
            <Text
              variant="heading"
              tone={query || titles.length ? 'bone' : 'ash'}
              accessibilityRole="header"
              style={st.head}
            >
              {titleHead}
            </Text>
          ) : null}
          {titleNote ? (
            <Text variant="body" tone="ash" style={st.note} testID="search-note">
              {titleNote}
            </Text>
          ) : null}
          {retry}
        </View>
        {loading && !titles.length ? <Skeletons u={u} cols={cols} inset={st.inset} size={st.cell} /> : null}
        {titles.length || people.length ? (
          <FadeIn on={skeleton.current}>
            <PosterGrid
              items={titles}
              cols={cols}
              cellWidth={u.poster.width}
              rowHeight={st.gridRow}
              focus={gridFocus}
              inset={st.inset}
              renderCell={renderCell}
              imageOf={posterOf}
              onPress={onPressCell}
              onExit={onExit}
              {...(peopleRows ? { footer: peopleRows } : {})}
              testID="search-grid"
            />
          </FadeIn>
        ) : null}
      </View>
      {scheduleSheet}
    </View>
  );
}

const NONE: readonly Title[] = [];
const NO_PEOPLE: readonly PersonHit[] = [];

/** A person's cards (kept per person: rows are memoized on their items). */
const cardsOf = new WeakMap<PersonHit, CardItem[]>();
function personCards(p: PersonHit): CardItem[] {
  let out = cardsOf.get(p);
  if (!out) {
    out = p.knownFor.map((x) => ({ id: x.id, title: x.name, ...(x.poster ? { image: x.poster } : {}) }));
    cardsOf.set(p, out);
  }
  return out;
}
