# R-iptvapps: how StreamVault, OwnTV, TiviMate (and Jellyfin) build an IPTV app

Date: 2026-11-28. Scope: sources, EPG, storage/performance, Live/VOD UI. The goal is to work out what our
RN + RN Web IPTV app (built on `@monktv/player`) should copy, and how to do it with JS libraries.
No peer code was run. No network request was made to the tested provider.

Path abbreviations (all read-only clones under `.../scratchpad/peers/`):

- `SV` = `streamvault/data/src/main/java/com/streamvault/data`
- `SVd` = `streamvault/domain/src/main/java/com/streamvault/domain`
- `SVp` = `streamvault/feature/playback/src/main/java/com/streamvault/feature/playback/player`
- `OC` = `owntv_core/core/src/main/java/tv/own/owntv/core` (OwnTV's headless engine, current)
- `OA` = `owntv/app/src/main/java/tv/own/owntv` (OwnTV TV app, current)
- `OD` = `oerd_owntv` (older monolithic OwnTV v4.2.x, with the core inside `app/`)

Both apps are Kotlin, Room (SQLite) and Media3, Android TV only. The algorithms carry over to our stack. The Android
APIs they use (XmlPullParser, android.util.JsonReader, Room FTS4) need JS equivalents, which section 5 maps.

---

## 1. Source types and parsing

### 1.1 Support matrix

| Source | StreamVault | OwnTV | TiviMate (public) | Jellyfin |
|---|---|---|---|---|
| M3U URL | yes | yes | yes | server-side "M3U tuner" |
| M3U local file | yes (README "local playlist files") | yes (`OC/sync/LocalPlaylistFile.kt`) | yes | n/a |
| Xtream Codes (player_api) | yes | yes | yes | no (only via M3U) |
| Stalker/Ministra (MAC) | yes, with deep compat registry (`SVd/model/StalkerCompatibilityRegistry.kt`) | yes (`OC/stalker/*`) | yes (Play listing 2026: "M3U, Xtream Codes, Stalker Portal") | no |
| Merge several M3U into one Live source | yes, "Combined M3U profiles" (streamvault/README.md:78) | no merge, but a multi-playlist pill (owntv/extras/USER_GUIDE.md:206-212) | multiple playlists (Premium) | n/a |
| Plugins | companion-APK plugin API (streamvault/docs/PLUGIN_API.md) | none | none | server plugins |

### 1.2 M3U / M3U_plus attributes actually parsed

| Attribute | StreamVault (`SV/parser/M3uParser.kt`) | OwnTV (`OC/parser/M3uParser.kt`) |
|---|---|---|
| `tvg-id`, `tvg-name`, `tvg-logo`, `group-title` | yes, :438-441 | yes, :58-64 (`tvg-name` is the fallback for an empty display name, :282-291) |
| `tvg-chno` | yes, :442 | yes (used for direct tune) |
| `tvg-language`, `tvg-country` | yes, :443-444 | no |
| `catchup`, `catchup-type`, `catchup-days`, `catchup-source`, `catchup-correction` | yes, :445-449 | yes, :17-31 and `catchupCorrectionMin` |
| legacy `timeshift="N"` (SIPTV) | parsed into `timeshift` | yes, mapped to `catchup=shift`, :113-126 |
| `tvg-rec` | **no** | **no** |
| `tvg-shift` (per-channel EPG offset) | no | no (OwnTV has a per-channel offset in the UI, USER_GUIDE.md:395-397) |
| Header `x-tvg-url` / `url-tvg` / `tvg-url` | all three, multiple URLs, :315-330, :642-644 | `url-tvg` or `x-tvg-url`, :104 |
| Header `catchup-correction`, `user-agent` | yes, :306-311 | yes (header default for entries) |
| `type` / `tvg-type` (vod/series/movie) | classifier `SV/parser/M3uVodClassifier.kt` (URL path segments `movie`, `vod`, `film`, ...: :44-71) | `isVod`/`isSeries`, plus "single progressive file URL means VOD", `OC/parser/M3uParser.kt:36-46` |
| `#EXTVLCOPT`, `#EXTHTTP`, `#KODIPROP`, `url\|Header=V` | yes (`M3uPlaybackMetadata.kt`, `splitStreamUrl` :590-618) | yes (headers, DRM, manifest type, :21-31) |
| `#EXTGRP` | yes (`parseStandaloneGroupTitle` :411) | not seen |

Catch-up URL building:
- StreamVault `SV/repository/M3uCatchUpUrlBuilder.kt` supports Xtream `timeshift/...` (:232-239), Flussonic (:206),
  `?utc={utc}&lutc={lutc}` shift (:58), and template tokens `{utc} {utcend} {lutc} {offset} {duration} ${(b)fmt} ${(e)fmt}` (:15, :91-132).
- OwnTV covers the same set (`OC/parser/XtreamClient.kt:609` `timeshiftUrl`, plus CHANGELOG ":155 `${(b)…}` templates").
  It also uses Xtream `get_simple_data_table` for the archive list (`XtreamClient.kt:527-531`).
- Gap in both: `tvg-rec`. It is a days-of-archive alias some providers emit. Treat it like `catchup-days`.

### 1.3 How the parsing runs

- **M3U is a line streaming state machine in both apps. Neither loads the whole file.** StreamVault reads
  `lineSequence()` over a 64 KiB `BufferedInputStream`, which allocates one String per line (`SV/parser/M3uParser.kt:76-78`, :335-352).
  It has a suspend `parseStreaming(onEntry)` variant (:126-200). OwnTV pushes each entry to a callback "so the sync layer can batch-insert
  without buffering 340k items" (`OC/parser/M3uParser.kt:58-62`).
- StreamVault caps admission at 500k entries and 400k live channels per provider (streamvault/docs/CHANGELOG.md:264).
  It also drops hash "divider" pseudo-channels such as `#### GENERAL HD ####` (CHANGELOG.md:492).
- **Xtream JSON is streamed object by object.** OwnTV: "stream lists are streamed object-by-object with
  android.util.JsonReader ... so a 340k-channel response never sits fully in memory" (`OC/parser/XtreamClient.kt:113-117`).
  It can abort after the first object to probe HLS without downloading the list (:802-813). StreamVault uses Gson
  `JsonReader` with a row byte budget (`SV/remote/xtream/OkHttpXtreamApiService.kt:545`, `XtreamLiveRowBudgetReader.kt:6`).
- **Sync strategy for Xtream live (StreamVault):** try the full `get_live_streams` first. If the panel stalls, fall back to
  `category-bulk` (one request per category), then `legacy-full` (`SV/sync/SyncManagerXtreamLiveStrategy.kt:234-268, :436-502`).
  Adaptive pacing: concurrency is 2, or 1 under stress, with a maximum of 4 segmented requests, backoff, and Retry-After
  (`SV/sync/XtreamAdaptiveSyncPolicy.kt:14-60`).
- **Producer/consumer:** OwnTV runs download+parse in parallel with the DB writer through a RENDEZVOUS channel, so a single writer
  thread owns the counters (`OC/sync/SyncSupport.kt:342-372`). OD's changelog records the gain: "Downloading a playlist and saving it ...
  now happen at the same time" (oerd_owntv/CHANGELOG.md:17-21).
- **Stalker:** paged portals of about 14 items per page. OwnTV fetches page 1 of every category at setup and drains the rest in a
  resumable background worker that yields to playback (`OC/sync/work/CatalogBackfillWorker.kt:15-33`). It reorders that work to fill
  the category the user is looking at first (`OC/sync/CatalogPriority.kt:9-29`).
- **Yield to playback** matters with a 3-connection provider. Both apps pause background catalog work while something plays
  (`SV/sync/XtreamLivePlaybackYield.kt:7-8`, `OC/sync/AutoRefresh.kt:30-32`).

### 1.4 Detecting Xtream inside an "M3U" link (get.php upgrade)

Both apps do it. OwnTV's version is the better one.

- **OwnTV** `OC/parser/XtreamM3uLink.kt:6-46`:
  - The rationale is in :6-12: the get.php export "carries no movie/series tags ... files every film and episode under Live TV",
    and "some panels refuse get.php outright (HTTP 884) while the same account works on player_api.php".
  - Parsing: http(s), path ends with `/get.php` (case-insensitive), `username` and `password` present. It undoes HTML `&amp;`
    escaping (:24). Server = scheme+authority+path prefix. `output=m3u8|hls` sets `preferHls`.
  - Before converting, it probes `isXtreamAccount()` against player_api (`OC/parser/XtreamClient.kt:788-795`).
    **Only if the probe passes** does it import as Xtream; otherwise it keeps the plain M3U (`OC/setup/SourceImporter.kt:253-287`).
    The connection test follows the same rule (`OC/repository/SourceTester.kt:108-116`).
- **StreamVault** `SVd/usecase/ValidateAndAddProvider.kt:598-647`:
  - Requires `type=m3u|m3u_plus`. Rejects credentials in the URL authority. Maps `output=ts|m3u8` to the preferred live format.
  - It first checks for a **Stalker export disguised as get.php**: the password starts with `live.php?` and carries `mac=` (:543-596).
    That URL becomes a Stalker portal setup.
  - Conversion is unconditional, with no player_api probe and no M3U fallback in `addM3u` (:278-303). The QR pairing flow mirrors it
    (`feature/provider/.../ProviderQrPairingManager.kt:437, :535`).
- **Recommendation:** combine the two. Clean `&amp;`, check for the Stalker shape, parse get.php, probe `player_api.php` once
  (`user_info.auth==1`, read `max_connections`), then convert. Keep the original get.php URL as a fallback source for panels whose
  player_api later breaks. Never issue more than one request at a time during the probe.

---

## 2. EPG

| Aspect | StreamVault | OwnTV |
|---|---|---|
| Parser | XmlPullParser, streaming, relaxed mode, charset detected from BOM or XML decl (`SV/parser/XmltvParser.kt:45-53, :98-113`). The non-streaming `parse()` is `@Deprecated` (:115-118) | XmlPullParser (KXml) streaming, relaxed mode "for frequently malformed feeds" (`OC/parser/XmltvParser.kt:4-8, :37-43`) |
| gzip | gzip **magic bytes** (1F 8B), not the URL suffix (`SV/parser/XmltvParser.kt:569-587`) | magic bytes (`maybeGunzip`, `OC/parser/XmltvParser.kt:17-18`) |
| Limits | 100k channels, 2M programmes, 64 KiB per field, depth 32 (`SV/parser/XmltvIngestionLimits.kt:6-14`); 2 GiB raw / 4 GiB decompressed (`SV/remote/NetworkTimeoutConfig.kt:12-13`) | a per-channel hash tracker capped in memory; past the cap it writes through and the natural-key REPLACE dedupes (`OC/repository/EpgRepository.kt:344-346, :446-447`) |
| Filter while parsing | none seen | **Skips programmes for channels the user does not have** (tvg-ids plus manual matches): "the single biggest sync speedup — ~10–20× fewer rows" (`OC/repository/EpgRepository.kt:334-337`, `OC/parser/XmltvParser.kt:17-24`) |
| Time window | sync modes `UPFRONT/BACKGROUND/SKIP` (`SVd/model/Provider.kt:101-105`) | rolling window, "Guide days to keep" 1–14 (default 7). Past rows are kept only for catch-up channels (USER_GUIDE.md:384-392, `EpgRepository.kt:197-235`) |
| Atomicity | `programs` unique (provider, channel, start, end) (`SV/local/entity/Entities.kt:778-788`) | parse is tee'd to a cache file, promoted only on a clean parse. The first replacement batch is atomic, so readers see the old guide until the new one is ready (`EpgRepository.kt:364-371`) |
| Dates/time shift | 5 offset formats and 5 local formats, plus an explicit per-source timezone (`SV/parser/XmltvParser.kt:58-96, :589-640, :679`) | `XmltvTime.kt`; a global EPG offset and a per-channel offset (USER_GUIDE.md:395-397); Xtream server timezone for catch-up (`OC/database/OwnTVDatabase.kt:123` v49) |
| Matching | 1) exact tvg-id (confidence 1.0); 2) normalized name (lowercase, strip accents, `[^a-z0-9]` removed: `SV/epg/EpgNameNormalizer.kt:14-32`, conf 0.7); 3) provider-native EPG (0.5); persisted in `channel_epg_mappings` (`SV/epg/EpgResolutionEngine.kt:24-35, :166-234`) | ids stored trim+lowercase so lookups hit the index (`EpgRepository.kt:404-406`). **Smart match:** NFKC normalization, drops quality and noise tokens (hd, fhd, 4k, hevc...) and country prefixes only at the ends, converts spelled numbers to digits, scores max(Jaro-Winkler, token Dice), and number mismatches can never match. Auto-apply at ≥0.92, review at ≥0.74 (`OC/epg/EpgMatcher.kt:8-60, :120-160, :22-26`). Normalized forms are stored at sync (DB v41) |
| Provider EPG | Xtream `get_short_epg`, `get_simple_data_table`, `xmltv.php` (`SV/remote/xtream/XtreamProvider.kt:534-553`, `XtreamUrlFactory.kt:97`) | `xmltv.php` bulk for the grid; `get_short_epg` for per-channel now/next (`EpgRepository.kt:39-43`); Stalker portal guide (:278-282) |
| Multiple EPG sources | priority-ordered external sources (`EpgResolutionEngine.kt:76-80`) | ordered feeds; a lower feed fills the gaps (USER_GUIDE.md:358-360) |

