// Home: the hero (picked per visit from the Top 10 and trending rows; on TV it then follows the focused title after
// 420 ms of rest; phones swipe through the visit's heroes), then the rows in the user's order: Continue watching,
// favourite channels, the catalog's rows and the user's own; a held Continue watching card (touch or OK) offers to take
// its title off the row, and a finished episode's card is the next one, played from its start. Works with no source
// (the guided setup offers to add one).
// On a TV the focused poster opens at rest into a wide card with the backdrop, the logo (from the hero's detail, which
// follows the focus) and a short synopsis. In the Cards layout (wide screens, as ARVIO's TV home) there is no billboard:
// the rows start under the top bar with large posters, the remote starts in them, the focused row says under its cards
// what the focused title is (About), and the focused poster opens into a 16:9 card after CARD_OPEN_MS and plays the
// hero's trailer inside, muted, while nothing else plays and no sheet is open (the hero follows the focus at rest).
// Rows have fixed heights and are windowed by hand: only rows near the view or the focus mount their cards, rows load
// when they first mount, and images wait for the view to rest. On a phone a gear on the hero's top right opens
// Settings, pushed in Home; on an iPhone Search sits beside it (its system bar holds the five sections).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { trailers } from '@monktv/player';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Catalog, Row as CatalogRow, Option, Title, TitleDetail } from '@monktv/catalog';
import type { Channel } from '@monktv/sources';
import { episodeCode, useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { rowTitle } from '../../i18n/rows';
import { nav, useKey, type Params } from '../../nav';
import { player, playStrings, usePlay, type Zap } from '../../play';
import { animation, platform } from '../../platform';
import {
  minutesLeft,
  openTitle,
  playable,
  recentHeroes,
  rememberHero,
  sources,
  useCatalog,
  user,
  useSettings,
  useUser,
  type ContinueEntry,
  type UserEntry,
} from '../../state';
import {
  ChromeButton,
  FocusGroup,
  Row,
  atRest,
  keyRest,
  cardSize,
  doesFocusableExist,
  Text,
  focusScrolls,
  getCurrentFocusKey,
  motion,
  rowHeight,
  setFocus,
  toast,
  useLayerOpen,
  type CardItem,
  type CardShape,
  useChrome,
  glides,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { useAddonRows } from './addons';
import { openSearch, openSettings, searchPushed } from '../../shell/sections';
import { shellStrings } from '../../shell/strings';
import { About, Billboard, BillboardArt } from './Billboard';
import {
  SERVICES_ROW,
  builtInRows,
  cachedRows,
  firstRow,
  heroPages,
  heroPool,
  heroRows,
  homeOrder,
  loadedRows,
  onlyRows,
  mountedRows,
  pickHero,
  shortOverview,
  visitHeroes,
  type RowData,
} from './model';
import { strings } from './strings';

const ROW_LIMIT = 30;
const MAX_PAGES = 3;

interface HomeSaved {
  focus?: string;
  row?: string;
  pos?: number;
  hero?: Title;
}

interface Block {
  id: string;
  kind: 'continue' | 'favs' | 'list' | 'services' | 'catalog';
  title: string;
  shape: CardShape;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  row?: CatalogRow;
}

/** Rows whose cards are not titles (channels, services): they never open, nor tell what a title is. */
const notTitles = (b: Block | undefined): boolean => !!b && (b.kind === 'favs' || b.kind === 'services');

/** The streaming services of each catalog, once asked: Back to Home shows them at once. */
const servicesOf = new WeakMap<Catalog, Option[]>();

/** Whether row `i` can take the remote's focus: drawn, with titles. */
const takesFocus = (bs: readonly Block[], mounted: ReadonlySet<number>, i: number): boolean =>
  mounted.has(i) && !!bs[i]?.items?.length;

const episodeLabel = (e: UserEntry): string | undefined =>
  e.season !== undefined && e.episode !== undefined ? episodeCode(e.season, e.episode) : undefined;

/** The visit's heroes, picked once per catalog when the rows they come from have answered (or failed). */
function visitOf(
  catalog: Catalog,
  from: readonly CatalogRow[],
  data: Readonly<Record<string, RowData>>,
): Title[] | undefined {
  const known = visitHeroes.get(catalog);
  if (known) return known;
  if (!from.length || !from.every((r) => data[r.id] && (data[r.id]!.titles.length || data[r.id]!.done)))
    return undefined;
  const pool = heroPool(from.map((r) => data[r.id]!.titles));
  const pick = pickHero(pool, recentHeroes());
  if (!pick) return undefined;
  const pages = heroPages(pool, pick);
  visitHeroes.set(catalog, pages);
  return pages;
}

export default function Home({ saved, save, top }: ScreenProps<Params, HomeSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  /** The Cards layout: large posters in every row, no billboard. */
  const large = frame.cards;
  const c = useChrome();
  const t = useStrings(strings);
  const pt = useStrings(playStrings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const home = useSettings((s) => s.home);
  const entries = useUser((s) => s.entries);
  const cont = useMemo(() => user.continueWatching(), [entries]);
  const favs = useMemo(() => user.favouriteChannels(), [entries]);
  /** My list: the favourite titles (an account's watchlist too), newest first. */
  const mine = useMemo(() => user.favouriteTitles().map((e) => e.title!), [entries]);
  // A held card's actions (the Watchlist, watched, taking it off Continue watching): said once, the first time the
  // user has a row of their own (Continue watching, the Watchlist).
  useCardHint(top && (cont.length > 0 || mine.length > 0));

  // ── Rows in the user's order ──
  const builtIn = useMemo(() => new Map(catalog.rows().map((r) => [r.id, r])), [catalog]);
  const custom = useMemo(() => {
    const out = new Map<string, CatalogRow>();
    for (const c of home.custom ?? []) {
      const r = catalog.customRow(c.id, c.def);
      if (r) out.set(c.id, r);
    }
    return out;
  }, [catalog, home.custom]);
  const extra = useMemo(() => [...custom.values()], [custom]);
  const addonRows = useAddonRows();
  const addons = useMemo(() => new Map(addonRows.map((r) => [r.id, r])), [addonRows]);
  const order = useMemo(() => {
    const hidden = home.hidden ?? [];
    return homeOrder(builtInRows(catalog).concat([...addons.keys()]), home.custom ?? [], home.order).filter(
      (e) => e.custom || hidden.indexOf(e.id) < 0,
    );
  }, [catalog, addons, home]);

  // ── Streaming services (as ARVIO's Services rail), asked once per catalog ──
  const [services, setServices] = useState(() => ({ catalog, list: servicesOf.get(catalog) }));
  const serviceList = services.catalog === catalog ? services.list : servicesOf.get(catalog);
  const wantServices = order.some((e) => e.id === SERVICES_ROW);
  useEffect(() => {
    if (!wantServices || servicesOf.get(catalog)) return undefined;
    const ctl = new AbortController();
    catalog.services(ctl.signal).then(
      (list) => {
        servicesOf.set(catalog, list);
        if (!ctl.signal.aborted) setServices({ catalog, list });
      },
      () => {
        if (!ctl.signal.aborted) setServices({ catalog, list: [] });
      },
    );
    return () => ctl.abort();
  }, [catalog, wantServices]);
  const serviceItems = useMemo(
    () =>
      serviceList?.map((o): CardItem => ({
        id: `service-${o.id}`,
        title: o.name,
        logo: true,
        ...(o.logo ? { image: o.logo } : {}),
      })),
    [serviceList],
  );

  // ── Catalog rows: loaded when first mounted, more pages near their end ──
  const [state, setState] = useState(() => ({ catalog, rows: cachedRows(catalog, extra) }));
  const data = state.catalog === catalog ? state.rows : cachedRows(catalog, extra);
  const dataNow = useRef(data);
  dataNow.current = data;
  /** The ids of the catalog rows Home shows (set below, once the blocks are known): only those stay loaded. */
  const shown = useRef<ReadonlySet<string> | undefined>(undefined);
  const setData = useCallback(
    (f: (d: Readonly<Record<string, RowData>>) => Readonly<Record<string, RowData>>) => {
      setState((s) => {
        const all = f(s.catalog === catalog ? s.rows : cachedRows(catalog, extra));
        const rows = shown.current ? onlyRows(all, shown.current) : all;
        loadedRows.set(catalog, rows);
        return { catalog, rows };
      });
    },
    [catalog, extra],
  );
  const loading = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const map = loading.current;
    return () => {
      map.forEach((c) => c.abort());
      map.clear();
    };
  }, [catalog]);
  const loadRow = useCallback(
    (row: CatalogRow, more: boolean) => {
      const cur = dataNow.current[row.id];
      if (loading.current.has(row.id) || (cur && (!more || cur.done || cur.page >= MAX_PAGES))) return;
      const page = cur ? cur.page + 1 : 1;
      const ctl = new AbortController();
      loading.current.set(row.id, ctl);
      row.load(page, ctl.signal).then(
        (titles) => {
          if (ctl.signal.aborted) return;
          loading.current.delete(row.id);
          setData((d) => {
            const old = d[row.id];
            const ids = new Set(old ? old.titles.map((x) => x.id) : []);
            const add = titles.filter((x) => !ids.has(x.id));
            return {
              ...d,
              [row.id]: {
                titles: old ? old.titles.concat(add) : add,
                page,
                done: !add.length || row.style === 'top10',
              },
            };
          });
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(row.id);
          // A row that fails goes away; one that already has titles keeps them.
          setData((d) => ({
            ...d,
            [row.id]: { titles: d[row.id]?.titles ?? [], page, done: true, failed: !d[row.id]?.titles.length },
          }));
        },
      );
    },
    [setData],
  );

  // ── Blocks ──
  // Per row's titles and the watched set: a row's cards keep their identity until either changes.
  const cards = useRef(new WeakMap<Title[], { seen: Set<string>; items: CardItem[] }>());
  const bigCards = useRef(new WeakMap<Title[], { seen: Set<string>; items: CardItem[] }>());
  const contItems = useMemo(
    () =>
      cont.map((e): CardItem => {
        const title = e.title!;
        const item: CardItem = { id: e.key, title: title.name };
        const image = large ? (title.poster ?? title.backdrop) : (title.backdrop ?? title.poster);
        if (image) item.image = image;
        if (large && title.backdrop) item.backdrop = title.backdrop;
        if (title.logo) item.mark = title.logo;
        const left = minutesLeft(e.position, e.duration);
        const sub = [
          episodeLabel(e),
          e.upNext ? t.nextEpisode : left ? t.minLeft.replace('{n}', String(left)) : undefined,
        ]
          .filter((x) => !!x)
          .join(' · ');
        if (sub) item.sub = sub;
        if (e.duration && e.position) item.progress = e.position / e.duration;
        return item;
      }),
    [cont, t, large],
  );
  const favItems = useMemo(
    () =>
      favs.map((e): CardItem => {
        const item: CardItem = { id: e.key, title: e.channel!.name, logo: true, badge: t.live };
        if (e.channel!.logo) item.image = e.channel!.logo;
        return item;
      }),
    [favs, t],
  );
  // Films the user watched (their tick), by a key that changes only when the set does.
  const seenKey = useMemo(
    () =>
      Object.keys(entries)
        .filter((k) => entries[k]!.watched && entries[k]!.title?.type === 'movie' && k === entries[k]!.title!.id)
        .sort()
        .join(' '),
    [entries],
  );
  const watchedSet = useMemo(() => new Set(seenKey ? seenKey.split(' ') : []), [seenKey]);
  const mineItems = useMemo(
    () =>
      mine.map((x): CardItem => {
        const item: CardItem = { id: x.id, title: x.name, of: x };
        if (watchedSet.has(x.id)) item.watched = true;
        if (x.poster) item.image = x.poster;
        if (large && x.backdrop) item.backdrop = x.backdrop;
        return item;
      }),
    [mine, large, watchedSet],
  );
  const blocks = useMemo(() => {
    const out: Block[] = [];
    for (const e of order) {
      if (out.length >= ROW_LIMIT) break;
      if (e.id === 'continue') {
        if (contItems.length)
          out.push({
            id: 'continue',
            kind: 'continue',
            title: t.continueWatching,
            shape: large ? 'card' : 'wide',
            items: contItems,
          });
        continue;
      }
      if (e.id === 'list') {
        if (mineItems.length)
          out.push({ id: 'list', kind: 'list', title: t.myList, shape: large ? 'card' : 'poster', items: mineItems });
        continue;
      }
      if (e.id === SERVICES_ROW) {
        if (!serviceItems || serviceItems.length)
          out.push({
            id: SERVICES_ROW,
            kind: 'services',
            title: t.services,
            shape: large ? 'card' : 'wide',
            items: serviceItems,
          });
        continue;
      }
      if (e.id === 'favs') {
        if (favItems.length)
          out.push({
            id: 'favs',
            kind: 'favs',
            title: t.favouriteChannels,
            shape: large ? 'card' : 'wide',
            items: favItems,
          });
        continue;
      }
      const row = e.custom ? custom.get(e.id) : (builtIn.get(e.id) ?? addons.get(e.id));
      if (!row) continue;
      const d = data[row.id];
      if (d && d.done && !d.titles.length) continue;
      const style = e.custom ? e.custom.style : row.style;
      const shape: CardShape = large ? 'card' : style === 'top10' ? 'top10' : style === 'wide' ? 'wide' : 'poster';
      let items: CardItem[] | undefined;
      if (d) {
        const made = large ? bigCards.current : cards.current;
        const kept = made.get(d.titles);
        items = kept && kept.seen === watchedSet ? kept.items : undefined;
        if (!items) {
          items = d.titles.map((x): CardItem => {
            if (large) {
              const item: CardItem = { id: x.id, title: x.name, of: x };
              if (x.poster) item.image = x.poster;
              if (x.backdrop) item.backdrop = x.backdrop;
              if (watchedSet.has(x.id)) item.watched = true;
              return item;
            }
            const image = shape === 'wide' ? (x.backdrop ?? x.poster) : x.poster;
            const item: CardItem = { id: x.id, title: x.name, of: x };
            if (watchedSet.has(x.id)) item.watched = true;
            if (image) item.image = image;
            if (shape === 'wide' && x.genres?.[0]) item.sub = genreName(x.genres[0], lang);
            // What an opened TV poster shows.
            if (platform.isTV && shape !== 'wide') {
              if (x.backdrop) item.backdrop = x.backdrop;
              if (x.overview) item.about = shortOverview(x.overview);
            }
            return item;
          });
          made.set(d.titles, { seen: watchedSet, items });
        }
      }
      out.push({
        id: e.id,
        kind: 'catalog',
        row,
        title: e.custom ? e.custom.name : rowTitle(row, lang),
        shape,
        items,
      });
    }
    return out;
  }, [order, contItems, favItems, mineItems, serviceItems, builtIn, addons, custom, data, lang, t, large, watchedSet]);
  const failed =
    builtIn.size > 0 &&
    [...builtIn.values()].every((r) => {
      const d = data[r.id];
      return d && d.done && !d.titles.length;
    });

  // ── Windowing ──
  const ids = useMemo(() => blocks.map((b) => b.id), [blocks]);
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + rowHeight(u, b.shape));
    return out;
  }, [blocks, u]);
  // Wide: the billboard's fixed height (none in the Cards layout).
  const billboardH = large ? 0 : u.billboard;
  const viewH = u.stacked ? u.height : u.height - frame.bar - billboardH;
  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  // What the scroll view holds above the rows: the phone's billboard.
  const heroH = useRef(0);
  const lead = useCallback(() => (u.stacked ? heroH.current : 0), [u.stacked]);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  // The view once it has rested: images, and the rows just beyond it, follow it. Keys: 120 ms after the last key (a
  // held key mounts and loads nothing). Touch: at once, in the same render as the view (one commit per row crossed,
  // not per event).
  const [rested, setRested] = useState(seen);
  const look = useCallback(() => {
    const at = y.current - lead();
    let from = 0,
      to = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (tops[i + 1]! <= at) from = i + 1;
      if (tops[i]! < at + viewH) to = i;
    }
    const same = (x: { from: number; to: number }) => (x.from === from && x.to === to ? x : { from, to });
    setSeen(same);
    if (keyRest.getState().resting) setRested(same);
  }, [tops, viewH, lead]);
  useLayoutEffect(look, [look]);
  useLayoutEffect(() => atRest(() => setRested((r) => (r.from === seen.from && r.to === seen.to ? r : seen))), [seen]);
  const [focusedRow, setFocusedRow] = useState<string | undefined>(saved?.row);
  const focusedAt = focusedRow ? ids.indexOf(focusedRow) : -1;
  const mounted = useMemo(
    () => mountedRows((i) => !!blocks[i]?.items?.length, blocks.length, seen, rested, focusedAt, !platform.isTV),
    [blocks, seen, rested, focusedAt],
  );
  const mountedNow = useRef(mounted);
  mountedNow.current = mounted;

  // ── The hero: the visit's pick, from the Top 10 and trending rows once they have answered ──
  const heroFrom = useMemo(
    () => heroRows(order.flatMap((e) => (e.custom || !builtIn.has(e.id) ? [] : [builtIn.get(e.id)!]))),
    [order, builtIn],
  );
  shown.current = useMemo(
    () => new Set(blocks.flatMap((b) => (b.row ? [b.row.id] : [])).concat(heroFrom.map((r) => r.id))),
    [blocks, heroFrom],
  );
  const pages = visitOf(catalog, heroFrom, data);
  const pick = pages?.[0];
  useEffect(() => {
    if (pick) rememberHero(pick.id);
  }, [pick]);

  // Rows load when they mount, and the next three below the rested view load their data ahead of their cards (from
  // the device's store on a warm start); the hero's rows load wherever they are.
  useEffect(() => {
    const want = (i: number): void => {
      const b = blocks[i];
      if (b && b.row && !b.items) loadRow(b.row, false);
    };
    mounted.forEach(want);
    for (let i = rested.to + 1; i <= rested.to + 3; i++) want(i);
    if (!pages) for (const r of heroFrom) loadRow(r, false);
  }, [mounted, rested, blocks, loadRow, pages, heroFrom]);
  // The first posters of the two rows below the image window (one row of four on a slow device), while the keys rest:
  // rows that arrive during a held key wait for it.
  const imagesTo = rested.to + (platform.isTV ? 1 : 2);
  useEffect(() => {
    const per = platform.lowEnd ? 4 : Math.ceil(u.width / cardSize(u, 'poster').width) + 1;
    const urls: string[] = [];
    const last = Math.min(blocks.length - 1, imagesTo + (platform.lowEnd ? 1 : 2));
    for (let i = imagesTo + 1; i <= last; i++)
      for (const c of (blocks[i]!.items ?? []).slice(0, per)) if (c.image) urls.push(c.image);
    return urls.length ? atRest(() => platform.prefetchImages(urls)) : undefined;
  }, [imagesTo, blocks, u]);

  // The remote keeps its row at the top of the rows, also when a row above appears or goes; a wheel or a finger takes over.
  const followed = useRef<{ row: string; at: number } | undefined>(
    saved?.row ? { row: saved.row, at: Date.now() } : undefined,
  );
  const follow = useCallback(
    (row: string, glide = false) => {
      const i = ids.indexOf(row);
      if (i < 0) return;
      const from = followed.current ? ids.indexOf(followed.current.row) : -1;
      followed.current = { row, at: Date.now() };
      y.current = tops[i]! + lead();
      // A move of 4 rows or fewer glides (ARVIO's home), a longer one or a layout change goes at once.
      scroll.current?.scrollTo({ y: y.current, animated: glide && glides() && from >= 0 && Math.abs(i - from) <= 4 });
      // The rows in view change in this render, not in the one the scroll event would bring.
      look();
    },
    [ids, tops, lead, look],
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

  // ── Billboard: phones show the page swiped to; TV the focused title after a rest, else the pick ──
  const [page, setPage] = useState(() =>
    Math.max(0, pages && saved?.hero ? pages.findIndex((x) => x.id === saved.hero!.id) : 0),
  );
  const [picked, setPicked] = useState<Title | undefined>(u.stacked ? undefined : saved?.hero);
  // No pick (the hero's rows have no art): the first title Home has.
  const first = useMemo(() => {
    if (!heroFrom.every((r) => data[r.id])) return undefined;
    for (const b of blocks) {
      if (b.kind === 'catalog' && b.row) {
        const d = data[b.row.id];
        if (d && d.titles[0]) return d.titles[0];
      }
    }
    return cont[0]?.title;
  }, [heroFrom, blocks, data, cont]);
  const hero = (u.stacked ? pages?.[Math.min(page, pages.length - 1)] : (picked ?? pick)) ?? first;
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

  // The logo of the hero's title, for its card when opened (TV: the hero follows the focused title).
  const heroLogo = useMemo(
    () => (detail && detail.id === heroId ? { id: detail.id, uri: detail.logo } : undefined),
    [detail, heroId],
  );

  // The Cards layout: the focused card's trailer, the hero's (the hero follows the focus at rest), while one may play.
  const overlay = useLayerOpen();
  const busy = usePlay((s) => !!(s.working || s.playing || s.zapping));
  const trailerOn = useSettings((s) => s.trailers);
  const heroTrailers = detail && detail.id === heroId ? detail.trailers : undefined;
  const cardTrailer = useMemo(() => {
    if (!large || !trailers || !trailerOn || !top || overlay || busy || !animation.on || animation.reduced)
      return undefined;
    if (!heroId || !heroTrailers?.length || !focusedRow) return undefined;
    const b = blocks.find((x) => x.id === focusedRow);
    const id =
      b?.kind === 'continue' ? cont.find((e) => e.title?.id === heroId)?.key : b && !notTitles(b) ? heroId : undefined;
    return id ? { id, ids: heroTrailers } : undefined;
  }, [large, trailerOn, top, overlay, busy, heroId, heroTrailers, focusedRow, blocks, cont]);

  // ── Actions ──
  const latest = useRef({ blocks, data, cont, favs, mine, services: serviceList });
  latest.current = { blocks, data, cont, favs, mine, services: serviceList };
  const place = useRef<{ row?: string; pos?: number }>({});
  const leave = useCallback(() => {
    const focus = getCurrentFocusKey();
    save({ ...(focus ? { focus } : {}), ...place.current, ...(heroNow.current ? { hero: heroNow.current } : {}) });
  }, [save]);
  const startTitle = useCallback(
    (
      title: Title,
      ep?: { season?: number; episode?: number },
      prefer?: { sourceId: string; group?: string },
      fromStart?: boolean,
    ) => {
      if (!sources.getState().entries.some((e) => e.enabled && playable(e))) {
        toast(pt['no-sources']);
        return;
      }
      leave();
      nav.push('player');
      void player.playTitle(title, ep, prefer, fromStart);
    },
    [leave, pt],
  );
  /** A Continue watching entry: from where it stopped; a next episode from its start, on the finished one's source and
   *  release group first (as Up Next). */
  const startEntry = useCallback(
    (title: Title, e: ContinueEntry) => {
      const ep = e.season !== undefined ? { season: e.season, episode: e.episode } : undefined;
      const prefer =
        e.upNext && e.last
          ? { sourceId: e.last.sourceId, ...(e.last.group ? { group: e.last.group } : {}) }
          : undefined;
      startTitle(title, ep, prefer, e.upNext);
    },
    [startTitle],
  );
  const titleAt = (rowId: string, pos: number): Title | undefined => {
    const { blocks: bs, data: d, cont: c, mine: m } = latest.current;
    const b = bs.find((x) => x.id === rowId);
    if (!b) return undefined;
    if (b.kind === 'continue') return c[pos]?.title;
    if (b.kind === 'list') return m[pos];
    if (b.kind === 'catalog' && b.row) return d[b.row.id]?.titles[pos];
    return undefined;
  };
  const followNow = useRef(follow);
  followNow.current = follow;
  const rowNow = useRef(focusedRow);
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      // Scroll once per row change, only where a focus may move the page (a TV, a key): a finger scrolls by itself.
      if (rowNow.current !== rowId || !followed.current) {
        rowNow.current = rowId;
        setFocusedRow(rowId);
        if (focusScrolls()) followNow.current(rowId, true);
      }
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onHoverItem = useCallback(
    (rowId: string, pos: number) => {
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  const onPressItem = useCallback(
    (rowId: string, pos: number) => {
      const { blocks: bs, cont: c, favs: f } = latest.current;
      const b = bs.find((x) => x.id === rowId);
      place.current = { row: rowId, pos };
      if (!b) return;
      if (b.kind === 'continue') {
        const e = c[pos];
        if (e?.title) startEntry(e.title, e);
        return;
      }
      if (b.kind === 'services') {
        const o = latest.current.services?.[pos];
        if (!o) return;
        leave();
        nav.push('service', { id: o.id, name: o.name, ...(o.logo ? { logo: o.logo } : {}) });
        return;
      }
      if (b.kind === 'favs') {
        if (!f[pos]?.channel) return;
        // CH± walks this row, in its order; channels of a source that is gone are left out.
        void Promise.all(
          f.map(async (e): Promise<Zap | undefined> => {
            const ch = e.channel!;
            const source = await sources.get(ch.sourceId);
            if (!source) return undefined;
            const channel: Channel = {
              id: ch.id,
              name: ch.name,
              ...(ch.logo ? { logo: ch.logo } : {}),
              ...(ch.number !== undefined ? { number: ch.number } : {}),
            };
            return { source, channel };
          }),
        ).then((row) => {
          const it = row[pos];
          if (!it) {
            toast(t.sourceGone);
            return;
          }
          leave();
          nav.push('player');
          void player.playChannel(it.source, it.channel, { zap: row.filter((z): z is Zap => !!z) });
        });
        return;
      }
      const title = titleAt(rowId, pos);
      if (title) {
        leave();
        openTitle(title);
        nav.push('title', { id: title.id });
      }
    },
    [leave, startEntry, t],
  );
  // A held title card (touch, OK, or the Menu key) opens its actions (CardMenu). When one takes the card off its row
  // (Continue watching, the Watchlist), the remote's focus goes to the card that takes its place, else the one before
  // it, else the row below (or above), else Play.
  const [actions, setActions] = useState<
    { title: Title; row: string; pos: number; entry?: ContinueEntry; remote: boolean } | undefined
  >();
  const onLongPressItem = useCallback((row: string, pos: number) => {
    const entry = row === 'continue' ? latest.current.cont[pos] : undefined;
    const title = entry ? entry.title : titleAt(row, pos);
    if (!title) return;
    setActions({ title, row, pos, ...(entry ? { entry } : {}), remote: getCurrentFocusKey() === `home-${row}-${pos}` });
  }, []);
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const m = /^home-(.+)-(\d+)$/.exec(getCurrentFocusKey() ?? '');
    if (!m || notTitles(latest.current.blocks.find((b) => b.id === m[1]))) return false;
    onLongPressItem(m[1]!, Number(m[2]));
    return true;
  }, !actions);
  const refocus = useRef<{ row: string; pos: number; at: number } | undefined>(undefined);
  const dismiss = useCallback(() => {
    if (!actions?.entry) return;
    setActions(undefined);
    if (actions.remote) refocus.current = { row: 'continue', pos: actions.pos, at: ids.indexOf('continue') };
    user.dismiss(actions.entry.title!.id);
  }, [actions, ids]);
  const startOver = useCallback(() => {
    const e = actions?.entry;
    if (!e?.title) return;
    startTitle(e.title, e.season !== undefined ? { season: e.season, episode: e.episode } : undefined, undefined, true);
  }, [actions, startTitle]);
  const onAction = useCallback(
    (what: 'watchlist' | 'watched' | 'lists') => {
      // Off the Watchlist: its row loses the card.
      if (actions?.remote && actions.row === 'list' && what === 'watchlist')
        refocus.current = { row: 'list', pos: actions.pos, at: ids.indexOf('list') };
    },
    [actions, ids],
  );
  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = undefined;
    let to = 'home-play';
    const left = r.row === 'continue' ? contItems.length : mineItems.length;
    if (left) to = `home-${r.row}-${Math.min(r.pos, left - 1)}`;
    else {
      // The rows below moved up by one: the nearest row that can take the focus, below before above.
      const far = (k: number): number => (k >= r.at ? k - r.at : r.at - k - 0.5);
      const near = blocks.map((_, i) => i).sort((a, b) => far(a) - far(b));
      const i = near.find((k) => takesFocus(blocks, mounted, k));
      if (i !== undefined) to = `row-${blocks[i]!.id}`;
    }
    if (doesFocusableExist(to)) void setFocus(to);
  }, [contItems, mineItems, blocks, mounted]);
  const onEndReached = useCallback(
    (rowId: string) => {
      const b = latest.current.blocks.find((x) => x.id === rowId);
      if (b?.row) loadRow(b.row, true);
    },
    [loadRow],
  );

  const resumeOf = hero ? cont.find((e) => e.title?.id === hero.id) : undefined;
  const resumeEp = resumeOf ? episodeLabel(resumeOf) : undefined;
  const playLabel = resumeEp
    ? (resumeOf!.upNext ? t.playEp : t.resumeEp).replace('{ep}', resumeEp)
    : resumeOf
      ? t.resume
      : t.play;
  const onPlay = useCallback(() => {
    const h = heroNow.current;
    if (!h) return;
    const d = details.current.get(h.id);
    const e = latest.current.cont.find((x) => x.title?.id === h.id);
    if (e) startEntry(d ?? h, e);
    else startTitle(d ?? h, h.type === 'series' ? { season: 1, episode: 1 } : undefined);
  }, [startTitle, startEntry]);
  const onSettings = useCallback(() => {
    leave();
    openSettings();
  }, [leave]);
  const onSearch = useCallback(() => {
    leave();
    openSearch();
  }, [leave]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (h) {
      leave();
      openTitle(h);
      nav.push('title', { id: h.id });
    }
  }, [leave]);

  // ── Focus: the saved card (Back), else Play; in the Cards layout the first row, once the rows before it answered ──
  const firstAt = large ? firstRow(blocks.length, (i) => blocks[i]!.items, mounted) : -1;
  useInitialFocus(
    saved?.focus ?? (large ? (firstAt >= 0 ? `row-${blocks[firstAt]!.id}` : undefined) : 'home-play'),
    large ? firstAt >= 0 : !!hero,
  );

  // Up and Down go to the next row that can take the focus, by order: no geometry search over the rows.
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const step = dir === 'down' ? 1 : -1;
    const { blocks: bs } = latest.current;
    for (let i = bs.findIndex((b) => `row-${b.id}` === from) + step; i >= 0 && i < bs.length; i += step) {
      if (takesFocus(bs, mountedNow.current, i)) return `row-${bs[i]!.id}`;
    }
    // Up from the first row: the billboard.
    return undefined;
  }, []);
  // Wide screens: the row the remote is in (Row draws its heading bone, the others ash, on TVs).
  const [inRows, setInRows] = useState(false);
  const inset = u.gutter;
  const about = large ? <About title={hero} detail={detail} /> : null;
  const rows = (
    // Wide: room below the last row, so that it too can scroll to the top of the rows.
    <FocusGroup
      focusKey="home-rows"
      next={nextRow}
      {...(u.stacked ? {} : { onInside: setInRows })}
      style={{
        paddingBottom: u.stacked
          ? frame.bottom + 24
          : Math.max(u.px(48), viewH - (blocks.length ? rowHeight(u, blocks[blocks.length - 1]!.shape) : 0)),
      }}
    >
      {blocks.map((b, i) => (
        <Row
          key={b.id}
          id={b.id}
          focusPrefix={`home-${b.id}`}
          title={b.title}
          shape={b.shape}
          items={b.items}
          inset={inset}
          mounted={mounted.has(i)}
          images={i >= rested.from - 1 && i <= imagesTo}
          {...(inRows ? { active: focusedRow === b.id } : {})}
          opens={large ? !notTitles(b) : u.tv}
          {...((u.tv || large) && focusedRow === b.id ? { logo: heroLogo } : {})}
          {...(cardTrailer && focusedRow === b.id ? { trailer: cardTrailer } : {})}
          {...(large && inRows && focusedRow === b.id && !notTitles(b) ? { footer: about } : {})}
          {...(saved?.row === b.id && saved.pos ? { minMount: saved.pos } : {})}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          {...(notTitles(b) ? {} : { onLongPressItem })}
          onHoverItem={onHoverItem}
          onEndReached={onEndReached}
        />
      ))}
      {failed ? (
        <Text variant="body" tone="ash" style={{ paddingLeft: inset, paddingRight: u.gutter }}>
          {t.catalogFailed}
        </Text>
      ) : null}
    </FocusGroup>
  );
  const billboard = (
    <Billboard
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
  return (
    <View style={{ flex: 1 }} testID="screen-home">
      {u.stacked || large ? null : (
        <BillboardArt
          uri={(detail && hero && detail.id === hero.id ? detail.backdrop : undefined) ?? hero?.backdrop}
          u={u}
        />
      )}
      {u.stacked || large ? null : billboard}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        onScroll={onScroll}
        showsVerticalScrollIndicator={false}
      >
        {u.stacked ? (
          <View
            onLayout={(e) => {
              heroH.current = e.nativeEvent.layout.height;
              look();
            }}
            // Cards on a phone: no billboard, only the status bar's room (and the gear where it lives).
            style={large ? { height: frame.top + (c.gear ? 56 : 12) } : undefined}
          >
            {large ? null : billboard}
            {c.gear ? (
              <View style={{ position: 'absolute', top: frame.top + 6, right: u.gutter, flexDirection: 'row' }}>
                {searchPushed() ? (
                  <View style={{ marginRight: 8 }}>
                    <ChromeButton
                      c={c}
                      icon="search"
                      label={shell.searchEverything}
                      onPress={onSearch}
                      testID="home-search"
                      overArt
                      glyph={22}
                    />
                  </View>
                ) : null}
                <ChromeButton
                  c={c}
                  icon="gear"
                  label={shell.sections.settings}
                  onPress={onSettings}
                  testID="home-settings"
                  overArt
                  glyph={22}
                />
              </View>
            ) : null}
          </View>
        ) : null}
        {rows}
      </ScrollView>
      {actions ? (
        <CardMenu
          id="home"
          title={actions.title}
          onClose={() => setActions(undefined)}
          onDone={onAction}
          {...(actions.entry ? { onDismiss: dismiss } : {})}
          {...(actions.entry && !actions.entry.upNext && user.resumeAt(actions.entry.key) !== undefined
            ? { onStartOver: startOver }
            : {})}
        />
      ) : null}
    </View>
  );
}
