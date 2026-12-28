// The title page (params.id: a catalog id such as 'tmdb:movie:603'). What the title is comes from the catalog; what can
// play it from the user's sources, asked only when the user opens Sources (Play asks through the play controller).
// One page that scrolls: the media box (backdrop, or a muted preview of the trailer) fading into the page, the header,
// seasons and episodes, cast, more like this. The Trailer action plays it full screen with sound, over the page. On a
// phone the box runs under the status bar with Back over it; a TV has the remote's Back. Episode rows are fixed-height
// and windowed.
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type HostInstance, type LayoutChangeEvent, type ScrollViewInstance } from 'react-native';
import type { Episode, Title, TitleDetail } from '@monktv/catalog';
import { Trailer, trailers, type TrailerEnd } from '@monktv/player';
import type { Candidate, Source } from '@monktv/sources';
import { episodeCode, timeLeft, upcomingDate, useLang } from '../../i18n';
import { nav, useKey, useLatest, type Params } from '../../nav';
import { lru, platform } from '../../platform';
import { downloadOf, downloads, episodeAfter, player, useDownloadsState, usePlay } from '../../play';
import { DownloadMenu, SeriesDownloadMenu } from '../../shell/downloads';
import {
  getCatalog,
  minutesLeft,
  lists,
  countHas,
  openedTitle,
  perCatalog,
  canPlay,
  sources as sourcesStore,
  titleKey,
  useCatalog,
  useSettings,
  user,
  useUser,
  useAvailable,
} from '../../state';
import {
  SideArrows,
  useSideArrows,
  focusScrolls,
  Appear,
  BackButton,
  Backdrop,
  Button,
  FocusGroup,
  HeroFades,
  IconButton,
  Img,
  MotionPressable,
  MotionView,
  Portal,
  Pressable,
  Pulse,
  RevealContext,
  Ring,
  Row,
  Skel,
  Text,
  useAtRest,
  color,
  getCurrentFocusKey,
  media,
  moves,
  Fade,
  StatusFade,
  ringRoom,
  toast,
  useLayerOpen,
  useLift,
  usePress,
  useShowFocus,
  type CardItem,
  type Measurable,
  type Ui,
  glides,
  useTo,
  useUi,
} from '../../ui';
import { showTitle, useFrame, useInitialFocus, type Frame, type ScreenProps } from '../../shell/screen';
import { openSettings } from '../../shell/sections';
import { ListPicker } from '../../shell/lists';
import { Episodes, episodeRowHeight, seasonBarHeight, type EpisodeMark } from './Episodes';
import { Header } from './Header';
import {
  REST_MS,
  autoplayAllowed,
  heroBox,
  initials,
  orderedSeasons,
  targetOf,
  trailerMayRun,
  headTop,
  type HeroBox,
} from './logic';
import type { EpisodeRef } from '../../play';
import { AddSourceSheet, SourcesSheet } from './SourcesSheet';
import { strings, type TitleStrings } from './strings';

/** Restore state in this page's nav entry. `sources` (set by another screen, e.g. the player's "Other sources", with
 *  nav.save before nav.back) opens the sources panel once, for that episode when it names one. */
interface TitleSaved {
  focus?: string;
  season?: number;
  sources?: { season?: number; episode?: number };
}

type SheetState =
  | { kind: 'sources'; ep?: EpisodeRef; subtitle?: string }
  /** A download's menu, by its id; none: a series' choice of what to download. */
  | { kind: 'download'; id?: string }
  | { kind: 'add' }
  | undefined;
/** The trailer that plays: the muted preview in the box, or the Trailer action's, full screen with sound. */
type Run = 'preview' | 'full';

// Back to a title (from the player or another title) shows it at once: the catalog keeps recent details and seasons
// (`knownTitle`, `knownEpisodes`); the page keeps the last sagas.
const sagasOf = perCatalog(() => lru<number, Title[]>(10));
/** Titles whose trailer played in this run: the preview does not start by itself again (Back from the player). */
const played = new Set<string>();

/** The position in a focus key such as 'title-ep-12' or 'title-similar-3'. */
function posIn(focus: string | undefined, prefix: string): number | undefined {
  if (!focus || focus.indexOf(prefix) !== 0) return undefined;
  const n = parseInt(focus.slice(prefix.length), 10);
  return n >= 0 ? n : undefined;
}

/** The page's sections, top to bottom. Each reports its height (its gap above included), so where one starts is the
 *  sum of those above it: no native measure on touch. */
type Section = 'header' | 'retry' | 'episodes' | 'cast' | 'collection' | 'similar';
const SECTIONS: readonly Section[] = ['header', 'retry', 'episodes', 'cast', 'collection', 'similar'];
const gapAbove = (u: Ui, s: Section): number =>
  s === 'episodes' ? (u.stacked ? 20 : 0) : s === 'header' || s === 'retry' ? 0 : u.size(16, 40);
/** Poster cards of the saga and More like this. */
const posterCards = (titles: readonly Title[] | undefined): CardItem[] =>
  (titles ?? []).map((x) => ({ id: x.id, title: x.name, of: x, image: x.poster }));

