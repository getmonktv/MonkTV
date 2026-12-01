# @monktv/meta-core

Metadata provider contract, match scoring, linking, merge policy, image sizing, priority dispatcher, cache keys/TTLs and
the SubtitleProvider contract for @monktv IPTV apps (DESIGN §4, §2.3). No DOM, no runtime dependency besides the
`@monktv/source-core` peer, from which it imports only the `names` helpers (`cleanTitle`, `jaroWinkler`, `tokenDice`).

## Entry points

- `@monktv/meta-core`

## API

| Export | What it does |
|---|---|
| `scoreMatch(candidate, query)` | `max(jaroWinkler, tokenDice)` of cleaned titles × 100; year +20 same / +8 ±1 / −25 otherwise. Floor 0, max 120. The candidate title is raw (cleaned here); its year falls back to a year in the title |
| `pickMatch(cands)` | the accepted candidate: id-based (`via !== 'title-year'`) wins outright; title-year needs ≥ 65 (`MATCH_ACCEPT`) and ≥ 8 (`MATCH_LEAD`) ahead of the best other id |
| `linkMeta(query, providers, { match?, key }, ctx)` | §4.2 order: (1) provider TMDB id when a provider fetches `tmdb:` ids, O(1), no cache read; (2) provider IMDb id: TMDB `/find` through the `tmdb`-space provider, else the `imdb:` id directly; (3) cleaned title + year through each provider's `lookup`, in order. Match cache: positive `MATCH_TTL_MS` (30 d), negative `MATCH_NEGATIVE_TTL_MS` (24 h); never cached when a provider failed (threw, or returned a `failedResult`) or the signal aborted |
| `mergeMeta(provider, records, policy)` | `MetaView` with per-field `sources` (rules below) |
| `imageUrl(ref, slot, deviceClass, hints?)` / `imageWidth` | the §4.5 table; TMDB widths 92/154/185/342/500/780 and backdrops 300/780/1280, never `original`. Provider `image.tmdb.org` URLs get their size segment swapped (`w600_and_h900_bestv2` → `w185`), other hosts are returned unchanged |
| `createPriorityDispatcher({ lanes, max?, retries?, … })` | independent lanes (TMDB: immediate 2 / deferred 1 / background 1), optional global ceiling (Cinemeta: 2). A task resolving to `{ status: 429, … }` pauses **every** lane and is retried after the pause (`retries`, default 1). The `HttpRouter` decides the pause: it ends at the `retryAt` of its result or of its `cooldown` error. Only a result without `retryAt` (no router) uses `Retry-After` (seconds or HTTP date, clamped to [1 s, 60 s], default 10 s). A pause longer than `maxWaitMs` (60 s) is not waited for |
| `MATCH_TTL_MS`, `MATCH_NEGATIVE_TTL_MS`, `RECORD_TTL_MS`, `DETAIL_TTL_MS`, `CINEMETA_MAX_AGE_MS`, `metaCacheCap(dc)` | §4.4 TTLs and LRU caps (TV 3k, others 20k) |
| `matchKey(itemKey)`, `recordKey(id, lang)`, `detailKey(itemKey)`, `tmdbId(kind, n)`, `parseMetaId(id)` | cache keys `match:{ItemKey}`, `meta:{MetaId}:{lang}`, `detail:{ItemKey}`; MetaId helpers |
| `failedResult(v)`, `isFailedResult(v)` | plugins return `failedResult([])` / `failedResult({})` on a non-fatal error so callers know not to cache it |
| `cleanTitle` | re-export of the shared source-core cleaner |

### mergeMeta rules

- `policy.order` lists layers, e.g. `['provider', 'tmdb', 'cinemeta']`. `'provider'` is the provider detail
  (`MovieDetail | SeriesDetail`); the other entries name the records **positionally**: `records[i]` belongs to the i-th
  non-`'provider'` entry. Records beyond the named entries follow, named by their MetaId space (`tmdb`, `imdb`).
- Per field the first layer with a non-empty value wins (`''`, `[]`, `null`, `NaN` do not answer). `sources[field]` names the
  winner. Fields: `title`, `plot` (overview), `cast`, `images` (poster, then backdrop decides the reported layer), `logo`,
  `ratings.imdb`, `ratings.tmdb`, `trailer`, `episodes`, `genres`. `director`, `year`, `runtimeMin`, `imdb`, `tmdb` merge the same
  way but are not reported.
- **Plot:** when `policy.preferProviderPlotWhenLang` is non-empty, an existing provider plot wins over every record. The app sets
  it to the user's language when the source's plots are in that language (an Italian provider and an Italian UI → `'it'`), and
  to `''` otherwise. `lang` of the view is the winning record's `lang`, else that value.
- `id`: the first layer with an id, else `tmdb:{movie|tv}:{provider.tmdb}`, else `imdb:{imdb}`, else `'imdb:'` (unknown).

## Budgets (gzip, size-limit, report-only)

| Entry | Target | Measured |
|---|---|---|
| `.` (all exports) | ≤ 3 kB | 3.33 kB |
| `imageUrl` alone (what the VOD grid imports) | | ~0.6 kB |

## Deviations

- Additive contract fields (types.ts, marked "Additive (w2-meta)"): `MetaRecord.episodes` (`MetaEpisode[]`, needed for the
  Cinemeta "episodes" field), `MetaProvider.ids` (id spaces the provider fetches, drives linkMeta steps 1/2),
  `MetaContext.priority` (dispatcher lane) and `MetaContext.secrets` (the entry's secret values, e.g. the TMDB key, so
  `MetaProviderEntry.load()` keeps its no-argument signature), `MetaProviderDescriptor` with optional `attribution`, `optIn`,
  `disclosure`. New helper types `MetaIdSpace`, `MetaEpisode`, `DispatchLane`.
- `linkMeta` takes a fourth argument `ctx: MetaContext` (providers need it) and `caches = { match?, key }`.
- `scoreMatch` can exceed 100 (exact title + same year = 120), as in ARVIO; the skeleton comment said 0-100.
- `imageUrl` accepts optional `hints { slotWidth, pixelRatio }` for the phone/tablet "PixelRatio × slot" poster rule; without
  hints phone/tablet posters use w342.
- Size: the root measures 3.33 kB against the 3 kB target (dispatcher ~1.1 kB and mergeMeta ~1.1 kB of it); every export
  tree-shakes, so a UI bundle that only sizes images pays ~0.6 kB.

## Not yet

- Subtitle provider implementations (contract only, DESIGN §2.3).