Measured: OwnTV "TV guide sync up to 14× faster: adding a guide takes minutes, not a quarter of an hour" (owntv_core/CHANGELOG.md:148).
The causes were the channel filter, dropped redundant indexes, and no post-sync collapse (EpgRepository.kt:539-542).

What we should copy for TVs: **filter by the playlist's channel ids while parsing, keep a short window, and store normalized ids.**

---

## 3. Storage and performance

### 3.1 Schema and indexes

- **StreamVault** (Room v93, `SV/local/StreamVaultDatabase.kt:15`):
  - `channels` has indexes (provider), (provider, category), unique (provider, stream_id), (logical_group_id)
    (`SV/local/entity/Entities.kt:201-216`).
  - `movies`/`series` have **covering sort indexes** (provider, name, id), (provider, category, name, id), (provider, rating, name, id),
    (provider, added_at, release_date, name, id) (:361-376, :437-452).
  - `programs` has 7 indexes, including (provider, channel, start) (:778-788).
  - Staging tables `*_import_stage` (:632-763) are filled in 500-row batches (`SV/sync/SyncCatalogStore.kt:45, :998-1027`),
    then diffed and swapped. Field diffs are "applied in a single batched update" (CHANGELOG.md:857).
- **OwnTV** (Room v57; the whole migration log is in `OC/database/OwnTVDatabase.kt:123`):
  - Composite indexes (source, nameKey), (category, nameKey), (category, sortOrder, name), (source, number)
    (`OC/database/entity/ContentEntities.kt:51-60, :169-185`).
  - It **dropped single-column indexes covered by composites, because each one slowed every write** (v50, v52; CHANGELOG.md:152).
  - EPG: `epg_programmes` (epgChannelId, startMs), (startMs, stopMs), and a unique natural key (`OC/database/entity/EpgEntities.kt:54-64`).
  - WAL with `synchronous=NORMAL`, `cache_size=-8000` (`OC/di/DatabaseModule.kt:24, :51-63`).
  - **Bulk mode:** on a first import into an empty table it drops the indexes and FTS triggers, inserts in chunks of 10k (5k on resync),
    then rebuilds (`OC/database/BulkInsertHelper.kt:17-45, :191-192`).
  - Stable upsert keyed by `name|group` (`#n` suffix for duplicates) for M3U. Hash diff: unchanged rows are skipped, changed rows keep
    their local id, so favorites and history survive (`OC/sync/M3uSyncer.kt:32-40`). Result: "an unchanged re-sync is about 4× faster"
    (CHANGELOG.md:151).

