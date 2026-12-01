// Search: one text field; titles from the catalog as a poster grid (OK opens the title page) and the live channels of
// the user's sources whose name matches (OK plays). Typing waits 300 ms of rest; a new query aborts the previous one.
// An empty field shows the recent searches. Wide screens: the field, the recent searches and the channels in a column on
// the left, the grid on the right. Phones: one page that scrolls, channels as a row.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { useStore } from 'zustand';
import type { Catalog, Title } from '@monktv/catalog';
import { platform } from '../../platform';
import { useStrings } from '../../i18n';
import { nav, type Params } from '../../nav';
import { player, usePlay } from '../../play';
import { cachedRows } from '../home/cache';
import { channelKey, useCatalog, useSettings, useSources } from '../../state';
import { startLive, useLiveData } from '../live/data';
import {
  Button,
  FocusGroup,
  Focusable,
  Icon,
  Img,
  Poster,
  PosterGrid,
  Row,
  ScrollPage,
  Text,
  TextField,
  color,
  createListFocus,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  themed,
  useUi,
  type CardItem,
  type GridCellArgs,
  type Size,
  type Ui,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import {
  MIN_CATALOG,
  createRecent,
  createSearchRunner,
  indexChannels,
  matchChannels,
  type ChannelHit,
  type IndexedChannel,
  type Outcome,
} from './model';
import { strings } from './strings';

const FIELD = 'search-field';
const SIDE = 'search-side';
const GRID = 'search-t';
const CH = 'search-ch';
const RECENT = 'search-r';

/** Recent searches, kept in kv. */
const recent = createRecent(platform.kv);

/** The last answer, so Back from a title shows the same grid at once (and the saved focus finds its cell). */
let lastResult: { catalog: Catalog; q: string; titles: Title[] } | undefined;

interface Saved {
  q: string;
  focus?: string;
}

// ── Channels of the enabled sources: the same data Live and the Guide show (loaded once, current after each sync) ──

/** Undefined while loading; `none` when no source is enabled. Loads only once a query needs it. */
function useChannelIndex(active: boolean): { list: readonly IndexedChannel[] | undefined; none: boolean } {
  const none = !useSources((s) => s.entries.some((e) => e.enabled));
  const adult = useSettings((s) => s.showAdult);
  const data = useLiveData();
  useEffect(() => {
    if (active && !none) startLive();
  }, [active, none]);
  const list = useMemo(() => {
    if (!data.loaded) return undefined;
    let all: IndexedChannel[] = [];
    for (const d of data.sources) all = all.concat(indexChannels(d.source, d.channels, adult));
    return all;
  }, [data, adult]);
  return { list: none ? [] : list, none };
}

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
  const chH = s ? 56 : u.px(88);
  // Phones: the columns fill the width.
  const cols = s ? Math.max(1, Math.floor((u.width - 32 + u.gap) / (u.poster.width + u.gap))) : 0;
  const cellW = s ? Math.floor((u.width - 32 - (cols - 1) * u.gap) / cols) : u.poster.width;
  const cell: Size = { width: cellW, height: Math.round(cellW * 1.5) };
  return {
    cols,
    cell,
    gridRow: cell.height + (s ? 6 : u.px(12)) + caption * 2 + u.ring + u.ringGap + u.lift + (s ? 16 : u.px(28)),
    side: u.px(600),
    inset: s ? 16 : u.ring + u.ringGap + u.px(12),
    top: s ? 16 : u.px(72),
    head: { marginBottom: s ? 8 : u.px(16) },
    note: { marginTop: s ? 4 : u.px(8), marginBottom: s ? 12 : u.px(16) },
    line: {
      flexDirection: 'row' as const,
      alignItems: 'center' as const,
      height: chH,
      paddingHorizontal: s ? 8 : u.px(16),
      borderRadius: u.radius.panel,
      marginBottom: s ? 4 : u.px(8),
    },
    logo: {
      width: Math.round((chH * 0.8 * 16) / 9),
      height: Math.round(chH * 0.8),
      borderRadius: u.radius.poster,
      backgroundColor: color.stone,
      alignItems: 'center' as const,
      justifyContent: 'center' as const,
      overflow: 'hidden' as const,
      marginRight: s ? 12 : u.px(20),
    },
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

const ChannelLine = memo(function ChannelLine({
  hit,
  pos,
  onPress,
}: {
  hit: ChannelHit;
  pos: number;
  onPress(pos: number): void;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  const { channel } = hit;
  return (
    <Focusable
      focusKey={`${CH}-${pos}`}
      ringRadius={u.radius.panel}
      style={st.line}
      label={channel.name}
      onPress={() => onPress(pos)}
      testID={`${CH}-${pos}`}
    >
      <View style={st.logo}>
        {channel.logo ? (
          <Img uri={channel.logo} width={st.logo.width * 0.8} height={st.logo.height * 0.8} fit="contain" />
        ) : (
          <Text variant="caption" tone="ash" numberOfLines={1}>
            {channel.number !== undefined ? String(channel.number) : ''}
          </Text>
        )}
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="body" numberOfLines={1}>
          {channel.name}
        </Text>
        <View style={{ flexDirection: 'row' }}>
          {channel.number !== undefined ? (
            <Text variant="caption" tone="ash" style={{ marginRight: u.stacked ? 8 : u.px(16) }}>
              {String(channel.number)}
            </Text>
          ) : null}
          <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>
            {hit.source.entry.name}
          </Text>
        </View>
      </View>
    </Focusable>
  );
});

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

function Skeletons({ u, cols, inset, size }: { u: Ui; cols: number; inset: number; size: Size }): ReactElement {
  const cells: ReactElement[] = [];
  for (let k = 0; k < cols; k++) {
    cells.push(
      <View
        key={k}
        style={{
          width: size.width,
          height: size.height,
          marginRight: u.gap,
          borderRadius: u.radius.poster,
          backgroundColor: color.stone,
        }}
      />,
    );
  }
  return (
    <View
      style={{ flexDirection: 'row', paddingLeft: inset, paddingTop: u.ring + u.ringGap + u.lift, overflow: 'hidden' }}
      testID="search-loading"
    >
      {cells}
    </View>
  );
}

// ── Screen ──

export default function Search({ params, saved, save }: ScreenProps<Params, Saved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const st = styles(u);
  const t = useStrings(strings);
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
  const [result, setResult] = useState<{ q: string; outcome: Outcome<Title[]> } | undefined>(() =>
    lastResult && lastResult.catalog === catalog && lastResult.q === start.trim()
      ? { q: lastResult.q, outcome: { value: lastResult.titles } }
      : undefined,
  );
  const runner = useMemo(
    () =>
      createSearchRunner<Title[]>({
        run: (q, signal) => (q.length < MIN_CATALOG ? Promise.resolve([]) : catalog.search(q, signal)),
        onQuery: setQuery,
        onResult: (q, outcome) => {
          if ('value' in outcome) lastResult = { catalog, q, titles: outcome.value };
          setResult({ q, outcome });
        },
      }),
    [catalog],
  );
  useEffect(() => {
    const q = textNow.current.trim();
    if (q && !(lastResult && lastResult.catalog === catalog && lastResult.q === q)) runner.now(q);
    return () => runner.dispose();
  }, [runner, catalog]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
    },
    [runner],
  );
  const onSubmit = useCallback(() => {
    const q = textNow.current.trim();
    if (!q) return;
    recent.add(q);
    runner.now(q);
  }, [runner]);

  // ── Results ──
  const shown = result && 'value' in result.outcome ? result.outcome.value : undefined;
  const current = !!result && result.q === query;
  const trending = useTrending(catalog, !query);
  const titles: readonly Title[] = !query ? trending : query.length >= MIN_CATALOG && shown ? shown : NONE;
  const failed = current && !!result && 'failed' in result.outcome;
  const loading = query.length >= MIN_CATALOG && !current;
  const channels = useChannelIndex(query.length > 0);
  const hits = useMemo(
    () => (channels.list && query ? matchChannels(channels.list, query) : []),
    [channels.list, query],
  );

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
      if (cur.indexOf(`${GRID}-`) === 0 && titles.length) gridFocus.want(Math.min(n, titles.length - 1));
      else if (cur.indexOf(`${CH}-`) === 0 && hits.length) void setFocus(`${CH}-${Math.min(n, hits.length - 1)}`);
      else if (cur.indexOf(`${RECENT}-`) === 0 && recents.length)
        void setFocus(`${RECENT}-${Math.min(n, recents.length - 1)}`);
      else void setFocus(FIELD);
    });
    return () => cancelAnimationFrame(raf);
  }, [titles, hits, recents, gridFocus]);
  // A recent search was picked: its first result takes the focus when it comes.
  const jump = useRef(false);
  useEffect(() => {
    if (!jump.current || !current) return;
    jump.current = false;
    if (titles.length) gridFocus.want(0);
    else if (hits.length) void setFocus(`${CH}-0`);
  }, [current, titles, hits, gridFocus]);

  // ── Actions ──
  const leave = useCallback(() => {
    const focus = getCurrentFocusKey();
    save({ q: textNow.current, ...(focus && focus.indexOf('search-') === 0 ? { focus } : {}) });
  }, [save]);
  const latest = useRef({ query, hits });
  latest.current = { query, hits };
  const openTitle = useCallback(
    (title: Title) => {
      recent.add(latest.current.query);
      leave();
      nav.push('title', { id: title.id });
    },
    [leave],
  );
  const play = useCallback(
    (pos: number) => {
      const { query: q, hits: list } = latest.current;
      const hit = list[pos];
      if (!hit) return;
      recent.add(q);
      leave();
      player.setZapList(list);
      nav.push('player');
      void player.playChannel(hit.source, hit.channel);
    },
    [leave],
  );
  const pickRecent = useCallback(
    (q: string) => {
      jump.current = true;
      setText(q);
      runner.now(q);
    },
    [runner],
  );
  const onPressCell = useCallback((title: Title) => openTitle(title), [openTitle]);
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
      // Right and Down at the edge: stay.
      return true;
    },
    [u.stacked],
  );

  // ── Layout ──
  const field = (
    <TextField
      label={t.field}
      value={text}
      onChangeText={onChangeText}
      placeholder={t.placeholder}
      focusKey={FIELD}
      testID="search-input"
      onSubmit={onSubmit}
    />
  );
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
  const channelNote = !channels.list ? t.loadingChannels : !hits.length ? t.noChannels : undefined;
  const playingKey = usePlay((s) =>
    s.playing && s.playing.kind === 'channel' && !s.playing.catchup ? s.playing.userKey : undefined,
  );
  const titleNote =
    query.length < MIN_CATALOG
      ? t.short
      : failed
        ? t.failed
        : current && !titles.length
          ? t.noResults.replace('{q}', query)
          : undefined;

  if (u.stacked) {
    const chItems = hits.map((h, i): CardItem => ({
      id: `${i}`,
      title: h.channel.name,
      logo: true,
      ...(channelKey(h.source.entry.id, h.channel.id) === playingKey ? { badge: t.live } : {}),
      ...(h.channel.logo ? { image: h.channel.logo } : {}),
    }));
    const cols = st.cols;
    const pad = { paddingHorizontal: u.gutter };
    const header = (
      <View style={{ paddingTop: frame.top + st.top }}>
        <View style={pad}>{field}</View>
        {!query ? (
          <View style={pad}>
            {recentList}
            {titles.length ? (
              <Text variant="heading" accessibilityRole="header" style={[st.head, { marginTop: 16 }]}>
                {t.trending}
              </Text>
            ) : (
              <Text variant="body" tone="ash">
                {t.hint}
              </Text>
            )}
          </View>
        ) : (
          <>
            {hits.length ? (
              <Row
                id="search-channels"
                focusPrefix={CH}
                title={t.channels}
                shape="wide"
                items={chItems}
                mounted
                images
                inset={u.gutter}
                onFocusItem={noop}
                onPressItem={(_r, pos) => play(pos)}
              />
            ) : null}
            <Text variant="heading" accessibilityRole="header" style={[pad, { marginTop: u.stacked ? 8 : 0 }]}>
              {t.titles}
            </Text>
            {titleNote ? (
              <Text variant="body" tone="ash" style={[pad, st.note]} testID="search-note">
                {titleNote}
              </Text>
            ) : null}
            {loading && !titles.length ? <Skeletons u={u} cols={cols} inset={st.inset} size={st.cell} /> : null}
          </>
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
          onPress={onPressCell}
          onExit={onExit}
          header={header}
          testID="search-grid"
        />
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
              paddingTop: u.ring + u.ringGap + u.lift,
              paddingBottom: u.px(48),
            }}
          >
            {field}
            {!query ? (
              recentList
            ) : // No source: no channels to search, nothing to say here (Settings is where sources are added).
            channels.none ? null : (
              <View testID="search-channels">
                <Text variant="heading" accessibilityRole="header" style={st.head}>
                  {t.channels}
                </Text>
                {channelNote ? (
                  <Text variant="body" tone="ash">
                    {channelNote}
                  </Text>
                ) : null}
                {hits.map((h, i) => (
                  <ChannelLine key={`${h.source.entry.id}:${h.channel.id}`} hit={h} pos={i} onPress={play} />
                ))}
              </View>
            )}
          </ScrollPage>
        </View>
      </FocusGroup>
      <View style={{ flex: 1 }}>
        {/* Lines up with the field's label. */}
        <View style={{ paddingTop: u.ring + u.ringGap + u.lift, paddingLeft: st.inset }}>
          <Text
            variant="heading"
            tone={query || titles.length ? 'bone' : 'ash'}
            accessibilityRole="header"
            style={st.head}
          >
            {query ? t.titles : titles.length ? t.trending : t.hint}
          </Text>
          {query && titleNote ? (
            <Text variant="body" tone="ash" testID="search-note">
              {titleNote}
            </Text>
          ) : null}
        </View>
        {loading && !titles.length ? <Skeletons u={u} cols={cols} inset={st.inset} size={st.cell} /> : null}
        {titles.length ? (
          <PosterGrid
            items={titles}
            cols={cols}
            cellWidth={u.poster.width}
            rowHeight={st.gridRow}
            focus={gridFocus}
            inset={st.inset}
            renderCell={renderCell}
            onPress={onPressCell}
            onExit={onExit}
            testID="search-grid"
          />
        ) : null}
      </View>
    </View>
  );
}

const NONE: readonly Title[] = [];
const noop = (): void => undefined;
