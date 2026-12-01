// Home (DESIGN §2.1, §5.3, design A): a hero for the focused title, then Continue watching, favorite channels, what is
// popular and in the library, the public lists, and recently added movies and series. The library part never waits for
// the public one, whose rows fill reserved space. Focus, hover and opening a title load images and metadata only: a
// stream starts from Watch (a movie that is surely in the library) or from a channel the user opens. What the parental rule
// hides is in no row and not in the hero; while public content is locked, one card offers the PIN instead of its rows.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { imageUrl } from '@monktv/meta-core';
import { useServices } from '../../services';
import { FocusContext, doesFocusableExist, getCurrentFocusKey, setFocus, useFocusable } from '../../focus';
import { usePublicAccess } from '../../content/public';
import type { ContentCard, ContentListId, DataClient, ItemRef, MediaKind, ScreenProps, SectionView, SourceId, TitleMatch } from '../../contracts';
import { allowedOf, useHidden } from '../../data/access';
import { shouldResume } from '../../data/item-key';
import { Backdrop } from '../../ui/art';
import { Row, rowHeight, type CardItem, type CardShape } from '../../ui/cards';
import { PillButton, focusIfLost } from '../../ui/press';
import { color, motion, themed, useUi, type Ui } from '../../ui/theme';
import { PinPrompt } from '../../features/access/PinPrompt';
import { ALL, gridView, hotRow, posterUrl } from '../../features/catalog/model';
import { useSyncStatus, useUserTick, useVerdictRev } from '../../hooks/feeds';
import { settingsBackendOf } from '../../settings/prefs';
import { useLeave } from '../../hooks/leave';
import { fmt } from '../../lib/text';
import { defaultVersion, displayName, loadVersions, playChannel, playItem, sureOf, useLockKey, type Kind } from '../../features/library/library';
import { Hero, type HeroInfo } from './Hero';
import { ROW_LIMIT, continueWatching, favoriteChannels, type ContinueItem, type FavoriteChannel } from './model';
import { MIN_POPULAR, useListMatches, usePublicLists } from './public';
import { strings } from './strings';

/** Public pref: the "Show the movies of the moment" card was dismissed. */
export const DISCOVER_DISMISSED = 'home:discover-dismissed';
const PAGE = 'home', ROWS = 'home-rows', PIN_BUTTON = 'home-public-pin';

interface HomeItem extends CardItem { hero: HeroInfo; heroKey: string }
const NONE: readonly HomeItem[] = [];
interface HomeRow { id: string; title: string; shape: CardShape; items?: readonly HomeItem[]; testID: string; focusPrefix: string }
/** A title and when it could be shown: for this source, this lock and these public rows (`seal`). Later it is shown only
 *  if a row still has it. */
interface Shown { source: SourceId | undefined; seal: string; item: HomeItem }
/** What Home was showing when the remote opened something from it: Back returns there. */
interface Place extends Shown { row: string; focusKey: string }
let leftFrom: Place | undefined;

const styles = themed((u) => StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  fill: { flex: 1 },
  rows: { paddingBottom: u.stacked ? 24 : u.px(40) },
  dim: { ...u.type.body, color: color.text2, paddingHorizontal: u.gutter },
  discover: { height: discoverHeight(u), paddingHorizontal: u.gutter, justifyContent: 'center' },
  discoverText: { ...u.type.meta, color: color.text3, marginBottom: u.stacked ? 8 : u.px(12) },
  buttons: { flexDirection: 'row' },
  dialog: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, backgroundColor: color.bg, paddingHorizontal: u.gutter },
}));
function discoverHeight(u: Ui): number { return u.stacked ? 150 : u.px(170); }

/**
 * What `read` finds (again when it changes), with the sections its indexes belong to. After a refresh the same items are
 * looked up by key: local data only, while `read` may ask the provider for series. `current`: the indexes are of now.
 */