export default function TitleScreen({ params, saved, save, top }: ScreenProps<Params, TitleSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const lang = useLang();
  const t = strings[lang];
  const catalog = useCatalog();
  const id = typeof params.id === 'string' ? params.id : '';
  const entries = useUser((s) => s.entries);
  // One object per frame: the memoized header takes it.
  const box = useMemo(() => heroBox(u, frame), [u, frame]);

  // ── The title: a snapshot the user data kept is the first paint; the catalog's detail follows ──
  const [detail, setDetail] = useState<TitleDetail | undefined>(() => (id ? catalog.knownTitle(id) : undefined));
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    const known = catalog.knownTitle(id);
    if (known) {
      setDetail(known);
      return undefined;
    }
    const ctl = new AbortController();
    setFailed(false);
    catalog.title(id, ctl.signal).then(
      (d) => {
        if (!ctl.signal.aborted) setDetail(d);
      },
      () => {
        if (!ctl.signal.aborted) setFailed(true);
      },
    );
    return () => ctl.abort();
  }, [catalog, id, tries]);
  // Saved snapshots (Continue watching, favourites) follow the catalog: its language, its art.
  useEffect(() => {
    if (detail) {
      user.refreshTitle(detail);
      lists.refreshTitle(detail);
    }
  }, [detail]);
  const snapshot = useMemo((): Title | undefined => {
    if (entries[id]?.title) return entries[id]!.title;
    for (const k of Object.keys(entries)) if (entries[k]!.title?.id === id) return entries[k]!.title;
    // The card the user pressed: name, facts, overview and art from the first frame.
    return openedTitle(id);
    // Only the first paint needs it: not recomputed when the user data changes.
  }, [id]);
  const base: Title | TitleDetail | undefined = detail ?? snapshot;
  // How many sources have it, every one asked (Sources says it; the cards that show it say "No source").
  const known = !!base;
  const [count, setCount] = useState<{ id: string; n: number | undefined }>();
  useEffect(() => {
    const b = latest.current.base;
    if (!known || !b) return undefined;
    const ctl = new AbortController();
    countHas(b, ctl.signal).then(
      (n) => setCount({ id, n }),
      () => undefined,
    );
    return () => ctl.abort();
  }, [id, known]);
  const series = (base?.type ?? (id.indexOf('tmdb:tv:') === 0 ? 'series' : 'movie')) === 'series';

  // ── What Play plays ──
  const seasons = useMemo(() => orderedSeasons(detail?.seasons), [detail]);
  const target = useMemo(
    () => (base ? targetOf(base, seasons, entries, (k) => user.resumeAt(k)) : {}),
    [base, seasons, entries],
  );
  // A Continue watching card's More info opens on its episode's season (`params.season`).
  const [picked, setPicked] = useState<number | undefined>(
    saved?.season ?? (typeof params.season === 'number' ? params.season : undefined),
  );
  const season =
    picked !== undefined && seasons.some((s) => s.number === picked)
      ? picked
      : target.ep && seasons.some((s) => s.number === target.ep!.season)
        ? target.ep.season
        : seasons[0]?.number;

  // ── Episodes of the selected season ──
  const epKey = series && season !== undefined ? `e:${id}:${season}` : undefined;
  const [eps, setEps] = useState<{ key: string; list: Episode[] | null } | undefined>();
  const [epTries, setEpTries] = useState(0);
  useEffect(() => {
    if (!epKey || season === undefined) return undefined;
    const known = catalog.knownEpisodes(id, season);
    if (known) {
      setEps({ key: epKey, list: known });
      return undefined;
    }
    const ctl = new AbortController();
    catalog.episodes(id, season, ctl.signal).then(
      (list) => {
        if (!ctl.signal.aborted) setEps({ key: epKey, list });
      },
      () => {
        if (!ctl.signal.aborted) setEps({ key: epKey, list: null });
      },
    );
    return () => ctl.abort();
  }, [catalog, id, epKey, season, epTries]);
  const episodes = eps && eps.key === epKey ? eps.list : undefined;
  const marks = useMemo(
    (): EpisodeMark[] =>
      (episodes ?? []).map((e) => {
        const x = entries[titleKey({ id }, e.season, e.episode)];
        return x?.watched
          ? { watched: true }
          : x?.position && x.duration
            ? { watched: false, progress: x.position / x.duration }
            : { watched: false };
      }),
    [episodes, entries, id],
  );

  // ── Windowing: episode rows mount up to a limit that only grows; stills and posters load where the page rests ──
  const rowH = episodeRowHeight(u);
  const [limit, setLimit] = useState(() => Math.max(12, (posIn(saved?.focus, 'title-ep-') ?? 0) + 8));
  const scrollY = useRef(0);
  const viewH = useRef(u.height);
  const body = useRef<HostInstance>(null);
  const [win, setWin] = useState({ from: 0, to: -1, cast: false, collection: false, similar: false });
  /** At least half the media box is inside the scroll view. */
  const [boxSeen, setBoxSeen] = useState(true);
  const heights = useRef<Partial<Record<Section, number>>>({});
  const shown = useRef<Section[]>([]);
  const seasonCount = useRef(0);
  const castWaited = useRef(false);
  const rest = useAtRest();
  const measure = useCallback(() => {
    const at = (s: Section): number | undefined => {
      let y = 0;
      for (const x of shown.current) {
        if (x === s) return y;
        y += heights.current[x] ?? 0;
      }
      return undefined;
    };
    const y = scrollY.current,
      h = viewH.current,
      near = u.px(200);
    const ep = at('episodes');
    const rows = ep === undefined ? undefined : ep + gapAbove(u, 'episodes') + seasonBarHeight(u, seasonCount.current);
    const from = rows === undefined ? 0 : Math.max(0, Math.floor((y - rows) / rowH) - 1);
    const to = rows === undefined ? -1 : Math.floor((y + h - rows) / rowH) + 1;
    const seen = (top: number | undefined): boolean => top !== undefined && top < y + h + near;
    if (to >= 0) setLimit((l) => Math.max(l, to + 6));
    const next = {
      from,
      to,
      cast: seen(at('cast')),
      collection: seen(at('collection')),
      similar: seen(at('similar')),
    };
    setWin((w) => ((Object.keys(next) as (keyof typeof next)[]).every((k) => w[k] === next[k]) ? w : next));
    setBoxSeen(y <= box.height / 2);
  }, [rowH, u, box.height]);
  // While the keys rest: at once on touch (photos and posters load while the page still moves), after the key rest on
  // a remote.
  const look = useCallback(() => rest(measure), [measure]);
  const onLayout = useMemo(() => {
    const of = {} as Record<Section, (e: LayoutChangeEvent) => void>;
    for (const s of SECTIONS)
      of[s] = (e) => {
        heights.current[s] = e.nativeEvent.layout.height;
        look();
      };
    return of;
  }, [look]);

  // ── The page: scrolls to what the remote focuses ──
  const scroll = useRef<ScrollViewInstance>(null);
  const reveal = useCallback((node: Measurable) => {
    if (!body.current) return;
    node.measureLayout(
      body.current,
      (_x, top, _w, h) => {
        // The header stays whole while its buttons have the focus.
        const y = top < viewH.current * 0.6 ? 0 : Math.max(0, top + h / 2 - viewH.current / 2);
        scroll.current?.scrollTo({ y, animated: glides() });
      },
      () => undefined,
    );
  }, []);

  // ── The trailer: one video at a time (the player lends it the device's video only while nothing else plays) ──
  const [run, setRun] = useState<Run>();
  const [inside, setInside] = useState(false);
  // Once the remote goes below the header (episodes, cast, more), the art dims to 35 %.
  const hadInside = useRef(false);
  if (inside) hadInside.current = true;
  const dimBox = useTo({ opacity: !u.stacked && hadInside.current && !inside ? 0.35 : 1 }, 240);
  const overlay = useLayerOpen();
  const busy = usePlay((s) => !!(s.working || s.playing || s.zapping));
  const autoOn = useSettings((s) => s.trailers);
  const keys = useShowFocus();
  const ids = (trailers && detail?.id === id && detail.trailers) || undefined;
  const gate = { top, overlay, inView: boxSeen && (!keys || inside), busy };
  const auto = autoplayAllowed({
    ...gate,
    // A phone on its side has no room for it.
    device: trailers && !(u.stacked && u.width > u.height),
    setting: autoOn,
    ids: ids?.length ?? 0,
    played: played.has(id),
    motion: moves(),
  });
  // The preview goes as soon as the page stops showing it; the full-screen trailer (itself an overlay) once the page is
  // left or something plays.
  const goes = run === 'preview' ? !trailerMayRun(gate) : run === 'full' ? !top || busy : false;
  useEffect(() => {
    if (goes) setRun(undefined);
  }, [goes]);
  // The preview starts once the page has rested REST_MS (a key starts the count again).
  useEffect(() => {
    if (!auto || run) return undefined;
    const go = (): void => {
      played.add(id);
      setRun('preview');
    };
    let timer = setTimeout(go, REST_MS);
    const off = platform.watchKeys(() => {
      clearTimeout(timer);
      timer = setTimeout(go, REST_MS);
    });
    return () => {
      clearTimeout(timer);
      off();
    };
  }, [auto, run, id]);
  const onPreviewState = useCallback((s: 'playing' | TrailerEnd) => {
    if (s !== 'playing') setRun(undefined);
  }, []);
  const onFullState = useCallback(
    (s: 'playing' | TrailerEnd) => {
      if (s === 'playing') return;
      if (s === 'failed') toast(t.trailerFailed, 'error');
      setRun(undefined);
    },
    [t],
  );
  const closeFull = useCallback(() => setRun(undefined), []);
  // Full screen with sound; Back closes it, the focus still on Trailer. None: faded, nothing happens.
  const onTrailer = useCallback(() => {
    const l = latest.current;
    if (!l.hasTrailer) return;
    if (!l.top || l.busy) {
      toast(t.trailerFailed, 'error');
      return;
    }
    played.add(id);
    setRun('full');
  }, [id, t]);

  // ── Leaving and coming back ──
  const opener = useRef<string | undefined>(undefined);
  const leave = useCallback(() => {
    setRun(undefined);
    const cur = getCurrentFocusKey();
    const focus = cur && cur.indexOf('title-src') !== 0 && cur.indexOf('title-add') !== 0 ? cur : opener.current;
    save({ focus: focus || undefined, season: latest.current.season });
  }, [save]);
  useInitialFocus(saved?.focus ?? 'title-play', !!base);

  // ── Actions ──
  const [sheet, setSheet] = useState<SheetState>();
  const downloading = useDownloadsState((s) =>
    sheet?.kind === 'download' && sheet.id ? s.items.find((x) => x.id === sheet.id) : undefined,
  );
  const noSource = (): boolean => {
    if (sourcesStore.getState().entries.some(canPlay)) return false;
    opener.current = getCurrentFocusKey();
    setSheet({ kind: 'add' });
    return true;
  };
  const play = useCallback(
    (ep?: EpisodeRef) => {
      const b = latest.current.base;
      if (!b || noSource()) return;
      leave();
      nav.push('player');
      void player.playTitle(b, ep);
    },
    [leave],
  );
  const openSources = useCallback((ep?: EpisodeRef, name?: string) => {
    setRun(undefined);
    if (noSource()) return;
    opener.current = getCurrentFocusKey();
    setSheet({
      kind: 'sources',
      ep,
      subtitle: ep ? `${episodeCode(ep.season, ep.episode)}${name ? ` · ${name}` : ''}` : undefined,
    });
  }, []);
  const pick = useCallback(
    (source: Source, candidate: Candidate, ep?: EpisodeRef) => {
      const b = latest.current.base;
      if (!b) return;
      setSheet(undefined);
      leave();
      nav.push('player');
      void player.playCandidate(source, candidate, b, ep);
    },
    [leave],
  );
  /** A film or an episode: asks for it, or opens the menu of the one it has. */
  const download = useCallback((ep?: EpisodeRef & { name?: string }) => {
    const b = latest.current.base;
    if (!b) return;
    const had = downloadOf(titleKey(b, ep?.season, ep?.episode));
    if (had) setSheet({ kind: 'download', id: had.id });
    else if (!noSource()) downloads?.add(b, ep && [ep]);
  }, []);
  const onDownload = useCallback(() => {
    if (!series) download();
    else if (!noSource()) setSheet({ kind: 'download' });
  }, [series, download]);
  const onDownloads = useCallback(() => {
    leave();
    const b = latest.current.base;
    nav.push('shelf', b && series ? { id: 'downloads', title: b.id } : { id: 'downloads' });
  }, [leave, series]);
  const downloadFile = useCallback((source: Source, candidate: Candidate, ep?: EpisodeRef) => {
    const b = latest.current.base;
    if (!b) return;
    setSheet(undefined);
    const e = latest.current.episodes?.find((x) => x.season === ep?.season && x.episode === ep?.episode);
    downloads?.add(b, ep && [{ ...ep, name: e?.name }], { source, candidate });
  }, []);
  const addSource = useCallback(() => {
    setSheet(undefined);
    leave();
    openSettings({ page: 'add' });
  }, [leave]);
  const closeSheet = useCallback(() => setSheet(undefined), []);
  // Asked to show the sources (back from a failed play): once, when the title is known.
  const ask = useRef(saved?.sources);
  useEffect(() => {
    const want = ask.current;
    if (!want || !base) return;
    ask.current = undefined;
    const ep =
      want.season !== undefined && want.episode !== undefined
        ? { season: want.season, episode: want.episode }
        : series
          ? latest.current.target.ep
          : undefined;
    openSources(ep);
  }, [base, series, openSources]);

  const onPlay = useCallback(() => play(latest.current.target.ep), [play]);
  const onSources = useCallback(() => {
    const ep = latest.current.target.ep;
    const name = ep
      ? latest.current.episodes?.find((e) => e.season === ep.season && e.episode === ep.episode)?.name
      : undefined;
    openSources(ep, name);
  }, [openSources]);
  const watched = !series && !!entries[id]?.watched;
  const onWatched = useCallback(() => {
    const b = latest.current.base;
    if (b) user.setWatched(b.id, !user.get(b.id)?.watched, { title: b });
  }, []);
  const [picking, setPicking] = useState(false);
  const onSave = useCallback(() => setPicking(true), []);
  const onEpisodeWatched = useCallback((ep: EpisodeRef) => {
    const b = latest.current.base;
    if (!b) return;
    const key = titleKey(b, ep.season, ep.episode);
    const watched = !user.get(key)?.watched;
    // The list stays on its season when Play moves on to the next one.
    setPicked(latest.current.season);
    user.setWatched(key, watched, { title: b, season: ep.season, episode: ep.episode });
    // Continue watching then offers the episode after it, as when it ends playing.
    if (watched)
      void episodeAfter(getCatalog(), b.id, ep).then((next) => {
        if (next) user.setNext(key, next);
      });
  }, []);
  const onFocusRow = useCallback((pos: number) => setLimit((l) => Math.max(l, pos + 8)), []);
  const onRetryEpisodes = useCallback(() => setEpTries((n) => n + 1), []);

  // ── The film's saga: its films in release order, asked once the detail names it ──
  const sagaId = detail?.id === id ? detail.collection?.id : undefined;
  const [saga, setSaga] = useState<{ id: number; titles: Title[] } | undefined>();
  useEffect(() => {
    if (!sagaId) return undefined;
    const known = sagasOf(catalog).get(sagaId);
    if (known) {
      setSaga({ id: sagaId, titles: known });
      return undefined;
    }
    const ctl = new AbortController();
    catalog.preview({ kind: 'tmdb', of: 'collection', id: sagaId }, ctl.signal).then(
      (r) => {
        sagasOf(catalog).set(sagaId, r.titles);
        if (!ctl.signal.aborted) setSaga({ id: sagaId, titles: r.titles });
      },
      () => undefined,
    );
    return () => ctl.abort();
  }, [catalog, sagaId]);
  const sagaTitles = saga && saga.id === sagaId ? saga.titles : undefined;
  // The saga's name without TMDB's "Collection", then its size and years from its films already asked: "Harry Potter ·
  // 8 films · 2001–2011" (a phone's line has no room for the years).
  const sagaName = detail?.collection?.name.replace(/\s*[-–(]?\s*(collezione|collection)\)?$/i, '');
  const sagaTitle = useMemo(() => {
    const years = (sagaTitles ?? []).map((x) => x.year).filter((y): y is number => !!y);
    if (!sagaTitles || sagaTitles.length < 2 || !years.length) return sagaName ?? '';
    const from = Math.min(...years),
      to = Math.max(...years);
    const note = (u.stacked ? t.sagaSize : t.sagaNote)
      .replace('{n}', String(sagaTitles.length))
      .replace('{years}', from === to ? String(from) : `${from}–${to}`);
    return `${sagaName} · ${note}`;
  }, [sagaName, sagaTitles, u.stacked, t]);
  // Without the titles none of the sources has (Hide unavailable): a row shows once its answers are known.
  const avail = useAvailable();
  const sagaShown = sagaTitles && avail.shown(sagaTitles);
  const similarShown = detail?.similar && avail.shown(detail.similar);
  const sagaItems = useMemo(() => posterCards(sagaShown), [sagaShown]);
  const similar = useMemo(() => posterCards(similarShown), [similarShown]);
  // A card of the saga or More like this (row ids 'collection', 'similar') opens its title.
  // What the stable callbacks above and below read at the moment they run.
  const latest = useLatest({
    base,
    episodes,
    target,
    season,
    top,
    busy,
    hasTrailer: !!ids?.length,
    rows: { collection: sagaShown, similar: similarShown } as Record<string, readonly Title[] | undefined>,
  });
  const onPressTitle = useCallback(
    (row: string, pos: number) => {
      const next = latest.current.rows[row]?.[pos];
      if (next && next.id !== id) {
        leave();
        showTitle(next);
      }
    },
    [leave, id],
  );
  const onPerson = useCallback(
    (pos: number) => {
      const p = (latest.current.base as TitleDetail | undefined)?.cast?.[pos];
      if (!p?.id) return;
      leave();
      nav.push('person', { id: p.id, name: p.name, photo: p.photo });
    },
    [leave],
  );

  const resumeShown = useMemo(() => {
    const r = target.resume;
    const left = r ? minutesLeft(r.position, r.duration) : undefined;
    return r && r.duration && left !== undefined
      ? { fraction: r.position / r.duration, text: timeLeft(left, lang, true) }
      : undefined;
  }, [target, lang]);

  // ── Drawing ──
  // Touch screens have no Back key on iOS. Phones: the button over the art, under the status bar, where it stays as the
  // page scrolls (as Browse's header); wide screens: on the left of the text, never over the media box. A TV has the
  // remote's Back.
  const back = u.tv ? null : u.stacked ? (
    <View style={{ position: 'absolute', top: frame.top + 6, left: u.gutter }}>
      <BackButton overArt />
    </View>
  ) : (
    // Low enough for its focus ring to show.
    <View style={{ position: 'absolute', top: frame.top + ringRoom(u), left: 12 }}>
      <BackButton />
    </View>
  );

  // One array while the detail stays (the cast row is memoized); a hook, so above the guard.
  // People with a page scroll with the focus; names only (Cinemeta) are as many as fit, since the remote skips them.
  const cast = useMemo(() => {
    const all = detail?.cast ?? [];
    return all.slice(
      0,
      u.stacked || all.some((c) => c.id)
        ? 21
        : Math.max(1, Math.floor((u.width - frame.rail - u.gutter * 2) / (castWidth(u) + u.gap))),
    );
  }, [detail?.cast, u, frame.rail]);
  if (!base) {
    return (
      <View style={{ flex: 1 }} testID="screen-title">
        {!id || failed ? (
          <View
            style={{
              paddingLeft: u.gutter,
              paddingRight: u.gutter,
              paddingTop: u.stacked ? frame.top + 64 : frame.top + u.px(240),
            }}
          >
            <Text variant="title" style={{ marginBottom: u.size(8, 16) }} testID="title-failed">
              {id ? t.loadFailed : t.missing}
            </Text>
            {id ? (
              <FocusGroup style={{ flexDirection: 'row', marginTop: u.size(12, 24) }}>
                <Button
                  label={t.retry}
                  focusKey="title-retry"
                  onPress={() => setTries((n) => n + 1)}
                  testID="title-retry"
                />
              </FocusGroup>
            ) : null}
          </View>
        ) : (
          <HeaderSkeleton frame={frame} box={box} />
        )}
        {back}
      </View>
    );
  }

  // What Play plays ("Resume", "Resume S1 E2", "Play S1 E3"); the line above it says how much is left.
  const resume = target.resume;
  const code = series && target.ep ? episodeCode(target.ep.season, target.ep.episode) : undefined;
  const playLabel =
    series && target.ep
      ? (resume ? t.continueEpisode : t.playEpisode).replace('{ep}', code!)
      : resume
        ? t.continue
        : t.play;
  // Everything out was seen: the next episode's day, in Play's place.
  const airs =
    target.ep &&
    upcomingDate(
      episodes?.find((e) => e.season === target.ep!.season && e.episode === target.ep!.episode)?.airDate ??
        target.airDate,
      lang,
    );
  const castLoading = !detail && !failed;
  // The art: the card's backdrop until the detail answers (the same URL, warmed when the card was rested on or opened).
  // A poster only when the title has no backdrop: never a poster swapped for a backdrop once shown.
  const backdrop = detail ? (detail.backdrop ?? detail.poster) : (base.backdrop ?? (failed ? base.poster : undefined));
  // A series' seasons and episodes come with the detail: their skeletons hold the place meanwhile.
  const seasonsPending = series && castLoading;
  // A cast that replaced its skeleton fades in.
  if (castLoading) castWaited.current = true;
  const on: Record<Section, boolean> = {
    header: true,
    retry: failed && !detail,
    episodes: series && (season !== undefined || seasonsPending),
    cast: cast.length > 0 || castLoading,
    // A saga of more than this film, with another one to show.
    collection: !!sagaTitles && sagaTitles.length > 1 && sagaItems.some((x) => x.id !== id),
    similar: similar.length > 0,
  };
  const sections = SECTIONS.filter((s) => on[s]);
  shown.current = sections;
  seasonCount.current = seasons.length || (seasonsPending ? 1 : 0);
  const section = (s: Section, node: ReactElement, testID?: string): ReactElement | null =>
    sections.indexOf(s) < 0 ? null : (
      <View
        key={s}
        onLayout={onLayout[s]}
        style={{ paddingTop: gapAbove(u, s) }}
        testID={testID}
        // Where each section starts, for the perf test of the page's opening (loading.spec.ts).
        nativeID={`title-sec-${s}`}
      >
        {node}
      </View>
    );
  return (
    <View style={{ flex: 1 }} testID="screen-title">
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        showsVerticalScrollIndicator={false}
        onLayout={(e) => {
          viewH.current = e.nativeEvent.layout.height;
          look();
        }}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y;
          look();
        }}
      >
        <RevealContext.Provider value={reveal}>
          <View ref={body} style={{ paddingBottom: frame.bottom + u.size(32, 96) }}>
            {section(
              'header',
              <>
                <Header
                  title={base}
                  detail={detail}
                  failed={failed}
                  frame={frame}
                  box={box}
                  playLabel={playLabel}
                  code={code}
                  airs={airs}
                  sources={count?.id === id ? count.n : undefined}
                  resume={resumeShown}
                  watched={watched}
                  onWatched={series ? undefined : onWatched}
                  trailer={!!ids?.length}
                  onTrailer={onTrailer}
                  onDownload={onDownload}
                  onDownloads={onDownloads}
                  onPlay={onPlay}
                  onSources={onSources}
                  onSave={onSave}
                  onActions={setInside}
                />
                {/* After the header, so nothing of it lies over the box. */}
                <MotionView style={[boxStyle(box), dimBox as object]} testID="title-box">
                  <Backdrop uri={backdrop} width={box.width} height={box.height} />
                  {run === 'preview' && top && ids ? (
                    <Trailer
                      ids={ids}
                      width={box.width}
                      height={box.height}
                      muted
                      language={lang}
                      onState={onPreviewState}
                    />
                  ) : null}
                  {/* Into the page with no edge, as Home's hero art; on a phone from its top too, under the status bar. */}
                  <HeroFades width={box.width} height={box.height} left={!u.stacked} />
                  {u.stacked ? <Fade edge="top" size={90} /> : null}
                </MotionView>
              </>,
            )}
            {section(
              'retry',
              <View style={{ paddingHorizontal: u.gutter, marginBottom: u.size(16, 32) }}>
                <Text variant="body" tone="ash" style={{ marginBottom: u.size(10, 16) }}>
                  {t.loadFailed}
                </Text>
                <FocusGroup style={{ flexDirection: 'row' }}>
                  <Button
                    label={t.retry}
                    focusKey="title-retry"
                    onPress={() => setTries((n) => n + 1)}
                    testID="title-retry"
                  />
                </FocusGroup>
              </View>,
            )}
            {section(
              'episodes',
              <Episodes
                u={u}
                titleId={base.id}
                seasons={seasons}
                seasonsPending={seasonsPending}
                season={season ?? -1}
                onSeason={setPicked}
                episodes={episodes}
                marks={marks}
                resumes={target.resume ? target.ep : undefined}
                mountLimit={limit}
                imagesFrom={win.from}
                imagesTo={win.to}
                onRetry={onRetryEpisodes}
                onPlay={play}
                onSources={openSources}
                onWatched={onEpisodeWatched}
                onDownload={download}
                onFocusRow={onFocusRow}
              />,
            )}
            {section(
              'cast',
              <Cast
                u={u}
                t={t}
                cast={cast}
                loading={castLoading}
                waited={castWaited.current}
                images={win.cast}
                onPerson={onPerson}
              />,
              castLoading ? undefined : 'title-cast',
            )}
            {detail?.collection
              ? section(
                  'collection',
                  <Row
                    id="collection"
                    focusPrefix="title-collection"
                    title={sagaTitle}
                    shape="poster"
                    items={sagaItems}
                    inset={u.gutter}
                    mounted
                    images={win.collection}
                    minMount={posIn(saved?.focus, 'title-collection-')}
                    onPressItem={onPressTitle}
                  />,
                )
              : null}
            {section(
              'similar',
              <Row
                id="similar"
                focusPrefix="title-similar"
                title={t.similar}
                shape="poster"
                items={similar}
                inset={u.gutter}
                mounted
                images={win.similar}
                minMount={posIn(saved?.focus, 'title-similar-')}
                onPressItem={onPressTitle}
              />,
            )}
          </View>
        </RevealContext.Provider>
      </ScrollView>
      <StatusFade />
      {back}
      {sheet?.kind === 'sources' ? (
        <SourcesSheet
          title={base}
          ep={sheet.ep}
          subtitle={sheet.subtitle}
          onClose={closeSheet}
          onPick={pick}
          onDownload={downloads && downloadFile}
          onAddSource={addSource}
        />
      ) : sheet?.kind === 'download' ? (
        downloading ? (
          <DownloadMenu id="title-dl" items={[downloading]} onClose={closeSheet} />
        ) : sheet.id ? null : (
          <SeriesDownloadMenu
            id="title-dl"
            title={base}
            next={
              target.ep && !airs
                ? {
                    ...target.ep,
                    name: episodes?.find((e) => e.season === target.ep!.season && e.episode === target.ep!.episode)
                      ?.name,
                  }
                : undefined
            }
            season={episodes && season !== undefined ? { number: season, episodes } : undefined}
            onClose={closeSheet}
          />
        )
      ) : sheet?.kind === 'add' ? (
        <AddSourceSheet onClose={closeSheet} onAddSource={addSource} />
      ) : null}
      {picking ? <ListPicker id="title-picker" title={base} onClose={() => setPicking(false)} /> : null}
      {run === 'full' && ids ? (
        <Portal>
          <FullTrailer
            ids={ids}
            art={detail?.backdrop ?? base.backdrop}
            language={lang}
            onState={onFullState}
            onClose={closeFull}
          />
        </Portal>
      ) : null}
    </View>
  );
}

