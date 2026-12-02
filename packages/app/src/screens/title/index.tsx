// The title page (params.id: a catalog id such as 'tmdb:movie:603'). What the title is comes from the catalog; what can
// play it from the user's sources, asked only when the user opens Sources (Play asks through the play controller).
// One page that scrolls: header, seasons and episodes, cast, more like this. Episode rows are fixed-height and windowed.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type HostInstance, type ScrollViewInstance } from 'react-native';
import type { Catalog, Episode, Title, TitleDetail } from '@monktv/catalog';
import type { Candidate, Source } from '@monktv/sources';
import { formatRuntime, useLang, useStrings } from '../../i18n';
import { nav, type Params } from '../../nav';
import { player } from '../../play';
import { openTitle, openedTitle, sources as sourcesStore, titleKey, useCatalog, user, useUser } from '../../state';
import {
  Button,
  FocusGroup,
  IconButton,
  Img,
  RevealContext,
  Row,
  Text,
  color,
  atRest,
  getCurrentFocusKey,
  type CardItem,
  type Measurable,
  type Ui,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Episodes, episodeRowHeight, type EpisodeMark } from './Episodes';
import { Header, HeaderArt } from './Header';
import { minutesLeft, orderedSeasons, targetOf, type EpisodeRef } from './logic';
import { AddSourceSheet, SourcesSheet } from './SourcesSheet';
import { shellStrings } from '../../shell/strings';
import { strings, type TitleStrings } from './strings';

/** Restore state in this page's nav entry. `sources` (set by another screen, e.g. the player's "Other sources", with
 *  nav.save before nav.back) opens the sources panel once, for that episode when it names one. */
export interface TitleSaved {
  focus?: string;
  season?: number;
  sources?: { season?: number; episode?: number };
}

type SheetState = { kind: 'sources'; ep?: EpisodeRef; subtitle?: string } | { kind: 'add' } | undefined;

// ── Answers kept per catalog, so Back to a title (from the player or another title) shows it at once ──
const answers = new WeakMap<Catalog, Map<string, unknown>>();
function cached<T>(catalog: Catalog, key: string): T | undefined {
  return answers.get(catalog)?.get(key) as T | undefined;
}
function remember(catalog: Catalog, key: string, value: unknown): void {
  let m = answers.get(catalog);
  if (!m) {
    m = new Map();
    answers.set(catalog, m);
  }
  m.delete(key);
  m.set(key, value);
  if (m.size > 60) {
    const oldest = m.keys().next();
    if (!oldest.done) m.delete(oldest.value);
  }
}

const code = (t: TitleStrings, ep: EpisodeRef): string =>
  t.episodeCode.replace('{s}', String(ep.season)).replace('{e}', String(ep.episode));
/** The position in a focus key such as 'title-ep-12' or 'title-similar-3'. */
function posIn(focus: string | undefined, prefix: string): number | undefined {
  if (!focus || focus.indexOf(prefix) !== 0) return undefined;
  const n = parseInt(focus.slice(prefix.length), 10);
  return n >= 0 ? n : undefined;
}

