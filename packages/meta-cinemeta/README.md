# @monktv/meta-cinemeta

Keyless Cinemeta metadata provider for `@monktv/meta-core` (DESIGN §4.1, R-libs (d)). **Opt-in**: Cinemeta is a free community
service with no SLA, and using it sends the IMDb ids the user browses to it. English data only.

## Entry points

- `@monktv/meta-cinemeta`: `createCinemeta({ baseUrl = 'https://v3-cinemeta.strem.io', dispatcher?, timeoutMs?, now?, cacheEntries? })`,
  `cinemetaEntry`, `cinemetaDescriptor`, `CINEMETA_DISCLOSURE`, the `Cinemeta*` wire types.
- `@monktv/meta-cinemeta/descriptor`: `cinemetaEntry`, `cinemetaDescriptor`, `CINEMETA_DISCLOSURE` only (no client code).
  `cinemetaEntry.load()` imports the root entry on first use, so an app registry that imports this subpath carries no
  client bytes until the opt-in provider is enabled (DESIGN §4.3).

## Behaviour

| | |
|---|---|
| `needsKey` / `languages` / `ids` | `false` / `['en']` / `['imdb']` |
| endpoints | `/meta/{movie\|series}/{imdb}.json`, `/catalog/{movie\|series}/top/search={q}.json` |
| `lookup` | an IMDb id is used directly (no request). Otherwise search, score with `scoreMatch` (title + `releaseInfo` year). When the query carries a TMDB id, the top candidate's meta is fetched and must have `moviedb_id` equal to it (then it is returned as an `external-id` match, else nothing). Without a TMDB id, the accepted top candidate's meta is fetched right away so the detail fetch that follows is served from memory |
| `fetch` | `imdb:` ids only (`tmdb:` ids → `{}` without a request). The kind comes from an earlier lookup, else movie then series |
| mapping | `ratings.imdb`, cast, director, logo/poster/background (`ImageRef { host: 'metahub' }`, used as-is), plot, year, runtime, genres, trailer, `tmdb` (moviedb_id), `episodes` (season, episode, title, plot, air date, still) |
| limits | 2 requests in flight (dispatcher lanes 2/1/1 under a global ceiling of 2); responses kept in memory for their `Cache-Control: max-age` (10800 s on the service; `no-store`/`no-cache`/`private` or no max-age → not kept), LRU 128 entries; identical requests in flight are shared |
| failures | non-fatal: `[]` / `{}` marked with `failedResult` (never cached by `linkMeta`) |

`cinemetaEntry.descriptor`: `needsKey: false`, `optIn: true`, `disclosure: CINEMETA_DISCLOSURE` (shown by onboarding and
Settings/About before the user turns it on).

## Tests

`test/cinemeta.test.ts` runs against the local mock's `/cinemeta` routes: lookup by id and by title, the year check, the
moviedb_id check, simple GETs, max-age caching, the 2-in-flight limit, 429 and dead-host failures.

## Budget (gzip, size-limit, report-only)

≤ 1.5 kB target; measured 2.21 kB (episode mapping, the max-age cache and in-flight sharing account for the difference).

## Deviations

- The descriptor carries the opt-in flag and the disclosure as additive `MetaProviderDescriptor` fields (`optIn`, `disclosure`).
- Over budget, see above.
- A request shared between two callers follows the first caller's abort signal.

## Not yet