/** The trailer full screen with sound, over everything. A TV fills the screen and Back
 *  closes it; touch screens and computers keep it 16:9 on black with a close button beside it (below it upright), and a
 *  tap anywhere closes it too. Every key stays here: the page's focus does not move under it. */
function FullTrailer({
  ids,
  art,
  language,
  onState,
  onClose,
}: {
  ids: readonly string[];
  art: string | undefined;
  language: string;
  onState(s: 'playing' | TrailerEnd): void;
  onClose(): void;
}): ReactElement {
  const u = useUi();
  const t = strings[useLang()];
  const close = useLatest(onClose);
  useKey((e) => {
    if (e.key === 'back' && e.type === 'down' && !e.repeat) close.current();
    return true;
  });
  // A 72 dp slot for the button, beside the picture when the screen is wide, under it when upright.
  const slot = u.tv ? 0 : 72;
  const side = u.width > u.height;
  const room = { w: side ? u.width - 2 * slot : u.width * 0.96, h: side ? u.height : u.height - slot };
  const w = u.tv ? u.width : Math.min(room.w, (room.h * 16) / 9);
  const h = u.tv ? u.height : Math.round((w * 9) / 16);
  const closeButton = u.tv ? null : (
    <View style={{ width: slot, height: slot, alignItems: 'center', justifyContent: 'center' }}>
      <IconButton icon="close" label={t.closeTrailer} onPress={onClose} size={44} focusable={false} />
    </View>
  );
  return (
    <Pressable
      onPress={onClose}
      accessibilityLabel={t.closeTrailer}
      style={{
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: media.ink,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: side ? 'row' : 'column',
      }}
      testID="title-trailer-full"
    >
      {side && closeButton ? <View style={{ width: slot }} /> : null}
      <View style={{ width: w, height: h, overflow: 'hidden', backgroundColor: media.stone }}>
        <Backdrop uri={art} width={w} height={h} />
        <Trailer ids={ids} width={w} height={h} muted={false} language={language} onState={onState} />
      </View>
      {closeButton}
    </Pressable>
  );
}

