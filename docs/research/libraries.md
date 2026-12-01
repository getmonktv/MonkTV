# R-libs: JS/TS libraries for the IPTV data layer

Date: 2026-11-28. Scope: M3U, Xtream, XMLTV plus gzip, TMDB/Cinemeta/IMDb, Stalker, search and storage, for RN + RN Web + Tizen 2020+ (Chromium M69) / webOS 5+ (Chromium 68) / VIDAA / desktop.

## Method

- npm metadata comes from `npm view <pkg> --json` / `time --json` and weekly downloads from `api.npmjs.org/downloads/point/last-week`, all on 2026-11-28. The "rel/12mo" count includes prereleases. GitHub activity comes from `api.github.com/repos/<r>` (`pushed_at`, `archived`).
- gzip size: esbuild 0.28.2 `--bundle --minify --format=esm --platform=browser` on a minimal named import, then `gzip -9 | wc -c`. A "BUILD FAIL" means the package pulls Node built-ins into a browser bundle. I also built the recommended libs with `--target=chrome68`, and all of them lowered without errors.
- Benchmarks ran on Node 26.13.1 on an Apple-silicon Mac, taking the median of 5 runs (M3U) or 3 runs (XML). IndexedDB was measured in Playwright Chromium 159, Firefox 159 and WebKit 27.2. These are desktop numbers. Low-end TV SoCs are much slower; I assume roughly 5-10x, but I did not measure that. Use the numbers to rank the libraries, not as TV latencies.
- Synthetic data:
  - `p50k.m3u`: 50,000 m3u_plus entries (9k live, 31k movies, 10k episodes), 12.6 MB, with Unicode names, catchup attrs on 1/3 of live channels, empty tvg-id on 20% of live and on all VOD, and group titles that contain commas. Also generated as a CRLF+BOM variant.
  - `epg20.xml`: 20.4 MB with 1,500 channels and 38,555 programmes, entity-escaped titles, multi-lang titles, CDATA on every 50th desc and `+0100` offsets. Gzipped it is 0.74 MB (synthetic data compresses far better than a real EPG).
- An M3U edge-case corpus of 16 cases: BOM+CRLF, a comma inside an attr, a comma in the name, raw quotes inside an attr, missing tvg-*, `#EXTGRP`, `#EXTVLCOPT` UA/referrer, `url|User-Agent=` pipe headers, catchup attrs, header `url-tvg`, rtmp/udp URLs, attrs without spaces, single-quoted attrs, `#KODIPROP`, blank lines, `tvg-shift` with duration 0.
- All scripts and data are in `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/w1-libs/bench/`: `gen.mjs`, `genxml.mjs`, `edge.mjs`, `m3u-run(-lib).mjs`, `m3u-diff.mjs`, `xml-run.mjs`, `xml-bad.mjs`, `gz-run.mjs`, `search-run.mjs` and `../web/idbbench.mjs` + `pw.cjs`. Edge results are in `../data/edge-results.txt`.
- No provider or credential was contacted or read. The only network calls were npm, GitHub API, Cinemeta, and the Samsung and LG docs.

## Summary of recommendations