function useFound<T extends { ref: ItemRef; idx: number }>(data: DataClient, a: SectionView | undefined, b: SectionView | undefined,
  read: (() => Promise<T[]>) | undefined): { items: readonly T[]; current: boolean } {
  const [found, setFound] = useState<{ a?: SectionView | undefined; b?: SectionView | undefined; items: readonly T[] }>({ items: [] });
  const now = useRef({ a, b });
  now.current = { a, b };
  useEffect(() => {
    if (!read) return undefined;
    let alive = true;
    const of = now.current;
    read().then((items) => { if (alive) setFound({ ...of, items }); }, () => undefined);
    return () => { alive = false; };
  }, [read]);
  const current = found.a === a && found.b === b;
  useEffect(() => {
    if (current) return undefined;
    let alive = true;
    Promise.all(found.items.map(async (x) => ({ ...x, idx: await data.indexOf(x.ref) })))
      .then((items) => { if (alive) setFound({ a, b, items: items.filter((x) => x.idx >= 0) }); }, () => undefined);
    return () => { alive = false; };
  }, [data, found, current, a, b]);
  return { items: found.items, current };
}

/** The last value under the same key while there is no new one. */
function useKept<T>(value: T | undefined, key: string): T | undefined {
  const kept = useRef({ value, key });
  if (value !== undefined || kept.current.key !== key) kept.current = { value, key };
  return kept.current.value;
}

