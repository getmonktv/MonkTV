// Home: the hero (picked per visit from the Top 10 and trending rows; on TV it then follows the focused title after
// 420 ms of rest; phones swipe through the visit's heroes), then the rows in the user's order: Continue watching,
// favourite channels, the catalog's rows and the user's own; a held Continue watching card (touch or OK) offers to take
// its title off the row, and a finished episode's card is the next one, played from its start. Works with no source
// (the first run offers to add one).
// On a TV the focused poster opens at rest into a wide card with the backdrop, the logo (from the hero's detail, which
// follows the focus) and a short synopsis. In the Cards layout (wide screens) there is no billboard:
// the rows start under the top bar with large posters, the remote starts in them, the focused row says under its cards
// what the focused title is (About), and the focused poster opens into a 16:9 card after CARD_OPEN_MS and plays the
// hero's trailer inside, muted, while nothing else plays and no sheet is open (the hero follows the focus at rest).
// Rows have fixed heights and are windowed by hand: only rows near the view or the focus mount their cards, rows load
// when they first mount, and images wait for the view to rest. On a phone a gear on the hero's top right opens
// Settings, pushed in Home. Pulled down from its top, the page opens Search (`usePullSearch`).
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { trailers } from '@monktv/player';
import { ScrollView, View } from 'react-native';
import type { Catalog, Row as CatalogRow, Option, SportEvent, Title } from '@monktv/catalog';
import { channelLabel, nameAndQuality, type Channel } from '@monktv/sources';
import { formatTime, useLang, useStrings } from '../../i18n';
import { genreName } from '../../i18n/genres';
import { rowTitle } from '../../i18n/rows';
import { nav, useKey, useLatest, type Params } from '../../nav';
import { player, usePlay, type Zap } from '../../play';
import { platform } from '../../platform';
import {
  canPlay,
  recentHeroes,
  rowHidden,
  shownList,
  sources,
  useAvailable,
  useCatalog,
  user,
  useSettings,
  useSources,
  useUser,
  type ContinueEntry,
} from '../../state';
import {
  Notice,
  ChromeButton,
  FocusGroup,
  Row,
  StatusFade,
  atRest,
  cardSize,
  doesFocusableExist,
  getCurrentFocusKey,
  moves,
  rowHeight,
  setFocus,
  toast,
  useLayerOpen,
  type CardItem,
  type CardShape,
  useChrome,
} from '../../ui';
import { refocus, showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { CardMenu, useCardHint } from '../../shell/CardMenu';
import { useUpdateTip } from '../../shell/hints';
import { ContinueMenu, useContinueCards } from '../../shell/continue';
import { useAddonRows } from './addons';
import { watchedIds } from '../browse/model';
import { openSettings } from '../../shell/sections';
import { usePullSearch } from '../../shell/pull';
import { nowSec, playLive, useNow } from '../../live/data';
import { monogram } from '../../live/model';
import { eventsOf, useSportsDay } from '../sports/data';
import { comingUp, gamesOrder, useChannels } from '../sports/channels';
import { clockParts, localClock, onIt, sportDay, startParts, surname } from '../sports/model';
import { meetingName, teamName } from '../sports/names';
import { strings as sportsStrings } from '../sports/strings';
import { shellStrings } from '../../shell/strings';
import { About, Billboard, BillboardArt } from './Billboard';
import {
  SERVICES_ROW,
  builtInRows,
  cachedRows,
  firstRow,
  fromTheseRows,
  heroPages,
  heroPool,
  heroRows,
  homeOrder,
  loadedRows,
  onlyRows,
  pickHero,
  rowSettled,
  shortOverview,
  visitHeroes,
  withoutFailed,
  type RowData,
} from './model';
import { useBillboardActions, useHero, usePlayLabel, useRowWindow, useStartTitle } from './page';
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
  kind: 'continue' | 'favs' | 'sports' | 'list' | 'services' | 'catalog';
  title: string;
  shape: CardShape;
  /** Undefined while loading. */
  items: readonly CardItem[] | undefined;
  row?: CatalogRow;
}

/** Rows whose cards are not titles (channels, games, services): they never open, nor tell what a title is. */
const notTitles = (b: Block | undefined): boolean =>
  !!b && (b.kind === 'favs' || b.kind === 'sports' || b.kind === 'services');