| Category | Pick | Why (one line) |
|---|---|---|
| (a) M3U | **No library qualifies. Write a ~60-line streaming parser in the M3U source plugin** (fallback if own code is vetoed: `m3u-parser-generator` + `customDataMapping`) | Every library failed 2-6 of 16 edge cases. Two corrupt ~13% of the 50k corpus (comma in group-title). One is O(n²) and hangs on single quotes. None streams. All peers write their own. |
| (b) Xtream | **Thin own client over `fetch` (player_api.php actions)**. `@iptv/xtream-api` can serve as a reference for types. | The library doesn't URL-encode credentials, adds a preflight-triggering header, has no AbortSignal or custom fetch, and adds a hidden extra `get_profile` request |
| (c) XMLTV | **`htmlparser2` `Parser` in `xmlMode`** (streaming), fed by `fetch` body + `TextDecoder({stream:true})` | Fastest maintained streaming parser that was also correct (238 ms on 20 MB vs sax 476 ms). `saxes` was faster but is **archived**. The DOM parsers decode wrong or use 3-5x the heap. |
| (c) gzip | **fflate `Gunzip` on TV/RN, native `DecompressionStream` on web**, chosen per target | DecompressionStream needs Chrome 80. It is missing on Tizen 2020/2021 (M69/M76) and webOS 5/6 (C68/C79). fflate costs 2.4 kB gz. |
| (d) TMDB | **Plain `fetch` + `import type` from `tmdb-ts`** (zero runtime) | The clients add 5.5-52 kB and force a Bearer header (CORS preflight on every call). The TMDB v3 surface we need is about 5 endpoints. |
| (d) no-key | **Cinemeta** `v3-cinemeta.strem.io/meta/{type}/{imdb}.json` for IMDb rating, cast, posters | Measured: `Access-Control-Allow-Origin: *`, `max-age=10800`, fields below. English only. |
| (e) Stalker | **No JS library exists**. Own plugin, native-only (see R-stalker.md) | The browser forbids the `Cookie`/`User-Agent` headers that Stalker needs |
| (f) Search | **`@leeoniya/ufuzzy`** (4.2 kB gz) | 1.3-8 ms/query on 50k, typo-tolerant (`intraMode:1`), no index (4 MB heap vs 28-41 MB), build 15 ms |
| (g) Storage web/TV/RN-Web | **`idb`** (1.35 kB gz), with **chunked columnar records** | 50k rows: one record per row costs 850-2,670 ms to write; 50 chunks of 1,000 rows cost 7-32 ms (Chromium, Firefox, WebKit) |
| (g) Storage RN native | **`expo-sqlite`** (FTS5 via `enableFTS` config plugin); `@op-engineering/op-sqlite` if bare RN | Both are maintained and widely used. On web and TV, both need wasm + COOP/COEP (expo) or OPFS (op-sqlite), which rules them out there. |

---

## (a) M3U / m3u_plus parsers

### Facts

| Package | Latest (date) | Cadence | DL/wk | License | Deps | Format | gz (min) | Browser/RN | Streaming |
|---|---|---|---|---|---|---|---|---|---|
| iptv-playlist-parser | 0.15.2 (2026-03-02) | 1 rel/12mo, 32 total | 1,789 | MIT | 2 (validator, is-valid-path) | CJS only | **45,371** (137 kB) | ok, but **monkey-patches `String.prototype`** (`src/index.js:116-147`) | no |
| @iptv/playlist | 1.2.1 (2025-10-10) | 0/12mo | 884 | MIT | 0 | ESM+CJS | 985 | ok | no |
| m3u-parser-generator | 5.0.2 (2025-09-23) | 0/12mo, 22 total | 393 | MIT | 0 | ESM+CJS+IIFE | 1,630 | ok | no |
| iptv-m3u-playlist-parser | 0.3.0 (2025-10-27) | 4 total, born 2025-10-24 | 31 | MIT | 1 (fast-xml-parser 4) | ESM, no `exports` | 12,695 | ok | no |
| own reference (bench/own-m3u.mjs, 56 lines) | n/a | n/a | n/a | n/a | 0 | ESM | 920 | ok | **yes** (`push(chunk)` / `end()`) |

Others I checked and rejected: `m3u-parser` (2016, bluebird), `@pawanpaudel93/m3u-parser` (2023, 20/wk), `m3u8-parser` (HLS media playlists, not IPTV lists), `@iptv-org/sdk` (an iptv-org API client, UNLICENSED).

### Speed on the 50k m3u_plus (12.6 MB, whole string already in memory)

| Parser | median ms | heap Δ MB (noisy) | 100k entries | CRLF+BOM file |
|---|---|---|---|---|
| own-ref | **48.6** | 87-133 | 98 ms (linear) | ok, 50 ms |
| m3u-parser-generator | 81.9 | 67-102 | n/a | ok |
| iptv-m3u-playlist-parser | 100.5 | 98-143 | n/a | ok |
| iptv-playlist-parser | 185.5 | 211 | n/a | **throws "Playlist is not valid"** (BOM) |
| @iptv/playlist | 328.2 | 70-101 | **1,141 ms (3.5x for 2x entries: O(n²))** | ok |

I traced the O(n²) in `@iptv/playlist` to `node_modules/@iptv/playlist/dist/playlist.js:68`, which runs `o.urls = [...o.urls, h]` and `e.indexOf(o) === -1 && e.push(o)`, a linear scan of every channel parsed so far, once per URL line.

### Correctness: edge corpus (16 cases), plus field mismatches on the 50k corpus against own-ref

