# R-arvio: ARVIO and Nuvio deep-dive (IPTV + metadata app features)

Sources: read-only clones, nothing was run. ARVIO is at commit `e4e5f4f` (2026-11-26), Apache-2.0 (`arvio/repo/LICENSE:1`), version 2.4 / code 323 (`arvio/repo/app/build.gradle.kts:76-77`). Nuvio is at `0d20af8` (2026-11-24), GPL-3.0 (`nuvio/LICENSE:1`).
Path prefixes used below:
- `A/` = `peers/arvio/repo/app/src/main/kotlin/com/arflix/tv/`
- `IR` = `A/data/repository/IptvRepository.kt` (13,223 lines: one god-class holding the whole IPTV stack)
- `AW/` = `peers/arvio/repo/web/` (ARVIO Web: Next.js 15 + React 19, the closest analogue to our RN-Web target)
- `N/` = `peers/nuvio/composeApp/src/`

Stack facts. ARVIO Android uses Kotlin, Jetpack Compose (BOM 2026.05.01), tv-material 1.1.0, Media3 1.9.0 plus the Jellyfin ffmpeg decoder, Coil 2.7.0, DataStore-preferences 1.0.0, WorkManager 2.9.0, raw `SQLiteOpenHelper` (no Room) and baseline profiles (`arvio/repo/app/build.gradle.kts:17,393,405,422-442,464,484,492,516`). ARVIO Web uses hls.js, mpegts.js, dash.js, mediabunny and @tanstack/react-virtual (`AW/package.json:33-55`).

---

## 1. M3U vs Xtream in ARVIO

### 1.1 Input normalization and get.php detection
- **Entry point.** `normalizeIptvInput()` (`IR:1866-1925`) runs on every save and every read (`normalizeStoredIptvUrl` at `IR:1927-1932`). It accepts four input forms:
  1. A triplet `host user pass`, separated by spaces or newlines (`extractXtreamTriplet` at `IR:2135-2169`). The host can carry the prefix `xtream://`, `xstream://`, `xtreamcodes://` or `xc://`. A host without a scheme defaults to `http://` (`normalizeXtreamHost` at `IR:2180-2206`).
  2. A URL whose `encodedPath` ends with `/get.php` or `/player_api.php` (`IR:1886-1897`).
  3. Anything else containing `://`, which passes through unchanged as plain M3U.
  4. A legacy base64-encoded URL, which is decoded first (`IR:2068-2081`).
- **Credential extraction.** `extractXtreamCredentialsFromUrl` (`IR:2114-2127`) reads query params `username`/`user`/`uname` and `password`/`pass`/`pwd`. Both must be non-blank.
- **Base URL.** `toXtreamBaseUrl` (`IR:2171-2178`) drops the query and strips the trailing `/get.php`, `/xmltv.php` or `/player_api.php`. This keeps a sub-path panel such as `http://h:8080/sub` intact.
- **Storage format (the surprising part).** Every Xtream input is stored as a canonical M3U URL: `"$base/get.php?username=$u&password=$p&type=m3u_plus&output=ts"` (`buildXtreamM3uUrl` at `IR:2208-2213`). Xtream is not a separate source type. The settings UI re-derives "Xtream" from the stored string by regex (`A/ui/screens/settings/SettingsScreen.kt:2757-2770`), and a code comment says so: "saving rewrites 'host user pass' into a get.php address" (`A/ui/screens/settings/SettingsViewModel.kt:4101-4103`).
- **Upgrade to the API at load time, with no probe at save.** `resolveXtreamCredentials(url)` (`IR:8794-8837`) treats any URL that has user+pass as Xtream:
  - Credentials come from query params, or from path segments for `/live|movie|series/u/p/id` and `.../u/p/<int>.ext` (`IR:8806-8818`).
  - The base is the stripped known path, otherwise `scheme://host[:port]` (`IR:8820-8835`).
  - The playlist variant checks the EPG URLs first, then the M3U URL (`IR:8839-8844`).
- **Load flow.** `fetchChannelsForPlaylistWithRetries` (`IR:5328-5359`):
  1. If credentials resolve, show "Xtream detected" and call `fetchXtreamLiveChannels` with a 60 s timeout.
  2. If that returns a **non-empty** list, use it.
  3. Otherwise log "Xtream catalog unavailable; falling back to M3U" and run `fetchAndParseM3uWithRetries`: 2 attempts, 90 s timeout each, 1-2 s backoff (`IR:5361-5391`).
- **Output type.** The canonical M3U uses `output=ts`. The get.php URL is only hit on fallback.
- **ARVIO Web** does the same in TypeScript:
  - `normalizeIptvInput`, `isXtreamUrl`, `xtreamBaseUrl` (`AW/lib/iptv.ts:588-713`).
  - `isXtreamUrl` is `path.endsWith("/get.php"|"/xmltv.php"|"/player_api.php")` (`AW/lib/iptv.ts:671-674`).
  - The base is stripped with the regex `/\/(?:get|xmltv|player_api)\.php$/i` (`AW/lib/iptv.ts:682-687`).