### 3.2 Full-text search

Both apps use **external-content FTS4 on the name only, with the `unicode61` tokenizer** (diacritics removed):
- StreamVault: `SV/local/entity/Entities.kt:506-534`.
- OwnTV: "Only the name is indexed to keep the FTS small at 340k+ items" (`OC/database/entity/FtsEntities.kt:4-11`). OwnTV moved off
  the `simple` tokenizer because it folds only A–Z ASCII.
- Query building: each token is normalized, stripped of non-word characters, given a prefix (`star* wars*`), and tokens shorter than
  2 characters are dropped (`SV/util/FtsQueryUtils.kt:14-24`). Results are capped per section (`SV/local/dao/SearchDao.kt:33-71`).

### 3.3 Paging

- StreamVault: **keyset pagination** `AND (name > :lastName OR (name = :lastName AND id > :lastId))`
  (`SV/local/dao/Daos.kt:1046, :1188, :1214`). The changelog says it was adopted because no items are skipped or duplicated
  during concurrent syncs and deep pages load faster (CHANGELOG.md:862). Channel lists ordered by number still use OFFSET (:265-278).
- OwnTV: AndroidX Paging over Room `PagingSource` with bounded in-memory windows:
  - Live: `pageSize=80, prefetch=40, initial=120, maxSize=400` (`OA/features/live/LiveViewModel.kt:701`).
  - Movies and series: `60/30/90/300` (`OA/features/movies/MovieViewModel.kt:452`, `OA/features/series/SeriesViewModel.kt:553`).