| Parser | pass | failures | 50k corpus |
|---|---|---|---|
| own-ref | 16/16 (written against this corpus, so biased) | n/a | reference |
| iptv-m3u-playlist-parser | 14/16 | comma inside attr (`group-title="UK \| News, Sport"` gives group `"UK`); pipe headers kept in the URL | **6,386 names + 6,386 groups wrong (12.8%)** |
| iptv-playlist-parser | 13/16 | **BOM throws**; pipe headers kept in the URL (UA left URL-encoded); single quotes give an empty group | 0 |
| m3u-parser-generator | 12/16 | comma inside attr (splits at the first comma: `src/m3u-parser.ts:66-77`); `#EXTVLCOPT` ignored (recoverable as raw text through the documented `customDataMapping: {media:['#EXTVLCOPT']}`, verified); pipe headers; single quotes | **6,386 + 6,386 wrong (12.8%)** |
| @iptv/playlist | 10/16 | raw quote inside attr; `#EXTGRP` and `#EXTVLCOPT` ignored; pipe headers; **rtmp/udp URLs dropped** (only `http*` is accepted); **single-quoted attrs cause an infinite loop** (killed after 5 s) | 0 |

All passed: missing tvg-*, catchup attrs (`catchup`, `catchup-days`, `catchup-source`), header `url-tvg`, `#KODIPROP` (it doesn't break the entry), blank lines, attrs without spaces, and `tvg-shift` with duration 0.

### Recommendation (a)

No M3U library meets the bar of battle-tested, maintained and correct. The best one has 1.8k downloads/week, and each of the others has a correctness bug that a real list will hit: a BOM from Windows-generated lists, a comma in a group title, or single quotes. None streams, so a 12-50 MB list has to sit in memory as a whole string next to its parsed objects, which is the worst case for a 1-1.5 GB TV.

The peers all write their own parser for exactly these reasons. StreamVault streams lines (`streamvault/data/src/main/java/com/streamvault/data/parser/M3uParser.kt:76`), strips the BOM (`:281-282`), finds the first unquoted comma (`:427`, `:476`), handles quoted, unquoted and escaped values (`:498-560`) and splits pipe headers (`:590-604`). OwnTV handles the BOM, catchup, `#EXTVLCOPT`, `#EXTHTTP`, `#KODIPROP` and pipe headers in `owntv_core/core/src/main/java/tv/own/owntv/core/parser/M3uParser.kt:30-31,95,112-127,146`.

I recommend an own streaming tokenizer in `@monktv/source-m3u`, about 60-100 lines and under 1 kB gz. It should be tested against the edge corpus above plus samples from the peer test suites (`streamvault/data/src/test/.../M3uParserTest.kt`). A parser for a line format is integration code, not a patch or a workaround. This is still a deviation from "use a library", so **the judges should rule on it**.

If own code is vetoed, use `m3u-parser-generator` with `customDataMapping` for `#EXTVLCOPT` and accept the comma-in-attr bug, which should be reported upstream. Since Xtream `get.php` URLs get upgraded to the API (b), the M3U parser only handles plain M3U sources.

## (b) Xtream Codes clients

| Package | Latest (date) | DL/wk | License | Deps | gz | Notes |
|---|---|---|---|---|---|---|
| @iptv/xtream-api | 1.4.1 (2025-10-06; a 1.4.2 exists under a dist-tag literally named `"undefined"`, 2026-06-21) | 1,211 | MIT | 1 (camelcase-keys, only in `/camelcase`) | 1,345 core; 3,584 with camelcase; 5,044 with standardized | GitHub ektotv/xtream-api: 47 stars, pushed 2026-06-21 |
| xtream-codes | 0.0.1 (2019) | n/a | MIT | joi, isomorphic-fetch, qs | n/a | dead |
| @davts/xtream | 0.1.0 (2025-05) | 8 | MIT | 4 | n/a | too new and too small |

Problems in `@iptv/xtream-api` (`node_modules/@iptv/xtream-api/dist/index.js`):

- `:34` builds `player_api.php?username=${u}&password=${p}` with no `encodeURIComponent`. A password containing `&`, `#` or `+` breaks.
- `:41-44` sends `Content-Type: application/json` on a GET. That is a non-simple header, so every call triggers a CORS preflight. Panels rarely answer OPTIONS.
- `:39` makes a hidden extra `get_profile` request before the first live, VOD or series call. With a provider limit of 3 connections that is tolerable when calls are sequential, but it is invisible to the caller.
- No `AbortSignal`, no timeout and no custom `fetch` hook, so we can't route requests through `expo/fetch` or a TV-specific fetch.
- `page/limit` (`:90-95`) slices the array on the client after the full download, so it doesn't save any data.
- `:57` builds the timeshift URL from `toISOString()` (UTC), but Xtream panels interpret `Y-m-d:H-M` in the server's timezone (`server_info.timezone`).
- `getShortEPG` returns base64 `title` and `description` fields and does not decode them.

Payload cost: `JSON.parse` of a synthetic 31k-item `get_vod_streams` (11.3 MB) takes a 19 ms median on desktop. The JSON arrays can't be streamed without a streaming JSON parser, and none is needed at this size.

**Recommendation (b): own thin client** in `@monktv/source-xtream`, around 150 lines: `get_live_categories`, `get_live_streams`, `get_vod_categories`, `get_vod_streams`, `get_vod_info`, `get_series(_categories)`, `get_series_info`, `get_short_epg` and `xmltv.php`. It should encode credentials, send only simple GET requests, accept an injected `fetch` and `signal`, use one request at a time per provider (a queue that respects `user_info.max_connections`), and compute the timeshift URL with the server timezone. `@iptv/xtream-api` remains useful for reading response shapes, but it is not a dependency.

**Upgrading `get.php` to the API**: when the path ends in `/get.php` and the query has non-empty `username`, `password` and `type`, the base is the URL without `/get.php`. Probe `player_api.php?username=…&password=…` (no `action`), make one request, and check `user_info.auth == 1`. Evidence: `streamvault/domain/src/main/java/com/streamvault/domain/usecase/ValidateAndAddProvider.kt:600-612` (detection) and `:543-581`, which handles Stalker portals that publish an Xtream-shaped `get.php` with a MAC in the password field. If the probe fails, fall back to plain M3U.

## (c) XMLTV parsers + gzip

### Facts

| Package | Latest (date) | Cadence | DL/wk | License | Deps | gz | Streaming | Browser bundle |
|---|---|---|---|---|---|---|---|---|
| @iptv/xmltv | 1.0.1 (2023-11-27) | 0/12mo | 1,094 | MIT | 0 | 2,504 | no | ok |
| epg-parser | 0.5.0 (2026-02-13) | 1/12mo | 8,295 | MIT | 3 (dayjs, lodash.groupby, xml-js) | 22,605 | no | ok |
| xmltv | 0.3.0 (2015) | dead | 21 | none | lodash 3, moment, sax | n/a | n/a | n/a |
| xmltv-stream | 0.4.2 (2024-11) | 3 total | 28 | none | sax | n/a | yes | **FAIL: `stream`** |
| @astronautlabs/xmltv | 2.1.0 (2025-12) | 6 total | 19 | MIT | 1 | n/a | n/a | **FAIL: `fs`, `path`** |
| sax | 1.6.1 (2026-07-24) | 4/12mo | 130.6M | BlueOak-1.0.0 (permissive) | 0 | 8,057 | **yes** | ok (`require('stream')` sits in a try block, `sax.js:197`) |
| saxes | 6.0.0 (2021-11-07) | 0, **repo archived** (GitHub `archived: true`, pushed 2025-12-31) | 163M (through jsdom) | ISC | 1 | 8,137 | yes | ok |
| htmlparser2 | 12.0.0 (2026-03-20) | 3/12mo, pushed 2026-11-27 | 139.9M | MIT | 4 (domhandler, domutils, entities, domelementtype) | 21,978 (`Parser` only, entity tables included) | **yes** (`write`/`end`, plus a `WebWritableStream` subpath) | ok, ESM only |
| txml | 6.0.3 (2026-08-30) | 3/12mo | 356k | MIT | 0 | 2,014 (`txml/txml`); root import **FAILS: `node:stream`** | no (the root's Node transform stream only) | ok via subpath |
| fast-xml-parser | 5.12.1 (2026-11-13) | 44/12mo (high churn) | 110M | MIT | 6 | 21,541 | no | ok |

### Speed and correctness on the 20 MB XMLTV (fed in 64 KB chunks to the streaming parsers)

| Parser | median ms | peak heap Δ MB | programmes | `&quot;&lt;&amp;` decoded | CDATA | verdict |
|---|---|---|---|---|---|---|
| txml/txml (DOM) | 150 | 123 | 38,555 | **no** (raw entities) | ok | needs its own entity decoder |
| saxes (stream) | 170 | 71 | 38,555 | yes | ok | archived |
| **htmlparser2** (stream, xmlMode) | **238** | **71** | 38,555 | yes | ok (`recognizeCDATA`) | **pick** |
| @iptv/xmltv (DOM) | 298 | 339 | 38,555 | **no** | **broken** (`"![CDATA[Raw…"`) | reject |
| sax (stream) | 476 | 103 | 38,555 | yes | ok | fallback (smaller, 2x slower) |
| fast-xml-parser 5 (DOM) | 610 | 303 | 38,555 | yes | ok | reject (heap) |
| epg-parser (xml-js DOM) | 1,194 | 393 | 38,555 | **no** | **desc lost** | reject |
| iptv-m3u-playlist-parser `parseXmltvPrograms` (fast-xml-parser **4.5.7**) | n/a | n/a | n/a | n/a | n/a | **throws "Entity expansion limit exceeded: 1001 > 1000"**, so a real EPG breaks it |

Malformed input (`bench/xml-bad.mjs`: an unescaped `&`, `&eacute;`, a control char):

- htmlparser2 and sax in loose mode both recover and keep every programme. htmlparser2 in xmlMode leaves `&eacute;` literal, which is correct XML behaviour.
- sax in strict mode reports an error. It recovers if you call `resume()` in `onerror`.

Real EPGs are often 50-300 MB, so only a streaming parser is viable on a TV: the DOM parsers peak at 3-5x the file size on the heap. Peers do the same: StreamVault uses XmlPullParser streaming + GZIPInputStream (`streamvault/data/src/main/java/com/streamvault/data/parser/XmltvParser.kt:45,98-99,552-580`), and OwnTV has `owntv_core/.../parser/XmltvParser.kt`.

### gzip in the browser and on TV

Engine versions come from the vendor pages, fetched 2026-11-28.

- Samsung Tizen (developer.samsung.com web-engine-specifications): 2020 M69, 2021 M76, 2022 M85, 2023 M94, 2024 M108, 2025 M120.
- LG webOS (webostv.developer.lge.com web-engine): webOS 5 C68, webOS 6 C79, 22 C87, 23 C94, 24 C108, 25 C120.

`DecompressionStream` shipped in Chrome 80, so it is **missing on Tizen 2020/2021 and webOS 5/6**. `TextDecoderStream` shipped in Chrome 71, so it is missing on Tizen 2020 and webOS 5: use `TextDecoder#decode(u8, {stream:true})` (Chrome 38), as the benchmark does. VIDAA engine versions are unpublished, so feature-detect there.

On RN, Expo docs state that `expo/fetch` gives a streaming `resp.body` on native, and that Hermes provides `TextDecoder` from SDK 58 / RN 0.88. Compression streams aren't documented for RN, so use fflate there.

| Pipeline on epg20.xml.gz (0.74 MB, 20.4 MB out) | median ms |
|---|---|
| gunzip only: pako `Inflate` | 46 |
| gunzip only: DecompressionStream (native) | 57 |
| gunzip only: fflate `Gunzip` | 64 |
| DecompressionStream → TextDecoder(stream) → saxes | 180 |
| fflate Gunzip (stream) → TextDecoder → saxes | 215 |
| fflate gunzipSync (whole buffer) → saxes | 262 |
| pako Inflate (stream) → saxes | 285 |

Sizes and stats:

| Package | gz | Latest | DL/wk | License |
|---|---|---|---|---|
| fflate `Gunzip` | 2,423 | 0.8.3, 2026-05-16 | 161M | MIT, 0 deps |
| pako `Inflate` | 10,047 | 3.0.3, 2026-10-26 | 190M | MIT AND Zlib |

**Recommendation (c): `htmlparser2` `Parser({ xmlMode: true, decodeEntities: true, recognizeCDATA: true })`**, fed from `fetch` → (gunzip) → `TextDecoder({stream:true})` → `parser.write()`, with the result written in batches to storage (g).

- Detect gzip by its magic bytes `1F 8B`, not by URL, as StreamVault does (`XmltvParser.kt:552-580`). An HTTP `Content-Encoding: gzip` response is decoded by the platform and needs no handling.
- gzip is picked per target build:
  - web: `DecompressionStream`, native and 0 kB
  - Tizen, webOS and RN: `fflate` `Gunzip`, 2.4 kB, lazy-loaded
  - VIDAA: runtime feature-detect
- If 22 kB gz is too much for the EPG plugin, `sax` costs 8 kB, is maintained and correct, and takes 2x the parse time. Keep the SAX-event adapter to one file so the two can be swapped.
- Rejected: `saxes` (archived), plus `@iptv/xmltv` and `epg-parser`, which decode wrongly or lose CDATA.

## (d) Metadata: TMDB, Cinemeta, IMDb ratings

| Package | Latest (date) | Cadence | DL/wk | License | Deps | gz | Format | Notes |
|---|---|---|---|---|---|---|---|---|
| tmdb-ts | 2.3.0 (2026-02-16) | 5/12mo | 3,464 | MIT | 0 | 5,547 | **CJS only** | Bearer header only (`dist/api.js:19`) plus a `Content-Type` header, so every call preflights. Accepts a custom fetch (`:10`). No AbortSignal. Good `.d.ts` types. |
| moviedb-promise | 4.0.8 (2026-01-29) | 1/12mo | 3,083 | MIT | 3 (axios, lodash, promise-throttle) | **51,728** | CJS | reject (size) |
| @lorenzopant/tmdb | 2.2.1 (2026-11-26) | **62/12mo** (churn) | 683 | MIT | 0 | 9,554 | ESM only | young (2025-06), type-safe |
| tmdb-kit | 1.3.0 (2026-10-26) | 8 total since 2026-06 | 23 | MIT | 0 | n/a | ESM | too new |

**Recommendation (d) for TMDB: plain `fetch`** in `@monktv/meta-tmdb`, using `import type { MovieDetails, TvShowDetails, … } from 'tmdb-ts'` for zero-runtime types. Endpoints:

- `/find/{imdb_id}?external_source=imdb_id`
- `/movie/{id}?append_to_response=credits,images,external_ids&language=it-IT&include_image_language=it,en,null`
- `/tv/{id}` and `/tv/{id}/season/{n}`
- `/search/movie|tv?query=&year=`
- images from `https://image.tmdb.org/t/p/w342|w780|original`

Authenticate with the `api_key` query param, which is TMDB-documented, so requests stay simple GETs with no preflight. That matters on TV, where every preflight costs a round trip. ARVIO does the same (`arvio/repo/app/src/main/kotlin/com/arflix/tv/data/repository/CatalogRepository.kt:1552`, base URL at `.../util/Constants.kt:41`).

Prefer the provider's own id when it has one. Xtream `get_vod_streams` items often carry a `tmdb` field, and `get_vod_info` carries `tmdb_id`. That skips the fuzzy title search entirely. StreamVault keeps a `tmdb_identity` table (`streamvault/data/src/main/java/com/streamvault/data/local/LegacyMigrationsV24To49.kt:586-591`).

**Cinemeta (no key)**, measured 2026-11-28:

- `GET https://v3-cinemeta.strem.io/meta/movie/tt0111161.json` returns `{meta:{…}}` with these keys: `id, imdb_id, moviedb_id (TMDB id), name, year, releaseInfo, released, imdbRating ("9.3", string), runtime ("142 min"), genres[], cast[], director[], writer[], country, awards, description, poster/background/logo (images.metahub.space), trailers[{source:YouTubeId,type}], trailerStreams, links[{name,category:'imdb'|'Genres'|'Cast'…,url}], popularities{moviedb,stremio,trakt}, behaviorHints, slug, type, videos`.
- For series, `videos[]` holds `{id:'tt0903747:1:1', season, episode/number, name, overview/description, released/firstAired, rating, thumbnail (episodes.metahub.space), tvdb_id}`. Series metas also include `status` and `tvdb_id`.
- Search: `GET /catalog/movie/top/search=shawshank.json` returns `{metas:[{id, imdb_id, type, name, releaseInfo, poster, background, …}]}`.
- Response headers: `Access-Control-Allow-Origin: *` and `Cache-Control: public, max-age=10800`.
- It has no localization: English titles and plots only.
- Usage in peers: ARVIO `arvio/repo/app/src/main/kotlin/com/arflix/tv/data/repository/MediaRepository.kt:590,748`, stremio-core `stremio-core/src/constants.rs:100`.

Cinemeta works as a no-key fallback, and as the IMDb-rating source alongside TMDB (`moviedb_id` maps directly to TMDB). It is a free community service with no SLA: cache aggressively and treat failures as non-fatal.

**IMDb ratings without a key:**

1. Cinemeta `imdbRating`, covered above.
2. The official IMDb non-commercial datasets (`title.ratings.tsv.gz`, daily): too large for a TV client, and the licence is non-commercial. Only usable in a server-side or offline build step.
3. OMDb needs a key.

TMDB `vote_average` is TMDB's own score, not IMDb's. Recommendation: show the TMDB score always and the IMDb score through Cinemeta when it is available.

## (e) Stalker / Ministra portal libraries (list only)

npm has no maintained Stalker client. Searches for "stalker iptv", "stalker portal", "ministra" and "mac portal iptv" turned up only `magcore-*` (Infomir MAG SDK app modules from 2022, not clients), `@alittlehuman/stalker-toolkit-update` (0.0.1, 2026-11, a probe tool) and unrelated packages. Nothing to adopt.

The reference implementation is StreamVault's `streamvault/data/src/main/java/com/streamvault/data/remote/stalker/OkHttpStalkerApiService.kt`, 4,811 lines with cookie jar and cookie-mode handling (`:73-99`, `:559`), backed by `StalkerRequestCoordinator.kt` and a replay test harness.

Platform constraint: browsers forbid setting the `Cookie` and `User-Agent` request headers, which Stalker needs for the `mac=` cookie and a MAG user-agent. So **the Stalker plugin is native-only (RN Android/iOS/tvOS)**. Document this as a browser limitation; don't work around it. Details are in `docs/research/stalker.md`.

## (f) Fuzzy / fast search on 50k names

| Package | Latest (date) | Cadence | DL/wk | License | gz |
|---|---|---|---|---|---|
| @leeoniya/ufuzzy | 1.0.19 (2025-08-22) | 0/12mo, repo pushed 2026-09 | 576k | MIT | **4,178** |
| minisearch | 7.2.0 (2025-09-16) | 0/12mo | 6.45M | MIT | 5,886 |
| fuse.js | 7.5.0 (2026-07-13) | 21/12mo | 19.75M | Apache-2.0 | 9,552 (basic 7,895) |
| flexsearch | 0.8.212 (2025-09-06) | 0/12mo | 1.24M | Apache-2.0 | 17,225 (the `exports` map exposes only the full bundle; light/compact builds are not exported) |

Benchmark: 50k names, 9 queries, 5 runs each (`bench/search-run.mjs`).

| Lib | build ms | heap MB | typical query ms | typo "cinma" | diacritics "acao" → "Ação" |
|---|---|---|---|---|---|
| **uFuzzy** (`intraMode:1`, latinized haystack) | 15 | ~4 (just the string array) | 1.3-3.9 (8 for "movie 3000") | hit | hit |
| minisearch (prefix + fuzzy 0.2, AND, folding processTerm) | 157 | 41 | 1.4-10 | hit | hit |
| flexsearch Index (forward, Normalize) | 338 | 28 | 0-2.8 | **0 hits** | hit |
| fuse.js | 8 | 4 | **52-145** | hit | **0 hits** for "acao" |

**Recommendation (f): `@leeoniya/ufuzzy`.** It has no index to build or persist, which matters on a TV, where a 41 MB index (minisearch) competes with the video decoder for RAM. It is typo-tolerant, small, and built by the author of uPlot.

- Search per section (live, movies or series) on a latinized, lower-cased name array kept next to the catalog chunks. Debounce input by about 150 ms on TV.
- On RN native, SQLite FTS (expo-sqlite `enableFTS`) is an alternative for prefix and token search. Peers use FTS4 with unicode61 (`owntv_core/core/src/main/java/tv/own/owntv/core/database/entity/FtsEntities.kt:18`, `streamvault/data/src/main/java/com/streamvault/data/local/entity/Entities.kt:506-508`).
- uFuzzy stays the single cross-platform choice.

## (g) Storage for big catalogs

| Package | Latest (date) | Cadence | DL/wk | License | gz / size | Platforms | Notes |
|---|---|---|---|---|---|---|---|
| idb | 8.0.4 (2026-10-06) | 1/12mo, repo pushed 2026-10 | 36.4M | ISC | **1,354** | every IndexedDB engine (Chrome 68 ok) | promise wrapper, no abstraction cost |
| dexie | 4.4.7 (2026-10-19) | 13/12mo | 3.58M | Apache-2.0 | 32,757 | IndexedDB | rich querying and liveQuery; not faster for bulk work (below) |
| expo-sqlite | 58.0.18 (2026-11-17) | 123/12mo (tracks the Expo SDK) | 3.21M | MIT | native module | Android, iOS, tvOS; **web: wasm (expo/wa-sqlite) + `SharedArrayBuffer`, which needs COOP/COEP headers, and no FTS without a custom wasm build** (Expo docs, Context7 `/websites/expo_dev_versions`) | `enableFTS` config plugin is native only |
| @op-engineering/op-sqlite | 19.0.6 (2026-11-23) | 60/12mo | 594k | MIT | native (JSI) | iOS, Android, macOS; **web: async-only via `@sqlite.org/sqlite-wasm` worker + OPFS, COOP `same-origin` + COEP `require-corp`, and "If OPFS is unavailable, openAsync() throws"** (op-sqlite docs) | FTS5 is a build flag |
| react-native-mmkv | 4.3.2 (2026-06-22) | 7/12mo | 2.34M | MIT | native (Nitro) | v4 is a Nitro Module, needs RN ≥ 0.76; web uses `localStorage` (about 5 MB, falls back to in-memory) | settings and small KV only |
| @sqlite.org/sqlite-wasm | 3.54.1-build1 (2026-10-19) | 13/12mo | 1.42M | Apache-2.0 | about 1 MB wasm | persistence needs OPFS (Chrome 86+; the sync access-handle pool needs Chrome 102+) | not usable on Tizen ≤ 2023 or webOS ≤ 23 |
| @journeyapps/wa-sqlite | 2.0.10 (2026-10-27) | 27/12mo | 411k | license field empty | wasm | the IDB VFS works without OPFS but needs the Asyncify build | licence unclear, heavy, slower than IndexedDB |

IndexedDB measured in Playwright, 50,000 movie rows of about 200 B each (`web/idbbench.mjs`):

| Engine | idb 1 record/row write | dexie bulkPut | read all (idb / dexie) | index query, 167 rows | **idb chunked columnar: 50 records × 1,000 rows, write / read all** |
|---|---|---|---|---|---|
| Chromium 159 | 848-856 ms | 989-996 ms | 900 / 864 ms | 3.7-8 ms | **7-12 / 8-9 ms** |
| Firefox 159 | 2,393-2,672 ms | 2,645 ms | 156-194 / 155-167 ms | 6-16 ms | **18-19 / 24-28 ms** |
| WebKit 27.2 | 1,323-1,357 ms | 1,193-1,199 ms | 90 / 90 ms | 2-5 ms | **18-32 / 8-11 ms** |

The cost of IndexedDB is per record, not per byte. Storing each section as columnar chunks (arrays of ids, names, logos, groups, and so on, 1,000 rows per record) is 70-100x faster to write. It also maps directly onto virtualized grids (one chunk per page) and onto the uFuzzy haystack (the names column).

Dexie's indexes and queries are not needed for this access pattern, and it costs 31 kB more. Keep IndexedDB for the bulk catalog and EPG, and use small per-row stores only for user state (favourites, progress).

**Recommendation (g):**

- **Web, Tizen, webOS, VIDAA and RN Web: `idb`** with a `CatalogStore` interface defined in core and implemented as chunked columnar records. EPG is stored per channel per day. On TV, keep fetch → parse → write batches in a single pass so the whole catalog is never held in memory.
- **RN native: `expo-sqlite`**. It is maintained by Expo and fits the `expo/fetch` streaming we need for (c). Native FTS comes through `enableFTS`. Use `op-sqlite` for a bare RN app or if JSI throughput becomes the bottleneck.
- Use SQLite only on native. Its web paths (wasm + COOP/COEP or OPFS) don't run on 2020-2023 TVs, and COOP/COEP headers can't be set on a packaged `file:` app.
- `react-native-mmkv` is for settings only.

## Bundle impact per target (gz, recommended set)

| Target | Data-layer libraries | approx gz |
|---|---|---|
| web | own M3U (~1 kB) + own Xtream (~1.5 kB) + htmlparser2 (22 kB, lazy, EPG only) + native DecompressionStream (0) + uFuzzy (4.2 kB) + idb (1.4 kB) | ~8 kB eager + 22 kB lazy |
| Tizen / webOS | same + fflate Gunzip (2.4 kB, lazy) | ~8 kB + 24.4 kB lazy |
| RN native | own M3U + Xtream + htmlparser2 + fflate + uFuzzy + expo-sqlite (native) | JS ~31 kB |
| Stalker plugin | native only (RN) | own code |

## Open points

1. Should M3U (a) and Xtream (b) be in-house code? Judges should rule against the "battle-tested libs only" rule. The evidence above shows that the libraries fail on correctness, which is the stricter criterion.
2. Is 22 kB gz for htmlparser2 acceptable in the EPG plugin, or should it be sax (8 kB, 2x slower)?
3. On real Tizen 2020 and webOS 5 hardware, re-run `bench/*` on the device (IndexedDB chunk writes, the htmlparser2 parse rate, uFuzzy query latency) before freezing budgets. The desktop-to-TV factor is unmeasured.