- **Gap.** M3U fallback parsing of an `m3u_plus` playlist does not separate VOD and series lines from live lines. The only `/movie/` and `/series/` path checks are inside credential parsing (`IR:1555, 8810, 9487`). In practice the Xtream API path is the one that works.

### 1.2 Category, stream, series and episode mapping
- **Live.** `fetchXtreamLiveChannels` (`IR:9013-9076`):
  - It calls `get_live_categories` and then `get_live_streams`, sequentially on Android and in parallel on Web (`AW/lib/iptv.ts:739-743`).
  - `categoryOrder` keeps the provider's category order (`orderXtreamChannelsByProviderCategories`).
  - Each stream becomes an `IptvChannel`:
    - `id = "xtream:$streamId"` (Web: `"${playlist.id}:xtream:${id}"`, so that favorites are stable across .ts and .m3u8, `AW/lib/iptv.ts:756-758`)
    - `group` = category name, or "Uncategorized"
    - `logo = stream_icon`, `epgId = epg_channel_id`, `providerChannelNumber = num`
    - `catchupDays = tv_archive_duration ?: tv_archive`
    - `catchupType = "xtream"` when an archive exists (`IR:9045-9069`)
  - Wire DTO: `XtreamLiveStream` (`IR:5398-5409`).
- **VOD.** `get_vod_categories` and `get_vod_streams`, using DTO `XtreamVodStream` (`IR:5426-5435`):
  - `stream_id`, `name`, `year`, `container_extension`, `category_id`, `added`
  - `imdb` (alternates `imdb_id`, `imdbid`) and `tmdb` (alternates `tmdb_id`, `tmdbid`)
- **Series.** `get_series_categories` and `get_series`, using DTO `XtreamSeriesItem` (`IR:5436-5444`): `series_id`/`seriesid`/`id`, `name`, `year`, `imdb`, `tmdb`, `category_id`, `last_modified`.
- **Episodes.** `get_series_info&series_id=` (`IR:8325-8392`) is called on demand only, with in-flight de-duplication via a `Deferred` map and an LRU of `maxSeriesEpisodeCacheEntries`.
  - Parsing is very defensive (`IR:8394-8545`). It recursively walks `episodes` whether it is an object keyed by season or an array, and takes season from the key, `season`, `season_number`, `season_num` or the title regex.
  - Episode number comes from `episode_num`, `episode`, `episode_number`, `number`, `sort`, `sort_order` or `info.*`, falling back to an `SxxEyy` regex and then to the list index.
  - `id` comes from `id`, `stream_id` or `episode_id`. `container_extension` is read from the item or from `info`.
  - Number parsing is flexible (`parseFlexibleInt` at `IR:8547-8566`).

### 1.3 Play URLs
- **Live.** `buildXtreamLiveStreamUrl` (`A/data/repository/IptvPlaybackUrlResolver.kt:18-33`) builds `base/live/u/p/{id}.{ext}`. `ext` is `container_extension` when it is one of m3u8, ts, mp4 or mpd, **otherwise `ts`**. The URL is built with OkHttp `addPathSegment`, so credentials are path-encoded.
- **Live on ARVIO Web** always uses `.m3u8` (`AW/lib/iptv.ts:781-784`), because browsers need HLS or MSE.
  - `AW/lib/liveTvPlayback.ts:93-145` classifies the shape (hls, mpegts, dash, file) by extension or query.
  - On failure it swaps `.ts` and `.m3u8` (`AW/lib/liveTvPlayback.ts:130-145`, comment: "some refuse one of them (allowed_output_formats)").
  - Engine plan: native HLS first on Safari, then hls.js, then mpegts.js over MSE/ManagedMediaSource (`AW/lib/liveTvPlayback.ts:3-26, 175-180`).
- **Movie.** `base/movie/u/p/{stream_id}.{container_extension ?: "mp4"}` (`IR:7874-7888`).
- **Episode.** `base/series/u/p/{episode_id}.{ext ?: "mp4"}` (`IR:7705`).
- **Probe for opaque URLs.** `IptvPlaybackUrlResolver` (`A/data/repository/IptvPlaybackUrlResolver.kt:44-260`):
  - It sends a HEAD, or a `GET` with `Range: bytes=0-63`, only for extension-less, non-numeric last segments (`shouldResolveIptvPlaybackRedirect` at `:206-225`).
  - It reads the final URL after redirects and detects HLS from the `Content-Type` `mpegurl` or a body starting with `#EXTM3U`. MPEG-TS MIME types (`video/mp2t` and aliases) are passed to Media3 as a hint (`:228-260`).
  - Results are cached for 5 min (LRU 256), and failures get a 60 s negative cache.
  - Numeric Xtream IDs are assumed to be direct TS, so they are not probed.

