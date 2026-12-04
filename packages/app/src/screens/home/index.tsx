// Home: the hero (picked per visit from the Top 10 and trending rows; on TV it then follows the focused title after
// 420 ms of rest; phones swipe through the visit's heroes), then the rows in the user's order: Continue watching,
// favourite channels, the catalog's rows and the user's own; a held Continue watching card (touch or OK) offers to take
// its title off the row, and a finished episode's card is the next one, played from its start. Works with no source:
// until one exists, a Get started card above the rows (the remote's first focus) leads to adding one, until "Not now".
// On a TV the focused poster opens at rest into a wide card with the backdrop, the logo (from the hero's detail, which
// follows the focus) and a short synopsis.
// Rows have fixed heights and are windowed by hand: only rows near the view or the focus mount their cards, rows load
// when they first mount, and images wait for the view to rest. On an iPhone a gear on the hero's top right opens
// Settings, pushed in Home (its bar holds four sections and Search).
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View, type ScrollViewInstance } from 'react-native';
import type { Catalog, Row as CatalogRow, Title, TitleDetail } from '@monktv/catalog';
import type { Channel } from '@monktv/sources';
import { episodeCode, useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { rowTitle } from '../../i18n/rows';
import { nav, type Params } from '../../nav';
import { player, playStrings, type Zap } from '../../play';
import { platform } from '../../platform';
import {
  endGetStarted,
  getStartedDone,
  minutesLeft,
  openTitle,
  recentHeroes,
  rememberHero,
  sources,
  useCatalog,
  useKids,
  user,
  useSettings,
  useSources,
  useUser,
  type ContinueEntry,
  type UserEntry,
} from '../../state';
import {
  ChromeButton,
  EmptyState,
  FocusGroup,
  Line,
  Row,
  Sheet,
  atRest,
  cardSize,
  color,
  doesFocusableExist,
  Text,
  getCurrentFocusKey,
  motion,
  rowHeight,
  setFocus,
  toast,
  type CardItem,
  type CardShape,
  useChrome,
  veil,
} from '../../ui';
import { useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { openSettings } from '../../shell/sections';
import { shellStrings } from '../../shell/strings';
import { Billboard, BillboardArt } from './Billboard';
import {
  OWN_ROWS,
  cachedRows,
  heroPages,
  heroPool,
  heroRows,
  homeOrder,
  loadedRows,
  mountedRows,
  pickHero,
  shortOverview,
  visitHeroes,
  type RowData,
} from './model';
import { strings } from './strings';

const ROW_LIMIT = 30;
const MAX_PAGES = 3;
/** The Get started card's focus group and its buttons. */
const START = 'home-start';
const START_ADD = 'home-start-add';
const START_LATER = 'home-start-later';

interface HomeSaved {
  focus?: string;
  row?: string;
  pos?: number;
  hero?: Title;
}

interface Block {
  id: string;
  kind: 'continue' | 'favs' | 'list' | 'catalog';
  title: string;
  shape: CardShape;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  row?: CatalogRow;
}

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

export default function Home({ saved, save }: ScreenProps<Params, HomeSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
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
  // Get started: no source yet, and the card was never done with (a source existed once, or "Not now"). Never on a kids
  // profile: it cannot add sources.
  const noSource = useSources((s) => !s.entries.length);
  const kids = useKids();
  const [later, setLater] = useState(false);
  const start = noSource && !later && !kids && !getStartedDone();
  /** My list: the favourite titles (an account's watchlist too), newest first. */
  const mine = useMemo(() => user.favouriteTitles().map((e) => e.title!), [entries]);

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
  const order = useMemo(
    () => homeOrder([...OWN_ROWS, ...builtIn.keys()], home.custom ?? [], home.order),
    [builtIn, home],
  );

  // ── Catalog rows: loaded when first mounted, more pages near their end ──
  const [state, setState] = useState(() => ({ catalog, rows: cachedRows(catalog, extra) }));
  const data = state.catalog === catalog ? state.rows : cachedRows(catalog, extra);
  const dataNow = useRef(data);
  dataNow.current = data;
  const setData = useCallback(
    (f: (d: Readonly<Record<string, RowData>>) => Readonly<Record<string, RowData>>) => {
      setState((s) => {
        const rows = f(s.catalog === catalog ? s.rows : cachedRows(catalog, extra));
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
  const cards = useRef(new WeakMap<Title[], CardItem[]>());
  const contItems = useMemo(
    () =>
      cont.map((e): CardItem => {
        const title = e.title!;
        const item: CardItem = { id: e.key, title: title.name };
        const image = title.backdrop ?? title.poster;
        if (image) item.image = image;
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
    [cont, t],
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
  const mineItems = useMemo(
    () =>
      mine.map((x): CardItem => {
        const item: CardItem = { id: x.id, title: x.name };
        if (x.poster) item.image = x.poster;
        return item;
      }),
    [mine],
  );
  const blocks = useMemo(() => {
    const out: Block[] = [];
    for (const e of order) {
      if (out.length >= ROW_LIMIT) break;
      if (e.id === 'continue') {
        if (contItems.length)
          out.push({ id: 'continue', kind: 'continue', title: t.continueWatching, shape: 'wide', items: contItems });
        continue;
      }
      if (e.id === 'list') {
        if (mineItems.length)
          out.push({ id: 'list', kind: 'list', title: t.myList, shape: 'poster', items: mineItems });
        continue;
      }
      if (e.id === 'favs') {
        if (favItems.length)
          out.push({ id: 'favs', kind: 'favs', title: t.favouriteChannels, shape: 'wide', items: favItems });
        continue;
      }
      const row = e.custom ? custom.get(e.id) : builtIn.get(e.id);
      if (!row) continue;
      const d = data[row.id];
      if (d && d.done && !d.titles.length) continue;
      const style = e.custom ? e.custom.style : row.style;
      const shape: CardShape = style === 'top10' ? 'top10' : style === 'wide' ? 'wide' : 'poster';
      let items: CardItem[] | undefined;
      if (d) {
        items = cards.current.get(d.titles);
        if (!items) {
          items = d.titles.map((x): CardItem => {
            const image = shape === 'wide' ? (x.backdrop ?? x.poster) : x.poster;
            const item: CardItem = { id: x.id, title: x.name };
            if (image) item.image = image;
            if (shape === 'wide' && x.genres?.[0]) item.sub = genreName(x.genres[0], lang);
            // What an opened TV poster shows.
            if (platform.isTV && shape !== 'wide') {
              if (x.backdrop) item.backdrop = x.backdrop;
              if (x.overview) item.about = shortOverview(x.overview);
            }
            return item;
          });
          cards.current.set(d.titles, items);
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
  }, [order, contItems, favItems, mineItems, builtIn, custom, data, lang, t]);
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
  const viewH = u.stacked ? u.height : u.height - u.billboard;
  const scroll = useRef<ScrollViewInstance>(null);
  const y = useRef(0);
  // What the scroll view holds above the rows: the phone's billboard, and the Get started card.
  const heroH = useRef(0);
  const startH = useRef(0);
  if (!start) startH.current = 0;
  // `start` too: when the card goes, the rows in view are found again at once.
  const lead = useCallback(() => (u.stacked ? heroH.current : 0) + startH.current, [u.stacked, start]);
  const [seen, setSeen] = useState({ from: 0, to: 0 });
  const look = useCallback(() => {
    const at = y.current - lead();
    let from = 0,
      to = 0;
    for (let i = 0; i < tops.length - 1; i++) {
      if (tops[i + 1]! <= at) from = i + 1;
      if (tops[i]! < at + viewH) to = i;
    }
    setSeen((x) => (x.from === from && x.to === to ? x : { from, to }));
  }, [tops, viewH, lead]);
  useLayoutEffect(look, [look]);
  // The view once it has rested: images, and the rows just beyond it, follow it. Keys: 120 ms after the last key (a
  // held key mounts and loads nothing). Touch: at once, before the paint (one render per row crossed, not per event).
  const [rested, setRested] = useState(seen);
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
    (row: string) => {
      const i = ids.indexOf(row);
      if (i < 0) return;
      followed.current = { row, at: Date.now() };
      y.current = tops[i]! + lead();
      scroll.current?.scrollTo({ y: y.current, animated: false });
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
    () => (detail?.logo && detail.id === heroId ? { id: detail.id, uri: detail.logo } : undefined),
    [detail, heroId],
  );

  // ── Actions ──
  const latest = useRef({ blocks, data, cont, favs, mine });
  latest.current = { blocks, data, cont, favs, mine };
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
      if (!sources.getState().entries.some((e) => e.enabled)) {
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
  const startNow = useRef(start);
  startNow.current = start;
  const followNow = useRef(follow);
  followNow.current = follow;
  const rowNow = useRef(focusedRow);
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      // Scroll once per row change.
      if (rowNow.current !== rowId || !followed.current) {
        rowNow.current = rowId;
        setFocusedRow(rowId);
        followNow.current(rowId);
      }
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [rest],
  );
  // The remote on the Get started card: the rows go back under it.
  const onStartInside = useCallback(
    (inside: boolean) => {
      if (!inside) return;
      followed.current = undefined;
      rowNow.current = undefined;
      place.current = {};
      setFocusedRow(undefined);
      y.current = 0;
      scroll.current?.scrollTo({ y: 0, animated: false });
      look();
    },
    [look],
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
  // A held Continue watching card offers to take its title off the row. The remote's focus then goes to the card
  // that takes its place, else the one before it, else the row below (or above), else Play.
  const [actions, setActions] = useState<{ entry: UserEntry; pos: number; remote: boolean } | undefined>();
  const onLongPressItem = useCallback((_row: string, pos: number) => {
    const entry = latest.current.cont[pos];
    if (!entry?.title) return;
    setActions({ entry, pos, remote: getCurrentFocusKey() === `home-continue-${pos}` });
  }, []);
  const refocus = useRef<{ pos: number; at: number } | undefined>(undefined);
  const dismiss = useCallback(() => {
    if (!actions) return;
    setActions(undefined);
    if (actions.remote) refocus.current = { pos: actions.pos, at: ids.indexOf('continue') };
    user.dismiss(actions.entry.title!.id);
  }, [actions, ids]);
  useEffect(() => {
    const r = refocus.current;
    if (!r) return;
    refocus.current = undefined;
    let to = 'home-play';
    if (contItems.length) to = `home-continue-${Math.min(r.pos, contItems.length - 1)}`;
    else {
      // The rows below moved up by one: the nearest row that can take the focus, below before above.
      const far = (k: number): number => (k >= r.at ? k - r.at : r.at - k - 0.5);
      const near = blocks.map((_, i) => i).sort((a, b) => far(a) - far(b));
      const i = near.find((k) => takesFocus(blocks, mounted, k));
      if (i !== undefined) to = `row-${blocks[i]!.id}`;
    }
    if (doesFocusableExist(to)) void setFocus(to);
  }, [contItems, blocks, mounted]);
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
  // Get started: the kind chooser, pushed in Home; the card stays until a source exists.
  const onStartAdd = useCallback(() => {
    leave();
    openSettings({ page: 'add' });
  }, [leave]);
  // "Not now": the card never comes back; the remote goes on to Play (or the rows, before the hero is known), once the
  // card has gone (a focus set before would lose to norigin's restore of the removed card's parent).
  const onStartLater = useCallback(() => {
    endGetStarted();
    setLater(true);
  }, []);
  useEffect(() => {
    if (later) void setFocus(doesFocusableExist('home-play') ? 'home-play' : 'home-rows');
  }, [later]);
  const onInfo = useCallback(() => {
    const h = heroNow.current;
    if (h) {
      leave();
      openTitle(h);
      nav.push('title', { id: h.id });
    }
  }, [leave]);

  // ── Focus: the saved card (Back), else Get started, else Play ──
  const savedFocus = saved?.focus && (start || saved.focus.indexOf(START) !== 0) ? saved.focus : undefined;
  useInitialFocus(savedFocus ?? (start ? START_ADD : 'home-play'), start || !!hero);

  // Up and Down go to the next row that can take the focus, by order: no geometry search over the rows.
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const step = dir === 'down' ? 1 : -1;
    const { blocks: bs } = latest.current;
    // From Get started (not a row), Down is the first row.
    for (let i = bs.findIndex((b) => `row-${b.id}` === from) + step; i >= 0 && i < bs.length; i += step) {
      if (takesFocus(bs, mountedNow.current, i)) return `row-${bs[i]!.id}`;
    }
    // Up from the first row: Get started; up from it, the billboard.
    return dir === 'up' && from !== START && startNow.current ? START : undefined;
  }, []);
  // Wide screens: the row the remote is in (Row draws its heading bone, the others ash, on TVs).
  const [inRows, setInRows] = useState(false);
  const inset = u.gutter;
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
      {start ? (
        <FocusGroup focusKey={START} {...(u.stacked ? {} : { onInside: onStartInside })}>
          <View
            onLayout={(e) => {
              startH.current = e.nativeEvent.layout.height;
              // A row restored (Back) was placed before the card had a height.
              if (followed.current) follow(followed.current.row);
              else look();
            }}
            style={{
              paddingHorizontal: inset,
              paddingTop: u.stacked ? 16 : 0,
              paddingBottom: u.stacked ? 8 : u.px(24),
            }}
          >
            <EmptyState
              icon="sources"
              title={t.startTitle}
              body={t.startBody}
              action={{ label: t.startAdd, icon: 'plus', focusKey: START_ADD, testID: START_ADD, onPress: onStartAdd }}
              secondary={{ label: t.startLater, focusKey: START_LATER, testID: START_LATER, onPress: onStartLater }}
              inline
              side
              style={{
                padding: u.stacked ? 20 : u.px(40),
                borderRadius: u.radius.panel,
                backgroundColor: color.stone,
                borderWidth: 1,
                borderColor: veil(0.08),
              }}
              testID="home-start"
            />
          </View>
        </FocusGroup>
      ) : null}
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
          opens={u.tv}
          {...(u.tv && focusedRow === b.id ? { logo: heroLogo } : {})}
          {...(saved?.row === b.id && saved.pos ? { minMount: saved.pos } : {})}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          {...(b.kind === 'continue' ? { onLongPressItem } : {})}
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
      {u.stacked ? null : (
        <BillboardArt
          uri={(detail && hero && detail.id === hero.id ? detail.backdrop : undefined) ?? hero?.backdrop}
          u={u}
        />
      )}
      {u.stacked ? null : billboard}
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
          >
            {billboard}
            {c.gear ? (
              <View style={{ position: 'absolute', top: frame.top + 6, right: u.gutter }}>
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
        <Sheet
          title={actions.entry.title!.name}
          focusKey="home-actions"
          onClose={() => setActions(undefined)}
          testID="home-actions"
        >
          <Line
            icon="eye-off"
            label={t.removeContinue}
            focusKey="home-dismiss"
            testID="home-dismiss"
            onPress={dismiss}
          />
        </Sheet>
      ) : null}
    </View>
  );
}