- Jellyfin web guide: 500 channels per page and one programs query per page with `MaxStartDate`/`MinEndDate`
  (`jellyfin-web/src/components/guide/guide.js:234-240, :330-345`). The Android TV guide uses `PAGE_SIZE=75` channels with a 9 h
  window, or 4 h when filtered (`jellyfin-androidtv/.../ui/livetv/LiveTvGuideFragment.java:67-69`).

### 3.4 Refresh and first load

- Refresh: OwnTV has STARTUP or interval refresh. It is throttled on resume, uses WorkManager `KEEP`, and holds back while
  playing (`OC/sync/AutoRefresh.kt:20-34`). StreamVault runs scheduled background refresh for catalogs and guide
  (README.md "Scheduled background refreshes"), with the EPG on `BACKGROUND` by default for new configs
  (`SVd/model/ProviderConfiguration.kt:18`).
- First load:
  - Progressive. Live first, then VOD and series in the background with a "library still loading" count (`OC/sync/LibraryLoading.kt:16-28`).
  - StreamVault "Large playlists now load progressively instead of all at once" (CHANGELOG.md:945). It also tracks Stalker readiness
    stages `LIVE_READY → CATEGORIES_READY → READY` (`SVd/model/Provider.kt:118-124`).
  - App cold start: OD measured "usable in roughly 0.7 seconds instead of 1.5" on a TCL Google TV after re-recording the baseline
    profile (oerd_owntv/CHANGELOG.md:25-30). That technique is Android-specific; our equivalent is Hermes bytecode plus lazy screens.