### 1.4 Headers and User-Agent
- API, playlist and EPG requests send `User-Agent: VLC/3.0.20 LibVLC/3.0.20` (`IR:13166`) unless the user set a custom UA (`OkHttpProvider.userAgentOr` at `A/network/OkHttpProvider.kt:109`), plus `Accept: application/json,*/*` (`IR:9087-9100`).
- EPG retries with a Chrome desktop UA (`IR:13167`) on HTTP 511 (`IR:9234-9250`).
- EPG sends conditional `If-None-Match` and `If-Modified-Since` from a stored ETag or Last-Modified, and a 304 throws `EpgNotModifiedException` (`IR:9214-9247`).
- Per-channel headers from M3U are honored: `http-user-agent`/`user-agent`, `http-referrer`, `#EXTVLCOPT:http-*` and `#KODIPROP` (`IR:10507, 11476-11523, 11579`).
- Stalker uses a MAG200 UA, `Cookie: mac=..; stb_lang=en; timezone=Europe/London`, `X-User-Agent: Model: MAG250; Link: WiFi` and a Bearer token (`A/data/api/StalkerApi.kt:51-54`).
- Timeouts are split across HTTP clients:
  - catalog/EPG: 180 s read / 300 s call (comment: "TX-4K serves a ~100 MB XMLTV dump")
  - lookup: 12 s
  - short-EPG: 6 s
  - catch-up guide: 45 s
  - (`IR:1091-1150`)

### 1.5 Provider-friendliness (relevant to the user's 3-connection limit)
- **`IptvGuideRequestBudget`** (`A/data/repository/IptvGuideRequestBudget.kt:11-52`), per provider host:
  - 2 concurrent guide requests at most, 250 ms between starts.
  - The same URL is not repeated within 120 s.
  - Cooldown: 401/403 → 5 min; 429/503/513 → `Retry-After` clamped to 30-900 s (default 60 s).
- **`IptvProviderRequestGuard`** (`A/network/IptvProviderRequestGuard.kt:17-60`) is an OkHttp interceptor for metadata and preflight clients only ("Never throttle video segments").
- **Stream sessions.** `IptvStreamSessionTable` (`A/network/IptvPlaybackConnections.kt:203-260`) counts streams per account on the device. Before opening a new one it closes this device's oldest session (`makeRoom`), and previews may only use a spare slot (`tryOpenSpare`).
- **Admission check.** `IptvAccountAvailability` (`A/network/IptvAccountAvailability.kt:34-80`) reads `user_info.active_cons`/`max_connections` and polls for up to 6 s (15 s on reconnect) while the account is full. Silence never blocks playback.
- **Account info.** `user_info` is read for `exp_date` and `max_connections` (`A/data/repository/IptvAccountInfo.kt:95-124`). Web does the same (`AW/lib/iptv.ts:843-856`).

### 1.6 EPG
- **Candidate list per playlist** (`resolveScopedEpgCandidates`, `IR:8846-8870`):
  1. user EPG URLs
  2. `xmltv.php?username&password`
  3. `get.php?...&type=xmltv`
  4. `get.php?...&type=xml`
  5. `xmltv.php` without credentials
  6. `get.php?username&password`
  7. `url-tvg`/`x-tvg-url`/`tvg-url` from the `#EXTM3U` header (`IR:10594`)
- **Fallback chain** (`IR:3480-3560`):
  1. XMLTV.
  2. If coverage is below 98% (`completeEpgCoverageTarget`, `IR:1067`), backfill only the missing Xtream channels with `get_short_epg`.
  3. If XMLTV failed entirely and there are ≤24 channels (`startupShortEpgChannelLimit`, `IR:1070`), the full Xtream guide (`get_simple_data_table`).
  4. Then broad `get_short_epg`.
- **`get_short_epg`.** `&stream_id=&limit=24` (`xtreamShortEpgLimit`, `IR:1068`). If empty, it is retried without the limit, then with `get_simple_data_table&stream_id=` (`IR:10015-10080`), at concurrency 2 (`IR:1073`). Titles and descriptions are base64-decoded leniently (`IR:9440-9446`).
- **Server time offset.** It is detected by comparing `start` (server-local string) with `start_timestamp` (epoch) and is accepted only if |offset| ≤ 18 h. It is persisted per account (`IR:10206-10225, 10382-10399`) and later used for timeshift start strings.
- **XMLTV parsing.** Streamed with `android.util.Xml.newPullParser()` (`IR:10682-10760`), with gzip detection by magic bytes 1f 8b (`IR:12354`). A `BackslashEscapeSanitizingInputStream` fixes JSON-style escapes in bad feeds (`IR:10401-10430`).
- **Retention.** 3 days back (`xmlTvPastWindowMs`) and 72 h forward (`xmlTvFutureWindowMs`) (`IR:1064-1065`). Stored programmes per channel are capped: 48 upcoming, 96 recent for catch-up (`IR:1084-1087`). Data is stored in a SQLite index (§3).
- **Stalker portals** have their own chain:
  - `type=epg&action=get_simple_data_table&ch_id=all`, then `type=itv&action=get_epg_info` (`A/data/api/StalkerApi.kt:217-275`)
  - per-channel `get_short_epg` only for ≤24 channels (`IR:1076-1083`)

### 1.7 Catch-up / timeshift URLs
- **Selection.** `getCatchupUrlCandidates` (`IR:2265-2343`) chooses by `catchupType`: `xtream|xc|xciptv|timeshift`, `flussonic|ts` (`?utc=start`), `append|shift` (`?utc=start&lutc=now`), `default|source` (template).
  - Each type first applies `catchup-source` templating (`IR:2398-2490`), which supports `{utc}`, `${start}`, `{lutc}`, `{end}`, `{duration}`, `{duration_sec}`, `{Y}{m}{d}{H}{M}{S}`, `{start:Y}` and so on, `${start:fmt}` date patterns and `{duration:3600}`-style divisors.
  - Xtream candidates are then appended.