/** The media box inside the page: at its top on a phone (the bar is above the scroll view), top-right on wide screens.
 *  Media stay dark in every theme. */
const boxStyle = (box: HeroBox) =>
  ({
    position: 'absolute',
    left: box.left,
    top: 0,
    width: box.width,
    height: box.height,
    overflow: 'hidden',
    backgroundColor: media.stone,
  }) as const;

/** A title opened without its card (restored, linked): the page's own geometry, pulsing, so nothing moves. */
function HeaderSkeleton({ frame, box }: { frame: Frame; box: HeroBox }): ReactElement {
  const { u } = frame;
  if (u.stacked)
    return (
      <Pulse testID="title-loading">
        <Skel w={box.width} h={box.height} r={0} />
        <View style={{ paddingTop: 12, paddingHorizontal: u.gutter }}>
          <View style={{ height: u.height < 500 ? 44 : 84, justifyContent: 'flex-end', marginBottom: 10 }}>
            <Skel w={220} h={28} />
          </View>
          <View style={{ height: 22, justifyContent: 'center', marginBottom: 16 }}>
            <Skel w={160} h={14} />
          </View>
          <View style={{ flexDirection: 'row' }}>
            <Skel w={(box.column - 10) / 2} h={52} r={u.radius.pill} />
            <View style={{ width: 10 }} />
            <Skel w={(box.column - 10) / 2} h={52} r={u.radius.pill} />
          </View>
        </View>
      </Pulse>
    );
  return (
    <Pulse testID="title-loading" style={{ paddingLeft: u.gutter }}>
      <Skel w={box.width} h={box.height} r={0} style={{ position: 'absolute', left: box.left, top: 0 }} />
      <View
        style={{
          width: box.column,
          minHeight: box.height,
          paddingTop: headTop(u, frame),
          justifyContent: 'flex-end',
        }}
      >
        <View style={{ height: u.px(200), justifyContent: 'flex-end', marginBottom: u.px(24) }}>
          <Skel w={Math.min(box.column, u.px(640))} h={u.px(72)} />
        </View>
        <Skel w={Math.min(box.column, u.px(420))} h={u.px(24)} style={{ marginBottom: u.px(24) }} />
        <View style={{ height: (u.type.body.lineHeight as number) * 4 }} />
      </View>
      {/* The actions at rest: icons. */}
      <View style={{ flexDirection: 'row', alignItems: 'center', height: u.px(72), marginTop: u.px(24) }}>
        {[0, 1, 2, 3, 4].map((k) => (
          <Skel key={k} w={u.px(40)} h={u.px(40)} r={u.radius.pill} style={{ marginRight: u.px(24) }} />
        ))}
      </View>
    </Pulse>
  );
}