export function Screen({ nav }: ScreenProps): ReactElement {
  const services = useServices();
  const { data, playback, target, locale } = services;
  const access = usePublicAccess(services);
  const { content } = access;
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
  const lock = useLockKey(data);
  const hiddenMovies = useHidden(data, source, movies).blocked;
  const hiddenSeries = useHidden(data, source, series).blocked;
  const hiddenLive = useHidden(data, source, live).blocked;
  const seal = `${lock}|${content ? 'public' : ''}`;
  const sealNow = useRef(seal);
  sealNow.current = seal;

  const [from] = useState(() => (leftFrom && leftFrom.source === source ? leftFrom : undefined));
  const hasVod = !!movies && !!series, hasLive = !!live;
  const readCont = useMemo(() => (source ? (): Promise<ContinueItem[]> => continueWatching(data, source) : undefined), [data, source, tick, lock, hasVod]);
  const readFavs = useMemo(() => (source ? (): Promise<FavoriteChannel[]> => favoriteChannels(data, source) : undefined), [data, source, tick, lock, hasLive]);
  const cont = useFound(data, movies, series, readCont), favs = useFound(data, live, undefined, readFavs);

  const discovery = usePublicLists(content);
  const movieMatches = useListMatches(data, discovery, 'movie', lock);
  const seriesMatches = useListMatches(data, discovery, 'series', lock);
  const matches = useMemo(() => ({ movie: movieMatches, series: seriesMatches }), [movieMatches, seriesMatches]);
  /** Library row → the public card that is surely the same title (its artwork and overview). */
  const publicOf = useMemo(() => {
    const out = new Map<string, ContentCard>();
    for (const l of discovery.lists) for (const c of l.cards ?? []) for (const m of sureOf(matches[l.kind]?.get(c.id))) out.set(`${m.source}|${l.kind}|${m.idx}`, c);
    return out;
  }, [matches, discovery]);

  // ── Leaving for another screen ─────────────────────────────────────────────
  const place = useRef<Pick<Place, 'row' | 'item' | 'seal'> | undefined>(undefined);
  const push = useCallback<ScreenProps['nav']['push']>((screen, params) => {
    const focusKey = getCurrentFocusKey();
    leftFrom = place.current && focusKey && doesFocusableExist(focusKey) ? { ...place.current, focusKey, source } : undefined;
    nav.push(screen, params);
  }, [nav, source]);
  const openDetail = useCallback((kind: MediaKind, idx: number) => push('detail', { kind, idx }), [push]);
  const openTitle = useCallback((c: ContentCard) => push('title', { id: c.id, ...(c.kind === 'series' ? { kind: c.kind } : {}) }), [push]);

  // ── Playing (explicit presses only) ────────────────────────────────────────
  const leave = useLeave();
  const playNav = useMemo(() => ({ ...nav, push }), [nav, push]);
  const openChannel = useCallback((from: SourceId, idx: number) => {
    void playChannel({ data, playback }, playNav, leave, from, idx);
  }, [data, playback, leave, playNav]);
  /** Plays the default version; when there is none (no supported format), opens the page where the user can choose. */
  const watch = useCallback((sure: readonly TitleMatch[], choose: () => void) => {
    void playItem({ data, playback }, playNav, leave, async (current) => {
      const v = defaultVersion(await loadVersions(data, sure), playback, data.user, data.activeSource());
      if (!v && current()) choose();
      return v && { row: v.row, idx: v.match.idx };
    });
  }, [data, playback, leave, playNav]);

  // ── Rows ───────────────────────────────────────────────────────────────────
  const libraryItem = useCallback((from: SourceId, kind: 'movie' | 'series', idx: number, sec: SectionView): Omit<HomeItem, 'id'> => {
    const named = displayName(sec.name(idx));
    const card = publicOf.get(`${from}|${kind}|${idx}`);
    const icon = sec.icon(idx);
    // The index means this title only in its section.
    const same = (): boolean => data.section(from, kind) === sec;
    const open = (): void => { if (same()) openDetail(kind, idx); };
    const year = named.year ?? card?.year;
    return {
      title: named.title, open, heroKey: `${from}|${kind}|${idx}`,
      ...(year ? { sub: String(year) } : {}),
      hero: {
        title: named.title, info: [kind === 'movie' ? s.movie : s.series, ...(year ? [String(year)] : [])], details: open,
        ...(card?.rating ? { rating: card.rating } : {}), ...(card?.overview ? { overview: card.overview } : {}),
        ...(card?.backdrop ? { backdrop: imageUrl(card.backdrop, 'backdrop', dc) } : {}),
        ...(icon ? { poster: imageUrl(icon, 'poster-focused', dc) } : {}),
        ...(kind === 'movie' ? { watch: { label: s.watch, run: () => { if (same()) watch([{ source: from, idx, sure: true }], open); } } } : {}),
      },
    };
  }, [data, publicOf, openDetail, s, dc, watch]);

  // After a refresh the cards stay as they are until their new indexes are known; meanwhile they open nothing.
  const contNow = useMemo(() => {
    if (!cont.current) return undefined;
    const out: HomeItem[] = [];
    for (const c of cont.items) {
      const sec = c.kind === 'movie' ? movies : series;
      if (!source || !sec || c.idx >= sec.count || (c.kind === 'movie' ? hiddenMovies : hiddenSeries)?.[c.idx]) continue;
      const base = libraryItem(source, c.kind, c.idx, sec);
      const card = publicOf.get(`${source}|${c.kind}|${c.idx}`);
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
  }, [cont.items, cont.current, movies, series, hiddenMovies, hiddenSeries, source, libraryItem, publicOf, s, u, dc]);
  const contItems = useKept(contNow, `${source}|${lock}`) ?? NONE;

  const favNow = useMemo(() => (!favs.current ? undefined : source && live ? favs.items.filter((f) => f.idx < live.count && !hiddenLive?.[f.idx]).map((f): HomeItem => {
    const title = live.name(f.idx), logo = live.icon(f.idx);
    const sub = f.now ? fmt(s.now, { t: f.now }) : s.noInfo;
    const sub2 = f.next ? fmt(s.next, { t: f.next }) : undefined;
    const open = (): void => { if (data.section(source, 'live') === live) openChannel(source, f.idx); };
    return {
      id: String(f.idx), title, sub, open, testID: `fav-${f.idx}`, pressID: `fav-open-${f.idx}`,
      ...(sub2 ? { sub2 } : {}), ...(logo ? { image: logo } : {}),
      heroKey: `${source}|live|${f.idx}`,
      hero: { title, info: [sub], watch: { label: s.watch, run: open }, ...(sub2 ? { overview: sub2 } : {}) },
    };
  }) : []), [data, favs.items, favs.current, live, hiddenLive, source, openChannel, s]);
  const favItems = useKept(favNow, `${source}|${lock}`) ?? NONE;

  const publicRows = useMemo(() => {
    const itemOf = (c: ContentCard, marked: boolean): HomeItem => {
      const sure = sureOf(matches[c.kind]?.get(c.id));
      const open = (): void => openTitle(c);
      return {
        id: c.id, title: c.title, open, heroKey: c.id,
        ...(c.year ? { sub: String(c.year) } : {}), ...(c.rating ? { rating: c.rating } : {}),
        ...(c.poster ? { image: imageUrl(c.poster, 'poster', dc, { slotWidth: u.poster.width }) } : {}),
        ...(marked && sure.length ? { mark: s.inLibrary } : {}),
        hero: {
          title: c.title, info: [...(c.kind === 'series' ? [s.series] : []), ...(c.year ? [String(c.year)] : [])], details: open,
          ...(c.rating ? { rating: c.rating } : {}), ...(c.overview ? { overview: c.overview } : {}),
          ...(c.backdrop ? { backdrop: imageUrl(c.backdrop, 'backdrop', dc) } : {}),
          ...(c.poster ? { poster: imageUrl(c.poster, 'poster-focused', dc) } : {}),
          // A series is opened, not played.
          ...(sure.length && c.kind === 'movie' ? { watch: { label: s.watch, run: () => watch(sure, open) } } : {}),
        },
      };
    };
    const titles: Record<Kind, Record<ContentListId | 'library', string>> = {
      movie: { library: s.popularInLibrary, trending: s.trending, today: s.today, now: s.nowPlaying, popular: s.popular, top: s.top, featured: s.featured,
        digital: s.digital, upcoming: s.upcoming, anime: s.anime, kdrama: s.kdrama, imdb: s.imdb, watched: s.watched },
      series: { library: s.seriesPopularInLibrary, trending: s.seriesTrending, today: s.seriesToday, now: s.seriesNow, popular: s.seriesPopular, top: s.seriesTop, featured: s.seriesFeatured,
        digital: s.digital, upcoming: s.upcoming, anime: s.anime, kdrama: s.kdrama, imdb: s.seriesImdb, watched: s.watched },
    };
    const out: HomeRow[] = [];
    for (const kind of ['movie', 'series'] as const) {
      const lists = discovery.lists.filter((l) => l.kind === kind), found = matches[kind];
      if (!lists.length) continue;
      const prefix = kind === 'series' ? 'series-' : '';
      // "Popular in your library": not from the top rated list, which says nothing about what is popular.
      const inLibrary: HomeItem[] = [];
      if (found) {
        for (const id of ['popular', 'trending', 'now', 'featured', 'today', 'imdb'] as const) {
          for (const c of lists.find((l) => l.id === id)?.cards ?? []) {
            if (inLibrary.length < ROW_LIMIT && sureOf(found.get(c.id)).length && !inLibrary.some((x) => x.id === c.id)) inLibrary.push(itemOf(c, false));
          }
        }
      }
      if (!found || inLibrary.length >= MIN_POPULAR) {
        out.push({ id: `${prefix}library`, title: titles[kind].library, shape: 'poster', testID: `home-${prefix}popular-library`, focusPrefix: `home-${prefix}library`,
          ...(found ? { items: inLibrary } : {}) });
      }
    }
    for (const l of discovery.lists) {
      if (l.cards && !l.cards.length) continue;
      const prefix = l.kind === 'series' ? 'series-' : '';
      out.push({ id: prefix + l.id, title: titles[l.kind][l.id], shape: 'poster', testID: `home-list-${prefix}${l.id}`, focusPrefix: `home-${prefix}${l.id}`,
        ...(l.cards ? { items: l.cards.slice(0, ROW_LIMIT).map((c) => itemOf(c, true)) } : {}) });
    }
    return out;
  }, [discovery, matches, openTitle, watch, s, dc, u]);

  const recent = useCallback((kind: 'movie' | 'series', section: SectionView | undefined): HomeItem[] => (!source || !section ? []
    : Array.from(allowedOf(gridView(section, ALL, 'added'), kind === 'movie' ? hiddenMovies : hiddenSeries).subarray(0, ROW_LIMIT), (idx): HomeItem => {
      const icon = posterUrl(section.icon(idx), dc, u.poster.width);
      return {
        ...libraryItem(source, kind, idx, section), id: String(idx), testID: `poster-${idx}`,
        ...(icon ? { image: icon } : {}),
        ...(playback.canPlay(hotRow(source, kind, section, idx)) === 'no' ? { warning: { text: s.notPlayable, testID: `badge-${idx}` } } : {}),
      };
    })), [source, hiddenMovies, hiddenSeries, libraryItem, playback, s, dc, u, verdictRev]);
  const recentMovies = useMemo(() => recent('movie', movies), [recent, movies]);
  const recentSeries = useMemo(() => recent('series', series), [recent, series]);

  const settings = settingsBackendOf(services);
  const [dismissed, setDismissed] = useState(() => settings.get<boolean>(DISCOVER_DISMISSED) === true);
  const offer = !!content && !discovery.on && !dismissed;
  const { locked } = access;
  const blocks = useMemo(() => {
    const out: (HomeRow | 'discover' | 'locked')[] = [];
    const add = (id: string, title: string, shape: CardShape, items: readonly HomeItem[], testID: string, focusPrefix: string): void => {
      if (items.length) out.push({ id, title, shape, items, testID, focusPrefix });
    };
    add('continue', s.continueWatching, 'wide', contItems, 'home-continue', 'home-continue');
    add('favorites', s.favorites, 'channel', favItems, 'home-favorites', 'home-fav');
    if (offer) out.push('discover');
    if (locked) out.push('locked');
    for (const r of publicRows) out.push(r);
    add('movie', s.recentMovies, 'poster', recentMovies, 'home-recent-movie', 'home-movie');
    add('series', s.recentSeries, 'poster', recentSeries, 'home-recent-series', 'home-series');
    return out;
  }, [contItems, favItems, offer, locked, publicRows, recentMovies, recentSeries, s]);

  // ── Which rows have cards and images ───────────────────────────────────────
  const scroll = useRef<ScrollView>(null);
  const y = useRef(0);
  const heroH = useRef(0);                    // stacked: the hero scrolls with the rows
  const ids = useMemo(() => blocks.map((b) => (typeof b === 'string' ? b : b.id)), [blocks]);
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + (typeof b === 'string' ? discoverHeight(u) : rowHeight(u, b.shape)));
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
      const ready = (i: number): boolean => { const b = blocks[i]; return typeof b === 'string' || !!(b && b.items && b.items.length); };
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
  const [picked, setPicked] = useState<Shown | undefined>(from);
  const setChosen = useCallback((item: HomeItem, at: string) => setPicked({ source, seal: at, item }), [source]);
  // Another source's title goes when the source changes.
  const chosen = picked && picked.source === source ? picked : undefined;
  const next = useRef<{ item: HomeItem; seal: string; t: ReturnType<typeof setTimeout> } | undefined>(undefined);
  const cancel = useCallback(() => { if (next.current) clearTimeout(next.current.t); next.current = undefined; }, []);
  useEffect(() => cancel, [cancel]);
  const rest = useCallback((item: HomeItem) => {
    cancel();
    const at = sealNow.current;
    next.current = { item, seal: at, t: setTimeout(() => { next.current = undefined; setChosen(item, at); }, motion.backdropSettleMs) };
  }, [cancel, setChosen]);
  const onFocusItem = useCallback((row: string, item: CardItem) => {
    place.current = { row, item: item as HomeItem, seal: sealNow.current };
    inRow(row);
    rest(item as HomeItem);
  }, [inRow, rest]);
  const onHoverItem = useCallback((item: CardItem | undefined) => { if (item) rest(item as HomeItem); else cancel(); }, [rest, cancel]);
  const all = useMemo(() => {
    const out: HomeItem[] = [];
    for (const b of blocks) if (typeof b !== 'string' && b.items) for (const x of b.items) out.push(x);
    return out;
  }, [blocks]);
  const first = all.find((x) => x.hero.details);
  // The same title with what is known now (a match may have arrived).
  const hero = (chosen && all.find((x) => x.heroKey === chosen.item.heroKey)) ?? (chosen?.seal === seal ? chosen.item : undefined) ?? first;
  const heroNow = useRef(hero);
  heroNow.current = hero;
  const hold = useCallback(() => {
    const item = next.current?.item ?? heroNow.current, at = next.current?.seal ?? sealNow.current;
    cancel();
    if (item) { setChosen(item, at); if (!place.current) place.current = { row: '', item, seal: at }; }
  }, [cancel, setChosen]);

  // ── Focus ──────────────────────────────────────────────────────────────────
  const some = all.length > 0;
  const page = useFocusable({ focusKey: PAGE, focusable: some || offer || locked, saveLastFocusedChild: true });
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

  // ── The PIN of the public rows ─────────────────────────────────────────────
  const [asking, setAsking] = useState(false);
  const dialog = asking && locked;
  const closing = useRef(false);
  useEffect(() => {
    if (dialog) { closing.current = true; return; }
    setAsking(false);                                     // opened another way: the next lock must not ask by itself
    if (!closing.current) return;
    closing.current = false;
    if (doesFocusableExist(PIN_BUTTON)) void setFocus(PIN_BUTTON); else focusIfLost(ROWS);
  }, [dialog]);

  if (!source) return <View testID="screen-home" style={st.root}><Text style={st.dim}>{s.empty}</Text></View>;

  const heroView = <Hero info={hero?.hero} onHold={hold} />;
  const rowViews = (
    <RowsGroup focusable={some || offer || locked} style={st.rows}>
        {blocks.map((b, i) => (b === 'discover'
          ? <NoteCard key={b} id={b} st={st} text={s.discoverHint} testID="home-discover">
              <PillButton label={s.discover} onPress={() => nav.push('settings', { section: 'meta' })} onFocus={() => inRow(b)} testID="home-discover-open" />
              <PillButton label={s.dismiss} onFocus={() => inRow(b)} testID="home-discover-dismiss"
                onPress={() => { void settings.set(DISCOVER_DISMISSED, true); setDismissed(true); }} />
            </NoteCard>
          : b === 'locked'
          ? <NoteCard key={b} id={b} st={st} text={s.publicLocked} testID="home-public-locked">
              <PillButton label={s.enterPin} onPress={() => setAsking(true)} onFocus={() => inRow(b)} focusKey={PIN_BUTTON} testID={PIN_BUTTON} />
            </NoteCard>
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
      {dialog ? <PinDialog style={st.dialog} onClose={() => setAsking(false)} /> : null}
    </View>
  );
}

/** Over the page, which keeps its place; the remote stays inside. */
function PinDialog({ style, onClose }: { style: ViewStyle; onClose(): void }): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: 'home-pin-dialog', isFocusBoundary: true });
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref as never} style={style}><PinPrompt testID="home-pin" onUnlocked={onClose} onCancel={onClose} /></View>
    </FocusContext.Provider>
  );
}

/** The rows are one group beside the hero: Up and Down go from row to row first (a row scrolled away lies behind the
 *  hero). Its own component: its parent group is the context around it. */
function RowsGroup({ focusable, style, children }: { focusable: boolean; style: ViewStyle; children: ReactNode }): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: ROWS, focusable, saveLastFocusedChild: true });
  return <FocusContext.Provider value={focusKey}><View ref={ref as never} style={style} testID="home-rows">{children}</View></FocusContext.Provider>;
}

/** A short text with its buttons, as high as `discoverHeight`. */
function NoteCard({ id, st, text, testID, children }: { id: string; st: ReturnType<typeof styles>; text: string; testID: string; children: ReactNode }): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: `row-${id}` });
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref as never} style={st.discover} testID={testID}>
        <Text style={st.discoverText}>{text}</Text>
        <View style={st.buttons}>{children}</View>
      </View>
    </FocusContext.Provider>
  );
}