/** At most this many games in the Sport row. */
const SPORTS_MAX = 15;

/** The streaming services of each catalog, once asked: Back to Home shows them at once. */
const servicesOf = new WeakMap<Catalog, Option[]>();
/** A catalog row's cards, per titles array, kept across visits (Back to Home makes none again): the variant for one
 *  shape, language and set of watched films. */
const cardsOf = new WeakMap<readonly Title[], { key: string; seen: string; items: CardItem[] }>();

/** The visit's heroes, picked once per catalog when the rows they come from have answered (or failed), from the rows
 *  as they show (`data`). */
function visitOf(
  catalog: Catalog,
  from: readonly CatalogRow[],
  data: Readonly<Record<string, RowData>>,
): Title[] | undefined {
  const known = visitHeroes.get(catalog);
  if (known) return known;
  if (!from.length || !from.every((r) => data[r.id] && (data[r.id]!.titles.length || rowSettled(data[r.id]!))))
    return undefined;
  const pool = heroPool(from.map((r) => data[r.id]!.titles));
  const pick = pickHero(pool, recentHeroes());
  if (!pick) return undefined;
  const pages = heroPages(pool, pick);
  visitHeroes.set(catalog, pages);
  return pages;
}

/** A card that left its row: the row, the card's place, the row's. */
interface Gone {
  row: string;
  pos: number;
  at: number;
}