const castWidth = (u: Ui): number => u.size(84, 150);
/** Room for a focused photo's ring and growth inside the horizontal scroll view, which clips its content. */
const castPad = (u: Ui): number => (u.stacked ? 0 : ringRoom(u) + Math.ceil(castWidth(u) * 0.03));

/** The cast row (the director first); while the detail loads, circles and name bars in the same places. A person TMDB
 *  knows opens their page (OK on a remote, a tap); Cinemeta's names are not pressable, so the remote skips them. Left
 *  and Right move by position. Memoized: the page renders again as it scrolls (its image window). */
const Cast = memo(function Cast({
  u,
  t,
  cast,
  loading,
  waited,
  images,
  onPerson,
}: {
  u: Ui;
  t: TitleStrings;
  cast: NonNullable<TitleDetail['cast']>;
  loading: boolean;
  waited: boolean;
  images: boolean;
  onPerson(pos: number): void;
}): ReactElement {
  const w = castWidth(u);
  const pad = castPad(u);
  const line = u.type.caption.lineHeight as number;
  const scroll = useRef<ScrollViewInstance>(null);
  const side = useSideArrows(scroll);
  const step = w + u.gap;
  // As a row: glides for a step of 3 people or fewer, unless a key is held.
  const last = useRef(-1);
  const onFocusPos = useCallback(
    (pos: number) => {
      // A TV's pointer focuses what it hovers: the row stays under it.
      if (!focusScrolls()) return;
      const glide = glides() && last.current >= 0 && Math.abs(pos - last.current) <= 3;
      last.current = pos;
      scroll.current?.scrollTo({ x: pos * step, animated: glide });
    },
    [step],
  );
  const next = useCallback(
    (dir: string, from: string) => {
      const to = Number(from.slice('title-cast-'.length)) + (dir === 'left' ? -1 : dir === 'right' ? 1 : NaN);
      return to >= 0 && to < cast.length && cast[to]!.id ? `title-cast-${to}` : undefined;
    },
    [cast],
  );
  return (
    <>
      <Text
        variant="heading"
        accessibilityRole="header"
        style={{ paddingLeft: u.gutter, marginBottom: u.size(10, 20) }}
      >
        {t.cast}
      </Text>
      {loading ? (
        <Pulse testID="title-cast-loading" style={{ flexDirection: 'row', paddingLeft: u.gutter, overflow: 'hidden' }}>
          {Array.from({ length: u.stacked ? 5 : 9 }, (_, k) => (
            <View key={k} style={{ width: w, marginRight: u.gap }}>
              <Skel w={w} h={w} r={u.radius.pill} style={{ marginBottom: u.size(6, 12) }} />
              <View style={{ height: line, justifyContent: 'center' }}>
                <Skel w={w} h={u.size(12, 18)} />
              </View>
              <View style={{ height: line, justifyContent: 'center' }}>
                <Skel w={Math.round(w * 0.6)} h={u.size(12, 18)} />
              </View>
            </View>
          ))}
        </Pulse>
      ) : (
        <Appear after={waited}>
          <FocusGroup focusKey="title-cast" preferred="title-cast-0" next={next}>
            <ScrollView
              ref={scroll}
              horizontal
              showsHorizontalScrollIndicator={false}
              scrollEventThrottle={64}
              onScroll={side.onScroll}
              onLayout={side.onLayout}
              onContentSizeChange={side.onContentSizeChange}
              // The ring's room inside, and as much out, so nothing moves.
              style={{ marginVertical: -pad }}
              contentContainerStyle={{ paddingLeft: u.gutter, paddingRight: u.gutter, paddingVertical: pad }}
            >
              {cast.map((c, i) => (
                <CastCard
                  key={`${i}${c.name}`}
                  u={u}
                  t={t}
                  person={c}
                  pos={i}
                  images={images}
                  onFocusPos={onFocusPos}
                  onPerson={onPerson}
                />
              ))}
            </ScrollView>
            <SideArrows state={side} top={w / 2} inset={u.gutter} />
          </FocusGroup>
        </Appear>
      )}
    </>
  );
});

