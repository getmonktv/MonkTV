// Home (DESIGN §2.1, §5.3, design A): a hero for the focused title, then Continue watching, favorite channels, what is
// popular and in the library, the public lists, and recently added movies and series. The library part never waits for
// the public one, whose rows fill reserved space. Focus, hover and opening a title load images and metadata only: a
// stream starts from Watch (a title that is surely in the library) or from a channel the user opens.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { imageUrl } from '@tuo/meta-core';
import { useServices } from '../../services';
import { FocusContext, doesFocusableExist, getCurrentFocusKey, setFocus, useFocusable } from '../../focus';
import type { ContentCard, ContentListId, MediaKind, MetaId, ScreenProps, SectionView, SourceId, TitleMatch } from '../../contracts';
import { shouldResume } from '../../data/item-key';
import { Backdrop } from '../../ui/art';
import { Row, rowHeight, type CardItem, type CardShape } from '../../ui/cards';
import { PillButton, focusIfLost } from '../../ui/press';
import { color, motion, themed, useUi, type Ui } from '../../ui/theme';
import { ALL, gridView, hotRow, posterUrl } from '../movies/model';
import { useSyncStatus, useUserTick, useVerdictRev } from '../movies/hooks';
import { settingsBackendOf } from '../settings/prefs';
import { useStartPlay } from '../start-play';
import { fmt } from '../text';
import { defaultVersion, displayName, loadVersions, playItem, sureOf } from '../title/library';
import { Hero, type HeroInfo } from './Hero';
import { ROW_LIMIT, continueWatching, favoriteChannels, indexLookup, type ContinueItem, type FavoriteChannel } from './model';
import { MIN_POPULAR, useListMatches, usePublicLists } from './public';
import { strings } from './strings';

/** Public pref: the "Show the movies of the moment" card was dismissed. */
export const DISCOVER_DISMISSED = 'home:discover-dismissed';
const PAGE = 'home', ROWS = 'home-rows';

interface HomeItem extends CardItem { hero: HeroInfo; heroKey: string }
interface HomeRow { id: string; title: string; shape: CardShape; items?: readonly HomeItem[]; testID: string; focusPrefix: string }
/** What Home was showing when the remote opened something from it: Back returns there. */
interface Place { source: SourceId | undefined; row: string; focusKey: string; item: HomeItem }
let leftFrom: Place | undefined;

const styles = themed((u) => StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  fill: { flex: 1 },
  rows: { paddingBottom: u.stacked ? 24 : u.px(40) },
  dim: { ...u.type.body, color: color.text2, paddingHorizontal: u.gutter },
  discover: { height: discoverHeight(u), paddingHorizontal: u.gutter, justifyContent: 'center' },
  discoverText: { ...u.type.meta, color: color.text3, marginBottom: u.stacked ? 8 : u.px(12) },
  buttons: { flexDirection: 'row' },
}));
function discoverHeight(u: Ui): number { return u.stacked ? 150 : u.px(170); }