- **Xtream candidates** (`IR:2345-2396`):
  - Start-string formats: `yyyy-MM-dd:HH-mm`, `yyyy-MM-dd:HH-mm-ss` and the space variants, each computed from both server-offset time and UTC.
  - For every start string, 7 URL shapes:
    - `/timeshift/u/p/{durMin}/{start}/{id}.ts`
    - the same path without an extension, and with `.m3u8`
    - `/streaming/timeshift.php?username&password&stream={id}&start=&duration=`
    - `/timeshift.php?...` with the same params
    - both `.php` forms again with `stream_id=` instead of `stream=`
  - URL builders: `IR:2523-2549`.
- **Probing.** `resolvePlayableCatchupUrl` (`IR:2226-2263`) probes the candidates (ranged GET, then a plain GET on 405/416) in **bounded batches of 3** (`catchupProbeCandidateLimit`, `IR:1088`) per retry attempt. It stops on provider-cooldown statuses.
- **Seek inside a catch-up.** The URL start is anchored to the minute for Xtream, and the player seeks within the segment (`A/ui/screens/tv/live/LiveTvScreen.kt:499-515`).
- **Web.** It reads `tv_archive`/`tv_archive_duration` (`AW/lib/iptv.ts:763-772`), and `loadXtreamCatchup`/`buildXtreamCatchupUrl` (`AW/lib/iptv.ts:427-477`) uses `get_simple_data_table`.

---

## 2. Linking IPTV VOD and series to TMDB/IMDb (ARVIO)

**Architecture.** The catalog comes from TMDB, and IPTV is a stream source. ARVIO's Movies and Series surfaces are TMDB/add-on catalogs, and the IPTV VOD library acts as a "source" that answers "do you have this TMDB title?". This is Stremio's model, with IPTV as one more add-on. IPTV rows on Home are "client-delegated catalogs" `vod:recent` / `vod:categories` (`A/data/repository/ClientCatalog.kt:22-37`): provider items are turned into TMDB items and rendered with TMDB art. Items that cannot be resolved are **dropped** (`resolveVodSeedToItem` returns null, `A/data/repository/MediaRepository.kt:2169-2176`).

### 2.1 Matching order
1. **Provider IDs first.**
   - `getDelegatedVodCatalogSeeds` (`IR:12657-12750`) reads `tmdb`/`imdb` from `get_vod_streams` / `get_series`, sorts by `added` (or `last_modified`) descending, and de-duplicates by tmdb, then imdb, then normalized title.
   - Home only resolves the first **500** seeds (`.take(500)`) with `Semaphore(6)` (`A/data/repository/MediaRepository.kt:2217-2240`).
   - IMDb to TMDB goes through `GET find/{imdb}?external_source=imdb_id`, choosing the most popular movie or TV result (`A/data/repository/MediaRepository.kt:2540-2586`).
2. **Title fallback** (`resolveTitleToTmdbRef`, `A/data/repository/MediaRepository.kt:2588-2635`):
   - Strip a year suffix (`MediaRegexes.YEAR_SUFFIX_REGEX`).
   - Call `search/multi?query=&language=`, filter by media type and take the max popularity.
   - **No year check, no score threshold.** The cache is in memory with key `"TYPE|lowercased title"`.
3. **Reverse direction** (TMDB title to IPTV stream, used when the user opens a TMDB title):
   - `findMovieVodSourcesForCredentials` (`IR:6592-6680`) checks a persistent cache, then an O(1) `tmdbMap`/`imdbMap` index (`buildVodIdIndex`, `IR:12830-12845`), then a title index.
   - The title index (`buildVodCatalogIndex`, `IR:12861-12904`) holds a canonical-title map, a token inverted index and umlaut aliases ("Fuer" becomes "fur").
   - Scoring (`findMovieCandidatesIndexed`, `IR:12918-12985`) applies `scoreNameMatch` on the candidate pool, then a year adjustment of +20 for the same year, +8 for ±1 and −25 otherwise, and keeps scores ≥ `max(65, best−8)`.
   - Series use `IptvSeriesResolverService` (`IR:5527-5545`). It persists "series bindings" (show to a list of provider series IDs: quality and dub variants) and resolved episodes in SharedPreferences, with a 24 h TTL and an LRU of 512 resolved and 2048 bindings.
   - Episode matching falls back to the VOD catalog for providers that list episodes as movies (`IR:7807-7860`).

