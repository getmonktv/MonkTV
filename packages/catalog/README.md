# @monktv/catalog

Posters, lists and details from public catalogs: TMDB with a key (the one bundled at build time, or the user's), else
Cinemeta (English, no people). Also the user's rows from TMDB and MDBList links, IMDb ratings, and skip segments
(IntroDB, AniSkip through ARM). It knows nothing about sources and never imports `@monktv/sources`: it sends only
catalog ids and search text, never a stream, a source link or a credential (the TMDB key is the only one, and it is
never logged or stored). Requests go through `platform.fetch`.

The contract is [src/types.ts](src/types.ts). Caching and memory limits:
[docs/architecture.md](../../docs/architecture.md#data-and-flows) (Memory).

## API

From `@monktv/catalog`:

- `createCatalog(options)`: TMDB when `tmdbKey` is set, else Cinemeta; `store` keeps first pages between runs
- `parseListLink(text)`: what a pasted link is (a TMDB page or an MDBList list), with no request
- `listLink(def)`: the link `parseListLink` reads back as that row
- `cardArt(url)`: a TMDB backdrop at card size
- `findSegments(query, signal)`: intro, recap and credits of an episode or a film; never rejects
- `createSports()`: results from ESPN's public API, never cached: `scoreboard(league, day, signal)` a competition's day,
  `football(day, signal)` every football competition's in one answer, `match(event, signal)` one football game's line-ups,
  key events, stats and table, `next(team, signal)` a football team's next game, `nextStart(league, after, signal)` when a
  competition plays again, `standings(league, signal)` its tables. `day` is one of New York's ("20261222"). `LEAGUES` the
  competitions, with their logos; `readScoreboard`, `readFootball`, `readSummary`, `readNext`, `readStandings` and
  `readCalendar` read the answers
- `CatalogError`: what a request rejects with (an abort is an `AbortError`); `status` is the HTTP status, 404 for an
  unknown id or page, 501 for what the provider or build cannot do

A `Catalog` gives `rows(type?)`, `genreRows`, `title`, `logo` (the detail's logo from TMDB's light images answer),
`episodes`, `knownTitle` / `knownEpisodes` / `knownLogo` (no request),
`person`, `search`, `searchPeople`, `imdbRating`, `customRow`, `supports`, `preview`, `genres`, `providers`, `services`,
`region`, `attribution` (whose credit the terms ask for, `'tmdb'` or `'cinemeta'`: the app words it) and `ready()`. A
`Row` has `id`, `title` (a built-in row's English name, the fallback for an id the app does not name; the app names
the built-in rows), `load(page, signal)` and `cached()`. Types: `Title`, `TitleDetail`, `Episode`, `Season`,
`Person`, `PersonDetail`, `PersonHit`, `Credit`, `RowDef`, `ListLink`, `Option`, `Segment`, `SegmentQuery`,
`CatalogOptions`, `CatalogStore`, `MediaType`. Ids look like `tmdb:movie:603`, `tmdb:tv:1399` or `imdb:tt0133093`.

## Usage

```ts
// TMDB with a key (the build's or the user's), else Cinemeta. A store keeps Home's first pages between runs.
export const catalog: Catalog = createCatalog({
  tmdbKey: undefined, // a TMDB key: never logged, never in a commit
  language: 'en-US',
  store: {
    load: () => platform.kv.get('catalog:rows'),
    save: (value) => void platform.kv.set('catalog:rows', value),
  },
});

// Home's rows: synchronous, each loads its pages lazily.
export async function home(signal: AbortSignal): Promise<Title[][]> {
  await catalog.ready();
  const rows: Row[] = catalog.rows();
  return Promise.all(rows.slice(0, 3).map((row) => row.cached() ?? row.load(1, signal)));
}

// A title page: details (cast, seasons, trailers…), then a season's episodes.
export async function details(signal: AbortSignal): Promise<TitleDetail> {
  const series = await catalog.title('tmdb:tv:1399', signal);
  const episodes = await catalog.episodes(series.id, 1, signal);
  console.log(series.name, series.seasons?.length, episodes[0]?.name);
  return series;
}
```

A user's row from a link, and skip segments:

```ts
// A row from a pasted link (no request), checked with its first page. 404: no such page, or a private list.
export async function userRow(link: string, signal: AbortSignal): Promise<Row | undefined> {
  const parsed = parseListLink(link);
  if (!parsed || !('def' in parsed) || !catalog.supports(parsed.def.kind)) return undefined;
  try {
    const { name } = await catalog.preview(parsed.def, signal);
    console.log(name);
  } catch (e) {
    if (e instanceof CatalogError && e.status === 404) return undefined;
    throw e;
  }
  return catalog.customRow('my-row', parsed.def);
}

// Intro, recap and credits of an episode: public ids only. Never rejects.
export const skips = (signal: AbortSignal): Promise<Segment[]> =>
  findSegments({ type: 'series', tmdb: 1399, season: 1, episode: 1 }, signal);
```

All of them, with their imports: [examples/usage.ts](examples/usage.ts).

## Platforms

One entry for every build. What differs is in [@monktv/platform](../platform/README.md): `fetch`, and
`cors`, under which MDBList rows are unsupported (MDBList sends no CORS headers) and IntroDB is not asked (it
allows no other origin).

## Tests

```sh
pnpm vitest run packages/catalog
pnpm --filter @monktv/catalog typecheck
```

Silent and offline: TMDB, Cinemeta and the segment databases are answered by `tests/iptv-mock` and stubs.