export function Screen({ nav }: ScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, locale, content } = services;
  const s = strings[locale];
  const dc = target.deviceClass;
  const u = useUi(dc);
  const st = styles(u);
  const source = data.activeSource();
  useSyncStatus(data);
  const tick = useUserTick(data.user);
  const verdictRev = useVerdictRev(playback);
  const movies = source ? data.section(source, 'movie') : undefined;
  const series = source ? data.section(source, 'series') : undefined;
  const live = source ? data.section(source, 'live') : undefined;
  const indexOf = useMemo(() => indexLookup(data), [data]);

  const [from] = useState(() => (leftFrom && leftFrom.source === source ? leftFrom : undefined));
  const [cont, setCont] = useState<ContinueItem[]>([]);
  const [favs, setFavs] = useState<FavoriteChannel[]>([]);
  useEffect(() => {
    if (!source || !indexOf) return;
    let alive = true;
    continueWatching(data, source, indexOf).then((c) => { if (alive) setCont(c); }, () => {});
    favoriteChannels(data, source, indexOf).then((f) => { if (alive) setFavs(f); }, () => {});
    return () => { alive = false; };
  }, [data, source, indexOf, tick]);

  const discovery = usePublicLists(content);
  const matches = useListMatches(data, discovery);
  /** Library row → the public card that is surely the same movie (its artwork and overview). */
  const publicOf = useMemo(() => {
    const out = new Map<string, ContentCard>();
    if (matches) for (const l of discovery.lists) for (const c of l.cards ?? []) for (const m of sureOf(matches.get(c.id))) out.set(`${m.source}|${m.idx}`, c);
    return out;
  }, [matches, discovery]);

  // ── Leaving for another screen ─────────────────────────────────────────────
  const place = useRef<Pick<Place, 'row' | 'item'> | undefined>(undefined);
  const push = useCallback<ScreenProps['nav']['push']>((screen, params) => {
    const focusKey = getCurrentFocusKey();
    leftFrom = place.current && focusKey && doesFocusableExist(focusKey) ? { ...place.current, focusKey, source } : undefined;
    nav.push(screen, params);
  }, [nav, source]);
  const openDetail = useCallback((kind: MediaKind, idx: number) => push('detail', { kind, idx }), [push]);
  const openTitle = useCallback((id: MetaId) => push('title', { id }), [push]);

  // ── Playing (explicit presses only) ────────────────────────────────────────
  const startPlay = useStartPlay(playback);
  const playNav = useMemo(() => ({ ...nav, push }), [nav, push]);
  const openChannel = useCallback((from: SourceId, idx: number) => {
    void startPlay(async (r) => {
      const row = await data.row(from, 'live', idx);
      if (!r.current()) return;
      await r.play({ ref: row.ref, row, idx });
      if (!r.current()) return;
      r.finish();
      push('player');
    });
  }, [data, startPlay, push]);
  /** Plays the default version; when there is none (no supported format), opens the page where the user can choose. */
  const watch = useCallback((sure: readonly TitleMatch[], choose: () => void) => {
    void startPlay(async (r) => {
      const versions = await loadVersions(data, sure);
      if (!r.current()) return;
      const v = defaultVersion(versions, playback, data.user, data.activeSource());
      if (v) await playItem(r, data, playNav, { row: v.row });
      else { r.finish(); choose(); }
    });
  }, [data, playback, startPlay, playNav]);

  // ── Rows ───────────────────────────────────────────────────────────────────
  const libraryItem = useCallback((from: SourceId, kind: 'movie' | 'series', idx: number, sec: SectionView): Omit<HomeItem, 'id'> => {
    const named = displayName(sec.name(idx));
    const card = kind === 'movie' ? publicOf.get(`${from}|${idx}`) : undefined;
    const icon = sec.icon(idx);
    const open = (): void => openDetail(kind, idx);
    const year = named.year ?? card?.year;
    return {
      title: named.title, open, heroKey: `${from}|${kind}|${idx}`,
      ...(year ? { sub: String(year) } : {}),
      hero: {
        title: named.title, info: [kind === 'movie' ? s.movie : s.series, ...(year ? [String(year)] : [])], details: open,
        ...(card?.rating ? { rating: card.rating } : {}), ...(card?.overview ? { overview: card.overview } : {}),
        ...(card?.backdrop ? { backdrop: imageUrl(card.backdrop, 'backdrop', dc) } : {}),
        ...(icon ? { poster: imageUrl(icon, 'poster-focused', dc) } : {}),
        ...(kind === 'movie' ? { watch: { label: s.watch, run: () => watch([{ source: from, idx, sure: true }], open) } } : {}),
      },
    };
  }, [publicOf, openDetail, s, dc, watch]);

  const contItems = useMemo(() => {
    const out: HomeItem[] = [];
    for (const c of cont) {
      const sec = c.kind === 'movie' ? movies : series;
      // A row index of an older generation may be past the end until the list is read again.
      if (!source || !sec || c.idx >= sec.count) continue;
      const base = libraryItem(source, c.kind, c.idx, sec);
      const card = c.kind === 'movie' ? publicOf.get(`${source}|${c.idx}`) : undefined;
      const p = c.progress, icon = sec.icon(c.idx);
      const left = p && p.dur > p.pos ? fmt(s.left, { n: Math.max(1, Math.round((p.dur - p.pos) / 60)) }) : undefined;
      const badge = c.episode ? fmt(s.episode, { s: c.episode.season, e: c.episode.ep }) : left;
      const resume = c.kind === 'movie' && shouldResume(p, false);
      out.push({
        ...base, id: `${c.kind}:${c.idx}`, testID: `continue-${c.kind}-${c.idx}`, pressID: `continue-open-${c.kind}-${c.idx}`,
        ...(badge ? { badge } : {}),
        ...(p && p.dur > 0 ? { progress: Math.min(1, p.pos / p.dur) } : {}),
        // 'tablet' = w780, 'still' = w300: these cards are small.
        ...(card?.backdrop ? { image: u.low ? imageUrl(card.backdrop, 'still', dc) : imageUrl(card.backdrop, 'backdrop', 'tablet') } : {}),
        ...(icon ? { poster: posterUrl(icon, dc, u.poster.width)! } : {}),
        heroKey: `${base.heroKey}|continue`,
        hero: { ...base.hero, info: badge ? base.hero.info.concat(badge) : base.hero.info, ...(resume && base.hero.watch ? { watch: { ...base.hero.watch, label: s.resume } } : {}) },
      });
    }
    return out;
  }, [cont, movies, series, source, libraryItem, publicOf, s, u, dc]);

  const favItems = useMemo(() => (source && live ? favs.filter((f) => f.idx < live.count).map((f): HomeItem => {
    const title = live.name(f.idx), logo = live.icon(f.idx);
    const sub = f.now ? fmt(s.now, { t: f.now }) : s.noInfo;
    const sub2 = f.next ? fmt(s.next, { t: f.next }) : undefined;
    const open = (): void => openChannel(source, f.idx);
    return {
      id: String(f.idx), title, sub, open, testID: `fav-${f.idx}`, pressID: `fav-open-${f.idx}`,
      ...(sub2 ? { sub2 } : {}), ...(logo ? { image: logo } : {}),
      heroKey: `${source}|live|${f.idx}`,
      hero: { title, info: [sub], watch: { label: s.watch, run: open }, ...(sub2 ? { overview: sub2 } : {}) },
    };
  }) : []), [favs, live, source, openChannel, s]);

  const publicRows = useMemo(() => {
    const itemOf = (c: ContentCard, marked: boolean): HomeItem => {
      const sure = sureOf(matches?.get(c.id));
      const open = (): void => openTitle(c.id);
      return {
        id: c.id, title: c.title, open, heroKey: c.id,
        ...(c.year ? { sub: String(c.year) } : {}), ...(c.rating ? { rating: c.rating } : {}),
        ...(c.poster ? { image: imageUrl(c.poster, 'poster', dc, { slotWidth: u.poster.width }) } : {}),
        ...(marked && sure.length ? { mark: s.inLibrary } : {}),
        hero: {
          title: c.title, info: c.year ? [String(c.year)] : [], details: open,
          ...(c.rating ? { rating: c.rating } : {}), ...(c.overview ? { overview: c.overview } : {}),
          ...(c.backdrop ? { backdrop: imageUrl(c.backdrop, 'backdrop', dc) } : {}),
          ...(c.poster ? { poster: imageUrl(c.poster, 'poster-focused', dc) } : {}),
          ...(sure.length ? { watch: { label: s.watch, run: () => watch(sure, open) } } : {}),
        },
      };
    };
    const titles: Record<ContentListId, string> = { trending: s.trending, now: s.nowPlaying, popular: s.popular, top: s.top, featured: s.featured };
    const out: HomeRow[] = [];
    if (!discovery.lists.length) return out;
    // "Popular in your library": not from the top rated list, which says nothing about what is popular.
    const inLibrary: HomeItem[] = [];
    if (matches) {
      for (const id of ['popular', 'trending', 'now', 'featured'] as const) {
        for (const c of discovery.lists.find((l) => l.id === id)?.cards ?? []) {
          if (inLibrary.length < ROW_LIMIT && sureOf(matches.get(c.id)).length && !inLibrary.some((x) => x.id === c.id)) inLibrary.push(itemOf(c, false));
        }
      }
    }
    if (!matches || inLibrary.length >= MIN_POPULAR) {
      out.push({ id: 'library', title: s.popularInLibrary, shape: 'poster', testID: 'home-popular-library', focusPrefix: 'home-library', ...(matches ? { items: inLibrary } : {}) });
    }
    for (const l of discovery.lists) {
      if (l.cards && !l.cards.length) continue;
      out.push({ id: l.id, title: titles[l.id], shape: 'poster', testID: `home-list-${l.id}`, focusPrefix: `home-${l.id}`,
        ...(l.cards ? { items: l.cards.slice(0, ROW_LIMIT).map((c) => itemOf(c, true)) } : {}) });
    }
    return out;
  }, [discovery, matches, openTitle, watch, s, dc, u]);

  const recent = useCallback((kind: 'movie' | 'series', section: SectionView | undefined): HomeItem[] => (!source || !section ? []
    : Array.from(gridView(section, ALL, 'added').subarray(0, ROW_LIMIT), (idx): HomeItem => {
      const icon = posterUrl(section.icon(idx), dc, u.poster.width);
      return {
        ...libraryItem(source, kind, idx, section), id: String(idx), testID: `poster-${idx}`,
        ...(icon ? { image: icon } : {}),
        ...(playback.canPlay(hotRow(source, kind, section, idx)) === 'no' ? { warning: { text: s.notPlayable, testID: `badge-${idx}` } } : {}),
      };
    })), [source, libraryItem, playback, s, dc, u, verdictRev]);
  const recentMovies = useMemo(() => recent('movie', movies), [recent, movies]);
  const recentSeries = useMemo(() => recent('series', series), [recent, series]);

  const settings = settingsBackendOf(services);
  const [dismissed, setDismissed] = useState(() => settings.get<boolean>(DISCOVER_DISMISSED) === true);
  const offer = !!content && !discovery.on && !dismissed;
  const blocks = useMemo(() => {
    const out: (HomeRow | 'discover')[] = [];
    const add = (id: string, title: string, shape: CardShape, items: readonly HomeItem[], testID: string, focusPrefix: string): void => {
      if (items.length) out.push({ id, title, shape, items, testID, focusPrefix });
    };
    add('continue', s.continueWatching, 'wide', contItems, 'home-continue', 'home-continue');
    add('favorites', s.favorites, 'channel', favItems, 'home-favorites', 'home-fav');
    if (offer) out.push('discover');
    for (const r of publicRows) out.push(r);
    add('movie', s.recentMovies, 'poster', recentMovies, 'home-recent-movie', 'home-movie');
    add('series', s.recentSeries, 'poster', recentSeries, 'home-recent-series', 'home-series');
    return out;
  }, [contItems, favItems, offer, publicRows, recentMovies, recentSeries, s]);

  // ── Which rows have cards and images ───────────────────────────────────────
  const scroll = useRef<ScrollView>(null);
  const y = useRef(0);
  const heroH = useRef(0);                    // stacked: the hero scrolls with the rows
  const ids = useMemo(() => blocks.map((b) => (b === 'discover' ? b : b.id)), [blocks]);
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + (b === 'discover' ? discoverHeight(u) : rowHeight(u, b.shape)));
    return out;
  }, [blocks, u]);
  const viewH = u.stacked ? u.height : Math.max(0, u.height - u.bar - u.px(500));
  const [focusedRow, setFocusedRow] = useState<string | undefined>(from?.row);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const look = useCallback(() => {
    const at = y.current - (u.stacked ? heroH.current : 0);
    let from = 0, to = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (tops[i + 1]! <= at) from = i + 1;
      if (tops[i]! < at + viewH) to = i;
    }
    setSeen((x) => (x.from === from && x.to === to ? x : { from, to }));
  }, [tops, u, viewH]);
  useLayoutEffect(look, [look]);
  const focusedAt = focusedRow ? ids.indexOf(focusedRow) : -1;
  const mounted = useMemo(() => {
    const out = new Set<number>();
    const around = (from: number, to: number): void => {
      for (let i = from - 1; i <= to + 1; i++) out.add(i);
      // Rows that still load cannot have the focus: the remote goes past them to the next one with cards, so a slow
      // public list never shuts the library rows below it off.
      const ready = (i: number): boolean => { const b = blocks[i]; return b === 'discover' || !!(b && b.items && b.items.length); };
      let up = from - 1, down = to + 1;
      while (up > 0 && !ready(up)) up--;
      while (down < blocks.length && !ready(down)) down++;
      out.add(up);
      out.add(down);
    };
    around(seen.from, seen.to);
    if (focusedAt >= 0) around(focusedAt, focusedAt);
    return out;
  }, [blocks, seen, focusedAt]);
  // Images follow once the view has rested (a held key must not queue them).
  const [art, setArt] = useState<typeof seen | undefined>();
  useEffect(() => {
    const t = setTimeout(() => setArt(seen), motion.imageRestMs);
    return () => clearTimeout(t);
  }, [seen]);
  const arted = art ?? seen;

  // Remote focus keeps its row at the top, also when a row above appears or goes away. A wheel or a finger takes over.
  const followed = useRef<{ row: string; at: number } | undefined>(undefined);
  const follow = useCallback((row: string) => {
    const i = ids.indexOf(row);
    if (i < 0) return;
    followed.current = { row, at: Date.now() };
    scroll.current?.scrollTo({ y: tops[i]! + (u.stacked ? Math.max(0, heroH.current - 24) : 0), animated: false });
  }, [ids, tops, u]);
  useLayoutEffect(() => { if (followed.current) follow(followed.current.row); }, [follow]);
  const onScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    y.current = e.nativeEvent.contentOffset.y;
    if (followed.current && Date.now() - followed.current.at > 300) followed.current = undefined;
    look();
  }, [look]);
  const inRow = useCallback((row: string) => { setFocusedRow(row); follow(row); }, [follow]);

  // ── Hero ───────────────────────────────────────────────────────────────────
  // It changes after 420 ms of rest, so holding a key loads no backdrop. Its buttons freeze it: Watch always starts the
  // title on screen.
  const [picked, setPicked] = useState<{ source: SourceId | undefined; item: HomeItem } | undefined>(() => from && { source, item: from.item });
  const setChosen = useCallback((item: HomeItem) => setPicked({ source, item }), [source]);
  // Another source's title goes when the source changes.
  const chosen = picked && picked.source === source ? picked.item : undefined;
  const next = useRef<{ item: HomeItem; t: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const cancel = useCallback(() => { if (next.current) clearTimeout(next.current.t); next.current = undefined; }, []);
  useEffect(() => cancel, [cancel]);
  const rest = useCallback((item: HomeItem) => {
    cancel();
    next.current = { item, t: setTimeout(() => { next.current = undefined; setChosen(item); }, motion.backdropSettleMs) };
  }, [cancel, setChosen]);
  const onFocusItem = useCallback((row: string, item: CardItem) => {
    place.current = { row, item: item as HomeItem };
    inRow(row);
    rest(item as HomeItem);
  }, [inRow, rest]);
  const onHoverItem = useCallback((item: CardItem | undefined) => { if (item) rest(item as HomeItem); else cancel(); }, [rest, cancel]);
  const all = useMemo(() => {
    const out: HomeItem[] = [];
    for (const b of blocks) if (b !== 'discover' && b.items) for (const x of b.items) out.push(x);
    return out;
  }, [blocks]);
  const first = all.find((x) => x.hero.details);
  // The same title with what is known now (a match may have arrived).
  const hero = (chosen && all.find((x) => x.heroKey === chosen.heroKey)) ?? chosen ?? first;
  const heroNow = useRef(hero);
  heroNow.current = hero;
  const hold = useCallback(() => {
    const item = next.current?.item ?? heroNow.current;
    cancel();
    if (item) { setChosen(item); if (!place.current) place.current = { row: '', item }; }
  }, [cancel, setChosen]);

  // ── Focus ──────────────────────────────────────────────────────────────────
  const some = all.length > 0;
  const page = useFocusable({ focusKey: PAGE, focusable: some || offer, saveLastFocusedChild: true });
  // Back from a title or the Player returns to the card it was opened from; never away from something that has focus.
  const back = useRef(from);
  const restored = useRef(false);
  useEffect(() => {
    leftFrom = undefined;
    if (restored.current || !some) return;
    const cur = getCurrentFocusKey();
    if (cur && cur !== PAGE && doesFocusableExist(cur)) { restored.current = true; return; }
    const to = back.current;
    if (to && doesFocusableExist(to.focusKey)) { restored.current = true; void setFocus(to.focusKey); }
  }, [some, blocks, seen]);
  useEffect(() => {
    // A fresh Home leaves the focus in the menu: on a hero button it would freeze the hero before its rows are there.
    if (!some || !back.current) return;
    // The card is gone: the first button.
    const t = setTimeout(() => { if (!restored.current) { restored.current = true; focusIfLost(PAGE, PAGE); } }, 1000);
    return () => clearTimeout(t);
  }, [some]);

  if (!source) return <View testID="screen-home" style={st.root}><Text style={st.dim}>{s.empty}</Text></View>;

  const heroView = <Hero info={hero?.hero} onHold={hold} />;
  const rowViews = (
    <RowsGroup focusable={some || offer} style={st.rows}>
        {blocks.map((b, i) => (b === 'discover'
          ? <DiscoverCard key={b} st={st} s={s} onFocus={() => inRow('discover')} onOpen={() => nav.push('settings', { section: 'meta' })}
              onDismiss={() => { void settings.set(DISCOVER_DISMISSED, true); setDismissed(true); }} />
          : <Row key={b.id} id={b.id} focusPrefix={b.focusPrefix} title={b.title} shape={b.shape} items={b.items} testID={b.testID}
              mounted={mounted.has(i)} images={i >= arted.from - 1 && i <= arted.to + 1} onFocusItem={onFocusItem} onHoverItem={onHoverItem} />))}
        {blocks.length ? null : <Text style={st.dim}>{s.noCatalog}</Text>}
    </RowsGroup>
  );
  return (
    <View testID="screen-home" style={st.root}>
      <Backdrop uri={hero?.hero.backdrop} testID="home-backdrop" />
      <FocusContext.Provider value={page.focusKey}>
        <View ref={page.ref as never} style={st.fill} testID="home-page">
          {u.stacked ? null : heroView}
          <ScrollView ref={scroll} style={st.fill} scrollEventThrottle={64} onScroll={onScroll} testID="home-scroll">
            {u.stacked ? <View onLayout={(e) => { heroH.current = e.nativeEvent.layout.height; look(); }}>{heroView}</View> : null}
            {rowViews}
          </ScrollView>
        </View>
      </FocusContext.Provider>
    </View>
  );
}

/** The rows are one group beside the hero: Up and Down go from row to row first (a row scrolled away lies behind the
 *  hero). Its own component: its parent group is the context around it. */
function RowsGroup({ focusable, style, children }: { focusable: boolean; style: ViewStyle; children: ReactNode }): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: ROWS, focusable, saveLastFocusedChild: true });
  return <FocusContext.Provider value={focusKey}><View ref={ref as never} style={style} testID="home-rows">{children}</View></FocusContext.Provider>;
}

function DiscoverCard({ st, s, onFocus, onOpen, onDismiss }: {
  st: ReturnType<typeof styles>; s: Record<'discover' | 'discoverHint' | 'dismiss', string>; onFocus(): void; onOpen(): void; onDismiss(): void;
}): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: 'row-discover' });
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref as never} style={st.discover} testID="home-discover">
        <Text style={st.discoverText}>{s.discoverHint}</Text>
        <View style={st.buttons}>
          <PillButton label={s.discover} onPress={onOpen} onFocus={onFocus} testID="home-discover-open" />
          <PillButton label={s.dismiss} onPress={onDismiss} onFocus={onFocus} testID="home-discover-dismiss" />
        </View>
      </View>
    </FocusContext.Provider>
  );
}
