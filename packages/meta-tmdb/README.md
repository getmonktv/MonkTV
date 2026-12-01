# @monktv/meta-tmdb

TMDB v3 metadata provider for `@monktv/meta-core`, over plain GETs with the **user's** API key (no bundled key, DESIGN §4.1).

- `api_key` is a query parameter and no header is ever set, so web/TV requests are simple GETs (no CORS preflight).
- Every request goes through `MetaContext.http` (the app's source-core `HttpRouter`) behind a meta-core priority dispatcher
  (immediate 2 / deferred 1 / background 1, one retry after a 429, when the router accepts requests again). `ctx.priority: 'background'` uses the
  router's background lane.
- Failures (network, HTTP errors, 429 after the retry, no key) are non-fatal: `lookup` resolves `[]`, `fetch` resolves `{}`,
  both marked with `failedResult` so `linkMeta` never caches them.

## Entry points

- `@monktv/meta-tmdb`: `createTmdb({ apiKey?, baseUrl = 'https://api.themoviedb.org/3', dispatcher?, timeoutMs? })`,
  `tmdbEntry`, `tmdbDescriptor`, `TMDB_ATTRIBUTION`, `languageChain`, the `Tmdb*` wire types.
- `@monktv/meta-tmdb/descriptor`: `tmdbEntry`, `tmdbDescriptor`, `TMDB_ATTRIBUTION` only (no client code). `tmdbEntry.load()`
  imports the root entry on first use, so an app registry that imports this subpath carries no client bytes until a key is
  set and TMDB is used (DESIGN §4.3).

## Behaviour

| | |
|---|---|
| `needsKey` / `languages` / `ids` | `true` / `'any'` / `['tmdb']` |
| `lookup` | provider TMDB id → `tmdb:{movie\|tv}:{id}` with no request; IMDb id → `/find/{imdb}?external_source=imdb_id`; else `/search/movie\|tv?query=&year=\|first_air_date_year=&include_adult=false&language=`, scored with `scoreMatch` over `title` and `original_title`. TMDB's year filter is exact, so an empty result with a year is retried once without it (the ±1 year case then scores +8) |
| `fetch` | `/movie/{id}` or `/tv/{id}?append_to_response=credits,images,external_ids,videos&language=&include_image_language=` (only the appends `want` needs; `external_ids` always). Language chain `lang → lang-REGION → en`: when the overview (or title) is empty, the next language is fetched without appends. `imdb:` ids go through `/find` first |
| mapping | `Partial<MetaRecord>`: title, overview, year, runtime, genres, cast (≤ 20, role, photo), director (movie crew / TV `created_by`), poster, backdrop, logo (user language, then en, then language-less), `ratings.tmdb` (when voted), YouTube trailer, imdb, tmdb. Images are `ImageRef { host: 'tmdb', path }`, sized at render by `imageUrl` |
| key | `apiKey` option, else `ctx.secrets.apiKey` per call (that is how `tmdbEntry.load()` works) |

`tmdbEntry.descriptor`: `settings` = one `apiKey` secret field, `secrets: ['apiKey']`, and `attribution`
(`TMDB_ATTRIBUTION`, the notice the TMDB terms require on About and on detail screens that show TMDB data).

## Tests

`test/tmdb.test.ts` runs against the local mock's `/tmdb/3` routes (`tests/iptv-mock/server.mjs`): lookup order, year check,
simple GETs (no `Content-Type`, no custom header, no preflight), 429, match-cache TTLs through `linkMeta`, non-fatal
failures. `test/wire.test-d.ts` checks that the TMDB typings package's response types (root devDependency, types only) are
assignable to our wire types.

## Budget (gzip, size-limit, report-only)

≤ 2.5 kB target; measured 2.49 kB.

## Deviations

- `apiKey` is optional in `createTmdb` (falls back to `ctx.secrets.apiKey`), so the lazy `tmdbEntry.load()` needs no argument.
- `include_image_language` is added to the details request (documented TMDB parameter; without it the appended images are
  filtered to the request language and logos often go missing).
- Effective concurrency is also bounded by the router: source-core's `HttpRouter` runs one request per lane per host, so the
  app should give metadata its own router (the DESIGN keeps the meta budget separate from the IPTV host budget).

## Not yet

- `/tv/{id}/season/{n}` episode details (Cinemeta provides episode titles/stills today).