### 2.2 Name-cleaning heuristics
`IptvTitleNormalizer` (`IR:207-336`) applies these steps in order:
1. Box-drawing bar `┃` → `|`.
2. Leading pipe tags, regex `^\s*\|(?:[A-Za-z0-9]{1,6}\|)+\s*`, which matches `|EN|`, `|DE|HD|` (`IR:229`).
3. Language prefix from an **explicit list** (`de|deu|ger|en|eng|fr|...|vip|multi|dual`) followed by `[:\-|]`. It deliberately excludes `it`, `no`, `se` and `us` because "IT: Chapter Two" is a real title (`IR:231-245`). The Italian code `ita` is included; `it` is not.
4. Drop `[...]` and `(...)`, `(19xx|20xx)`, season and episode tokens (`s\d`, `season`, `e\d`, `ep`, `episode`).
5. Release tags: `2160p|1080p|720p|480p|4k|uhd|fhd|hdr|dv|dovi|hevc|x265|x264|h264|remux|bluray|bdrip|webrip|web-dl|proper|repack|multi|dubbed|dual-audio` (`IR:221-224`).
6. Letter folding: a table for `ß ı ø æ œ đ ð ł þ`, then NFD with diacritics removed (`IR:280-305`).
7. Lowercase, `[^a-z0-9]+` → space, collapse spaces.

Live channel names get a separate classifier:
- country/language bucket from a token or the first 2-3 chars (`A/ui/screens/tv/live/LiveCategory.kt:210-224`)
- genre keywords (`:162-173`)
- quality from `4K/UHD/2160`, `FHD/1080`, `HD/720`, `SD/480/576` (`:177-200`)

### 2.3 Caching
- **Xtream VOD and series lists.** Memory → on-disk JSON per credential hash → network. TTL is 6 h (`xtreamVodCacheMs`, `IR:1090`). If the network returns empty, the stale disk copy is used (`IR:8166-8323`). Categories follow the same pattern (`IR:12543-12620`).
- **Resolved title-to-IPTV-sources map.** Persistent in SharedPreferences JSON with a 24 h TTL and an LRU of 256 in memory. The key is `profileHash|imdb|tmdb|canonicalTitle|year`, and it is invalidated by the credential fingerprint (`IR:12987-13110`).
- **TMDB.** In-memory maps with a 5 min TTL (`A/data/repository/MediaRepository.kt:154-197`) and an OkHttp disk cache of 50 MB (`A/network/OkHttpProvider.kt:49, 289`). Error responses are never cached (`:290-293`).
- **Kids certifications** are cached on disk per country (`A/data/repository/KidsContentFilter.kt:3-17`).

### 2.4 Rate limits
- `TmdbPriorityDispatcher` gives 3 permits for immediate requests, 2 for deferred and 1 for background (`A/network/TmdbPriorityDispatcher.kt:39-55`).
- Seed resolution uses `Semaphore(6)` (`A/data/repository/MediaRepository.kt:2221`), and add-on meta resolution uses `Semaphore(2)` with `take(8)` ("a page of them gets us rate limited", `:2418-2424`).
- Nothing reads TMDB 429 or `Retry-After`; the code relies on caching.

### 2.5 TMDB endpoints and image sizes
- **Endpoints** (Retrofit, `A/data/api/TmdbApi.kt:15-277`):
  - discovery and search: `trending/{movie|tv}/day`, `discover/*`, `search/{multi,movie,tv}`, `find/{id}`
  - details: `movie|tv/{id}` with `append_to_response=release_dates|content_ratings` (`:91-105`), `/season/{n}`, `/external_ids`, `/credits`
  - related content: `/similar`, `/recommendations`, `/images`, `/videos`, `/reviews`, `/watch/providers`
  - other: `person/{id}`, `collection/{id}`, `list/{id}`
- **Language.** An interceptor injects `language=` from the app locale unless the call already sets one (`A/di/AppModule.kt:39-72`).
- **Image sizes** (`A/util/Constants.kt:63-72`): poster w780, large poster w1280, backdrop w1280, hero backdrop `original`, logo w500 / `original`.
- **Per-slot downsizing.** `TmdbImageSizing.forSlot` rewrites to the smallest official width that covers the slot. Backdrop widths are 300/780/1280; poster widths are 92/154/185/342/500/780. It never upsizes (`A/util/TmdbImageSizing.kt:18-60`). Episode stills use w300 (`A/ui/screens/player/mobile/MobilePlayerPanels.kt:248`), and logos use w92 (`A/data/repository/MediaRepository.kt:3599`).

### 2.6 API key source: bundled in the APK
- `Constants.TMDB_API_KEY = BuildConfig.TMDB_API_KEY` (`A/util/Constants.kt:53-58`). It comes from `secrets.properties` or the CI secret `TMDB_API_KEY` (`arvio/repo/.github/workflows/build-check.yml:120-164`).
- An Edge-proxy path exists (`TMDB_PROXY_URL`, `A/util/Constants.kt:22`; `A/network/ApiProxyInterceptor.kt:24-35`), but it is **disabled**: `ENABLE_TMDB_EDGE_PROXY=false` with the comment "Emergency Supabase cost guard" (`arvio/repo/app/build.gradle.kts:87-89`).
- The repository comments say release builds "should" use the proxy (`arvio/repo/secrets.defaults.properties:11-13`). The code does the opposite.
- The self-hosted Web build requires the user's own TMDB key (`arvio/repo/README.md:101-112`).