/** One person: the photo on a stone circle (initials without one), the name and the role. */
const CastCard = memo(function CastCard({
  u,
  t,
  person: c,
  pos,
  images,
  onFocusPos,
  onPerson,
}: {
  u: Ui;
  t: TitleStrings;
  person: NonNullable<TitleDetail['cast']>[number];
  pos: number;
  images: boolean;
  onFocusPos(pos: number): void;
  onPerson(pos: number): void;
}): ReactElement {
  const w = castWidth(u);
  const { ref, focused, pressed, press, onPressIn, onPressOut, onHoverIn, onHoverOut } = usePress({
    focusKey: `title-cast-${pos}`,
    focusable: !!c.id,
    onPress: () => onPerson(pos),
    onFocus: () => onFocusPos(pos),
  });
  const lift = useLift(u, focused, pressed, true) as object;
  const circle = { width: w, height: w, borderRadius: u.radius.pill };
  return (
    <MotionPressable
      ref={ref}
      onPress={c.id ? press : undefined}
      onHoverIn={onHoverIn}
      onHoverOut={onHoverOut}
      onPressIn={c.id ? onPressIn : undefined}
      onPressOut={c.id ? onPressOut : undefined}
      disabled={!c.id}
      accessibilityRole={c.id ? 'button' : undefined}
      accessibilityLabel={c.name}
      style={{ width: w, marginRight: u.gap }}
      testID={`title-cast-${pos}`}
    >
      <MotionView style={[circle, { marginBottom: u.size(6, 12) }, lift]}>
        <View
          style={[circle, { overflow: 'hidden', backgroundColor: color.stone }]}
          testID={`title-cast-circle-${pos}`}
        >
          {c.photo ? null : (
            <View
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                right: 0,
                bottom: 0,
                alignItems: 'center',
                justifyContent: 'center',
              }}
              testID={`title-cast-initials-${pos}`}
            >
              <Text variant="heading" tone="ash">
                {initials(c.name)}
              </Text>
            </View>
          )}
          <Img uri={c.photo} ready={images} width={w} height={w} />
        </View>
        <Ring u={u} radius={w / 2} on={focused} />
      </MotionView>
      <Text variant="caption" numberOfLines={2} style={{ textAlign: 'center' }}>
        {c.name}
      </Text>
      {c.director || c.role ? (
        <Text variant="caption" tone="ash" numberOfLines={2} style={{ textAlign: 'center' }}>
          {c.director ? t.director : c.role}
        </Text>
      ) : null}
    </MotionPressable>
  );
});