- Peak memory: StreamVault "Reduced peak memory during large M3U syncs by using staged database keys for duplicate detection"
  (CHANGELOG.md:162).

---

## 4. UI patterns

**Live TV**
- StreamVault: a channel list with **preview mode**, favorites, recent channels, custom groups, pinned categories, and a
  transparent full-guide overlay over playback (README.md:50-52; `feature/live/epg/LivePlayerTransparentGuideOverlay.kt`).
- OwnTV: 3 panes (rail | list | preview/details). The preview plays the channel; OK goes full screen with no reload
  (USER_GUIDE.md:73-90, :239-249). An optional "OK previews first" mode prevents a stream opening on every focus move, which
  matters on connection-limited panels.
  - Each row shows number, logo, name, the now programme with time left and a progress bar, tags, a catch-up mark, and a favourite heart (:289-291).
  - Left opens a category sheet: Favorites, History, Catch-up, All, custom categories, then the provider's groups with counts (:250-254).
  - Right/Info opens programme details for the day, with Earlier/On now/Later, days back to the archive depth, and Record/Remind/Watch from start (:256-265).
- Guide grid (OwnTV): video preview at the top, a control row, and a grid opened at "now" with the now-line a third of the way across.
  Two-step focus (row, then programmes); Left/Right move 30 minutes across empty stretches (USER_GUIDE.md:326-346). Now/next is cached
  and shared between the Live screen and the Guide (`OA/features/live/LiveViewModel.kt:120, :475-482`).

