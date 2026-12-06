// Movies and Series (params.type), as ARVIO's service pages: a featured title of the type (the billboard: Play and More
// info; phones swipe through a few; on a TV it follows the focused title at rest, as Home), then a finite set of rows
// (Trending, Popular, New releases or Airing, Top rated, six genres; Cinemeta: its lists and six genres), one page
// each, ending with View all, which opens the grid of that row (Grid.tsx). The header has Filters (TMDB), which opens
// the grid page; searching is Search's, scoped to the type (shell/scope.ts). Back from a title returns to the same card.
// A phone's Browse (no `type`): both pages side by side, a Film | Series switch in their header, a sideways swipe from
// one to the other; each keeps its place. Pulled down from its top, a phone's page opens Search.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Catalog, MediaType, Title, TitleDetail } from '@monktv/catalog';
import { useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, type Params } from '../../nav';
import { player, playStrings } from '../../play';
import { platform } from '../../platform';
import {
  openTitle,
  playable,
  recentHeroes,
  rememberHero,
  sources,
  useCatalog,
  user,
  useUser,
  type ContinueEntry,
} from '../../state';
import {
  Button,
  ChromeButton,
  FocusGroup,
  Row,
  Segmented,
  Text,
  atRest,
  focusScrolls,
  getCurrentFocusKey,
  keyRest,
  motion,
  rowHeight,
  toast,
  useChrome,
  glides,
  type CardItem,
  type SegmentedOption,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { shellStrings } from '../../shell/strings';
import { usePullSearch } from '../../shell/pull';
import { useSearchScope } from '../../shell/scope';
import { Billboard, BillboardArt } from '../home/Billboard';
import { firstRow, heroPages, heroPool, mountedRows, pickHero, shortOverview } from '../home/model';
import { strings as homeStrings } from '../home/strings';
import { pageRows, useGenres, useLists, type PageRow } from './data';
import Grid, { type GridSaved } from './Grid';
import { type ListData } from './model';
import { strings } from './strings';

export default function Browse(props: ScreenProps<Params, unknown>): ReactElement {
  return props.params.grid ? (
    <Grid {...(props as ScreenProps<Params, GridSaved>)} />
  ) : props.params.type ? (
    <Rows {...(props as ScreenProps<Params, RowsSaved>)} />
  ) : (
    <Both {...(props as ScreenProps<Params, BothSaved>)} />
  );
}

/** A phone's Browse: the side shown, and each side's place. */
interface BothSaved {
  side: MediaType;
  movie?: RowsSaved;
  series?: RowsSaved;
}

const SIDES: readonly MediaType[] = ['movie', 'series'];
/** The side last shown: Browse opened again from the bar (from its start) shows it. */
let lastSide: MediaType = 'movie';

/** Movies and Series on one page (a phone's Browse): a horizontal pager of the two, each mounted once it was shown and
 *  kept, so a switch keeps its scroll, its hero and its rows; the switch and a sideways swipe move between them. */
function Both({ saved, save, top }: ScreenProps<Params, BothSaved>): ReactElement {
  const { u } = useFrame();
  const shell = useStrings(shellStrings);
  const [side, setSide] = useState<MediaType>(saved?.side ?? lastSide);
  useEffect(() => {
    lastSide = side;
  }, [side]);
  const [opened, setOpened] = useState<ReadonlySet<MediaType>>(() => new Set([side]));
  if (!opened.has(side)) setOpened(new Set(opened).add(side));
  useSearchScope({ kind: side });
  const sideNow = useRef(side);
  sideNow.current = side;
  // Each side's place: the side that leaves saves both (the other one's from its snapshot).
  const kept = useRef<BothSaved>(saved ?? { side });
  const snaps = useRef<Partial<Record<MediaType, () => RowsSaved>>>({});
  const saves = useMemo(() => {
    const of = (type: MediaType) => (s: RowsSaved) => {
      const other = type === 'movie' ? 'series' : 'movie';
      const o = snaps.current[other]?.();
      kept.current = { ...kept.current, side: sideNow.current, [type]: s, ...(o ? { [other]: o } : {}) };
      save(kept.current);
    };
    return { movie: of('movie'), series: of('series') };
  }, [save]);
  const registers = useMemo(
    () => ({
      movie: (f: () => RowsSaved) => {
        snaps.current.movie = f;
      },
      series: (f: () => RowsSaved) => {
        snaps.current.series = f;
      },
    }),
    [],
  );
  const pager = useRef<ScrollViewInstance>(null);
  // The switch's side, while the pager glides there: the pages it passes are not chosen.
  const gliding = useRef<MediaType | undefined>(undefined);
  const width = u.width;
  // The side shown, at once (Back, a rotation), and again once the pager has its size (a page mounts before it).
  const place = useCallback(() => {
    if (!gliding.current) pager.current?.scrollTo({ x: sideNow.current === 'series' ? width : 0, animated: false });
  }, [width]);
  useLayoutEffect(place, [place]);
  // Shown again after it was kept below a page (an edge-swipe device): a hidden DOM page lost its scroll.
  useEffect(() => {
    if (top) place();
  }, [top, place]);
  const go = useCallback(
    (s: MediaType) => {
      gliding.current = s;
      setSide(s);
      pager.current?.scrollTo({ x: s === 'series' ? width : 0, animated: true });
    },
    [width],
  );
  const options = useMemo(
    () =>
      SIDES.map((s): SegmentedOption<MediaType> => ({
        id: s,
        label: s === 'movie' ? shell.sections.movies : shell.sections.series,
      })),
    [shell],
  );
  return (
    <ScrollView
      ref={pager}
      horizontal
      pagingEnabled
      showsHorizontalScrollIndicator={false}
      scrollEventThrottle={32}
      onLayout={place}
      onContentSizeChange={place}
      onScroll={(e) => {
        const x = e.nativeEvent.contentOffset.x;
        const s = SIDES[Math.max(0, Math.min(1, Math.round(x / width)))]!;
        if (gliding.current) {
          if (Math.abs(x - (gliding.current === 'series' ? width : 0)) < 2) gliding.current = undefined;
          return;
        }
        if (s !== sideNow.current) setSide(s);
      }}
      style={{ flex: 1 }}
      testID="screen-browse"
    >
      {SIDES.map((s) => (
        <View key={s} style={{ width, flex: 1 }} testID={`browse-side-${s}`}>
          {opened.has(s) ? (
            <Rows
              params={s === 'movie' ? MOVIE : SERIES}
              saved={saved?.[s]}
              save={saves[s]}
              top={top && side === s}
              register={registers[s]}
              head={
                <Segmented
                  options={options.map((o) => ({ ...o, testID: `browse-${s}-to-${o.id}` }))}
                  value={s}
                  onChange={go}
                  focusKey={`browse-${s}-side`}
                />
              }
            />
          ) : null}
        </View>
      ))}
    </ScrollView>
  );
}
const MOVIE: Params = { type: 'movie' };
const SERIES: Params = { type: 'series' };

interface RowsSaved {
  focus?: string;
  row?: string;
  pos?: number;
  hero?: Title;
}

interface Block {
  id: string;
  title: string;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  page: PageRow;
}

const SHAPE = 'poster';
/** Focus keys and test ids: 'browse' (Movies or Series), 'browse-movie' and 'browse-series' (a phone's Browse, both
 *  mounted side by side). */
const prefixOf = (type: MediaType, both: boolean): string => (both ? `browse-${type}` : 'browse');

/** A row's cards, made once per page of titles: a render that changes nothing else keeps them, so no card redraws. */
const cardsOf = new WeakMap<readonly Title[], readonly CardItem[]>();
function cards(titles: readonly Title[]): readonly CardItem[] {
  let out = cardsOf.get(titles);
  if (!out) {
    out = titles.map((x): CardItem => {
      const item: CardItem = { id: x.id, title: x.name, of: x };
      if (x.poster) item.image = x.poster;
      // What an opened TV poster shows.
      if (platform.isTV) {
        if (x.backdrop) item.backdrop = x.backdrop;
        if (x.overview) item.about = shortOverview(x.overview);
      }
      return item;
    });
    cardsOf.set(titles, out);
  }
  return out;
}

/** The visit's heroes per catalog and type: picked once, so neither Back nor a tab switch changes them. */
const visits = new WeakMap<Catalog, Partial<Record<MediaType, Title[]>>>();

function Rows({
  params,
  saved,
  save,
  top,
  head,
  register,
}: ScreenProps<Params, RowsSaved> & {
  /** A phone's Browse: the Film | Series switch in place of the page's name. */
  head?: ReactElement;
  /** A phone's Browse: how to read this side's place when the other side leaves. */
  register?(snapshot: () => RowsSaved): void;
}): ReactElement {
  const type: MediaType = params.type === 'series' ? 'series' : 'movie';
  const pre = prefixOf(type, !!head);
  const FILTERS = `${pre}-filters`;
  const frame = useFrame();
  const { u } = frame;
  const c = useChrome();
  const t = useStrings(strings);
  const ht = useStrings(homeStrings);
  const pt = useStrings(playStrings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const discover = catalog.supports('discover');
  const entries = useUser((s) => s.entries);
  const cont = useMemo(() => user.continueWatching(), [entries]);

  // ── Rows ──
  const genres = useGenres(catalog, type);
  const rows = useMemo(() => pageRows(catalog, type, genres), [catalog, type, genres]);
  const lists = useLists(catalog);
  const named = useCallback(
    (r: PageRow): string | undefined => {
      if (r.genre) return genres?.names?.find((g) => g.id === r.genre)?.name;
      const own: Record<string, string> = {
        trending: t.trending,
        popular: t.popular,
        new: t.newReleases,
        airing: t.airing,
        rated: t.rated,
      };
      return own[r.key] ?? rowTitle(r.row, lang);
    },
    [genres, t, lang],
  );
  const blocks = useMemo(() => {
    const out: Block[] = [];
    for (const r of rows) {
      const d: ListData | undefined = lists.get(r.row);
      const title = named(r);
      // A genre waits for its name; a list that ended empty or failed goes away.
      if (!title || (d && (d.done || d.failed) && !d.titles.length)) continue;
      out.push({
        id: `${pre}-${r.key}`,
        title,
        page: r,
        items: d ? cards(d.titles) : undefined,
      });
    }
    return out;
  }, [rows, lists, named, pre]);
  const failed = rows.length > 0 && rows.every((r) => lists.get(r.row)?.failed);

  // ── Windowing (as Home): rows near the view or the focus mount their cards and load; images wait for the rest ──
  const rowH = rowHeight(u, SHAPE);
  // The Cards layout has no billboard (as Home): the header, then the rows.
  const hasHero = !frame.cards;
  const headH = u.px(140);
  const viewH = u.stacked ? u.height : u.height - frame.bar - (hasHero ? u.billboard : headH);
  const scroll = useRef<ScrollViewInstance>(null);
  const leaveNow = useRef<() => void>(() => undefined);
  const y = useRef(0);
  const heroH = useRef(0);
  const lead = useCallback(() => (u.stacked ? heroH.current : 0), [u.stacked]);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const [rested, setRested] = useState(seen);
  const look = useCallback(() => {
    const at = y.current - lead();
    const from = Math.max(0, Math.floor(at / rowH));
    const to = Math.max(0, Math.min(blocks.length - 1, Math.floor((at + viewH - 1) / rowH)));
    const same = (x: { from: number; to: number }) => (x.from === from && x.to === to ? x : { from, to });
    setSeen(same);
    if (keyRest.getState().resting) setRested(same);
  }, [rowH, viewH, lead, blocks.length]);
  useLayoutEffect(look, [look]);
  useLayoutEffect(() => atRest(() => setRested((r) => (r.from === seen.from && r.to === seen.to ? r : seen))), [seen]);
  const ids = useMemo(() => blocks.map((b) => b.id), [blocks]);
  const [focusedRow, setFocusedRow] = useState<string | undefined>(saved?.row);
  const focusedAt = focusedRow ? ids.indexOf(focusedRow) : -1;
  const mounted = useMemo(
    () => mountedRows((i) => !!blocks[i]?.items?.length, blocks.length, seen, rested, focusedAt, !platform.isTV),
    [blocks, seen, rested, focusedAt],
  );
  const mountedNow = useRef(mounted);
  mountedNow.current = mounted;
  // The hero's row loads wherever it is; the others when mounted, and the next two below the rested view ahead.
  const { load } = lists;
  useEffect(() => {
    const want = (i: number): void => {
      const b = blocks[i];
      if (b && !b.items) load(b.page.row, false);
    };
    mounted.forEach(want);
    for (let i = rested.to + 1; i <= rested.to + 2; i++) want(i);
    if (rows[0]) load(rows[0].row, false);
  }, [mounted, rested, blocks, rows, load]);

  // The remote keeps its row at the top of the rows; a finger takes over.
  const followed = useRef<{ row: string; at: number } | undefined>(
    saved?.row ? { row: saved.row, at: Date.now() } : undefined,
  );
  const follow = useCallback(
    (row: string, glide = false) => {
      const i = ids.indexOf(row);
      if (i < 0) return;
      const from = followed.current ? ids.indexOf(followed.current.row) : -1;
      followed.current = { row, at: Date.now() };
      y.current = i * rowH + lead();
      scroll.current?.scrollTo({ y: y.current, animated: glide && glides() && from >= 0 && Math.abs(i - from) <= 4 });
      look();
    },
    [ids, rowH, lead, look],
  );
  useLayoutEffect(() => {
    if (followed.current) follow(followed.current.row);
  }, [follow]);
  const onScroll = useCallback(
    (e: { nativeEvent: { contentOffset: { y: number } } }) => {
      y.current = e.nativeEvent.contentOffset.y;
      if (followed.current && Date.now() - followed.current.at > 300) followed.current = undefined;
      look();
    },
    [look],
  );
  const pull = usePullSearch({ top, onScroll, leave: () => leaveNow.current() });

  // ── The hero: the visit's pick from the first row (Trending), once it has answered ──
  const firstList = rows[0] ? lists.get(rows[0].row) : undefined;
  const pages = useMemo(() => {
    const known = visits.get(catalog)?.[type];
    if (known) return known;
    if (!firstList || (!firstList.titles.length && !firstList.done)) return undefined;
    const pool = heroPool([firstList.titles]);
    const pick = pickHero(pool, recentHeroes());
    if (!pick) return undefined;
    const out = heroPages(pool, pick);
    visits.set(catalog, { ...visits.get(catalog), [type]: out });
    return out;
  }, [catalog, type, firstList]);
  const pick = hasHero ? pages?.[0] : undefined;
  useEffect(() => {
    if (pick) rememberHero(pick.id);
  }, [pick]);
  const [page, setPage] = useState(() =>
    Math.max(0, pages && saved?.hero ? pages.findIndex((x) => x.id === saved.hero!.id) : 0),
  );
  const [picked, setPicked] = useState<Title | undefined>(u.stacked ? undefined : saved?.hero);
  const hero = !hasHero ? undefined : u.stacked ? pages?.[Math.min(page, pages.length - 1)] : (picked ?? pick);
  const heroNow = useRef(hero);
  heroNow.current = hero;
  const restTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = useCallback(() => {
    if (restTimer.current !== undefined) clearTimeout(restTimer.current);
    restTimer.current = undefined;
  }, []);
  useEffect(() => hold, [hold]);
  const rest = useCallback(
    (title: Title) => {
      if (u.stacked) return;
      hold();
      restTimer.current = setTimeout(() => {
        restTimer.current = undefined;
        setPicked(title);
      }, motion.billboardRestMs);
    },
    [hold, u.stacked],
  );
  // The hero's detail (logo, runtime); on phones the next page's too, so a swipe shows it at once.
  const [detail, setDetail] = useState<TitleDetail | undefined>();
  const details = useRef(new Map<string, TitleDetail>());
  const heroId = hero?.id;
  const nextId = u.stacked ? pages?.[page + 1]?.id : undefined;
  useEffect(() => {
    if (heroId && details.current.has(heroId)) setDetail(details.current.get(heroId));
    const want = [heroId, nextId].filter((id): id is string => !!id && !details.current.has(id));
    if (!want.length) return undefined;
    const ctl = new AbortController();
    for (const id of want)
      catalog.title(id, ctl.signal).then(
        (d) => {
          details.current.set(id, d);
          if (!ctl.signal.aborted && id === heroNow.current?.id) setDetail(d);
        },
        () => undefined,
      );
    return () => ctl.abort();
  }, [heroId, nextId, catalog]);
  const heroLogo = useMemo(
    () => (detail && detail.id === heroId ? { id: detail.id, uri: detail.logo } : undefined),
    [detail, heroId],
  );

  // ── Actions ──
  const latest = useRef({ blocks, cont });
  latest.current = { blocks, cont };
  const place = useRef<{ row?: string; pos?: number }>({});
  const snapshot = useCallback(
    (focus?: string): RowsSaved => ({
      ...(focus ? { focus } : {}),
      ...place.current,
      ...(heroNow.current ? { hero: heroNow.current } : {}),
    }),
    [],
  );
  const leave = useCallback(() => save(snapshot(getCurrentFocusKey())), [save, snapshot]);
  leaveNow.current = leave;
  useEffect(() => register?.(() => snapshot()), [register, snapshot]);
  const titleAt = (rowId: string, pos: number): Title | undefined => {
    const b = latest.current.blocks.find((x) => x.id === rowId);
    return b ? lists.get(b.page.row)?.titles[pos] : undefined;
  };
  const titleAtNow = useRef(titleAt);
  titleAtNow.current = titleAt;
  const rowNow = useRef(focusedRow);
  const followNow = useRef(follow);
  followNow.current = follow;
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      // Only where a focus may move the page (a TV, a key): on a phone the first row could take the first focus before
      // the hero is known, and the page would scroll under it.
      if (rowNow.current !== rowId || !followed.current) {
        rowNow.current = rowId;
        setFocusedRow(rowId);
        if (focusScrolls()) followNow.current(rowId, true);
      }
      const title = titleAtNow.current(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onHoverItem = useCallback(
    (rowId: string, pos: number) => {
      const title = titleAtNow.current(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onPressItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      const title = titleAtNow.current(rowId, pos);
      if (!title) return;
      leave();
      openTitle(title);
      nav.push('title', { id: title.id });
    },
    [leave],
  );
  const openGrid = useCallback(
    (p: Params) => {
      leave();
      nav.push('browse', { type, ...p });
    },
    [leave, type],
  );
  const viewAll = useMemo(
    () => ({
      label: t.viewAll,
      onPress: (rowId: string) => {
        const b = latest.current.blocks.find((x) => x.id === rowId);
        if (!b) return;
        place.current = { row: rowId, pos: b.items?.length ?? 0 };
        const f = b.page.filters;
        openGrid(
          f
            ? { grid: 'all', sort: f.sort, ...(f.genres[0] ? { genre: f.genres[0] } : {}) }
            : { grid: 'all', row: b.page.row.id },
        );
      },
    }),
    [t, openGrid],
  );
  const startTitle = useCallback(
    (title: Title, e: ContinueEntry | undefined) => {
      if (!sources.getState().entries.some((x) => x.enabled && playable(x))) {
        toast(pt['no-sources']);
        return;
      }
      leave();
      nav.push('player');
      const ep = e?.season !== undefined ? { season: e.season, episode: e.episode } : undefined;
      const prefer =
        e?.upNext && e.last
          ? { sourceId: e.last.sourceId, ...(e.last.group ? { group: e.last.group } : {}) }
          : undefined;
      void player.playTitle(
        title,
        ep ?? (title.type === 'series' && !e ? { season: 1, episode: 1 } : undefined),
        prefer,
        e?.upNext,
      );
    },
    [leave, pt],
  );
  const resumeOf = hero ? cont.find((e) => e.title?.id === hero.id) : undefined;
  const playLabel = resumeOf ? ht.resume : ht.play;
  const onPlay = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    startTitle(
      details.current.get(h.id) ?? h,
      latest.current.cont.find((x) => x.title?.id === h.id),
    );
  }, [startTitle]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    leave();
    openTitle(h);
    nav.push('title', { id: h.id });
  }, [leave]);
  const onFilters = useCallback(() => openGrid({ grid: 'all', open: true }), [openGrid]);

  // ── Focus: the saved one (Back), else Play once the hero is known, else (no hero comes) the first row ──
  const settled = !rows[0] || (!!firstList && (firstList.done || !!firstList.failed || firstList.titles.length > 0));
  const firstAt = hero || (hasHero && !settled) ? -1 : firstRow(blocks.length, (i) => blocks[i]!.items, mounted);
  useInitialFocus(
    saved?.focus ?? (hero ? `${pre}-play` : firstAt >= 0 ? `row-${blocks[firstAt]!.id}` : undefined),
    !!hero || firstAt >= 0,
  );
  // Up and Down go to the next row that can take the focus, by order.
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const step = dir === 'down' ? 1 : -1;
    const bs = latest.current.blocks;
    for (let i = bs.findIndex((b) => `row-${b.id}` === from) + step; i >= 0 && i < bs.length; i += step)
      if (mountedNow.current.has(i) && bs[i]!.items?.length) return `row-${bs[i]!.id}`;
    // Up from the first row: the billboard.
    return undefined;
  }, []);
  const [inRows, setInRows] = useState(false);

  const title = type === 'movie' ? shell.sections.movies : shell.sections.series;
  const rowsView = (
    <FocusGroup
      focusKey={`${pre}-rows`}
      next={nextRow}
      {...(u.stacked ? {} : { onInside: setInRows })}
      style={{
        paddingBottom: u.stacked ? frame.bottom + 24 : Math.max(u.px(48), viewH - rowH),
      }}
    >
      {blocks.map((b, i) => (
        <Row
          key={b.id}
          id={b.id}
          focusPrefix={b.id}
          title={b.title}
          shape={SHAPE}
          items={b.items}
          inset={u.gutter}
          mounted={mounted.has(i)}
          images={i >= rested.from - 1 && i <= rested.to + 1}
          {...(inRows ? { active: focusedRow === b.id } : {})}
          opens={u.tv}
          {...(u.tv && focusedRow === b.id ? { logo: heroLogo } : {})}
          {...(saved?.row === b.id && saved.pos ? { minMount: saved.pos } : {})}
          viewAll={viewAll}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          onHoverItem={onHoverItem}
        />
      ))}
      {failed ? (
        <Text variant="body" tone="ash" style={{ paddingHorizontal: u.gutter }} testID="browse-failed">
          {t.catalogFailed}
        </Text>
      ) : null}
    </FocusGroup>
  );
  const billboard = (
    <Billboard
      id={pre}
      title={hero}
      detail={detail}
      frame={frame}
      playLabel={playLabel}
      onPlay={onPlay}
      onInfo={onInfo}
      onHold={hold}
      {...(u.stacked && pages ? { pages, page, onPage: setPage } : {})}
    />
  );

  // Phones: the title (Browse: the Film | Series switch) and Filters' round button, over the hero's art. Wide: the
  // name, then Filters, where ARVIO's service page has its header.
  const header = u.stacked ? (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center' },
        hasHero
          ? { position: 'absolute', top: frame.top + 6, left: u.gutter, right: u.gutter }
          : { paddingTop: frame.top + 6, paddingHorizontal: u.gutter, paddingBottom: 8 },
      ]}
    >
      {head ? (
        <View style={{ flex: 1, alignItems: 'flex-start' }}>
          <View style={{ width: 220 }}>{head}</View>
        </View>
      ) : (
        <Text variant="title" numberOfLines={1} accessibilityRole="header" style={{ flex: 1 }}>
          {title}
        </Text>
      )}
      {discover ? (
        <View style={{ marginLeft: 8 }}>
          <ChromeButton
            c={c}
            icon="list"
            label={t.filters}
            onPress={onFilters}
            testID={FILTERS}
            overArt={hasHero}
            glyph={22}
          />
        </View>
      ) : null}
    </View>
  ) : (
    <View
      style={[
        { flexDirection: 'row', alignItems: 'center' },
        hasHero
          ? { position: 'absolute', top: u.px(40), left: u.gutter, right: u.gutter }
          : { height: headH, paddingHorizontal: u.gutter },
      ]}
    >
      <Text variant="title" numberOfLines={1} accessibilityRole="header" style={{ marginRight: u.px(40) }}>
        {title}
      </Text>
      {discover ? (
        <FocusGroup focusKey={`${pre}-head`} style={{ flexDirection: 'row' }}>
          <Button icon="list" label={t.filters} focusKey={FILTERS} testID={FILTERS} onPress={onFilters} />
        </FocusGroup>
      ) : null}
    </View>
  );

  if (u.stacked) {
    // Phones: the page scrolls as one, the header with it (as Home's gear).
    return (
      <View style={{ flex: 1 }} testID={head ? `${pre}-page` : 'screen-browse'}>
        <ScrollView
          ref={scroll}
          style={{ flex: 1 }}
          scrollEventThrottle={64}
          {...pull.handlers}
          {...(head ? { testID: `${pre}-scroll` } : {})}
          showsVerticalScrollIndicator={false}
        >
          <View
            onLayout={(e) => {
              heroH.current = e.nativeEvent.layout.height;
              look();
            }}
          >
            {hasHero ? billboard : null}
            {header}
          </View>
          {rowsView}
        </ScrollView>
        {pull.cue}
      </View>
    );
  }
  return (
    <View style={{ flex: 1 }} testID={head ? `${pre}-page` : 'screen-browse'}>
      {hasHero ? (
        <BillboardArt
          uri={(detail && hero && detail.id === hero.id ? detail.backdrop : undefined) ?? hero?.backdrop}
          u={u}
        />
      ) : null}
      {hasHero ? billboard : header}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        onScroll={onScroll}
        showsVerticalScrollIndicator={false}
      >
        {rowsView}
      </ScrollView>
      {hasHero ? header : null}
    </View>
  );
}