### 2.7 IMDb ratings source
- **There is no IMDb API.**
- The IMDb ID comes from TMDB `external_ids`.
- The rating comes from **Stremio Cinemeta**: `https://v3-cinemeta.strem.io/meta/{movie|series}/{tt}.json`, field `imdbRating` or `links[category=imdb]` (`A/data/repository/MediaRepository.kt:542-617`).
- The fallback is `https://api.agregarr.org/api/ratings` (`:691-712`).
- Other rating sources (RT, Metacritic, Letterboxd) come from **MDBList** with the user's API key. MDBList's IMDb value is deliberately dropped (`A/data/repository/MdbListRepository.kt:409-421`).

---

## 3. Data storage and performance (ARVIO)

- **No Room.** Raw `SQLiteOpenHelper` with WAL.
- **`IptvChannelStore`** (`A/data/repository/IptvChannelStore.kt`):
  - Rationale (`:12-27`): 50k-channel playlists stored as one gzipped Gson blob "spiked the 384MB heap into a blocking-GC spiral".
  - Schema `channels(source_key, ord, id, name, stream_url, group_title, logo, epg_id, xtream_stream_id, catchup_*, headers_json, quality_label, ...)` with PK `(source_key, ord)`, indexes `(source_key, group_title, ord)` and `(source_key, id)`, and a `channel_sources` table holding a per-group summary JSON (`:42-85`).
  - Replace-all snapshots keep the old snapshot readable during refresh thanks to WAL (`:36-40, 111`).
  - Paging is `ORDER BY ord LIMIT/OFFSET` (`window`, `windowForGroup` at `:204-300`). `count`/`groupCounts` come from SQL and the summary.
  - `loadStartupChannels` loads only a preview window when the count exceeds a threshold (`:206-207`).
  - Search is `name LIKE %q% ORDER BY ord LIMIT n` (`:400-406`). There is no FTS.
- **`IptvEpgIndex`** (`A/data/repository/IptvEpgIndex.kt:10-60`):
  - `epg_programs(source_key, channel_id, start_ms, end_ms, title, description, catchup_available, artwork_url, category)` and `epg_sources`, plus `epg_channel_aliases`.
  - Writes are streamed in transactions, and the WAL is checkpointed after bulk writes (`:485-680`).
  - The UI queries only visible channels (`loadNowNext`, `loadWindow`, `visitWindow`).
- **Large-list guards.** Above 10,000 channels (`LargeIptvListChannelCount`, `IR:174-177`), memory holds only 240 channels, 512 guides and 256 favorite guides, and everything else is read from SQLite.
- **Settings and small state.** DataStore-preferences plus Gson JSON per profile key (`IR:5300-5310`). SharedPreferences holds resolver and movie-source caches. JSON files on disk hold the VOD and series lists (`IR:8112-8160`).
- **JSON parsing.** Gson reads `responseBody.charStream()` into typed lists (`IR:9127-9131`). The whole list is materialised, but a 31k-VOD list is small.
- **Background sync.**
  - Playlist and EPG staleness is 24 h (`staleAfterMs`, `IR:1058-1060`). Refresh runs in-app, on demand or on open.
  - WorkManager is used only for Trakt and cloud sync (`A/ArflixApplication.kt:353`).
  - A refresh "must never blank Live TV": it keeps the previous indexes until the new ones commit (`IR:4704-4730`).
  - Incremental refresh is limited to HTTP 304 handling for EPG. Channels are replaced as a full snapshot.
- **Images.** Coil 2 with these settings (`A/ArflixApplication.kt:231-279`):
  - dedicated OkHttp client
  - memory cache 32 MB on low-RAM TVs, 48 MB on TVs, 64 MB elsewhere, capped by the playback memory budget
  - disk cache 128 MB on TV
  - `RGB_565`, `crossfade(false)`, `respectCacheHeaders(false)`, no placeholder
  - plus slot-sized TMDB URLs (§2.5)
- **List virtualization.**
  - Compose `LazyColumn` with stable keys and `contentType` (`A/ui/screens/tv/live/EpgGrid.kt:748-776`). tv-foundation lists were replaced by standard lazy lists (`arvio/repo/app/build.gradle.kts:389-405`).
  - EPG horizontal virtualization: `GuideRenderWindow` composes only cells within the viewport ±30 min, quantised to 30-min steps so that scrolling does not recompose on every pixel (`A/ui/screens/tv/live/GuideRenderWindow.kt`).
  - Guide cells are drawn on a Canvas ("no child layouts or graphics layers", `A/ui/screens/tv/live/ChannelProgrammeCanvas.kt`).
  - Web uses `@tanstack/react-virtual` (`AW/components/ui/VirtualList.tsx:28`).
- **Startup.**
  - Baseline profiles are generated from a `:benchmark` module (`arvio/repo/app/build.gradle.kts:17, 315, 516`).
  - DNS for `image.tmdb.org` is pre-warmed (`A/ArflixApplication.kt:139`).
  - Live TV resumes the last channel (`A/ui/screens/tv/live/LiveTvStartup.kt:10-50`).
  - On a cold start, a preview window is read from SQLite (`IptvChannelStore.kt:206`).

---

## 4. UI structure (ARVIO)

- **Top-level screens** (`A/ui/screens/`): home, tv (Live), details, search, watchlist (library and calendar), collections, music, settings, profile, player, plugin.
  - There is **no IPTV "Movies" or "Series" browser by category.** VOD shows up as Home rows (`vod:recent`, `vod:categories`) and as sources on TMDB detail pages, and a filter can restrict to titles available on IPTV (`availableOn=vod`, `A/data/repository/ClientCatalog.kt:107`; `hasVodMatch` at `IR:12752`).