**Zapping and number input**
- OwnTV debounces CH+/−: an isolated press tunes at once; a press within 1.5 s waits 500 ms. Without this, "thirteen streams in 3.6 s"
  got a 1-session Xtream account locked for about 2 minutes (HTTP 458) (`OA/features/live/ZapTuneDelay.kt:3-34`). **This is directly
  relevant to the user's 3-connection provider.**
- StreamVault number input:
  - Up to 6 digits, with a live preview of the channel name (prefix match) and a commit timeout.
  - "0" alone means last channel (`SVp/PlayerZapActions.kt:18-27, :195-252`).
  - Numbering modes GROUP / PROVIDER / HIDDEN (:366-371). OwnTV numbers 1..n in file order when `tvg-chno` is absent (USER_GUIDE.md:132).
- OwnTV full screen: Left = channel list, Left×2 = categories, Right = last 30 watched, Up/Down = zap (configurable) (USER_GUIDE.md:123-131, :151).

**Favorites, recents, hide, adult**
- Long-press OK / Menu opens favourite, rename, hide, move, record, catch-up, Match EPG (USER_GUIDE.md:119, :272-276).
- Hidden categories and channels dialogs (`streamvault/app/.../dialogs/HiddenCategoriesDialog.kt`, `HiddenChannelsDialog.kt`).
- Adult content: StreamVault auto-detects it by name, using strong substrings (`xxx`, `18+`) and multilingual whole-word keywords
  (`SVd/util/AdultContentNameClassifier.kt:7-37`). The flag is set at import (`SV/sync/SyncManagerM3uImporter.kt:243`) and backed by
  PIN-protected categories (README "parental controls").
- OwnTV: Kids profile hides adult folders, items and TMDB results. It has three separate PINs (profile, settings, category lock)
  with a 5-try lockout (USER_GUIDE.md:761-783).