export default function TitleScreen({ params, saved, save }: ScreenProps<Params, TitleSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const lang = useLang();
  const t = strings[lang];
  const shell = useStrings(shellStrings);
  const catalog = useCatalog();
  const id = typeof params.id === 'string' ? params.id : '';
  const entries = useUser((s) => s.entries);

  // ── The title: a snapshot the user data kept is the first paint; the catalog's detail follows ──
  const [detail, setDetail] = useState<TitleDetail | undefined>(() =>
    id ? cached<TitleDetail>(catalog, `t:${id}`) : undefined,
  );
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    const known = cached<TitleDetail>(catalog, `t:${id}`);
    if (known) {
      setDetail(known);
      return undefined;
    }
    const ctl = new AbortController();
    setFailed(false);
    catalog.title(id, ctl.signal).then(
      (d) => {
        remember(catalog, `t:${id}`, d);
        if (!ctl.signal.aborted) setDetail(d);
      },
      () => {
        if (!ctl.signal.aborted) setFailed(true);
      },
    );
    return () => ctl.abort();
  }, [catalog, id, tries]);
  const snapshot = useMemo((): Title | undefined => {
    if (entries[id]?.title) return entries[id]!.title;
    for (const k of Object.keys(entries)) if (entries[k]!.title?.id === id) return entries[k]!.title;
    // The card the user pressed: name, facts, overview and art from the first frame.
    return openedTitle(id);
    // Only the first paint needs it: not recomputed when the user data changes.
  }, [id]);
  const base: Title | TitleDetail | undefined = detail ?? snapshot;
  const series = (base?.type ?? (id.indexOf('tmdb:tv:') === 0 ? 'series' : 'movie')) === 'series';

  // ── What Play plays ──
  const seasons = useMemo(() => orderedSeasons(detail?.seasons), [detail]);
  const target = useMemo(
    () => (base ? targetOf(base, seasons, entries, (k) => user.resumeAt(k)) : {}),
    [base, seasons, entries],
  );
  const [picked, setPicked] = useState<number | undefined>(saved?.season);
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
    const known = cached<Episode[]>(catalog, epKey);
    if (known) {
      setEps({ key: epKey, list: known });
      return undefined;
    }
    const ctl = new AbortController();
    catalog.episodes(id, season, ctl.signal).then(
      (list) => {
        remember(catalog, epKey, list);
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
  const rowsNode = useRef<HostInstance>(null);
  const castNode = useRef<HostInstance>(null);
  const simNode = useRef<HostInstance>(null);
  const [win, setWin] = useState({ from: 0, to: -1, cast: false, similar: false });
  const pending = useRef(false);
  const later = useRef<() => void>(() => undefined);
  const alive = useRef(true);
  useEffect(
    () => () => {
      alive.current = false;
      later.current();
    },
    [],
  );
  /** Where a section is now, in page coordinates (layout events do not report moves). */
  const yOf = (node: unknown): Promise<number | undefined> =>
    new Promise((res) => {
      const n = node as Measurable | null;
      if (!n || !body.current) {
        res(undefined);
        return;
      }
      n.measureLayout(
        body.current,
        (_x, y) => res(y),
        () => res(undefined),
      );
    });
  const measure = useCallback(() => {
    void Promise.all([yOf(rowsNode.current), yOf(castNode.current), yOf(simNode.current)]).then(([rows, cast, sim]) => {
      if (!alive.current) return;
      const y = scrollY.current,
        h = viewH.current,
        near = u.px(200);
      const from = rows === undefined ? 0 : Math.max(0, Math.floor((y - rows) / rowH) - 1);
      const to = rows === undefined ? -1 : Math.floor((y + h - rows) / rowH) + 1;
      const seen = (top: number | undefined): boolean => top !== undefined && top < y + h + near;
      if (to >= 0) setLimit((l) => Math.max(l, to + 6));
      const next = { from, to, cast: seen(cast), similar: seen(sim) };
      setWin((w) =>
        w.from === next.from && w.to === next.to && w.cast === next.cast && w.similar === next.similar ? w : next,
      );
    });
  }, [rowH, u]);
  // At most once a frame, while the keys rest: on touch the photos and posters load while the page still moves; on a
  // TV after the key rest.
  const look = useCallback(() => {
    if (pending.current) return;
    pending.current = true;
    later.current = atRest(() =>
      requestAnimationFrame(() => {
        pending.current = false;
        measure();
      }),
    );
  }, [measure]);

  // ── The page: scrolls to what the remote focuses ──
  const scroll = useRef<ScrollViewInstance>(null);
  const reveal = useCallback((node: Measurable) => {
    if (!body.current) return;
    node.measureLayout(
      body.current,
      (_x, top, _w, h) => {
        // The header stays whole while its buttons have the focus.
        const y = top < viewH.current * 0.6 ? 0 : Math.max(0, top + h / 2 - viewH.current / 2);
        scroll.current?.scrollTo({ y, animated: false });
      },
      () => undefined,
    );
  }, []);

  // ── Leaving and coming back ──
  const seasonNow = useRef(season);
  seasonNow.current = season;
  const opener = useRef<string | undefined>(undefined);
  const leave = useCallback(() => {
    const cur = getCurrentFocusKey();
    const focus = cur && cur.indexOf('title-src') !== 0 && cur.indexOf('title-add') !== 0 ? cur : opener.current;
    save({ ...(focus ? { focus } : {}), ...(seasonNow.current !== undefined ? { season: seasonNow.current } : {}) });
  }, [save]);
  useInitialFocus(saved?.focus ?? 'title-play', !!base);

  // ── Actions ──
  const [sheet, setSheet] = useState<SheetState>();
  const latest = useRef({ base, episodes, target });
  latest.current = { base, episodes, target };
  const noSource = (): boolean => {
    if (sourcesStore.getState().entries.some((e) => e.enabled)) return false;
    opener.current = getCurrentFocusKey();
    setSheet({ kind: 'add' });
    return true;
  };
  const play = useCallback(
    (ep?: EpisodeRef, fromStart?: boolean) => {
      const b = latest.current.base;
      if (!b || noSource()) return;
      leave();
      nav.push('player');
      void player.playTitle(b, ep, undefined, fromStart);
    },
    [leave],
  );
  const openSources = useCallback(
    (ep?: EpisodeRef, name?: string) => {
      if (noSource()) return;
      opener.current = getCurrentFocusKey();
      setSheet({ kind: 'sources', ...(ep ? { ep, subtitle: `${code(t, ep)}${name ? `  ${name}` : ''}` } : {}) });
    },
    [t],
  );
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
  const addSource = useCallback(() => {
    setSheet(undefined);
    leave();
    nav.push('settings', { page: 'add' });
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
  const onStartOver = useCallback(() => play(latest.current.target.ep, true), [play]);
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
  const fav = !!entries[id]?.fav;
  const onFav = useCallback(() => {
    const b = latest.current.base;
    if (b) user.toggleFavourite(b.id, { title: b });
  }, []);
  const onEpisodePlay = useCallback((ep: EpisodeRef) => play(ep), [play]);
  const onEpisodeWatched = useCallback((ep: EpisodeRef) => {
    const b = latest.current.base;
    if (!b) return;
    const key = titleKey(b, ep.season, ep.episode);
    user.setWatched(key, !user.get(key)?.watched, { title: b, season: ep.season, episode: ep.episode });
  }, []);
  const onFocusRow = useCallback((pos: number) => setLimit((l) => Math.max(l, pos + 8)), []);
  const onSeason = useCallback((n: number) => setPicked(n), []);
  const onRetryEpisodes = useCallback(() => setEpTries((n) => n + 1), []);

  // ── More like this ──
  const similar = useMemo(
    (): CardItem[] =>
      (detail?.similar ?? []).map((x) =>
        x.poster ? { id: x.id, title: x.name, image: x.poster } : { id: x.id, title: x.name },
      ),
    [detail],
  );
  const onPressSimilar = useCallback(
    (_row: string, pos: number) => {
      const next = latest.current.base && (latest.current.base as TitleDetail).similar?.[pos];
      if (next) {
        leave();
        openTitle(next);
        nav.push('title', { id: next.id });
      }
    },
    [leave],
  );
  const noop = useCallback(() => undefined, []);

  const resumeShown = useMemo(() => {
    const r = target.resume;
    const left = r ? minutesLeft(r.position, r.duration) : undefined;
    return r && r.duration && left !== undefined
      ? { fraction: r.position / r.duration, text: t.left.replace('{t}', formatRuntime(left)) }
      : undefined;
  }, [target, t]);

  // ── Drawing ──
  // Touch screens have no Back key on iOS: a floating button over the art, out of the remote's way.
  const back = u.tv ? null : (
    <View style={{ position: 'absolute', top: frame.top + 4, left: 12 }}>
      <IconButton
        icon="back"
        label={shell.back}
        onPress={() => nav.back()}
        focusable={false}
        overVideo
        size={44}
        testID="header-back"
      />
    </View>
  );

  if (!base) {
    const bar = (width: number, height: number, below: number, pill = false): ReactElement => (
      <View
        style={{
          width,
          height,
          borderRadius: pill ? u.radius.pill : u.radius.poster,
          backgroundColor: color.stone,
          marginBottom: below,
        }}
      />
    );
    return (
      <View style={{ flex: 1 }} testID="screen-title">
        {!id || failed ? (
          <View
            style={{
              paddingLeft: u.gutter,
              paddingRight: u.gutter,
              paddingTop: frame.top + (u.stacked ? 64 : u.px(240)),
            }}
          >
            <Text variant="title" style={{ marginBottom: u.stacked ? 8 : u.px(16) }} testID="title-failed">
              {id ? t.loadFailed : t.missing}
            </Text>
            {id ? (
              <FocusGroup style={{ flexDirection: 'row', marginTop: u.stacked ? 12 : u.px(24) }}>
                <Button
                  label={t.retry}
                  focusKey="title-retry"
                  onPress={() => setTries((n) => n + 1)}
                  testID="title-retry"
                />
              </FocusGroup>
            ) : null}
          </View>
        ) : u.stacked ? (
          // A title opened without its card (restored, linked): the header's own geometry, so nothing moves.
          <View testID="title-loading">
            <View style={{ height: Math.round((u.width * 9) / 16) + frame.top, backgroundColor: color.stone }} />
            <View style={{ marginTop: -24, paddingHorizontal: u.gutter }}>
              <View style={{ height: 84, justifyContent: 'flex-end', marginBottom: 10 }}>{bar(220, 28, 0)}</View>
              {bar(160, 14, 24)}
              {bar(u.width - 2 * u.gutter, u.button, 10, true)}
              {bar(u.width - 2 * u.gutter, u.button, 0, true)}
            </View>
          </View>
        ) : (
          <View testID="title-loading" style={{ paddingLeft: u.gutter, paddingTop: frame.top + u.px(240) }}>
            {bar(u.px(640), u.px(72), u.px(28))}
            {bar(u.px(420), u.px(24), u.px(48))}
            <View style={{ flexDirection: 'row' }}>
              {bar(u.px(200), u.button, 0, true)}
              <View style={{ width: u.px(20) }} />
              {bar(u.px(200), u.button, 0, true)}
            </View>
          </View>
        )}
        {back}
      </View>
    );
  }

  const resume = target.resume;
  const playLabel =
    series && target.ep
      ? (resume ? t.continueEpisode : t.playEpisode).replace('{ep}', code(t, target.ep))
      : resume
        ? t.continue
        : t.play;
  const cast = (detail?.cast ?? []).slice(
    0,
    u.stacked ? 15 : Math.max(1, Math.floor((u.width - frame.rail - u.gutter * 2) / (castWidth(u) + u.gap))),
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
          <View ref={body} style={{ paddingBottom: frame.bottom + (u.stacked ? 32 : u.px(96)) }}>
            {u.stacked ? null : (
              <HeaderArt uri={detail?.backdrop ?? base.backdrop} u={u} width={u.width - frame.rail} />
            )}
            <Header
              title={base}
              detail={detail}
              frame={frame}
              playLabel={playLabel}
              {...(resumeShown ? { resume: resumeShown, onStartOver } : {})}
              {...(series ? {} : { watched, onWatched })}
              fav={fav}
              onPlay={onPlay}
              onSources={onSources}
              onFav={onFav}
            />
            {failed && !detail ? (
              <View style={{ paddingHorizontal: u.gutter, marginBottom: u.stacked ? 16 : u.px(32) }}>
                <Text variant="body" tone="ash" style={{ marginBottom: u.stacked ? 10 : u.px(16) }}>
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
              </View>
            ) : null}
            {series && season !== undefined ? (
              <View style={{ marginTop: u.stacked ? 20 : 0 }}>
                <Episodes
                  u={u}
                  seasons={seasons}
                  season={season}
                  onSeason={onSeason}
                  episodes={episodes}
                  marks={marks}
                  mountLimit={limit}
                  imagesFrom={win.from}
                  imagesTo={win.to}
                  onRetry={onRetryEpisodes}
                  onPlay={onEpisodePlay}
                  onSources={openSources}
                  onWatched={onEpisodeWatched}
                  onFocusRow={onFocusRow}
                  rowsRef={rowsNode}
                  onRowsLayout={look}
                />
              </View>
            ) : null}
            {cast.length ? (
              <View ref={castNode} style={{ marginTop: u.stacked ? 16 : u.px(40) }} testID="title-cast" onLayout={look}>
                <Text
                  variant="heading"
                  accessibilityRole="header"
                  style={{ paddingLeft: u.gutter, marginBottom: u.stacked ? 10 : u.px(20) }}
                >
                  {t.cast}
                </Text>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  scrollEnabled={u.stacked}
                  contentContainerStyle={{ paddingLeft: u.gutter, paddingRight: u.gutter }}
                >
                  {cast.map((c, i) => (
                    <Person key={`${i}${c.name}`} name={c.name} role={c.role} photo={c.photo} u={u} images={win.cast} />
                  ))}
                </ScrollView>
              </View>
            ) : null}
            {similar.length ? (
              <View ref={simNode} style={{ marginTop: u.stacked ? 16 : u.px(40) }} onLayout={look}>
                <Row
                  id="similar"
                  focusPrefix="title-similar"
                  title={t.similar}
                  shape="poster"
                  items={similar}
                  inset={u.gutter}
                  mounted
                  images={win.similar}
                  {...(posIn(saved?.focus, 'title-similar-')
                    ? { minMount: posIn(saved?.focus, 'title-similar-') }
                    : {})}
                  onFocusItem={noop}
                  onPressItem={onPressSimilar}
                />
              </View>
            ) : null}
          </View>
        </RevealContext.Provider>
      </ScrollView>
      {back}
      {sheet?.kind === 'sources' ? (
        <SourcesSheet
          title={base}
          {...(sheet.ep ? { ep: sheet.ep } : {})}
          {...(sheet.subtitle ? { subtitle: sheet.subtitle } : {})}
          onClose={closeSheet}
          onPick={pick}
          onAddSource={addSource}
        />
      ) : sheet?.kind === 'add' ? (
        <AddSourceSheet onClose={closeSheet} onAddSource={addSource} />
      ) : null}
    </View>
  );
}

const castWidth = (u: Ui): number => (u.stacked ? 84 : u.px(150));

/** One cast member: not focusable (there is no person page), so the remote skips the row. */
function Person({
  name,
  role,
  photo,
  u,
  images,
}: {
  name: string;
  role?: string;
  photo?: string;
  u: Ui;
  images: boolean;
}): ReactElement {
  const w = castWidth(u);
  return (
    <View style={{ width: w, marginRight: u.gap }}>
      <View
        style={{
          width: w,
          height: w,
          borderRadius: u.radius.pill,
          overflow: 'hidden',
          backgroundColor: color.stone,
          marginBottom: u.stacked ? 6 : u.px(12),
        }}
      >
        <Img uri={photo} ready={images} width={w} height={w} />
      </View>
      <Text variant="caption" numberOfLines={2}>
        {name}
      </Text>
      {role ? (
        <Text variant="caption" tone="ash" numberOfLines={2}>
          {role}
        </Text>
      ) : null}
    </View>
  );
}