- **Home** (`arvio/repo/README.md:60-63`):
  - expanded-card or classic layout, a rotating billboard, Continue Watching, watchlist row, catalog rows (TMDB, Trakt, SIMKL, MDBList, add-ons, collections), optional trailer previews
  - an IPTV live preview on Home (`A/ui/screens/home/HomeIptvPreviewGate.kt`)
  - favorite-channel guide refresh (`FavoriteTvGuideRefresh.kt`)
- **Details fields.** `MediaItem` (`A/data/model/Models.kt:12-69`):
  - text and dates: title, subtitle, overview, year, releaseDate, duration, status
  - ratings: rating, contentRating, imdbRating, tmdbRating
  - artwork: image (poster), backdrop, episodeStill, primaryNetworkLogo
  - classification: genreIds, originalLanguage, originalTitle
  - series progress: isOngoing, totalEpisodes, watchedEpisodes, nextEpisode
  - other: budget, revenue
  - Detail sections also include cast/credits, similar/recommendations, reviews, watch providers, trailers, season/episode lists with per-episode IMDb ratings (`MediaRepository.kt:622-690`), and a source picker labelled with the IPTV provider name (`withIptvProvider`, `IR:6485-6501`).
- **Live TV** (`A/ui/screens/tv/live/`, 21.6k LOC; `LiveTvScreen.kt` alone is 6k):
  - category sidebar with sections Global, Countries and **Adult** (`LiveCategory.kt:470-473, 681-692`)
  - group home, EPG grid, mini-player, fullscreen HUD, quick-zap overlay, search overlay, sports guide, AI subtitles
  - HUD controls: prev/next channel, rewind/FF/replay (catch-up), LIVE badge, audio, subtitles, choose source (variants of the same channel), guide (`FullscreenHud.kt:560-665`)
- **Favorites and recents.** `favoriteChannels`, `favoriteGroups`, `hiddenGroups`, `lockedGroups`, `groupOrder`, `channelOrder` and custom `groupNames` are stored per profile and cloud-synced (`IR:378-410`). A recently watched channel list is kept as well (`arvio/repo/README.md:67`).
- **Continue watching.** Merged from Trakt, SIMKL and local history (`ContinueWatchingMerge.kt`, `TraktContinueWatchingCache.kt`).
- **Profiles.** `Profile(name, avatar, isKidsProfile, kidsAgeLevel, parentPin, pin, isLocked)` (`A/data/model/Profile.kt:9-27`).
- **Parental controls and adult content.**
  - Kids profiles use a TMDB-certification filter that **blocks unrated titles by default**, with per-title parent approval (`A/data/repository/KidsContentFilter.kt:3-17`).
  - IPTV adult detection is a keyword match on group+name: `adult|xxx|18+|erot|nsfw` (`LiveCategory.kt:89, 225-228`). Adult content goes into a locked section, and `lockedGroups` are PIN-gated.

---

## 5. Nuvio (brief)

- **What it is.** A Kotlin Multiplatform + Compose Multiplatform 1.13 app for Android, iOS and desktop (`nuvio/gradle/libs.versions.toml:20-34`): Coil 3.6.3, Ktor 3.4.1, Media3 1.8 plus mpv-android, Supabase, quickjs-kt.
  - **No IPTV at all.** A grep for `xtream`, `player_api` and `#EXTINF` finds only an HLS test.
  - It is a Stremio-add-on client with TMDB enrichment.
- **Metadata.** TMDB enrichment is **user-toggleable per field group**: artwork, basic info, details, credits, productions, networks, episodes, season posters, "more like this", collections, trailers (`N/commonMain/kotlin/com/nuvio/app/features/tmdb/TmdbSettings.kt:3-18`).
  - The key is the user's own, with a bundled fallback: `effectiveApiKey() = user.apiKey.ifBlank { TmdbConfig.API_KEY }` (`.../tmdb/TmdbSettingsRepository.kt:45`). `TmdbConfig` is generated at build time from `TMDB_API_KEY` (`nuvio/composeApp/build.gradle.kts:86-91, 327`).
  - Localized logo and backdrop selection uses the language chain `lang, lang-REGION, en, null` (`.../tmdb/TmdbImages.kt`). Images are w500 posters and profiles, w780 banners, w1280 backdrops (`.../tmdb/TmdbMetadataService.kt:75-356`), with `Semaphore(4)` for backdrops (`:56`).