**Movies and series**
- Category rail plus a poster grid, a featured hero, continue-watching, detail pages with resume, episodes by season, and auto-next
  (streamvault/feature/catalog/presentation/{vod,series}/*; README.md "Movie and series libraries").
- Sort orders backed by indexes: name, rating, date added (§3.1). Series episodes are fetched lazily per series with `get_series_info`
  (`OC/parser/XtreamClient.kt:262`), and `episodesSyncedAt` tracks freshness (DB v18).
- Metadata: OwnTV caches TMDB in `metadata_cache` with a title-signature and year match (`OC/metadata/TitleMatchScorer.kt`,
  `ContentEntities.kt:185`). StreamVault has an external-ratings strip and Trakt.

---

## 5. Implications for our RN / RN Web / TV-web app

| Concern | Peer pattern | Our equivalent (documented APIs only) |
|---|---|---|
| Streamed download | InputStream line by line | `fetch()` + `response.body.getReader()` + `TextDecoder.decode(chunk,{stream:true})`. Do not rely on `TextDecoderStream`/`DecompressionStream`: both are newer than the Chromium in Tizen 2020 / webOS 5. Verify against `caps/tizen` and `caps/webos` |
| Off main thread | coroutines on IO/Default | Web Worker on web, Tizen and webOS. On RN, a JSI DB plus batching (op-sqlite runs queries off the JS thread) |
| M3U parse | own state machine | Write our own small line parser (about 300 lines, attribute regex like `SV` :498-588). `iptv-playlist-parser@0.15.2` is whole-string, not streaming, so it is unsuitable for 40k+ entries |
| XMLTV | XmlPullParser | `sax@1.6.1` (BlueOak-1.0.0, 130M dl/wk, `parser.write(chunk)` streaming), `strict:false` for malformed feeds |
| .xml.gz | magic bytes + GZIPInputStream | Check magic 1F 8B, then `fflate@0.8.3` `Gunzip`/`AsyncGunzip` streaming (MIT, 161M dl/wk). HTTP `Content-Encoding: gzip` is already decoded by fetch |
| Xtream big JSON | JsonReader object by object | Native: `response.json()` per **category** (`get_vod_streams&category_id=`, the StreamVault fallback) bounds peak memory. Web/TV: `@streamparser/json@0.0.26` (MIT, 3.8M dl/wk) for the full list, or per-category requests, one at a time |
| DB (native) | Room/SQLite FTS4 | `@op-engineering/op-sqlite` (MIT; `"fts5": true` in package.json config, per its docs) or `expo-sqlite`. FTS5 `unicode61 remove_diacritics 2` on the name only; keyset paging; drop and rebuild indexes on the first bulk import |
| DB (web/TV) | n/a | IndexedDB via `dexie@4.4.7` (Apache-2.0). Compound indexes `[sourceId+categoryId+nameKey]`, a multiEntry `*tokens` index for prefix search (Dexie's documented pattern), and keyset paging with `where().between()`/`startsWith`. There is no FTS. Ranking is simple, and that limitation is documented |
| Lists | Paging 3 | `@shopify/flash-list@2.3.3` on native; virtualized lists on web/TV with a bounded window (OwnTV maxSize 300-400) |
| EPG volume | filter to owned ids, window | Same: filter `<programme>` by the owned tvg-id set, window now−2 h…+N days (N=3 on TV, 7 on native), more past only for catch-up channels, normalized id index |
| 3-connection limit | zap debounce, sync yields | Copy OwnTV's `zapTuneDelayMs`. Make the preview opt-in ("OK previews first"). Pause sync while playing. Read `user_info.max_connections` |
| Plugins | StreamVault APK plugins | Source plugins `@monktv/iptv-source-{m3u,xtream,stalker}` and `@monktv/iptv-epg-xmltv`, emitting `onEntry`/`onProgramme` batches into a core `CatalogStore` interface (sqlite and dexie adapters) |

---

## 6. TiviMate feature parity checklist

TiviMate sources:
- **P** = Google Play listing for `ar.tvplayer.tv`, fetched 2026-11-28 (updated Jun 22 2026, 3.8★ TV, 5.17k reviews).
- **3P** = third-party guides (Scribd "TiViMate User Guide v4.7.0", Mar 2024; reseller blogs). These are unofficial; treat them as indicative.
- tivimate.com returned only a title, and no official FAQ was reachable.

| # | Feature | TiviMate | StreamVault | OwnTV | Ours (v1 target) |
|---|---|---|---|---|---|
| 1 | M3U URL + file | P | yes | yes | yes (plugin) |
| 2 | Xtream Codes | P | yes | yes | yes (plugin) |
| 3 | Stalker portal | P | yes | yes | plugin, later (native first; web blocked by CORS/MAC headers: document it) |
| 4 | get.php → Xtream auto-upgrade | not documented | yes, no probe | yes, with probe + fallback | yes, OwnTV style + Stalker-shape check |
| 5 | Multiple playlists | P (Premium per 3P) | yes, plus combined M3U | yes (pill) | yes |
| 6 | EPG grid | P | yes + overlay | yes, in Live and as a screen | yes, virtualized both axes |
| 7 | Multiple EPG sources, priority | 3P | yes | yes | yes |
| 8 | EPG time offset (global/per channel) | 3P "EPG Time Offset" | per-source tz | global + per channel | global + per source + `tvg-shift` |
| 9 | Auto EPG name matching | not documented | normalized name | Jaro-Winkler + review | port OwnTV EpgMatcher |
| 10 | Catch-up (archive) | P | yes, all URL styles | yes + "Go back to…" | yes (templates + Xtream timeshift) |
| 11 | Recording / scheduled | P (Premium per 3P) | DVR | yes, + rules | native only; on web/TV not possible without remux (rule): document it |
| 12 | Favorites (and lists) | P | yes | yes | yes |
| 13 | Recently watched / last channel | 3P | recents, "0" = last | Right = last 30 | yes |
| 14 | Groups: hide/rename/reorder/custom | 3P (Premium) | hidden, pinned, custom groups, reorder | hide, rename, move, custom | yes |
| 15 | Search | P | FTS4 prefix | FTS4 unicode61 | FTS5 native / token index web |
| 16 | Parental control / PIN | P | PIN + auto adult detect | Kids profile + 3 PINs | PIN + auto adult flag |
| 17 | Multiview | P | yes | yes | later (decoder limits on TV) |
| 18 | Channel number entry | 3P | 6 digits, preview | yes | yes |
| 19 | Mini-guide / now-next in list | 3P | yes | yes, with progress | yes |
| 20 | Live preview in list | 3P (panel) | yes | yes, opt-in OK-preview | yes, opt-in |
| 21 | Movies / Series sections | 3P (Premium VOD) | yes + Trakt/Stremio | yes + TMDB | yes + metadata plugin |
| 22 | Auto refresh playlist/EPG | 3P | scheduled | startup/interval | yes, yields to playback |
| 23 | Custom User-Agent / headers | 3P | yes | yes | yes (native; web limited by CORS, documented) |
| 24 | Backup / restore | 3P | local + Drive | yes + LAN sync | later |
| 25 | Performance on big lists | P "speed" (no numbers published) | keyset, FTS, staged sync | bulk mode, 4× resync, 14× EPG | targets: 9k/31k/7.5k on low-end TV |

---

## 7. Top recommendations (ranked)

1. Use a **streaming parse, a worker, and batched writes into a local DB for every source**. Never hold a whole playlist,
   JSON or XMLTV in memory. Tizen 2020 and webOS 5 lack the modern stream classes, so use manual `getReader()` loops with `sax` and `fflate`.
2. Do the **get.php upgrade with a single player_api probe and a fallback** (OwnTV) plus the **Stalker-in-get.php check** (StreamVault).
3. **Filter the EPG by owned channel ids while parsing**, use a short window, and store normalized ids. This is the largest EPG
   win either app recorded (10–20× fewer rows, 14× faster sync).
4. **Use keyset paging and name-only FTS** (unicode61 / diacritics). Keep only composite indexes and drop the redundant singles.
5. **Stable upsert keys** (`remoteId` for Xtream/Stalker, `name|group#n` for M3U) plus a content hash, so favorites and history survive resyncs.
6. **Protect the 3-connection provider:** zap debounce (500 ms / 1.5 s), opt-in live preview, sync paused during playback, one request at a time.
7. **Load progressively:** Live first, then VOD and series in the background, and fill the category the user is looking at first.
