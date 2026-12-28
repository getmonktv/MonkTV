// Search: the field on top (centred on wide screens), then, while it is empty, the recent searches as one
// row of chips and Discover's filter chips (browse/Filters.tsx) over five Discover rows of the chosen type (Trending,
// Popular this year, Top rated, New releases, Hidden gems), which give way to an endless filtered grid once a filter
// or sort is chosen (as Browse; Clear filters brings them back). A typed query (260 ms of rest, from one letter)
// hides the chips, kept for an empty field again, and shows rows: Top results, Movies, Series, up to
// three people (one asked for by `person` when TMDB names none of their titles), and what the user's sources
// have: channels, programmes on now and later, categories (channels first when one is a sure hit). OK or a tap on a
// channel or a programme on now plays it full screen; one to come shows its channel's schedule; a category opens TV on
// it; a title opens its page. A query is kept in the recent searches once it found something, on submit or when a
// result opens. Phones: one page that scrolls.
// The one search of the app (no page has its own): it starts scoped to where it was opened from (shell/scope.ts), a
// chip under the field that × takes away: Movies or Series (Discover of that type, their results), Channels (a TV
// category's own first, a typed number first of all; programmes, categories), My library (the user's lists). The
// scope's results come first, then "Also in: Series · Channels" switches the scope in one tap. Each scope keeps
// its own recent searches. The type switch ends with Channels where a source has live channels: picked, it is the
// Channels scope (no filters, no Discover rows); Movies, Series or Anime picked from it search everything again.
// Remote: Down goes field → scope → recents → filters → results → Also in, Up back; Back goes to the field.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Keyboard, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { useStore } from 'zustand';
import type { Catalog, MediaType, PersonHit, Row as CatalogRow, Title } from '@monktv/catalog';
import { channelLabel, type Guide, type Programme } from '@monktv/sources';
import { platform } from '../../platform';
import { formatSpan, formatTime, plural, useLang, useStrings } from '../../i18n';
import { rowTitle } from '../../i18n/rows';
import { nav, useBack, useKey, usePushed, useLatest, type Params } from '../../nav';
import {
  FAVOURITES,
  WATCHLIST,
  lists as userLists,
  canPlay,
  profiles,
  recentKey,
  useCatalog,
  useLists,
  useSources,
  useUser,
  useAvailable,
  user,
} from '../../state';
import { useDownloads } from '../../play';
import { liveChoice, nowSec, playLive, startLive, useLive, useNow } from '../../live/data';
import {
  matchGroups,
  monogram,
  nowNextOf,
  progressOf,
  rowsOf,
  searchChannels,
  type ChannelMatch,
  type LiveRow,
  type RailEntry,
  type Rows,
} from '../../live/model';
import { Schedule } from '../../live/Schedule';
import { strings as liveStrings } from '../../live/strings';
import { nearDay } from '../../live/grid';
import { discoverRow, useGridList, useRowPages, useWatched } from '../browse/data';
import { FilterChips, FilterDialog, rowNext, type FilterId } from '../browse/Filters';
import { GridArea, usePosterCell } from '../browse/Grid';
import { strings as browseStrings } from '../browse/strings';
import {
  DISCOVER_ROWS,
  NO_FILTERS,
  discoverRowDef,
  filtersSet,
  forKind,
  genreType,
  listGone,
  posterGrid,
  type Filters,
  type Kind,
} from '../browse/model';
import {
  chipHeight,
  FilterChip,
  BackButton,
  FocusGroup,
  Notice,
  PhoneInput,
  Row,
  Text,
  TextField,
  createListFocus,
  doesFocusableExist,
  focusIfLost,
  focusScrolls,
  getCurrentFocusKey,
  glides,
  rowHeight,
  setFocus,
  useUi,
  type CardItem,
  type CardShape,
} from '../../ui';
import { showTitle, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import {
  ALL,
  alsoIn,
  inCategory,
  recentSuffix,
  scopeChannels,
  scopeOf,
  useUnscope,
  type Scope,
  type ScopeKind,
} from '../../shell/scope';
import {
  CHANNEL_LIMIT,
  createRecent,
  createRecentRule,
  createSearchRunner,
  libraryMatches,
  programmeQuery,
  rankTitles,
  searchProgrammes,
  type Outcome,
  type ProgrammeResult,
  type RecentStore,
} from './model';
import { strings } from './strings';
import { searchAddons } from '../home/addons';

const FIELD = 'search-field';
const CELL = 'search-t';
const ROWS = 'search-rows';
const CHIPS = 'search-filters';
const RECENT = 'search-recent';
const SCOPE = 'search-scope';

const KINDS: readonly ScopeKind[] = ['all', 'movie', 'series', 'channels', 'library'];
/** Recent searches, kept in kv per scope: the profile in use's own (read again when the screen opens for another
 *  profile). Everything keeps the key it always had. */
const recents = {} as Record<ScopeKind, RecentStore>;
const rules = {} as Record<ScopeKind, ReturnType<typeof createRecentRule>>;
for (const k of KINDS) {
  recents[k] = createRecent(platform.kv, () => recentKey(profiles.getState().current) + recentSuffix(k));
  rules[k] = createRecentRule((q) => recents[k].add(q));
}

/** What a query found in the catalog: titles, and people with what they are known for. */
type Found = {
  titles: Title[];
  people: PersonHit[];
  /** Scoped to Movies or Series: the catalog's search of that type (fuller than the mixed one). */
  typed?: { type: MediaType; titles: Title[] };
};
/** The last answer, so Back from a title shows the same rows at once. Another profile starts without it. */
let lastResult: { catalog: Catalog; q: string; found: Found } | undefined;
profiles.subscribe((s, was) => {
  if (s.current !== was.current) lastResult = undefined;
});

interface Saved {
  q: string;
  scope: Scope;
  focus?: string;
  kind: Kind;
  filters: Filters;
}

type Programmes = { onNow: ProgrammeResult[]; later: ProgrammeResult[] };

/** A row of the page: its cards and what pressing one does. */
interface Block {
  id: string;
  title: string;
  shape: CardShape;
  /** Undefined while it loads. */
  items: readonly CardItem[] | undefined;
  press(pos: number): void;
}

/** A Discover row's cards (its first 20 titles), made once per list and watched set: a render that changes nothing
 *  else (the clock, another row's page) keeps them, so no card redraws. */
const discoverOf = new WeakMap<readonly Title[], { watched: ReadonlySet<string>; items: CardItem[] }>();
const titleCards = (titles: readonly Title[], watched: ReadonlySet<string>): CardItem[] => {
  const kept = discoverOf.get(titles);
  if (kept && kept.watched === watched) return kept.items;
  const items = titles
    .slice(0, 20)
    .map((x): CardItem => ({ id: x.id, title: x.name, of: x, image: x.poster, watched: watched.has(x.id) }));
  discoverOf.set(titles, { watched, items });
  return items;
};

/** What a title is, for the rows that mix films and series. */
type Kinds = { movie: string; show: string };
/** A result row's cards: 16:9 art (the backdrop, else the poster) with the name and "Movie · 2013" under it, so a
 *  typed query's hits are told apart at a glance; the year alone in a row of one kind, which its name says (`kinds`
 *  undefined). Made once per list, watched set and words, as Discover's. */
const resultsOf = new WeakMap<
  readonly Title[],
  { watched: ReadonlySet<string>; kinds: Kinds | undefined; items: CardItem[] }
>();
const resultCards = (titles: readonly Title[], watched: ReadonlySet<string>, kinds: Kinds | undefined): CardItem[] => {
  const kept = resultsOf.get(titles);
  if (kept && kept.watched === watched && kept.kinds === kinds) return kept.items;
  const items = titles.map((x): CardItem => {
    const kind = kinds && (x.type === 'series' ? kinds.show : kinds.movie);
    return {
      id: x.id,
      title: x.name,
      of: x,
      image: x.backdrop ?? x.poster,
      sub: [kind, x.year].filter(Boolean).join(' · ') || undefined,
      watched: watched.has(x.id),
    };
  });
  resultsOf.set(titles, { watched, kinds, items });
  return items;
};

/** Discover's five rows of a kind (Hidden gems shows page 2), or the catalog's own lists without TMDB. */
function discoverRows(catalog: Catalog, kind: Kind): { key: string; row: CatalogRow }[] {
  if (!catalog.supports('discover'))
    return kind === 'anime' ? [] : catalog.rows(genreType(kind)).map((row) => ({ key: row.id, row }));
  const out: { key: string; row: CatalogRow }[] = [];
  for (const r of DISCOVER_ROWS) {
    const row = catalog.customRow(`search-${kind}-${r.key}`, discoverRowDef(kind, r));
    if (!row) continue;
    out.push({
      key: r.key,
      row: 'skip' in r ? { ...row, load: (p, s) => row.load(p + r.skip, s), cached: () => undefined } : row,
    });
  }
  return out;
}

export default function Search({ params, saved, save }: ScreenProps<Params, Saved>): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const lt = useStrings(liveStrings);
  const bt = useStrings(browseStrings);
  const lang = useLang();
  const catalog = useCatalog();
  const discover = catalog.supports('discover');
  const watched = useWatched();

  // ── Scope: where Search was opened from, until the chip goes ──
  const [scope, setScope] = useState<Scope>(() => saved?.scope ?? scopeOf(params));
  const scopeNow = useLatest(scope);
  const recent = recents[scope.kind];
  const ruleNow = useLatest(rules[scope.kind]);
  const recentList = useStore(recent, (s) => s.list);
  useEffect(() => {
    void recent.load();
  }, [recent]);
  /** Discover's titles show where the scope is everything, Movies or Series. */
  const browsing = scope.kind === 'all' || scope.kind === 'movie' || scope.kind === 'series';

  // ── Query: `text` is the field, `query` what was searched (after the rest) ──
  const start = saved?.q ?? (typeof params.q === 'string' ? params.q : '');
  const [text, setText] = useState(start);
  const textNow = useLatest(text);
  const [query, setQuery] = useState(() => start.trim());
  const [result, setResult] = useState<{ q: string; outcome: Outcome<Found> } | undefined>(() =>
    lastResult && lastResult.catalog === catalog && lastResult.q === start.trim()
      ? { q: lastResult.q, outcome: { value: lastResult.found } }
      : undefined,
  );
  // What a query found in the user's sources too: it counts for the recent searches.
  const foundLive = useRef<{ q: string; n: number }>({ q: '', n: 0 });
  const runner = useMemo(
    () =>
      createSearchRunner<Found>({
        // One request: people come from the same answer as the titles; a type's scope asks for that type too (the
        // mixed answer still counts the other scopes' hits).
        run: (q, signal) => {
          const sk = scopeNow.current.kind;
          const type = sk === 'movie' || sk === 'series' ? sk : undefined;
          return Promise.all([
            catalog.search(q, signal),
            catalog.searchPeople(q, signal).catch(() => []),
            type ? catalog.search(q, signal, type).catch(() => undefined) : undefined,
          ]).then(([titles, people, typed]) => ({
            titles,
            people,
            typed: type && typed ? { type, titles: typed } : undefined,
          }));
        },
        onQuery: setQuery,
        onResult: (q, outcome) => {
          if ('value' in outcome) {
            lastResult = { catalog, q, found: outcome.value };
            const live = foundLive.current.q === q ? foundLive.current.n : 0;
            ruleNow.current.answered(q, outcome.value.titles.length + outcome.value.people.length + live);
          }
          setResult({ q, outcome });
        },
      }),
    [catalog],
  );

  // What the add-ons' own searches found: apart, as they answer later than the catalog.
  const [addonFound, setAddonFound] = useState<{ q: string; titles: readonly Title[] } | undefined>();
  useEffect(() => {
    if (!query) return undefined;
    const ctl = new AbortController();
    searchAddons(query, ctl.signal).then(
      (titles) => setAddonFound({ q: query, titles }),
      () => undefined,
    );
    return () => ctl.abort();
  }, [query]);
  const addonHits = addonFound && addonFound.q === query ? addonFound.titles : NONE;

  // ── Discover: the kind and the filters (the field empty) ──
  const [kind, setKind] = useState<Kind>(saved?.kind ?? (scope.kind === 'series' ? 'series' : 'movie'));
  const [filters, setFilters] = useState<Filters>(saved?.filters ?? NO_FILTERS);
  // The open filter's dialog: kept here, as the chips move between the rows and the grid on a phone.
  const [dialog, setDialog] = useState<FilterId | undefined>();
  const filtered = discover && browsing && filtersSet(filters);
  const lists = useRowPages(catalog);
  const rowsOfKind = useMemo(() => discoverRows(catalog, kind), [catalog, kind]);
  const gridRow = useMemo(
    () => (filtered ? discoverRow(catalog, kind, filters) : undefined),
    [filtered, catalog, kind, filters],
  );
  const fit = posterGrid(u, frame.rail);
  const grid = useGridList(lists, query ? undefined : gridRow, !!filters.hide, watched, fit.fill);
  const { load } = lists;
  useEffect(() => {
    if (query || filtered || !browsing) return;
    for (const r of rowsOfKind) load(r.row, false);
  }, [query, filtered, browsing, rowsOfKind, load]);
  const gridFocus = useMemo(() => createListFocus(CELL), []);
  const onFilters = useCallback(
    (f: Filters) => {
      // A new list: the focus starts again from its first card, the scroll from the top.
      gridFocus.setState({ focused: -1 });
      setFilters(f);
    },
    [gridFocus],
  );
  const onKind = useCallback(
    (k: Kind) => {
      gridFocus.setState({ focused: -1 });
      setKind(k);
      setFilters((f) => forKind(f, k));
      // Discover's type is the scope's where the scope is a type; leaving Channels searches everything again.
      const sk = scopeNow.current.kind;
      if ((sk === 'movie' || sk === 'series') && (k === 'movie' || k === 'series') && k !== sk) setScope({ kind: k });
      if (sk === 'channels') setScope(ALL);
    },
    [gridFocus],
  );
  /** Another scope (the chip's ×: everything; a tap in "Also in"): the same query, its results at once. */
  const changeScope = useCallback(
    (s: Scope) => {
      setScope(s);
      if ((s.kind === 'movie' || s.kind === 'series') && s.kind !== kind) {
        gridFocus.setState({ focused: -1 });
        setKind(s.kind);
        setFilters((f) => forKind(f, s.kind as Kind));
      }
    },
    [kind, gridFocus],
  );
  // Search's button pressed here: everything, the same query.
  useUnscope(
    useCallback(() => {
      if (scopeNow.current.kind !== 'all') changeScope(ALL);
    }, [changeScope]),
  );

  // ── Live: channels, categories and the guides, once a query needs them ──
  const none = !useSources((s) => s.entries.some(canPlay));
  // The type switch's Channels, only where an enabled source has live channels: the Channels scope (a category's kept
  // when it is picked again).
  const withChannels = useSources((s) => s.entries.some((e) => canPlay(e) && !!e.offers?.channels));
  const pickChannels = useCallback(() => {
    if (scopeNow.current.kind !== 'channels') setScope({ kind: 'channels' });
  }, []);
  useEffect(() => {
    if (query && !none) startLive();
  }, [query, none]);
  // Rows and rail only from the first query on: an empty Search shows no channel.
  const asked = useRef(false);
  if (query && !none) asked.current = true;
  const live = useLive(undefined, false, asked.current);
  const liveNow = useLatest(live);
  // The guides changed (one arrived, a sync): searched again.
  const guides = live.data.sources.map((d) => (d.guide === undefined ? 'u' : d.guide ? 'g' : 'n')).join('');
  const [progs, setProgs] = useState<{ q: string; v: Programmes } | undefined>(undefined);
  useEffect(() => {
    if (!query || !programmeQuery(query)) return undefined;
    const ctl = new AbortController();
    const { data, all } = liveNow.current;
    const done = (v: Programmes): void => {
      if (!ctl.signal.aborted) setProgs({ q: query, v });
    };
    searchProgrammes(data.sources, all, query, nowSec(), ctl.signal).then(done, () => done({ onNow: [], later: [] }));
    return () => ctl.abort();
  }, [query, guides, live.all]);
  // Channels: the stored lists, read with pauses (no list in memory); their programmes on now are read with them.
  const [chans, setChans] = useState<{ q: string; v: readonly ChannelMatch[] } | undefined>(undefined);
  useEffect(() => {
    if (!query || !live.data.loaded) return undefined;
    const ctl = new AbortController();
    const { data, all } = liveNow.current;
    const find = async (): Promise<readonly ChannelMatch[]> => {
      // A category's own come first: more are asked for, so that they are among them.
      const limit = scopeNow.current.cat ? CHANNEL_LIMIT * 3 : CHANNEL_LIMIT;
      const found = await searchChannels(all, query, limit, ctl.signal);
      const by = new Map<Guide, string[]>();
      for (const m of found) {
        const g = data.sources.find((d) => d.source === m.row.source)?.guide;
        if (g) by.set(g, (by.get(g) ?? []).concat([m.row.channel.id]));
      }
      await Promise.all(Array.from(by, ([g, ids]) => g.load(ids)));
      return found;
    };
    const done = (v: readonly ChannelMatch[]): void => {
      if (!ctl.signal.aborted) setChans({ q: query, v });
    };
    find().then(done, () => done(NO_CHANNELS));
    return () => ctl.abort();
  }, [query, guides, live.all, live.data.loaded]);
  useEffect(() => {
    const q = textNow.current.trim();
    if (q && !(lastResult && lastResult.catalog === catalog && lastResult.q === q)) runner.now(q);
    return () => runner.dispose();
  }, [runner, catalog]);
  // Another type's scope: its own search, once (the answer shown was the other type's, or everything's).
  const resultNow = useLatest(result);
  useEffect(() => {
    const sk = scope.kind;
    const q = textNow.current.trim();
    const r = resultNow.current;
    if (!q || (sk !== 'movie' && sk !== 'series') || !r || r.q !== q || !('value' in r.outcome)) return;
    if (r.outcome.value.typed?.type !== sk) runner.now(q);
  }, [scope.kind, runner]);
  const onChangeText = useCallback(
    (v: string) => {
      setText(v);
      runner.input(v);
    },
    [runner],
  );

  // ── Results ──
  const shown = result && result.q === query && 'value' in result.outcome ? result.outcome.value : undefined;
  // Without the titles none of the sources has (Hide unavailable): the results wait for their answers.
  const avail = useAvailable();
  const titlesFound = shown ? avail.shown(shown.titles) : undefined;
  const typedFound = shown?.typed ? avail.shown(shown.typed.titles) : undefined;
  const answering = !!shown && (!titlesFound || (!!shown.typed && !typedFound));
  const current = !!result && result.q === query && !answering;
  const failed = current && !!result && 'failed' in result.outcome;
  const loading = !!query && !current;
  const ranked = useMemo(() => (titlesFound ? rankTitles(query, titlesFound) : []), [titlesFound, query]);
  const people = shown ? shown.people : NO_PEOPLE;
  // People TMDB names no titles for: their own page's, asked for 2 s at most, added when they come.
  const [credits, setCredits] = useState<{ q: string; of: Record<number, Title[]> }>({ q: '', of: {} });
  useEffect(() => {
    const need = people.filter((p) => !p.knownFor.length);
    if (!need.length) return undefined;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 2000);
    for (const p of need)
      catalog.person(p.id, ctl.signal).then(
        (d) => {
          if (ctl.signal.aborted || !d.knownFor.length) return;
          setCredits((c) => ({ q: query, of: { ...(c.q === query ? c.of : {}), [p.id]: d.knownFor } }));
        },
        () => undefined,
      );
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [people, catalog, query]);
  const known = (p: PersonHit): readonly Title[] =>
    avail.shown(p.knownFor.length ? p.knownFor : credits.q === query ? (credits.of[p.id] ?? NONE) : NONE) ?? NONE;
  const channelsFound = query && live.data.loaded && chans && chans.q === query ? chans.v : NO_CHANNELS;
  const inCat = useMemo(() => {
    const f = scope.kind === 'channels' && scope.cat ? inCategory(scope.cat) : undefined;
    return f ? (m: ChannelMatch) => f(m.row.source.entry.id, m.row.channel.group) : undefined;
  }, [scope]);
  const channels = useMemo(() => scopeChannels(channelsFound, inCat).slice(0, CHANNEL_LIMIT), [channelsFound, inCat]);
  // My library: the titles of Continue watching, the downloads and the user's lists whose name has every word typed.
  const entries = useUser((s) => s.entries);
  const stored = useLists((s) => s.lists);
  const kept = useDownloads();
  const libraryHits = useMemo(() => {
    if (!query) return NONE;
    const seen = new Set<string>();
    const mine: Title[] = [];
    const add = (x: Title): void => {
      if (seen.has(x.id)) return;
      seen.add(x.id);
      mine.push(x);
    };
    for (const e of user.continueWatching(Infinity)) add(e.title!);
    for (const x of kept) add(x.title);
    for (const id of [WATCHLIST, FAVOURITES].concat(stored.map((l) => l.id)))
      for (const x of userLists.titles(id)) add(x);
    return libraryMatches(query, mine);
    // `entries`: Continue watching and the Watchlist follow the user data.
  }, [query, entries, stored, kept]);
  const searchingChannels = !!query && !none && (!live.data.loaded || !chans || chans.q !== query);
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
  const progsNow = progs && progs.q === query ? progs.v : undefined;
  const searchingGuide = guideAsked && (!progsNow || !live.data.loaded);
  const onNow = guideAsked && progsNow ? progsNow.onNow : NO_PROGS;
  const later = guideAsked && progsNow ? progsNow.later : NO_PROGS;
  const liveFound = channels.length + categories.length + onNow.length + later.length;
  foundLive.current = { q: query, n: liveFound };
  // The results of each type, kept while the ranking stands: their rows' cards are kept with them.
  const byType = useMemo(
    () => ({ movies: ranked.filter((x) => x.type === 'movie'), series: ranked.filter((x) => x.type === 'series') }),
    [ranked],
  );
  const movieHits = byType.movies.length;
  // A type's scope: its own search, ranked (the mixed one's while it has none: another scope asked).
  const typedList = useMemo(() => {
    const sk = scope.kind;
    if (sk !== 'movie' && sk !== 'series') return NONE;
    const typed = shown?.typed;
    return typed && typed.type === sk && typedFound
      ? rankTitles(query, typedFound)
      : ranked.filter((x) => x.type === sk);
  }, [scope.kind, shown, typedFound, query, ranked]);
  const also = query
    ? alsoIn(scope.kind, {
        movie: scope.kind === 'movie' ? typedList.length : movieHits,
        series: scope.kind === 'series' ? typedList.length : ranked.length - movieHits,
        channels: liveFound,
        library: libraryHits.length,
      })
    : [];
  const liveDone = none || (live.data.loaded && !searchingGuide && !searchingChannels);
  /** What the scope found (undefined while it is searched). */
  const inScope =
    scope.kind === 'movie' || scope.kind === 'series'
      ? current
        ? typedList.length
        : undefined
      : scope.kind === 'channels'
        ? liveDone
          ? liveFound
          : undefined
        : scope.kind === 'library'
          ? libraryHits.length
          : undefined;
  const nothing =
    !!query && liveDone && current && !failed && !liveFound && !ranked.length && !people.length && !addonHits.length;
  const found = (): number | undefined =>
    current ? ranked.length + people.length + foundLive.current.n + libraryHits.length + addonHits.length : undefined;

  // ── Actions ──
  const leave = useCallback(() => {
    Keyboard.dismiss();
    const focus = getCurrentFocusKey();
    ruleNow.current.remember(textNow.current, foundNow.current());
    save({
      q: textNow.current,
      scope: scopeNow.current,
      kind: state.current.kind,
      filters: state.current.filters,
      focus: focus && focus.indexOf('search-') === 0 ? focus : undefined,
    });
  }, [save]);
  const state = useLatest({ kind, filters });
  const foundNow = useLatest(found);
  const pressTitle = useCallback(
    (title: Title) => {
      leave();
      showTitle(title);
    },
    [leave],
  );
  /** Full screen: Search has no preview. */
  const playRow = useCallback(
    (row: LiveRow, list: Rows | readonly LiveRow[], catchup?: Programme) => {
      leave();
      nav.push('player');
      playLive(row.source, row.channel, { zap: list, catchup }, 'search');
    },
    [leave],
  );
  const [schedule, setSchedule] = useState<ProgrammeResult | undefined>(undefined);
  const openCategory = useCallback((e: RailEntry) => {
    ruleNow.current.remember(textNow.current, foundNow.current());
    liveChoice.setState({ railId: e.id });
    nav.reset('tv', { cat: e.id });
  }, []);
  // Submitted, or a recent search picked: the focus goes into the results when they come (remote).
  const jump = useRef(false);
  const onSubmit = useCallback(() => {
    const q = textNow.current.trim();
    if (!q) return;
    ruleNow.current.remember(q, foundNow.current());
    jump.current = !u.stacked;
    runner.now(q);
  }, [runner, u.stacked]);
  const pickRecent = useCallback(
    (q: string) => {
      jump.current = !u.stacked;
      setText(q);
      ruleNow.current.remember(q, undefined);
      runner.now(q);
    },
    [runner, u.stacked],
  );
  // A phrase spoken, or typed on a phone, is searched at once, as if typed here and submitted.
  const searchNow = useCallback(
    (q: string) => {
      onChangeText(q);
      textNow.current = q;
      onSubmit();
    },
    [onChangeText, onSubmit],
  );

  // ── The rows: a query's results, or Discover's ──
  const now = useNow();
  const blocks = useMemo((): Block[] => {
    if (!query) {
      if (filtered || !browsing) return [];
      const out: Block[] = [];
      for (const r of rowsOfKind) {
        const d = lists.get(r.row);
        if (d && listGone(d)) continue;
        out.push({
          id: `search-${r.key}`,
          title: discover ? t.rows[r.key as keyof typeof t.rows] : rowTitle(r.row, lang),
          shape: 'poster',
          items: d ? titleCards(d.titles, watched) : undefined,
          press: (pos) => {
            const x = pos < 20 ? d?.titles[pos] : undefined;
            if (x) pressTitle(x);
          },
        });
      }
      return out;
    }
    const titleRow = (id: string, label: string, list: readonly Title[], kinds?: Kinds): Block => ({
      id,
      title: label,
      shape: 'wide',
      items: resultCards(list, watched, kinds),
      press: (pos) => {
        const x = list[pos];
        if (x) pressTitle(x);
      },
    });
    const waiting = (id: string, label: string): Block => ({
      id,
      title: label,
      shape: 'wide',
      items: undefined,
      press: noop,
    });
    const sk = scope.kind;
    // A phone's scope chip, right above, already says the name of the scope's own row.
    const named = (label: string): string => (u.stacked ? '' : label);
    if (sk === 'movie' || sk === 'series') {
      const label = named(sk === 'movie' ? t.movies : t.series);
      const id = sk === 'movie' ? 'search-movies' : 'search-series';
      const list = typedList;
      return loading ? [waiting(id, label)] : list.length ? [titleRow(id, label, list)] : [];
    }
    if (sk === 'library') return libraryHits.length ? [titleRow('search-lib', named(t.library), libraryHits, t)] : [];
    const titles: Block[] = [];
    if (loading) titles.push(waiting('search-top', t.top));
    else if (ranked.length) {
      titles.push(titleRow('search-top', t.top, ranked, t));
      // With one kind only, its row would be the top results again.
      if (byType.movies.length && byType.series.length)
        titles.push(
          titleRow('search-movies', t.movies, byType.movies),
          titleRow('search-series', t.series, byType.series),
        );
    }
    for (const p of people) {
      const list = known(p);
      if (list.length) titles.push(titleRow(`search-person-${p.id}`, p.name, list, t));
    }
    if (addonHits.length) titles.push(titleRow('search-addons', t.addons, addonHits, t));
    const channelList = rowsOf(channels.map((m) => m.row));
    const channelRow: Block | undefined = channels.length
      ? {
          id: 'search-ch',
          title: sk === 'channels' ? named(t.channels) : t.channels,
          shape: 'wide',
          items: channels.map((m): CardItem => {
            const ch = m.row.channel;
            const guide = live.data.sources.find((d) => d.source === m.row.source)?.guide ?? null;
            const nn = nowNextOf(guide, ch.id, now);
            const p = nn && nn !== 'loading' && nn.now && nn.now.start <= now && nn.now.end > now ? nn.now : undefined;
            return {
              id: m.row.key,
              title: `${m.row.num} ${channelLabel(ch).name}`,
              logo: true,
              mono: monogram(ch.name),
              image: ch.logo,
              sub: p?.title,
              progress: p && progressOf(p, now),
            };
          }),
          press: (pos) => {
            const row = channelList.at(pos);
            if (row) playRow(row, channelList);
          },
        }
      : undefined;
    const programmeCards = (list: readonly ProgrammeResult[], on: boolean): CardItem[] =>
      list.map((r): CardItem => {
        const p = r.programme;
        const near = nearDay(p.start, now);
        const when = `${near ? lt[near] : ''} ${formatTime(p.start, lang)}`.trim();
        const ch = `${r.row.num} ${channelLabel(r.row.channel).name}`;
        return {
          id: `${r.row.key}|${p.start}`,
          title: on ? p.title : `${when} · ${p.title}`,
          // Its hours first: a long channel name is what the card may cut.
          sub: on ? `${formatSpan(p.start, p.end, lang)} · ${ch}` : ch,
          logo: true,
          mono: monogram(r.row.channel.name),
          image: r.row.channel.logo,
          progress: on ? progressOf(p, now) : undefined,
        };
      });
    const nowRow: Block | undefined = searchingGuide
      ? { id: 'search-now', title: t.onNow, shape: 'wide', items: undefined, press: noop }
      : onNow.length
        ? {
            id: 'search-now',
            title: t.onNow,
            shape: 'wide',
            items: programmeCards(onNow, true),
            press: (pos) => {
              const r = onNow[pos];
              if (r)
                playRow(
                  r.row,
                  onNow.map((x) => x.row),
                );
            },
          }
        : undefined;
    const laterRow: Block | undefined =
      !searchingGuide && later.length
        ? {
            id: 'search-later',
            title: t.later,
            shape: 'wide',
            items: programmeCards(later, false),
            press: (pos) => setSchedule(later[pos]),
          }
        : undefined;
    const categoryRow: Block | undefined = categories.length
      ? {
          id: 'search-g',
          title: t.categories,
          shape: 'wide',
          items: categories.map((e): CardItem => ({
            id: e.id,
            title: e.label,
            sub: plural(e.count, lang, t.channelCount),
            logo: true,
          })),
          press: (pos) => {
            const e = categories[pos];
            if (e) openCategory(e);
          },
        }
      : undefined;
    if (sk === 'channels')
      return [
        channelRow ?? (searchingChannels ? waiting('search-ch', named(t.channels)) : undefined),
        nowRow,
        laterRow,
        categoryRow,
      ].filter((b): b is Block => !!b);
    // Channels first when one is a sure hit (its number or its name); else the titles first.
    const sure = !!channels.length && channels[0]!.rank <= 1;
    const liveFirst = [channelRow, nowRow];
    const out = sure
      ? [...liveFirst, ...titles, laterRow, categoryRow]
      : [titles[0], nowRow, channelRow, ...titles.slice(1), laterRow, categoryRow];
    return out.filter((b): b is Block => !!b);
    // `known` reads `credits` and `avail`.
  }, [
    avail,
    query,
    filtered,
    browsing,
    scope.kind,
    typedList,
    libraryHits,
    searchingChannels,
    rowsOfKind,
    lists,
    discover,
    t,
    lt,
    lang,
    watched,
    pressTitle,
    loading,
    ranked,
    byType,
    people,
    addonHits,
    credits,
    channels,
    live.data.sources,
    now,
    playRow,
    searchingGuide,
    onNow,
    later,
    categories,
    openCategory,
    u.stacked,
  ]);
  const blocksNow = useLatest(blocks);
  const onPressItem = useCallback((rowId: string, pos: number) => {
    blocksNow.current.find((b) => b.id === rowId)?.press(pos);
  }, []);

  // ── Focus ──
  const back = saved?.focus;
  const backPos = back && back.indexOf(`${CELL}-`) === 0 ? Number(back.slice(CELL.length + 1)) : -1;
  useInitialFocus(backPos >= 0 ? undefined : (back ?? FIELD));
  const restored = useRef(backPos < 0);
  useEffect(() => {
    if (restored.current || !grid.titles?.length) return;
    restored.current = true;
    gridFocus.want(Math.min(backPos, grid.titles.length - 1));
  }, [grid.titles, gridFocus, backPos]);
  // What had the focus went away with the results: the field.
  useEffect(() => {
    const raf = requestAnimationFrame(() => focusIfLost(FIELD));
    return () => cancelAnimationFrame(raf);
  }, [blocks, grid.titles, recentList, scope]);
  useEffect(() => {
    if (!jump.current || !current || !blocks.length) return;
    jump.current = false;
    if (blocks[0]!.items?.length) void setFocus(`row-${blocks[0]!.id}`);
  }, [current, blocks]);
  // Down from the field: the scope's chip first, then Try again (the remote; both stand left of the field).
  useKey((e) => {
    if (u.stacked || e.type !== 'down' || e.key !== 'down') return false;
    if (getCurrentFocusKey() !== FIELD) return false;
    const under = [SCOPE, 'search-failed-retry'].find(doesFocusableExist);
    if (under) void setFocus(under);
    return !!under;
  });
  // Back (remote): the results go to the filters (or the field), the chips and recent searches to the field.
  useBack(() => {
    if (u.stacked) return false;
    const cur = getCurrentFocusKey() ?? '';
    const results = cur.indexOf('search-row-') === 0 || cur.indexOf(`${CELL}-`) === 0 || cur === 'search-more';
    if (results) {
      void setFocus(!query && doesFocusableExist(CHIPS) ? CHIPS : FIELD);
      return true;
    }
    if (
      cur.indexOf('search-f-') === 0 ||
      cur.indexOf('search-type-') === 0 ||
      cur.indexOf(`${RECENT}-`) === 0 ||
      cur.indexOf('search-also-') === 0 ||
      cur === SCOPE
    ) {
      void setFocus(FIELD);
      return true;
    }
    return false;
  });

  // ── Rows: Up and Down go to the next row by order; the remote keeps its row near the top ──
  const scroll = useRef<ScrollViewInstance>(null);
  const headH = useRef(0);
  const nextRow = useCallback((dir: string, from: string) => {
    if (dir !== 'up' && dir !== 'down') return undefined;
    const bs = blocksNow.current;
    const i = bs.findIndex((b) => `row-${b.id}` === from) + (dir === 'down' ? 1 : -1);
    for (let k = i; k >= 0 && k < bs.length; k += dir === 'down' ? 1 : -1)
      if (bs[k]!.items?.length) return `row-${bs[k]!.id}`;
    return undefined;
  }, []);
  const followed = useRef('');
  const onFocusItem = useCallback(
    (rowId: string) => {
      if (followed.current === rowId || !focusScrolls()) return;
      const bs = blocksNow.current;
      const i = bs.findIndex((b) => b.id === rowId);
      const from = bs.findIndex((b) => b.id === followed.current);
      followed.current = rowId;
      let y = u.stacked ? headH.current : 0;
      for (let k = 0; k < i; k++) y += rowHeight(u, bs[k]!.shape, !!bs[k]!.title);
      scroll.current?.scrollTo({ y, animated: glides() && from >= 0 && Math.abs(i - from) <= 4 });
    },
    [u],
  );
  const rows = (
    <FocusGroup focusKey={ROWS} next={nextRow} testID={ROWS}>
      {blocks.map((b) => (
        <Row
          key={b.id}
          id={b.id}
          focusPrefix={`search-row-${b.id.slice(7)}`}
          minMount={
            back && back.indexOf(`search-row-${b.id.slice(7)}-`) === 0
              ? Number(back.slice(back.lastIndexOf('-') + 1)) + 1
              : undefined
          }
          title={b.title}
          shape={b.shape}
          items={b.items}
          inset={u.gutter}
          mounted
          images
          onFocusItem={onFocusItem}
          onPressItem={onPressItem}
        />
      ))}
    </FocusGroup>
  );

  // ── The grid (a filter set) ──
  const renderCell = usePosterCell(fit.cell, fit.posterH, false, watched);
  const onPressCell = useCallback((x: Title) => pressTitle(x), [pressTitle]);
  const onExit = useCallback((dir: 'up' | 'down' | 'left' | 'right') => {
    // Up from the first line: the filters.
    if (dir !== 'up') return false;
    void setFocus(CHIPS);
    return true;
  }, []);

  // ── Layout ──
  const pushed = usePushed() && !u.tv;
  const field = (
    <TextField
      label={t.title}
      hideLabel
      value={text}
      onChangeText={onChangeText}
      placeholder={scope.kind === 'all' ? t.placeholder : t.placeholders[scope.kind]}
      focusKey={FIELD}
      testID="search-input"
      onSearch={onSubmit}
      autoFocus={params.typing === true && !saved}
      onVoice={searchNow}
    />
  );
  const barW = Math.min(u.px(1360), Math.max(u.px(920), (u.width - frame.rail) * 0.48));
  const bar = u.stacked ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: u.gutter }}>
      {pushed ? (
        <View style={{ marginRight: 8, marginBottom: 12 }}>
          <BackButton />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>{field}</View>
    </View>
  ) : (
    <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'flex-start' }}>
      <View style={{ width: barW }}>{field}</View>
      {/* Android TV: the query typed on a phone is searched as if submitted here. */}
      {platform.phoneInput ? (
        <View style={{ marginLeft: u.px(24) }}>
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
      ) : null}
    </View>
  );
  const recentChips = (
    <>
      <RecentLabel label={t.recent} />
      {recentList.map((q, i) => (
        <FilterChip key={q} id={`${RECENT}-${i}`} icon="search" label={q} onPress={() => pickRecent(q)} />
      ))}
      <FilterChip
        id={`${RECENT}-clear`}
        label={t.clearRecent}
        onPress={() => {
          recent.clear();
          if (!u.stacked) void setFocus(FIELD);
        }}
      />
    </>
  );
  const recentRow =
    !query && recentList.length ? (
      u.stacked ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          testID={RECENT}
          contentContainerStyle={{ paddingHorizontal: u.gutter, paddingVertical: 4, alignItems: 'center' }}
        >
          {recentChips}
        </ScrollView>
      ) : (
        <FocusGroup
          focusKey={RECENT}
          testID={RECENT}
          next={rowNext(recentList.map((_, i) => `${RECENT}-${i}`).concat(`${RECENT}-clear`))}
          style={{
            flexDirection: 'row',
            flexWrap: 'wrap',
            justifyContent: 'center',
            alignItems: 'center',
            paddingHorizontal: u.gutter,
          }}
        >
          {recentChips}
        </FocusGroup>
      )
    ) : null;
  const chips =
    !query && discover && (browsing || (scope.kind === 'channels' && withChannels)) ? (
      <FilterChips
        prefix="search"
        kind={kind}
        onKind={onKind}
        channels={withChannels ? { on: scope.kind === 'channels', onPick: pickChannels } : undefined}
        filters={filters}
        onChange={onFilters}
        onOpen={setDialog}
      />
    ) : null;
  const scopeName = (x: Scope): string =>
    x.kind === 'channels' && x.cat ? t.inCategory.replace('{cat}', x.catName ?? '') : t.scopes[x.kind];
  const scoped = scope.kind !== 'all';
  const note =
    (scoped && query && inScope === 0) || (!scoped && nothing)
      ? // Found, but none of the user's sources has it (Hide unavailable).
        titlesFound && shown && scope.kind !== 'channels' && rankTitles(query, shown.titles).length > ranked.length
        ? t.notInSources
        : t.noResults
      : undefined;
  const down = !note && failed && scope.kind !== 'channels' && scope.kind !== 'library';
  // Channels is the type switch's choice while it shows: its chip only once something is typed.
  const onSwitch = !!chips && scope.kind === 'channels' && !scope.cat;
  const scopeChip =
    scoped && !onSwitch ? (
      <View
        style={{
          flexDirection: 'row',
          justifyContent: u.stacked ? 'flex-start' : 'center',
          paddingHorizontal: u.gutter,
          marginBottom: u.size(8, 4),
        }}
      >
        <FocusGroup focusKey={`${SCOPE}-row`} style={{ flexShrink: 1 }}>
          <FilterChip
            id={SCOPE}
            on
            close
            alone
            label={scopeName(scope)}
            a11y={t.removeScope.replace('{scope}', scopeName(scope))}
            onPress={() => changeScope(ALL)}
          />
        </FocusGroup>
      </View>
    ) : null;
  const alsoRow = also.length ? (
    <FocusGroup
      focusKey="search-also"
      testID="search-also"
      next={rowNext(also.map((k) => `search-also-${k}`))}
      onInside={(inside) => {
        if (inside && focusScrolls()) scroll.current?.scrollToEnd({ animated: glides() });
      }}
      style={{
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        paddingHorizontal: u.gutter,
        marginTop: u.size(8, 16),
      }}
    >
      <RecentLabel label={t.alsoIn} />
      {also.map((k) => (
        <FilterChip key={k} id={`search-also-${k}`} label={t.scopes[k]} onPress={() => changeScope({ kind: k })} />
      ))}
    </FocusGroup>
  ) : null;
  const header = (
    <View style={{ paddingTop: u.stacked ? frame.top + 12 : 0 }}>
      {bar}
      {scopeChip}
      {recentRow}
      {chips ? <View style={{ marginTop: u.stacked ? 4 : 0, marginBottom: u.stacked ? 8 : 0 }}>{chips}</View> : null}
      {note ? (
        <Text
          variant="body"
          tone="ash"
          style={{ paddingHorizontal: u.gutter, marginTop: u.size(8, 16) }}
          testID="search-note"
        >
          {note}
        </Text>
      ) : null}
      {down ? (
        <Notice
          mood="one-eye-open"
          text={t.catalogDown}
          retry={bt.retry}
          onRetry={() => {
            // The button goes away with the answer.
            if (!u.stacked) void setFocus(FIELD);
            runner.now(query);
          }}
          style={{ paddingHorizontal: u.gutter, marginTop: u.size(8, 16), marginBottom: u.size(16, 32) }}
          testID="search-failed"
        />
      ) : null}
    </View>
  );
  const scheduleSheet = schedule ? (
    <Schedule
      row={schedule.row}
      guide={live.data.sources.find((d) => d.source === schedule.row.source)?.guide ?? null}
      at={schedule.programme.start}
      playing={false}
      onWatch={(row, catchup) => {
        setSchedule(undefined);
        playRow(row, [row], catchup);
      }}
      onClose={() => setSchedule(undefined)}
    />
  ) : null;

  const gridArea =
    filtered && !query ? (
      <GridArea
        key={gridRow?.id ?? ''}
        id="search"
        items={grid.titles}
        cols={fit.cols}
        cell={fit.cell}
        posterH={fit.posterH}
        rowH={fit.rowH}
        focus={gridFocus}
        renderCell={renderCell}
        onPress={onPressCell}
        onExit={onExit}
        onEndReached={grid.onEndReached}
        emptyText={grid.failed ? bt.failed : bt.noMatch}
        onReset={() => onFilters(NO_FILTERS)}
        more={grid.more}
        onMore={grid.onMore}
        header={u.stacked ? header : undefined}
      />
    ) : undefined;
  const rowsArea = (
    <ScrollView
      ref={scroll}
      style={{ flex: 1 }}
      showsVerticalScrollIndicator={false}
      // With the keyboard open, a tap on a result opens it and a scroll puts the keyboard away.
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      {u.stacked ? (
        <View
          onLayout={(e) => {
            headH.current = e.nativeEvent.layout.height;
          }}
        >
          {header}
        </View>
      ) : null}
      {rows}
      {alsoRow}
      <View style={{ height: u.stacked ? frame.bottom + 24 : u.height / 2 }} />
    </ScrollView>
  );
  return (
    <View style={{ flex: 1, paddingTop: u.stacked ? 0 : frame.top + u.px(40) }} testID="screen-search">
      {u.stacked ? null : <View style={{ marginBottom: u.px(8) }}>{header}</View>}
      {gridArea ?? rowsArea}
      {scheduleSheet}
      {dialog && !query && browsing ? (
        <FilterDialog
          id={dialog}
          prefix="search"
          kind={kind}
          filters={filters}
          onChange={onFilters}
          onClose={() => setDialog(undefined)}
        />
      ) : null}
    </View>
  );
}

/** The recent searches' label: an icon and "Recent", not a chip. */
function RecentLabel({ label }: { label: string }): ReactElement {
  const u = useUi();
  return (
    <View
      style={{
        height: chipHeight(u),
        flexDirection: 'row',
        alignItems: 'center',
        marginRight: u.size(8, 14),
        marginBottom: u.size(0, 14),
      }}
    >
      <Text variant="label" tone="ash" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const noop = (): void => undefined;
const NONE: readonly Title[] = [];
const NO_PEOPLE: readonly PersonHit[] = [];
const NO_PROGS: readonly ProgrammeResult[] = [];
const NO_CHANNELS: readonly ChannelMatch[] = [];