- **Ratings.** IMDb comes from add-on meta `imdbRating`, i.e. Cinemeta (`.../details/MetaDetailsParser.kt:45`). Other ratings come from MDBList with the user's key (`.../mdblist/MdbListRatingsClient.kt:37`). Per-season IMDb ratings come from an external "series graph" API (`.../details/SeriesGraphApi.kt:13-54`).
- **Plugins, the part most relevant to us.**
  - JS "scraper" plugins are listed in a manifest repository with fields `supportedTypes`, `supportedPlatforms`, `disabledPlatforms`, `formats`, `contentLanguage` (`.../plugins/PluginModels.kt:14-40`). They are refreshed every 6 h and run in **QuickJS**, with host bridges for fetch, URL and crypto (`N/fullCommonMain/.../plugins/runtime/*`).
  - The whole plugin runtime exists only in the `full` source set. The `androidPlaystore` and `iosAppStore` flavors ship stubs (`N/androidPlaystore/.../PluginRepository.android.kt`, `N/iosAppStore/.../PluginRepository.ios.kt`; source-set wiring in `nuvio/composeApp/build.gradle.kts:257-297, 402, 473`).
  - This is "each platform build ships only what it can use", done with build flavors.
- **Storage.** `expect object` key-value storage per feature, holding JSON payloads (SharedPreferences / NSUserDefaults), e.g. `HomeCatalogSettingsStorage` (`N/commonMain/.../home/HomeCatalogSettingsStorage.kt`). There is no database: catalogs are paged from the add-ons themselves.
- **UI.**
  - Home: hero plus add-on catalog rows and Continue Watching (with an enrichment cache, `.../watchprogress/ContinueWatchingEnrichmentCache.kt`).
  - Details: meta, cast with a shared transition, episode ratings, trailers.
  - Profiles with PIN (`.../profiles/ProfilePinCrypto.kt`), Trakt, SIMKL and MDBList.

---

## 6. Takeaways for @monktv app (recommendations, not copies)

1. **Store Xtream as a typed source, not as get.php.**
   - Accept the same inputs ARVIO accepts: full get.php, player_api.php or xmltv.php URL; host/user/pass triplet; `xtream://` prefix; params user/uname/pass/pwd; credentials in the path.
   - On save, make **one** `player_api.php?username&password` request. If it returns JSON with `user_info.auth == 1`, store `{kind:'xtream', base, user, pass}` and record `allowed_output_formats`, `max_connections`, `exp_date` and the server timezone. Otherwise store it as M3U.
   - Keep ARVIO's runtime fallback to M3U when the API returns empty.
   - This is better than ARVIO, which never probes and re-derives the type from a string.
2. **Pick the live output per platform build.**
   - Web: `.m3u8` (hls.js / native), as ARVIO Web does. TV and native: `.ts` with mpegts.js on Tizen/webOS if HLS is refused.
   - Always respect `allowed_output_formats`, and keep the documented one-shot swap between `.ts` and `.m3u8`.
3. **IPTV-first catalog (TiviMate-like) with TMDB as optional enrichment.** ARVIO's TMDB-first model hides unmatched items and needs ~500 TMDB calls just for one Home row, which is not acceptable for 31k movies on low-end TVs. Instead:
   - Store provider lists locally: SQLite or IndexedDB, paged by category, ordered by `added`.
   - Render provider posters (`stream_icon` / `cover`) immediately.
   - Enrich lazily, **only for visible or focused items**, preferring the provider's `tmdb` field and using `get_vod_info` / `get_series_info` for plot and cast.
   - Use title search as a last resort, with year scoring like ARVIO's +20 / +8 / −25 and a minimum score (ARVIO's TMDB-side title search has neither).
4. **Port the title normalizer idea**: an explicit language-code list, a pipe-tag regex, release tags and Unicode folding. Add Italian rules carefully, since `IT:` is ambiguous (ARVIO excludes it on purpose).
5. **EPG.** Fetch XMLTV in the background and stream-parse it. Backfill missing channels with `get_short_epg` only for visible channels. Store programmes in an indexed table keyed by channel and start. Keep 3 days back and 3 days forward, cap programmes per channel, use ETag and Last-Modified, and quantise the virtualised grid window.
6. **Connection etiquette is a feature.**
   - one active stream per account by default
   - a per-host request budget: ≤2 concurrent, 250 ms spacing, cooldowns on 401/403/429/503
   - a check of `active_cons` before zapping
   - previews only in a spare slot
7. **Catch-up.** Implement the M3U `catchup`/`catchup-source` template grammar plus Xtream `/timeshift/` candidates with server-offset start strings. Probe in small batches, never by brute force.
8. **Keys and ratings.**
   - Don't ship a bundled TMDB key without a plan. Either the user supplies a key, Nuvio-style with an optional fallback, or a thin, cached proxy we control does. TMDB's terms allow client keys, but abuse and rotation are our problem.
   - For IMDb ratings, the realistic options are Cinemeta (unofficial and free), MDBList (user key) or OMDb. Each should be a metadata plugin.
9. **Plugins per build.** Use Nuvio's flavor and source-set approach, translated to package entry points and per-target presets, the same way @monktv/player already does with presets: sources (xtream, m3u, stalker), metadata (tmdb, cinemeta, mdblist) and subtitles are separate packages, and each app build imports only its own. Nuvio's runtime-loaded JS plugins (QuickJS) are not needed and would conflict with store policies; Nuvio itself strips them from its Play Store and App Store builds.
10. **Avoid ARVIO's code shape.** It spends 13k lines in a single repository class and 6k lines in a single composable. Its own notes say this blocks unit testing (`A/ui/screens/tv/live/LiveTvStartup.kt:3-8`). Keep the source plugins small and pure, and testable without a device.