export default function Home({ saved, save, top }: ScreenProps<Params, HomeSaved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  /** The Cards layout: large posters in every row, no billboard. */
  const large = frame.cards;
  const c = useChrome();
  const t = useStrings(strings);
  const shell = useStrings(shellStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const home = useSettings((s) => s.home);
  const entries = useUser((s) => s.entries);
  const cont = useMemo(() => user.continueWatching(), [entries]);
  const favs = useMemo(() => user.favouriteChannels(), [entries]);
  /** My list: the favourite titles, newest first. */
  const mine = useMemo(() => user.favouriteTitles().map((e) => e.title!), [entries]);
  // A held card's actions (the Watchlist, watched, taking it off Continue watching): said once, the first time the
  // user has a row of their own (Continue watching, the Watchlist).
  useCardHint(cont.length > 0 || mine.length > 0);
  useUpdateTip();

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
  const addonsNow = useLatest(addons);
  const order = useMemo(
    () =>
      homeOrder(builtInRows(catalog).concat([...addons.keys()]), home.custom ?? [], home.order).filter(
        (e) => !rowHidden(home, e.id),
      ),
    [catalog, addons, home],
  );

  // ── Streaming services, asked once per catalog ──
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
        image: o.logo,
      })),
    [serviceList],
  );

  // ── Sport: today's games while the row shows (asked again as on Sport's page), their channels once Home rests ──
  // Only with a source of channels: without one no game can be watched here.
  const withChannels = useSources((s) => s.entries.some((e) => canPlay(e) && !!e.offers?.channels));
  const wantSports = withChannels && order.some((e) => e.id === 'sports');
  const sportsNow = useNow();
  const sportsToday = sportDay(sportsNow * 1000);
  const day = useSportsDay(sportsToday, true, wantSports && top);
  const [restedOnce, setRestedOnce] = useState(false);
  useEffect(
    () => (wantSports && !restedOnce ? atRest(() => setRestedOnce(true)) : undefined),
    [wantSports, restedOnce],
  );
  const sportsHour = Math.floor(sportsNow / 3600);
  const dayEvents = useMemo(
    () => comingUp(eventsOf(day.byLeague, sportsToday, true), sportsHour * 3600_000),
    [day.byLeague, sportsToday, sportsHour],
  );
  const { found: sportsFound, settled: sportsSettled } = useChannels(
    dayEvents,
    sportsToday,
    wantSports && top && restedOnce,
  );
  const teams = useSettings((s) => s.teams);
  const leagues = useSettings((s) => s.leagues);
  const games = useMemo(
    () => gamesOrder(dayEvents, sportsSettled, new Set(teams), new Set(leagues)).slice(0, SPORTS_MAX),
    [dayEvents, sportsSettled, teams, leagues],
  );
  const sportsT = useStrings(sportsStrings);
  const sportsItems = useMemo(() => {
    // Before it starts: the time, and under it its "PM" and the session (a race weekend's): "PM · Race".
    const startOf = (e: SportEvent): { big: string; small?: string } => {
      const s = startParts(formatTime(Math.round(e.start / 1000), lang));
      const part = e.part ? (sportsT.parts[e.part] ?? e.part) : undefined;
      const small = [s.small, part].filter(Boolean).join(' · ');
      return small ? { big: s.big, small } : { big: s.big };
    };
    // As it plays: the score and the minute, a race's lap and its session, a golf tournament's leader.
    const onNow = (e: SportEvent): { big: string; small?: string } => {
      const clock = localClock(e.clock ?? '', lang);
      if (e.home?.score && e.away?.score) return { big: `${e.home.score}–${e.away.score}`, small: clock };
      const lead = e.end ? e.order?.[0] : undefined;
      if (lead?.score) return { big: lead.score, small: surname(lead.who) };
      const { big, small } = clockParts(clock);
      const part = e.part ? (sportsT.parts[e.part] ?? e.part) : small;
      return big ? { big, ...(part ? { small: part } : {}) } : startOf(e);
    };
    return games.map((e): CardItem => {
      const ch = sportsFound.get(e.id)?.[0];
      const league = sportsT.leagues[e.league.id] ?? e.league.name;
      return {
        id: e.id,
        title:
          e.home && e.away
            ? `${teamName(e.home, lang)} – ${teamName(e.away, lang)}`
            : e.meeting
              ? meetingName(e.meeting, lang)
              : e.name,
        sub: ch ? `${league} · ${nameAndQuality(channelLabel(ch.row.channel).name).name}` : league,
        face: {
          ...(e.state === 'in' ? onNow(e) : startOf(e)),
          ...(e.home?.logo && e.away?.logo ? { home: e.home.logo, away: e.away.logo } : {}),
        },
        badge: e.state === 'in' ? t.live : undefined,
      };
    });
  }, [games, sportsFound, sportsT, lang, t]);

  // ── Catalog rows: loaded when first mounted, more pages near their end ──
  const [state, setState] = useState(() => ({ catalog, rows: cachedRows(catalog, extra) }));
  const loaded = state.catalog === catalog ? state.rows : cachedRows(catalog, extra);
  const data = useMemo(() => fromTheseRows(loaded, addons), [loaded, addons]);
  const dataNow = useLatest(data);
  // The rows as they show: without what Hide unavailable leaves out, and absent while their titles are asked (their
  // skeleton). Loading reads `data`.
  const avail = useAvailable();
  const view = useMemo(() => {
    if (!avail.on) return data;
    const out: Record<string, RowData> = {};
    for (const id of Object.keys(data)) {
      const v = shownList(data[id]!, avail);
      if (v) out[id] = v;
    }
    return out;
  }, [data, avail]);
  /** The ids of the catalog rows Home holds, those left empty too (set below, with the blocks): only those stay loaded. */
  const shown = useRef<ReadonlySet<string> | undefined>(undefined);
  const setData = useCallback(
    (f: (d: Readonly<Record<string, RowData>>) => Readonly<Record<string, RowData>>) => {
      setState((s) => {
        const all = f(fromTheseRows(s.catalog === catalog ? s.rows : cachedRows(catalog, extra), addonsNow.current));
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
      // An iPhone's tab bar keeps this page mounted: the rows that failed load again when it shows, as on a new visit.
      setState((s) => {
        const rows = withoutFailed(s.rows);
        return rows === s.rows ? s : { ...s, rows };
      });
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
                by: row,
              },
            };
          });
        },
        () => {
          if (ctl.signal.aborted) return;
          loading.current.delete(row.id);
          // A row that fails goes away; one that already has titles keeps them, and its end asks for the page again.
          setData((d) =>
            d[row.id]?.titles.length ? d : { ...d, [row.id]: { titles: [], page, done: true, failed: true, by: row } },
          );
        },
      );
    },
    [setData],
  );

  // ── Blocks ──
  const contItems = useContinueCards(cont, large);
  const favItems = useMemo(
    () =>
      favs.map((e): CardItem => ({
        id: e.key,
        title: e.channel!.name,
        logo: true,
        mono: monogram(e.channel!.name),
        image: e.channel!.logo,
      })),
    [favs],
  );
  // Films the user watched (their tick), by a key that changes only when the set does.
  const seenKey = useMemo(() => watchedIds(entries, true), [entries]);
  const watchedSet = useMemo(() => new Set(seenKey ? seenKey.split(' ') : []), [seenKey]);
  const mineItems = useMemo(
    () =>
      mine.map((x): CardItem => ({
        id: x.id,
        title: x.name,
        of: x,
        image: x.poster,
        backdrop: large ? x.backdrop : undefined,
        watched: watchedSet.has(x.id),
      })),
    [mine, large, watchedSet],
  );
  // `held`: the catalog rows Home holds, drawn or not (a row Hide unavailable leaves empty keeps its data, so it stays
  // settled and hidden, and is not loaded again).
  const { blocks, held } = useMemo(() => {
    // The user's rows and the services: shown when they have cards (the services also while they load).
    const own: Record<string, Omit<Block, 'id'>> = {
      continue: { kind: 'continue', title: t.continueWatching, shape: large ? 'card' : 'wide', items: contItems },
      list: { kind: 'list', title: t.myList, shape: large ? 'card' : 'poster', items: mineItems },
      [SERVICES_ROW]: { kind: 'services', title: t.services, shape: large ? 'card' : 'wide', items: serviceItems },
      favs: { kind: 'favs', title: t.favouriteChannels, shape: large ? 'card' : 'wide', items: favItems },
      sports: {
        kind: 'sports',
        title: sportsT.title,
        // A score between two crests needs the width in the Cards layout too.
        shape: 'wide',
        items: wantSports ? sportsItems : [],
      },
    };
    const out: Block[] = [];
    const ids: string[] = [];
    for (const e of order) {
      if (out.length >= ROW_LIMIT) break;
      const o = own[e.id];
      if (o) {
        if (!o.items || o.items.length) out.push({ id: e.id, ...o });
        continue;
      }
      const row = e.custom ? custom.get(e.id) : (builtIn.get(e.id) ?? addons.get(e.id));
      if (!row) continue;
      ids.push(row.id);
      const d = view[row.id];
      if (d && rowSettled(d) && !d.titles.length) continue;
      const style = e.custom ? e.custom.style : row.style;
      const shape: CardShape = large ? 'card' : style === 'top10' ? 'top10' : style === 'wide' ? 'wide' : 'poster';
      let items: CardItem[] | undefined;
      if (d) {
        // A row's cards keep their identity until its titles, the shape, the language or the watched films change.
        const key = `${shape} ${lang}`;
        const kept = cardsOf.get(d.titles);
        items = kept && kept.key === key && kept.seen === seenKey ? kept.items : undefined;
        if (!items) {
          // What an opened poster shows: in the Cards layout its art, on a TV its art and a short synopsis.
          const opens = large || (platform.isTV && shape !== 'wide');
          items = d.titles.map((x): CardItem => ({
            id: x.id,
            title: x.name,
            of: x,
            image: shape === 'wide' ? (x.backdrop ?? x.poster) : x.poster,
            sub: shape === 'wide' && x.genres?.[0] ? genreName(x.genres[0], lang) : undefined,
            backdrop: opens ? x.backdrop : undefined,
            about: opens && !large && x.overview ? shortOverview(x.overview) : undefined,
            watched: watchedSet.has(x.id),
          }));
          cardsOf.set(d.titles, { key, seen: seenKey, items });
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
    return { blocks: out, held: ids };
  }, [
    order,
    contItems,
    favItems,
    sportsItems,
    sportsT,
    wantSports,
    mineItems,
    serviceItems,
    builtIn,
    addons,
    custom,
    view,
    lang,
    t,
    large,
    watchedSet,
    seenKey,
  ]);
  const failed =
    builtIn.size > 0 &&
    [...builtIn.values()].every((r) => {
      const d = data[r.id];
      return d && d.done && !d.titles.length;
    });

  // ── Windowing ──
  const tops = useMemo(() => {
    const out = [0];
    for (const b of blocks) out.push(out[out.length - 1]! + rowHeight(u, b.shape));
    return out;
  }, [blocks, u]);
  // Wide: the billboard's fixed height (none in the Cards layout).
  const billboardH = large ? 0 : u.billboard;
  const viewH = u.stacked ? u.height : u.height - frame.bar - billboardH;
  // Images, and the rows just beyond the view, follow the rested view.
  const { scroll, ids, rested, mounted, focusedRow, onScroll, onLead, focusRow, nextRow } = useRowWindow(
    blocks,
    tops,
    viewH,
    u.stacked,
    saved?.row,
  );

  // ── The hero: the visit's pick, from the Top 10 and trending rows once they have answered ──
  const heroFrom = useMemo(
    () => heroRows(order.flatMap((e) => (e.custom || !builtIn.has(e.id) ? [] : [builtIn.get(e.id)!]))),
    [order, builtIn],
  );
  shown.current = useMemo(() => new Set(held.concat(heroFrom.map((r) => r.id))), [held, heroFrom]);
  // Picked before Hide unavailable was turned on: without what it hides.
  const visit = visitOf(catalog, heroFrom, view);
  const pages = useMemo(() => visit && avail.shown(visit), [visit, avail]);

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

  // ── Billboard: phones show the page swiped to; TV the focused title after a rest, else the pick ──
  // No pick (the hero's rows have no art): the first title Home has.
  const first = useMemo(() => {
    if (!heroFrom.every((r) => view[r.id])) return undefined;
    for (const b of blocks) {
      if (b.kind === 'catalog' && b.row) {
        const d = view[b.row.id];
        if (d && d.titles[0]) return d.titles[0];
      }
    }
    return cont[0]?.title;
  }, [heroFrom, blocks, view, cont]);
  const {
    hero,
    heroNow,
    page,
    setPage,
    rest,
    hold,
    detail,
    known,
    details,
    logo: heroLogo,
  } = useHero(catalog, u.stacked, pages, saved?.hero, first);
  const heroId = hero?.id;

  // The Cards layout: the focused card's trailer, the hero's (the hero follows the focus at rest), while one may play.
  const overlay = useLayerOpen();
  const busy = usePlay((s) => !!(s.working || s.playing || s.zapping));
  const trailerOn = useSettings((s) => s.trailers);
  const heroTrailers = known?.trailers;
  const cardTrailer = useMemo(() => {
    if (!large || !trailers || !trailerOn || !top || overlay || busy || !moves()) return undefined;
    if (!heroId || !heroTrailers?.length || !focusedRow) return undefined;
    const b = blocks.find((x) => x.id === focusedRow);
    const id =
      b?.kind === 'continue' ? cont.find((e) => e.title?.id === heroId)?.key : b && !notTitles(b) ? heroId : undefined;
    return id ? { id, ids: heroTrailers } : undefined;
  }, [large, trailerOn, top, overlay, busy, heroId, heroTrailers, focusedRow, blocks, cont]);

  // ── Actions ──
  const latest = useLatest({ blocks, data: view, cont, favs, mine, services: serviceList, games, sportsFound });
  const place = useRef<{ row?: string; pos?: number }>({});
  // Left from a held card's menu (Start over, More info): Back comes to that card, not to the menu's line.
  const leave = useCallback(() => {
    const a = actionsNow.current;
    if (a) place.current = { row: a.row, pos: a.pos };
    const focus = a?.remote ? `home-${a.row}-${a.pos}` : getCurrentFocusKey();
    save({ focus: focus || undefined, ...place.current, hero: heroNow.current });
  }, [save]);
  const pull = usePullSearch({ top, onScroll, leave });
  const startTitle = useStartTitle(leave);
  const titleAt = (rowId: string, pos: number): Title | undefined => {
    const { blocks: bs, data: d, cont: c, mine: m } = latest.current;
    const b = bs.find((x) => x.id === rowId);
    if (!b) return undefined;
    if (b.kind === 'continue') return c[pos]?.title;
    if (b.kind === 'list') return m[pos];
    if (b.kind === 'catalog' && b.row) return d[b.row.id]?.titles[pos];
    return undefined;
  };
  const onFocusItem = useCallback(
    (rowId: string, pos: number) => {
      place.current = { row: rowId, pos };
      focusRow(rowId);
      const title = titleAt(rowId, pos);
      if (title) rest(title);
    },
    [focusRow, rest],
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
        if (e?.title) startTitle(e.title, e);
        return;
      }
      if (b.kind === 'services') {
        const o = latest.current.services?.[pos];
        if (!o) return;
        leave();
        nav.push('service', { id: o.id, name: o.name, logo: o.logo });
        return;
      }
      if (b.kind === 'sports') {
        const e = latest.current.games[pos];
        if (!e) return;
        // As in Sport: a channel shows it now, it plays; else the game's page.
        const hits = (latest.current.sportsFound.get(e.id) ?? []).filter((r) => onIt(e, r, nowSec()));
        leave();
        if (!hits.length) return nav.push('match', { event: e.id });
        nav.push('player');
        playLive(hits[0]!.row.source, hits[0]!.row.channel, { zap: hits.map((h) => h.row) }, 'home');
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
            const channel: Channel = { id: ch.id, name: ch.name, logo: ch.logo, number: ch.number };
            return { source, channel };
          }),
        ).then((row) => {
          const it = row[pos];
          if (!it) {
            toast(t.sourceGone, 'error');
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
        showTitle(title);
      }
    },
    [leave, startTitle, t],
  );
  // A held title card (touch, OK, or the Menu key) opens its actions (CardMenu). When one takes the card off its row
  // (Continue watching, the Watchlist), the remote's focus goes to the card that takes its place, else the one before
  // it, else the row below (or above), else Play.
  const [actions, setActions] = useState<
    { title: Title; row: string; pos: number; entry?: ContinueEntry; remote: boolean } | undefined
  >();
  const actionsNow = useLatest(actions);
  const onLongPressItem = useCallback(
    (row: string, pos: number) => {
      // A game held: its page.
      if (row === 'sports') {
        const e = latest.current.games[pos];
        if (!e) return;
        place.current = { row, pos };
        leave();
        nav.push('match', { event: e.id });
        return;
      }
      const entry = row === 'continue' ? latest.current.cont[pos] : undefined;
      const title = entry ? entry.title : titleAt(row, pos);
      if (!title) return;
      setActions({ title, row, pos, entry, remote: getCurrentFocusKey() === `home-${row}-${pos}` });
    },
    [leave],
  );
  useKey((e) => {
    if (e.key !== 'menu' || e.type !== 'down') return false;
    if (e.repeat) return true;
    const m = /^home-(.+)-(\d+)$/.exec(getCurrentFocusKey() ?? '');
    if (!m || notTitles(latest.current.blocks.find((b) => b.id === m[1]))) return false;
    onLongPressItem(m[1]!, Number(m[2]));
    return true;
  });
  const gone = useRef<Gone | undefined>(undefined);
  const removed = useCallback(() => {
    if (actions?.remote) gone.current = { row: 'continue', pos: actions.pos, at: ids.indexOf('continue') };
  }, [actions, ids]);
  const playEntry = useCallback(
    (e: ContinueEntry, fromStart: boolean) => startTitle(e.title!, e, fromStart),
    [startTitle],
  );
  const openEntry = useCallback(
    (e: ContinueEntry) => {
      leave();
      showTitle(e.title!, e.season);
    },
    [leave],
  );
  const onAction = useCallback(
    (what: 'watched' | 'lists') => {
      // Off the Watchlist: its row lost the card while its lists showed.
      if (actions?.remote && actions.row === 'list' && what === 'lists') {
        const from = { row: 'list', pos: actions.pos, at: ids.indexOf('list') };
        refocus('home-card', () => keyAfter.current(from));
      }
      // A film marked watched leaves Continue watching.
      if (actions?.remote && actions.row === 'continue' && what === 'watched' && actions.title.type === 'movie')
        gone.current = { row: 'continue', pos: actions.pos, at: ids.indexOf('continue') };
    },
    [actions, ids],
  );
  const keyAfter = useLatest((r: Gone): string => {
    let to = 'home-play';
    const left = r.row === 'continue' ? contItems.length : mineItems.length;
    if (left) to = `home-${r.row}-${Math.min(r.pos, left - 1)}`;
    else {
      // The rows below moved up by one: the nearest row that can take the focus, below before above.
      const far = (k: number): number => (k >= r.at ? k - r.at : r.at - k - 0.5);
      const near = blocks.map((_, i) => i).sort((a, b) => far(a) - far(b));
      const i = near.find((k) => mounted.has(k) && !!blocks[k]!.items?.length);
      if (i !== undefined) to = `row-${blocks[i]!.id}`;
    }
    return to;
  });
  useEffect(() => {
    const r = gone.current;
    if (!r) return;
    gone.current = undefined;
    const to = keyAfter.current(r);
    if (doesFocusableExist(to)) void setFocus(to);
  }, [contItems, mineItems, blocks, mounted]);
  const onEndReached = useCallback(
    (rowId: string) => {
      const b = latest.current.blocks.find((x) => x.id === rowId);
      if (b?.row) loadRow(b.row, true);
    },
    [loadRow],
  );

  // Nothing loaded: the page says so, with no empty billboard waiting above.
  const down = failed && !hero;
  const bare = large || down;
  const resumeOf = hero ? cont.find((e) => e.title?.id === hero.id) : undefined;
  const playLabel = usePlayLabel(resumeOf);
  const { onPlay, onInfo } = useBillboardActions(heroNow, details, latest, leave);
  const onSettings = useCallback(() => {
    leave();
    openSettings();
  }, [leave]);

  // ── Focus: the saved card (Back), else Play; in the Cards layout the first row, once the rows before it answered ──
  const firstAt = large ? firstRow(blocks.length, (i) => blocks[i]!.items, mounted) : -1;
  useInitialFocus(
    down
      ? 'home-failed-retry'
      : (saved?.focus ?? (large ? (firstAt >= 0 ? `row-${blocks[firstAt]!.id}` : undefined) : 'home-play')),
    down || (large ? firstAt >= 0 : !!hero),
  );

  // Wide screens: the row the remote is in (Row draws its heading bone, the others ash, on TVs).
  const [inRows, setInRows] = useState(false);
  const inset = u.gutter;
  // Kept while the hero and its detail stay: the focused Row it is the footer of keeps its memo.
  const about = useMemo(() => (large ? <About title={hero} detail={detail} /> : null), [large, hero, detail]);
  const rows = (
    // Wide: room below the last row, so that it too can scroll to the top of the rows.
    <FocusGroup
      focusKey="home-rows"
      next={nextRow}
      onInside={u.stacked ? undefined : setInRows}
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
          inView={i >= rested.from && i <= rested.to}
          active={inRows ? focusedRow === b.id : undefined}
          opens={large ? !notTitles(b) : u.tv}
          logo={(u.tv || large) && focusedRow === b.id ? heroLogo : undefined}
          trailer={focusedRow === b.id ? cardTrailer : undefined}
          footer={large && inRows && focusedRow === b.id && !notTitles(b) ? about : undefined}
          minMount={saved?.row === b.id ? saved.pos : undefined}
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
          onLongPressItem={notTitles(b) ? undefined : onLongPressItem}
          onHoverItem={onHoverItem}
          onEndReached={onEndReached}
        />
      ))}
      {failed ? (
        <Notice
          mood="one-eye-open"
          text={t.catalogFailed}
          retry={t.retry}
          onRetry={() => setState((s) => ({ ...s, rows: withoutFailed(s.rows) }))}
          style={{ marginLeft: inset, marginRight: u.gutter, marginTop: down && !u.stacked ? u.px(64) : 0 }}
          testID="home-failed"
        />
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
      pages={pages}
      page={page}
      onPage={setPage}
    />
  );
  return (
    <View style={{ flex: 1 }} testID="screen-home">
      {u.stacked || bare ? null : <BillboardArt uri={known?.backdrop ?? hero?.backdrop} u={u} />}
      {u.stacked || bare ? null : billboard}
      <ScrollView
        ref={scroll}
        style={{ flex: 1 }}
        scrollEventThrottle={64}
        {...pull.handlers}
        showsVerticalScrollIndicator={false}
      >
        {u.stacked ? (
          <View
            onLayout={onLead}
            // No billboard on a phone: only the status bar's room (and the gear where it lives).
            style={bare ? { height: frame.top + (c.gear ? 56 : 12) } : undefined}
          >
            {bare ? null : billboard}
            {c.gear ? (
              <View style={{ position: 'absolute', top: frame.top + 6, right: u.gutter, flexDirection: 'row' }}>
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
      <StatusFade />
      {pull.cue}
      {actions?.entry ? (
        <ContinueMenu
          id="home-card"
          entry={actions.entry}
          play={playEntry}
          open={openEntry}
          onClose={() => setActions(undefined)}
          onDone={onAction}
          onRemove={removed}
        />
      ) : actions ? (
        <CardMenu id="home-card" title={actions.title} onClose={() => setActions(undefined)} onDone={onAction} />
      ) : null}
    </View>
  );
}
