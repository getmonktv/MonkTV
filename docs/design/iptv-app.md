# DESIGN: @monktv sources, metadata, catalog store and the IPTV app

Date: 2026-11-28. Lead-architect synthesis of `R-arvio.md`, `R-iptvapps.md`, `R-stalker.md`, `R-libs.md`, `R-stack.md`,
`R-srt.md` and `R-data.md` (private, not in this repository), plus the player (`docs/player.md`, `docs/decisions.md`,
`packages/player-core/src/types.ts`). Peer paths are cited as in the reports; `peers/` = the read-only clones in the scratchpad.
Abbreviations: `IR` = `peers/arvio/repo/app/src/main/kotlin/com/arflix/tv/data/repository/IptvRepository.kt`,
`AW/` = `peers/arvio/repo/web/`, `SVd/` = `peers/streamvault/domain/src/main/java/com/streamvault/domain/`,
`OC/` = `peers/owntv_core/core/src/main/java/tv/own/owntv/core/`, `OA/` = `peers/owntv/app/src/main/java/tv/own/owntv/`,
`A/` = `peers/arvio/repo/app/src/main/kotlin/com/arflix/tv/`, `SV/` = `peers/streamvault/data/src/main/java/com/streamvault/data/`,
`SVp/` = `peers/streamvault/feature/playback/src/main/java/com/streamvault/feature/playback/player/`.
No credentials, hosts or provider data appear here.

**Status: final after judge round 3** (five design judges, four SRT judges; §10 lists every must-change and how it was handled,
`docs/reviews/review-03.md` is the Italian summary). Changes from the draft are integrated in place, not appended.

**Platform support statement.** RNW 0.21 documents Chrome/Edge 96+, Firefox 94+, Safari 15.1+. Tizen 2020-2023 (Chromium 69-94)
and webOS 5-23 (Chromium 68-94) are **below that floor** and run only through `@vitejs/plugin-legacy` core-js polyfills. The tizen,
webos and vidaa builds are therefore **"best effort, not supported"** until the device gate (R-stack §6, §7.5 here) passes on real
sets; plan B is Lightning 3 + Solid, which means a second UI codebase, so every package and `apps/iptv/app/src/data` stays UI-agnostic.

## 0. Decisions in one table

| Topic | Decision | Evidence |
|---|---|---|
| Catalog model | **Provider-first** (TiviMate/OwnTV), not TMDB-first (ARVIO). Every provider item is shown with provider art; metadata is enrichment, fetched lazily for the focused/opened item only | ARVIO drops unmatched items and resolves only 500 for one Home row (R-arvio §2, `A/data/repository/MediaRepository.kt:2169-2240`) |
| Plugin shape | Static npm packages imported per build through `#app-plugins`; **no runtime-loaded JS** | Nuvio ships stubs in store builds (`nuvio/composeApp/build.gradle.kts:257-297`); player presets do the same (docs/decisions.md "Requisito trasversale") |
| Hot data | One **columnar snapshot** per source (typed arrays + string blobs), ~4 MB for 9k/31k/7.5k, persisted as ArrayBuffers, so cold start needs no JSON.parse. Columns are tagged **hot** (loaded at start) or **cold** (read per item: play URL, extras) | R-data §8 (24.3 MB raw objects → 3.8 MB columnar) |
| Cold data | Plot, cast, backdrops, episodes, EPG `desc`: lazy, per item, TTL cache | R-data §6, §8; `get_series_info` on demand in every peer |
| Ingest | **Bounded**: byte-counted body; under a per-DeviceClass cap `JSON.parse`, above it `@streamparser/json@0.0.26` (`paths:['$.*']`); per-category fallback; admission caps per kind; batches of ≤1,000 rows; one classic data worker on web/TV; M3U and XMLTV always streamed | §2.8; StreamVault `OkHttpXtreamApiService.kt:62-66,545`; OwnTV `OC/parser/XtreamClient.kt:113-117`; perf judge bench (181-218 ms / 12.1 MB) |
| get.php | Detect (pure) → Stalker-shape check (StreamVault conjunction) → **one** `player_api.php` probe → typed Xtream source with the M3U URL kept as fallback in the credential record; same `SourceId` and ItemKeys in both modes | ARVIO `IR:1866-1932, 5328-5359`; OwnTV `OC/setup/SourceImporter.kt:253-287`; StreamVault `SVd/usecase/ValidateAndAddProvider.kt:555-570` |
| Own code vs libs | M3U tokenizer, Xtream client, Stalker client, TMDB/Cinemeta clients are **own thin integration code** (judges' ruling J1: approved, with the edge corpus, every-byte-offset chunk tests, and wire types checked against `@iptv/xtream-api`/`tmdb-ts` as devDependencies only); XMLTV = `htmlparser2@12.0.0` behind a one-file SAX adapter (J2), gzip = `fflate@0.8.3` (TV/RN) or native `DecompressionStream`, big JSON = `@streamparser/json@0.0.26`, search = `@leeoniya/ufuzzy@1.0.19`, IDB = `idb@8.0.4`, native DB = `expo-sqlite@58.0.17`, SRT = `subsrt-ts@2.1.3` (J3, §1.5) | R-libs summary table; R-srt; §10 |
| Thread split | Worker side: `SyncSession`s, parsers, packing, IDB writes, EPG ingest, search haystack. UI side: source descriptors, pure `PlayResolver`s (play URLs, `refresh`), player | §2.3, §2.7 |
| Provider etiquette | Per host 1 background + 1 foreground API request in flight, 250 ms spacing, cooldowns; stream leases ≤ `max_connections`; combined streams + API ≤ `max_connections` (§2.4); zap debounce 500 ms within 1.5 s; background sync pauses while playing or hidden | `A/data/repository/IptvGuideRequestBudget.kt:11-52`, `A/network/IptvPlaybackConnections.kt:203-260`, `OA/features/live/ZapTuneDelay.kt:3-34` |
| Stalker | Plugin built **only for RN native builds** (forbidden headers); its tiny `./descriptor` ships everywhere so web/TV can recognise the input and say "needs the Android/iOS app" | R-stalker §0, §3 |
| UI stack | Expo 58 + react-native-tvos 0.88.1-0 (native, phase 2); RNW 0.21.4 + Vite 7.3.8 + plugin-legacy 7.2.1 (web/TV, TV best effort); Legend List; norigin on web | R-stack §0; banner above |
| Web and http providers | No proxy, no http-hosted origin (recommended answer to U3: no). Https web build reaches only https+CORS providers; http-only providers are pointed to the native app | R-stalker §3.1; `peers/vibo/webplayer.html:84` shows the cost of the http origin |

---

## 1. Packages

All new packages live in `packages/<dir>` (existing glob `packages/*`), version `0.1.0`, MIT.
Names: player add-ons keep the `@monktv/player-*` prefix; the data layer uses `@monktv/source-*`, `@monktv/epg-*`,
`@monktv/meta-*`, `@monktv/catalog-store`. The reports' working names `@monktv/iptv-source-*` are replaced by these.

### 1.1 Package list

| Package (dir) | Purpose (one line) | Runtime deps | Targets | When |
|---|---|---|---|---|
| `@monktv/player-core` (core) | existing: player types, caps, errors, redaction | none | all | exists |
| `@monktv/player-web` (web) | existing: `createPlayer` for `<video>`, engines, presets | lazy peers | web, Electron, Tizen, webOS, VIDAA | exists |
| `@monktv/player-subs-ass` (subs-ass) | existing: JASSUB renderer | jassub | web, Electron | exists |
| `@monktv/player-subs-srt` (subs-srt) | SRT → WebVTT converter (`srtToVtt`), lazy-loaded, output goes through the existing `<track>` path; ASS-as-text via `ass-compiler` is a separate later decision | `subsrt-ts@2.1.3` exact (lazy) | web non-Shaka engines, TV, iOS/tvOS | package **tonight** (standalone, no core change); wiring into the player waits for U1 (§1.5) |
| `@monktv/source-core` (source-core) | domain model, plugin contracts (descriptor / SyncSession / PlayResolver / SubtitleProvider), `HttpClient` with per-host lanes + budget + connection guard, `names`, `detectInput`, `SourceRecord` orchestration, bounded JSON reader, row schema; `./testing` = plugin conformance kit | none (`@monktv/player-core` as **peerDependency**: types plus `redactUrl`/`redactHeaders`); `./json-stream` → `@streamparser/json@0.0.26` (lazy) | all | **tonight** |
| `@monktv/source-m3u` (source-m3u) | streaming M3U/M3U_plus tokenizer (single pass, all kinds), `#EXTVLCOPT`/`#KODIPROP`/`url\|Header=`, `catchup*`, `tvg-shift`, `tvg-rec`, `timeshift`, `tvg-chno`, Xtream-shaped URL → numeric rid + credential-free template; `./descriptor` | source-core (peer) | all | **tonight** |
| `@monktv/source-xtream` (source-xtream) | thin `player_api.php` client, normalizers, bounded list ingest with per-category fallback, play/catch-up resolver, get.php upgrade, `get_simple_data_table`; `./descriptor`, `./resolver` | source-core (peer) | all | **tonight** |
| `@monktv/source-stalker` (source-stalker) | Ministra/Stalker portal client (handshake, get_profile, create_link, paging, EPG) | source-core (peer) | root: RN native only; `./descriptor`: all builds | package dir **tonight with `./descriptor` only** (detect + form, so web/TV can explain the limitation); client in phase 2 |
| `@monktv/epg-xmltv` (epg-xmltv) | streaming XMLTV ingest with owned-channel filter, gzip sniff, caps, dedupe/overlap pass, EPG name matcher | source-core (peer), `htmlparser2@12.0.0` behind `src/sax.ts`; subpath `./gunzip` → `fflate@0.8.3` | all | **tonight** (package); Guide screen is stretch (§8) |
| `@monktv/meta-core` (meta-core) | metadata provider contract, match scoring (title+year), merge policy, image sizing per device class, cache keys/TTLs, `SubtitleProvider` contract | source-core (peer; types + `names`) | all | **tonight** (package); UI enrichment is stretch |
| `@monktv/meta-tmdb` (meta-tmdb) | TMDB v3 over plain fetch with the user's key (`api_key` param, no preflight) | meta-core (peer) | all | **tonight** (tested against the mock) |
| `@monktv/meta-cinemeta` (meta-cinemeta) | keyless Cinemeta client: IMDb rating, cast, logo, episodes; English only; **opt-in** toggle with disclosure | meta-core (peer) | all | **tonight** |
| `@monktv/catalog-store` (catalog-store) | columnar snapshot builder/reader (hot/cold columns, gen + format versions), sort orders, CSR categories, group representatives, uFuzzy search, EPG arrays, episode tables, detail/meta/user caches; subpaths `./idb`, `./sqlite`, `./memory` | source-core (peer), `@leeoniya/ufuzzy@1.0.19`; `./idb` → `idb@8.0.4`; `./sqlite` → peer `expo-sqlite` | all (backend per platform) | **tonight**: core + `./memory` + `./idb`; `./sqlite` later |
| `@monktv/stremio-addon` (stremio-addon) | Stremio add-on protocol client, not a source: manifests, catalogues and direct http(s) streams of add-ons the user installs (docs/decisions.md, "Add-on") | source-core, player-core (peers) | all (CORS per add-on); UI thread only | done 2026-11-30 (catalogues not used yet) |
| `@monktv/subs-opensubtitles` | `SubtitleProvider` plugin (REST, user key; requests `sub_format=webvtt`, id lookups before moviehash) | meta-core types | all | later |
| `@monktv/debrid-*` (realdebrid, …) | debrid link resolvers for add-on streams | source-core | all | later |
| `@monktv/meta-mdblist`, `@monktv/meta-trakt` | extra ratings (user key); scrobble/continue-watching sync | meta-core | all | later |
| `@monktv/player-native` + `@monktv/player-react` | RN player (react-native-video/Media3/AVPlayer) and a shared `<PlayerView>` | player-core | native / all | later (phase 2, P4 in DECISIONI); until then the app owns a `PlayerView.{web,native}.tsx` seam |
| ui-kit | **not a package**: app-internal `ui/` until a second app exists | | | n/a |

Why `names` sits in source-core and not meta-core: the same cleaner is needed **at ingest** (version grouping of VOD,
live variant grouping, separator rows, EPG name matching) and by metadata matching. Putting it in meta-core would make every
source depend on the metadata layer. meta-core imports it and adds the scoring; the user's "meta-core does cleaning" goal is
kept at the API level (`@monktv/meta-core` re-exports `cleanTitle`).

### 1.2 Dependency graph (runtime edges; `-.->` = type-only or lazy)

```
@monktv/player-core <-.- @monktv/source-core (peer) <── @monktv/source-m3u      (./descriptor, root)
       ^               ^  ^  ^  ^ ^  -.-> @streamparser/json (./json-stream, lazy)
       |               |  |  |  | └──── @monktv/source-xtream                (./descriptor, ./resolver, root)
       |               |  |  |  └────── @monktv/source-stalker               (./descriptor everywhere; root native only, phase 2)
@monktv/player-web        |  |  └───────── @monktv/epg-xmltv ── htmlparser2 (+ -.-> fflate via ./gunzip)
       ^               |  └──────────── @monktv/catalog-store ── ufuzzy (+ ./idb -> idb, ./sqlite -.-> expo-sqlite)
@monktv/player-subs-srt   └─────────────── @monktv/meta-core (peer) <── @monktv/meta-tmdb, @monktv/meta-cinemeta
  -.-> subsrt-ts (lazy)
apps/iptv/app ── UI thread: '#app-plugins/ui' (descriptors, resolvers, meta entries) + '#monktv-preset'
             └─ worker:    '#app-plugins/worker' (source root entries, store, epg addon via importScripts)
```

Rules: no package imports another **plugin** at runtime (sources never import meta; meta never imports a source); **type-only
imports of contract packages** (`source-core`, `meta-core`, `player-core`) are allowed; the app wires them. Contract packages are
`peerDependencies` of every plugin (plus `devDependencies` for tests), so pnpm never installs two copies; `@monktv/player-core` is a
peer of `source-core` because its `.d.ts` reference `PlayerSource`.
`@monktv/source-core` and `@monktv/meta-core` have zero runtime dependencies on their root entries and no DOM lib (host types are
structural: `FetchLike`, `ByteReaderLike`, `AbortSignalLike`), exactly like `@monktv/player-core` (docs/decisions.md P1).
Each source plugin exposes `./descriptor` (pure: id, label, `detect`, input/settings schema, `secrets`, `needs`; ≤ 1 kB gz, no deps)
which **every** build may import, `./resolver` (UI-thread `PlayResolver`) and the root entry (sync client, worker side), which only
capable builds import.

### 1.3 Package conventions (unchanged from the player)

- `"type":"module"`, `"sideEffects": false`, `exports` with `types`+`import` per subpath, `./package.json` exported; `files: [dist, LICENSE, THIRD_PARTY_NOTICES, README.md]`.
- tsdown `format ['esm']`, `target ['es2017','chrome68','safari15']`, `platform 'neutral'`, `dts: true` (copy `packages/player-core/tsdown.config.ts`).
- `pnpm notices` generates `THIRD_PARTY_NOTICES` (htmlparser2 brings BSD-2-Clause `entities`/`domhandler`/`domutils`/`domelementtype`; idb is ISC; all others MIT); each app target gets notices from its sourcemaps (`scripts/notices.mjs --bundle`).
- Checks join `pnpm check`: publint + attw `esm-only`, `tests/exports.mjs` (new rows), `tests/node-import.mjs` (every entry imports in plain Node except `./sqlite`), `tests/no-peer-imports.mjs` (roots of source-core/meta-core/catalog-store never import `idb`, `expo-sqlite`, `fflate`, `htmlparser2`), es-check `es2017 --module --checkFeatures --ignore DynamicImport` on every dist, `eslint-plugin-compat` with the existing browserslist.
- APIs our code must not use unguarded (Chrome 68 floor): `TextDecoderStream` (71), `DecompressionStream` (80), `Array.prototype.flat` (69), `globalThis` (71), `Object.fromEntries` / `String.prototype.matchAll` (73), `Promise.allSettled` (76), `String.prototype.replaceAll` (85), `AbortSignal.timeout` (103), `structuredClone`, module workers (80). Use `TextDecoder#decode(u8,{stream:true})` and manual `getReader()` loops (R-libs (c)).
- size-limit entries (gzip, excluding listed deps) are **report-only for the first build** and frozen afterwards (+10 % headroom over
  the first measurement): targets source-core ≤ 5 kB, each `./descriptor` ≤ 1 kB, source-m3u ≤ 2.5 kB, source-xtream ≤ 3.5 kB,
  epg-xmltv ≤ 3 kB (excl. htmlparser2), meta-core ≤ 3 kB, meta-tmdb ≤ 2.5 kB, meta-cinemeta ≤ 1.5 kB, catalog-store ≤ 7 kB (excl. ufuzzy),
  `./idb` ≤ 1.5 kB (excl. idb), player-subs-srt lazy chunk incl. subsrt-ts ≤ 6 kB (hard limit, measured 5.2 kB).
- Maintenance gate, one rule for every third-party library (judges' round 3): a human-authored fix within 12 months **and** a release
  within 24 months, ≥ 1 maintainer active, license MIT/ISC/BSD/Apache, no install scripts. Re-checked on every bump; exact pins.

### 1.4 What each build contains

| Build | Sources | EPG / gzip | Meta | Store backend | Subs | Player |
|---|---|---|---|---|---|---|
| Android phone, Android TV / Fire OS | m3u, xtream, stalker (phase 2) | epg-xmltv + fflate | tmdb, cinemeta | `./sqlite` | none (Media3 parses SRT natively, R-srt §12) | react-native-video (phase 2) |
| iOS, tvOS | m3u, xtream, stalker (phase 2) | epg-xmltv + fflate | tmdb, cinemeta | `./sqlite` | subs-srt (iOS takes VTT only) | react-native-video (phase 2) |
| Web (browsers); Electron only if U4 = yes | m3u, xtream (+ stalker descriptor) | epg-xmltv; `DecompressionStream` with feature-detected lazy fflate fallback (Safari < 16.4) | tmdb, cinemeta | `./idb` | subs-srt, subs-ass (lazy) | `presets/web` |
| Tizen 2020+, webOS 5+ (best effort) | m3u, xtream (+ stalker descriptor) | epg-xmltv + fflate (lazy, `importScripts` in the worker) | tmdb, cinemeta | `./idb` | subs-srt | `presets/tizen` / `presets/webos` |
| VIDAA (best effort) | m3u, xtream (+ stalker descriptor) | feature-detect | tmdb, cinemeta | `./idb` | subs-srt | `presets/web` (no caps/vidaa yet) |

Never in web/TV: the source-stalker root entry (its `./descriptor` is allowed), expo-*, react-navigation, `./sqlite`. Never in any UI-thread bundle: source plugin root entries, htmlparser2, fflate, `@streamparser/json` (worker only). Never in TV: shaka, subs-ass/jassub, features/pip|airplay.
Enforced by the sourcemap allow/deny test extended to app targets (§7.6).


### 1.5 SRT plugin (judges' verdict J3: option B, 4 of 4)

`@monktv/player-subs-srt` exports `srtToVtt(input: string | Uint8Array, o?: { encoding?: string }): { vtt: string; cues: number;
expected: number; warnings: SubtitleWarning[] }` and `loadSrtConverter()` (the lazy `import('subsrt-ts')`). Steps, all integration code:
1. Decode: UTF-8 BOM (EF BB BF) / UTF-16 BOM (FF FE, FE FF) sniff, else `new TextDecoder(o.encoding ?? 'utf-8')` (strips BOM);
   an unsupported label → typed `UNSUPPORTED_SUBTITLE_FORMAT` with `params.reason:'encoding'`, never mojibake.
2. Normalize: `\r\n?` → `\n`, strip **trailing** horizontal whitespace (space, tab, NBSP) per line. This is decoding-layer
   normalization (trailing whitespace carries no meaning in SRT); structure is never repaired (no inserted indexes or blank lines).
3. `subsrt.parse(text, { format: 'srt' })` via the documented default import only (no deep `dist/format/srt.js`).
4. Build VTT from `caption.content` (never the tag-stripped `.text`); replace `-->` inside cue text with `→`; strip `{\…}` ASS override
   tags; collapse internal blank lines; `subsrt.build(caps, { format: 'vtt' })`.
5. Drop guard: `expected` = count of lines matching the SRT timing pattern; if `cues === 0` and `expected > 0` → reject with
   `UNSUPPORTED_SUBTITLE_FORMAT` (`params.reason:'parse'`); if `cues < 0.9 × expected` → non-fatal warning with the dropped count.
Used only where no native SRT path exists: not with Shaka (`text/srt` native) and not on Android/Media3. Without the plugin the
behaviour stays docs/decisions.md Q2 (WebVTT only, `UNSUPPORTED_SUBTITLE_FORMAT`). The player hook (`subtitleConverters`) is U1; until the user
answers, the app may call `srtToVtt` itself and pass `{ content: vtt, format: 'vtt' }`, which uses only today's public API.
Known silent losses (missing index, > 99 h, coordinate suffix, missing blank line, leading space before the index) are documented in
README limitations and reported upstream, never patched. `matchAll` (ES2020) sits in subsrt-ts's unused VTT parser: kept via the TV
legacy core-js polyfill and checked by es-check on the chunk. Parse+build of 10k cues is measured at 6x and on the device gate; above
300 ms it moves to the data worker.

---

## 2. Domain model and plugin contracts (TypeScript sketch)

Design rules for performance: ids are small and stable; lists are never arrays of objects in UI state; plugins emit
**batches** that the store packs into columns; anything not needed to draw a list cell is cold and lazy.
**Credentials never enter a snapshot chunk**: Xtream play URLs are built at play time from `{base, user, pass}` held in the
credential record; M3U play URLs are stored (cold column, §2.2), and any credential-bearing part (an Xtream-shaped path, userinfo,
or a `user|username|pass|password|token` query value) is replaced by a credential-free template whose secret part lives in the
credential record (`expo-secure-store` on native, the same IDB `secrets` store as the password on web/TV).

### 2.1 Identity, hot rows, cold details

```ts
// @monktv/source-core
import type { PlayerSource, AbortSignalLike, SubtitleInput } from '@monktv/player-core';   // peerDependency (types + redactUrl at runtime)
export const SOURCE_API_VERSION = 1 as const;

export type MediaKind = 'live' | 'movie' | 'series';
export type SourceId = string;          // random 'src_' + 12 base36 chars at add time; never derived from credentials
/** Numeric whenever the provider has ids. M3U: id parsed from an Xtream-shaped URL (/live|movie|series/U/P/ID.ext or
 *  the short /U/P/ID form, 100 % agreement in R-data §2) → else tvg-id → else FNV-1a of the credential-stripped URL;
 *  `#n` only breaks ties between identical keys. Same rule in Xtream and M3U mode, so ItemKeys survive the fallback.
 *  Known limit: an M3U carries episode ids but no series_id, so series-level keys (series favorites) differ in degraded
 *  mode (rid = FNV-1a of the cleaned series name); episode keys and progress still match. Documented. */
export type RemoteId = number | string;
export interface ItemRef { source: SourceId; kind: MediaKind; rid: RemoteId }
export type ItemKey = `${SourceId}|${MediaKind}|${string}`;          // favorites, history, progress, match cache
export interface EpisodeRef extends ItemRef { kind: 'series'; episode: RemoteId }
export type EpisodeKey = `${ItemKey}|e|${string}`;                    // episode progress, watched marks

export const RowFlag = { separator: 1, adult: 2, radio: 4, archive: 8, hasExtras: 16, noEpg: 32, hasLocator: 64 } as const;
export const Ext = { none: 0, ts: 1, m3u8: 2, mp4: 3, mkv: 4, avi: 5, other: 15 } as const; // 4-bit enum

export interface Category { rid: string; name: string; order: number; adult?: boolean }

/** Where an M3U entry plays. Xtream rows need none (kind + rid + ext suffice). */
export type Locator =
  | { k: 'tpl'; tpl: number; id: number; ext: number }   // tpl → UrlTemplate declared in SyncReport.templates
  | { k: 'url'; url: string };                            // stored prefix-compressed; secret prefixes go to the credential record
export interface UrlTemplate { id: number; pattern: string /* '{base}/live/{u}/{p}/{id}.{ext}' | '{base}/{u}/{p}/{id}' */;
                               base: string; secret: 'xtream-pair';   // u/p resolved from the credential record at play time
                               pair?: { u: string; p: string } }      // only in the SyncReport handed to the app, which moves it to the
                                                                      // credential record and strips it before the template is persisted

/** Hot rows: only what a list cell, sort, filter, group or link needs. Emitted in batches of <= 1000. */
export interface LiveRow   { rid: RemoteId; name: string; cats: readonly number[]; num?: number; logo?: string;
                             epgId?: string; epgShiftMin?: number /* tvg-shift */; archiveDays?: number /* tv_archive_duration | catchup-days | tvg-rec */;
                             flags?: number; ext?: number; loc?: Locator }
export interface MovieRow  { rid: RemoteId; name: string; cats: readonly number[]; poster?: string; year?: number;
                             rating10?: number; tmdb?: number; imdb?: string; added?: number; ext?: number; flags?: number; loc?: Locator }
export interface SeriesRow { rid: RemoteId; name: string; cats: readonly number[]; cover?: string; year?: number;
                             rating10?: number; tmdb?: number; imdb?: string; updated?: number; flags?: number }
/** m3u-only mode: episodes go to cold per-series chunks, never into the hot snapshot. */
export interface EpisodeRow { series: RemoteId; rid: RemoteId; season: number; ep: number; title?: string; ext?: number; loc: Locator }
export type RowOf<K extends MediaKind> = K extends 'live' ? LiveRow : K extends 'movie' ? MovieRow : SeriesRow;
/** Per-entry play extras (M3U headers, catchup-source, KODIPROP). Side table, only when present. */
export interface PlayExtras { headers?: Record<string, string>; userAgent?: string; catchup?: CatchupSpec; drm?: unknown }
export interface CatchupSpec { type: 'xtream' | 'default' | 'append' | 'shift' | 'flussonic'; days: number; source?: string; correctionMin?: number }

/** Cold: fetched on the detail screen, cached with TTL. */
export interface MovieDetail  { ref: ItemRef; plot?: string; cast?: string[]; director?: string; genres?: string[];
                                runtimeSec?: number; backdrops?: string[]; trailerYt?: string; tmdb?: number; released?: string;
                                bitrateKbps?: number; containerExt?: number }
export interface Season  { n: number; name?: string; cover?: string; airDate?: string; count: number }
export interface Episode { rid: RemoteId; season: number; ep: number; title?: string; ext?: number;
                           durationSec?: number; airDate?: string; still?: string; plot?: string }   // ~100 B each (R-data §8)
export interface SeriesDetail { ref: ItemRef; plot?: string; cast?: string[]; genres?: string[]; backdrops?: string[];
                                tmdb?: number; seasons: Season[]; episodes: Episode[] } // seasons derived from episode keys when seasons[] is empty (R-data §6)
export interface EpgProgram { ch: string /* normalized id: trim+lowercase */; start: number; stop: number /* UTC epoch s */;
                              title: string; desc?: string /* cold: stored apart, never in EpgWindow */ }
```

Normalization lives in the source plugin, never in the UI: Xtream mixes strings and numbers for `tmdb`,
`category_id`, `rating`, `tv_archive_duration`, `added` (R-data §3); `"0"`/`""`/`null` → undefined; junk extensions
(`.null]`, `.jpg`) → `Ext.other`; separator channels (`---Top Italia---`, 161 rows) → `RowFlag.separator`;
the VOD list's one-row-per-(stream,category) → one row with all `cats` (R-data §2). Plugins emit **raw** names; cleaning and
grouping are a store pass after the first commit (§2.7).

**Watch progress.** `user.progress[EpisodeKey | ItemKey] = { pos, dur, at }`, written every 10 s while playing, on pause, stop,
background and zap. Watched = `pos ≥ 0.9 × dur` or `dur − pos < 120 s`; resume prompt when `60 s < pos` and not watched.
Next episode = next `(season, ep)` in `SeriesDetail.episodes` order; "Continue watching" shows, per series, the first unwatched
episode after the most recent progress. Auto-next: 10 s countdown overlay at the end (stretch, §8). Season "mark watched" writes
`watched` marks for every `EpisodeKey` of the season.

### 2.2 Columnar snapshot (catalog-store)

```ts
// @monktv/catalog-store — one Snapshot per source; generations swap atomically after a full commit
export const SNAPSHOT_FORMAT = 1;      // bump = discard + resync; user state has its own USER_FORMAT with migrations
export interface Section {
  readonly kind: MediaKind; readonly count: number; readonly categories: readonly Category[];
  // HOT: read at start (UI reads them directly from IDB, §5.8)
  name(i: number): string;                // UTF-8 blob + Uint32 offsets, decoded per cell (small LRU)
  icon(i: number): string | undefined;    // Uint16 prefix-table id + suffix (631/215/74 prefixes measured)
  readonly flags: Uint8Array; readonly ext: Uint8Array; readonly num?: Uint32Array;
  members(cat: number): Uint32Array;      // CSR view, provider order
  reps(cat: number): Uint32Array;         // one representative per version group, provider order (grids); = members until gen x.1
  order(sort: 'provider' | 'name' | 'added' | 'rating', cat?: number): Uint32Array; // 'name' exists from gen x.1
  // WARM: read after first focus
  readonly year?: Uint16Array; readonly rating10?: Uint8Array; readonly tmdb?: Uint32Array; readonly added?: Uint32Array;
  readonly archiveDays?: Uint8Array;
  readonly epgIdx?: Uint16Array | Uint32Array;  // width chosen at pack time (> 65,534 epg ids → Uint32), sentinel = max value
  readonly group?: Uint32Array;           // gen x.1: version group (movies: tmdb AND cleaned title agree) / live variant group
  // COLD: read per item, async (worker side)
  rid(i: number): RemoteId;               // Int32Array, or Float64Array when an id ≥ 2^31 appears, or a string table
  locator(i: number): Promise<Locator | undefined>;
  extras(i: number): Promise<PlayExtras | undefined>;
}
export interface Manifest { format: typeof SNAPSHOT_FORMAT; source: SourceId; gen: number; rev: number /* x.1 = rev 1 */;
  builtAt: number; sections: Partial<Record<MediaKind, { count: number; widths: Record<string, 'u16' | 'u32' | 'i32' | 'f64' | 'str'>;
  chunks: Record<string, string[]> /* column → chunk keys */; partial?: { cap: number; seen: number } }>> }
export interface Snapshot { readonly manifest: Manifest; readonly live?: Section; readonly movie?: Section; readonly series?: Section }
```

Lists render from `Uint32Array` index views (`order(...)`, `members(...)`, `reps(...)`), so a 31k grid holds 31k integers, not objects
(R-stack §1.5). Persisted as raw ArrayBuffers in chunks (IDB: one record per column chunk of ≤ 64k rows; SQLite: BLOB rows),
which is what made IDB writes 70-100x faster in R-libs (g). Estimated 4 MB for the largest catalog measured (R-data §8).

**Ownership across threads (no SharedArrayBuffer: no COOP/COEP on `file://`, R-libs (g)).**

| Data | Worker keeps | UI thread gets | Size, user scale |
|---|---|---|---|
| name blob (UTF-8) + offsets, icons, flags, ext, num, members/reps/orders | its own copy while ingesting, dropped after commit | read from IDB at start; after a commit the worker posts `buf.slice(0)` copies as transferables | ≈ 3.5 MB |
| folded ASCII search haystack (`string[]`), uFuzzy | **yes, only there** | never | ≈ 4 MB |
| rid, locator, extras, url prefix table, episode tables | yes | per item through RPC (`row(i)` → `RowView`) | ≈ 1.5 MB |
| EPG arrays (start/stop/title idx) | yes | `EpgWindow` slices for visible rows only | ≤ 2 MB |

Both copies are counted: UI heap ≤ 40 MB and worker heap ≤ 64 MB at user scale (§6).

**Versioning and recovery.** `open()` reads manifests; `format` mismatch → discard that source's chunks and resync. Orphan chunks
(generation not referenced by a manifest after a crash mid-commit) are deleted on open. `QuotaExceededError` → evict `meta`/`details`
caches LRU, retry once, else keep the generation in memory and show "storage full". `navigator.storage.persist()` is requested once
where it exists. IDB missing or failing to open on a packaged origin → `./memory` backend plus a resync on every start and a banner
(mirrors the worker fallback). Each path has a test against `./memory` with injected faults.

### 2.3 Plugin contracts: descriptor (everywhere), sync (worker), resolver (UI thread)

```ts
/** ./descriptor of every source plugin: pure, ≤ 1 kB gz, importable by every build. */
export interface SourceDescriptor<Cfg extends object = object> {
  readonly id: string;                        // 'm3u' | 'xtream' | 'stalker' | 'stremio-addon' ...
  readonly apiVersion: typeof SOURCE_API_VERSION;
  readonly label: string;
  readonly priority: number;                  // tie-break after score (xtream 30, stalker 40, m3u 10)
  readonly capabilities: SourceCapabilities;
  readonly form: readonly SettingField[];     // remote-friendly add-source fields
  readonly settings?: readonly SettingField[];// per-source settings (UA, EPG URL, format preference)
  readonly secrets: readonly (keyof Cfg & string)[]; // routed to secure store / IDB secrets; masked by the logger
  /** Pure: no network, no timers. */
  detect(input: SourceInput): Detection<Cfg> | null;
}
export interface SettingField { key: string; kind: 'url' | 'text' | 'secret' | 'mac' | 'file' | 'toggle' | 'number' | 'select';
  label: string; required?: boolean; options?: readonly string[]; nativeOnly?: boolean; validate?(v: string): string | null }
export interface SourceCapabilities {
  kinds: readonly MediaKind[]; detail: readonly MediaKind[];
  epg: readonly ('xmltv-url' | 'short-epg' | 'archive-table' | 'bulk')[]; catchup: boolean; account: boolean;
  ids: 'numeric' | 'string' | 'derived';
  needs: { forbiddenHeaders?: boolean; cors?: boolean };
  probeRequests?: number;                     // most requests of one probe, redirect hops included (default 1; stalker 9)
}
export interface SourceInput { text?: string; fields?: Record<string, string>; fileName?: string }
/** score: 0-100. Fixed table, tested: stalker get.php conjunction 95, xtream URL with creds 90, xtream triplet/fields 85,
 *  m3u text starting #EXTM3U 60, m3u URL ending .m3u/.m3u8 50, m3u any other http(s) URL 10. Ties → higher priority. */
export interface Detection<Cfg> { plugin: string; cfg: Cfg; score: number; fallback?: SourceInput; formatHint?: 'm3u8' | 'ts' }
export type DetectResult<Cfg = object> =
  | { descriptor: SourceDescriptor; detection: Detection<Cfg>; available: true }
  | { descriptor: SourceDescriptor; detection: Detection<Cfg>; available: false; reason: 'transport-unsupported' | 'plugin-not-in-build' };
export function detectInput(input: SourceInput, descriptors: readonly SourceDescriptor[], target: BuildTarget): DetectResult[]; // sorted

/** Root entry of a source plugin: worker side (web/TV) or JS thread (RN). */
export interface SourcePlugin<Cfg extends object = object> extends SourceDescriptor<Cfg> {
  probe(cfg: Cfg, ctx: SourceContext): Promise<ProbeResult<Cfg>>;     // at most capabilities.probeRequests (1) requests (conformance kit asserts)
  open(cfg: Cfg, ctx: SourceContext): SyncSession;
}
export type ProbeResult<Cfg> =
  | { ok: true; cfg: Cfg; account?: AccountInfo }
  | { ok: false; reason: 'auth-rejected' | 'account-inactive' | 'not-this-protocol' | 'network' | 'cors' | 'mixed-content' | 'timeout' | 'transport-unsupported'
      | 'device-rejected' | 'moved'; origin?: string /* 'moved' only: scheme://host[:port] for the user to enter */ };
export interface AccountInfo { status?: 'active' | 'expired' | 'banned' | 'disabled' | string; expiresAt?: number; maxConnections?: number;
  activeConnections?: number; outputs?: readonly string[] /* informative only, §2.6 */; serverOffsetMin?: number; serverTz?: string; serverNow?: number }

export interface SourceContext { http: HttpRouter; signal: AbortSignalLike; log: Logger /* redacting, knows `secrets` */;
                                 target: BuildTarget; now(): number }
export interface BuildTarget { id: 'android' | 'android-tv' | 'ios' | 'tvos' | 'web' | 'electron' | 'tizen' | 'webos' | 'vidaa';
                               liveFormats: readonly ('m3u8' | 'ts')[];   // preference order for this build (§2.6)
                               canSetForbiddenHeaders: boolean; corsApplies: boolean; deviceClass: DeviceClass }

export interface SyncSession {
  account?(signal: AbortSignalLike): Promise<AccountInfo>;
  /** One call feeds every requested kind; M3U does it in a single pass over one download. Streams into sinks, never returns arrays. */
  sync(kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]>;
  detail?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<MovieDetail | SeriesDetail>;
  epg?: { xmltvUrls(): readonly string[];
          shortEpg?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<EpgProgram[]>;
          archive?(ref: ItemRef, row: RowView, signal: AbortSignalLike): Promise<EpgProgram[]> };  // Xtream get_simple_data_table
  dispose(): void;
}
export interface SyncOptions { signal: AbortSignalLike; cursor?: string; firstCategory?: string; paused(): boolean; limits: IngestLimits }
export interface CatalogSinks { live?: CatalogSink<'live'>; movie?: CatalogSink<'movie'>; series?: CatalogSink<'series'>; episodes?: EpisodeSink }
export interface CatalogSink<K extends MediaKind> {
  categories(cats: readonly Category[]): void;
  rows(batch: readonly RowOf<K>[], extras?: ReadonlyMap<RemoteId, PlayExtras>): void | Promise<void>; // await = backpressure
  checkpoint(cursor: string): Promise<void>;
}
export interface EpisodeSink { episodes(series: RemoteId, batch: readonly EpisodeRow[]): void | Promise<void> }
export interface SyncReport { kind: MediaKind; rows: number; changed: number; ms: number; partial: boolean;
                              capped?: { cap: number; seen: number }; templates?: readonly UrlTemplate[] }

/** ./resolver: UI thread, pure for Xtream/M3U (no network per zap); refresh closures live here, never cross postMessage. */
export interface PlayResolver<Cfg extends object = object> {
  readonly plugin: string;
  resolve(req: PlayRequest, ctx: ResolveContext<Cfg>): Promise<PlayerSource>;
}
export interface ResolveContext<Cfg> { cfg: Cfg /* with secrets, UI side */; target: BuildTarget; lessons: LessonStore;
                                       http?: HttpRouter /* Stalker create_link only */; signal: AbortSignalLike }
export interface RowView { ref: ItemRef; name: string; logo?: string; ext: number; num?: number; epgId?: string;
                           archiveDays?: number; loc?: Locator; extras?: PlayExtras; containerExt?: number }
export interface LessonStore { get(k: string): string | undefined; set(k: string, v: string, ttlMs: number): void } // e.g. no-hls-variant, catch-up shape

/** App wiring, one file per target and thread, each ending in `satisfies`. */
export interface AppPluginsUi { target: BuildTarget; sources: readonly SourceDescriptor[];
  resolvers: Readonly<Record<string, () => Promise<PlayResolver>>>; meta: readonly MetaProviderEntry[]; subtitles?: readonly SubtitleProviderEntry[] }
export interface AppPluginsWorker { target: BuildTarget; loadSource(id: string): Promise<SourcePlugin> }
```

**SourceRecord orchestration** (source-core, the only place that knows about upgrades and fallbacks; no plugin knows another):

```ts
export interface SourceRecord { id: SourceId; plugin: string; label: string; cfg: object /* public part */; secretsKey: string;
  fallback?: { plugin: string; inputKey: string /* credential record: the original get.php URL */ };
  upgrade?: { plugin: string; nextProbeAt: number };       // plain M3U that looked like Xtream but the probe failed: re-probe ≤ 1/24 h
  mode: 'primary' | 'degraded'; addedAt: number }
export function addSource(input: SourceInput, deps: SourceDeps): Promise<AddSourceResult>;     // detect → probe → record
export function resolveSourceRecord(rec: SourceRecord, deps: SourceDeps): Promise<ActiveSource>; // picks primary/degraded, schedules re-probe
```

The fallback keeps the **same SourceId**, and both plugins derive the same rids (§2.1), so favorites, history, progress, match cache
and EPG mappings resolve in either mode. Test: favorite in Xtream mode → force fallback → favorite resolves → recover → still resolves.

**Subtitle providers** (contract in `@monktv/meta-core`; first plugin later):

```ts
export interface SubtitleProvider { readonly id: string; readonly apiVersion: 1; readonly needsKey: boolean;
  readonly settings: readonly SettingField[]; readonly secrets: readonly string[];
  /** Id lookups only: no moviehash, which needs range reads of the provider stream = an extra connection. */
  search(q: { kind: 'movie' | 'series'; imdb?: string; tmdb?: number; season?: number; episode?: number; langs: readonly string[] },
         ctx: MetaContext): Promise<SubtitleHit[]>;
  fetch(hit: SubtitleHit, ctx: MetaContext): Promise<SubtitleInput>;   // prefer server-side VTT; SRT → §1.5 where needed
}
export interface SubtitleHit { id: string; lang: string; format: 'vtt' | 'srt' | 'ass'; label: string; hearingImpaired?: boolean; score?: number }
```

Delivery: VTT goes into `PlayerSource.subtitles` / `addSidecar` as today; SRT through §1.5 on engines without native SRT; on iOS/tvOS
(phase 2) as a VTT file URL.

**Conformance kit** `@monktv/source-core/testing` (vitest-agnostic functions returning failures) runs any `SourcePlugin` + `PlayResolver`
against the mock: probe ≤ `probeRequests` requests (default 1); batches ≤ 1,000 rows; no new request starts while `paused()`; abort honored within 100 ms; redacted
log and snapshot chunks contain no secret value; `detect` and `resolve` (Xtream/M3U) make no network call; `sync` respects `limits`.
Every plugin's test suite calls it.

### 2.4 Transport, request lanes, connection guard

```ts
export interface FetchLike { (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignalLike; credentials?: 'omit'; method?: 'GET' | 'HEAD';
  redirect?: 'follow' | 'manual' }): Promise<ResponseLike> }
export interface HttpRouter { for(url: string): HttpClient }   // one HttpClient (budget) per host, created lazily
export interface HttpClient {
  get(url: string, o?: { as?: 'json' | 'text' | 'bytes'; headers?: Record<string, string>; signal?: AbortSignalLike;
                         timeoutMs?: number; lane?: 'foreground' | 'background'; maxBytes?: number;
                         redirect?: 'follow' | 'manual' /* 'manual': the 3xx is the result; needed by any request with identity */ }): Promise<HttpResult>;
}
export interface HttpResult { status: number; finalUrl: string; redirected: boolean; contentLength?: number;
  headers: (name: string) => string | null; json?: unknown; text?: string; body?: ByteReaderLike /* 'bytes': counted chunks */ }
export interface Transport { fetch: FetchLike; canSetForbiddenHeaders: boolean; corsApplies: boolean }
export interface BudgetPolicy { perLane: 1; minSpacingMs: 250; cooldownAuthMs: 300_000; retryAfterClampMs: [30_000, 900_000] }
export interface ConnectionGuard {   // per account; maxConnections from AccountInfo (default 1 when unknown)
  acquire(account: string, purpose: 'main' | 'preview' | 'probe'): Promise<StreamLease>; // closes this device's oldest main lease
  readonly inUse: number;
}
export interface StreamLease { release(): void; onRevoke(cb: () => void): void }  // the player subscribes and calls stop()
```

- **Lanes.** Per host one **foreground** slot (play-adjacent: detail, short EPG of the focused channel, archive table, account) and one
  **background** slot (sync, XMLTV, short-EPG prefetch), each `maxInFlight 1`, 250 ms spacing, auth cooldown and `Retry-After` clamp
  copied from ARVIO `A/data/repository/IptvGuideRequestBudget.kt:11-52`. Background never blocks foreground. Background stops while
  `paused()` (playing or app hidden), as both peers do (`SV/sync/XtreamLivePlaybackYield.kt:7-8`, `OC/sync/AutoRefresh.kt:30-32`).
- **Combined ceiling.** Streams + API requests in flight to one account ≤ `max_connections` when it is ≥ 2 (this user: 1 stream +
  1 foreground + 1 background = 3, and background is paused while playing anyway). With `max_connections = 1` the two lanes merge
  into one slot and the foreground lane may run next to the single stream; this relies on panels counting stream sockets, not API
  calls, which the live smoke checks by reading `active_cons` around an API call (§7.4). The mock's `/__stats` asserts
  `maxStreams + maxApi ≤ max(max_connections, 2)` and `maxApi per lane ≤ 1`.
- **Limit errors.** HTTP 458/403/509/429 (read from `params.httpStatus`, as the engine mappers report it) or a "max connections" body on
  a stream at startup: release, wait 4 s, retry once, then surface `stream-limit` ("the provider refused another connection", Retry). A
  refusal on a live *reconnect* ends it at once (ARVIO #867). With one connection live prefers `ts` where the target supports it,
  above the detection hint and below an explicit user preference and stored lessons, because server-side HLS sessions outlive
  `player.stop` (the mock models 3 target durations). M3U entries that are Xtream templates follow the same rule; plain HLS URLs
  cannot switch. After a "full" answer the next open asks the panel first. A play started with Play anyway gets no automatic retry.
- Only simple GETs: no `Content-Type`, no custom headers on web/TV, so no CORS preflight (R-libs (b)). Status-0/opaque failure →
  `NETWORK_CORS` (`packages/player-core/src/errors.ts:24`). A response whose `finalUrl` is `http:` from an https page →
  `NETWORK_MIXED_CONTENT` with `params.redirect: true` (classified, ARVIO Web does the same, `AW/lib/liveTvPlayback.ts:155-158,281-299`).
- `ConnectionGuard` is ARVIO's session table (`A/network/IptvPlaybackConnections.kt:203-260`). One playback session is one lease,
  whatever the HTTP requests behind it (HLS playlists, segments, audio renditions and keys are never throttled one by one).
- **One stream, always.** At most one stream is open per app, whatever the allowance says; there is no setting. The resolver gets
  `connectionLimit: 1` (`Infinity` for the user's own server). Settings shows the fixed rule and the provider's allowance. The account
  identity comes from the saved cfg, never from the URL that plays (`accountIdentity`, source-core), so duplicate playlists and
  redirected copies are one account. On the web, tabs share one Web Lock (`platform/streamLock.ts`): a free lock is taken at once, a
  taken one is waited for up to 1.5 s, then "another tab is playing". No lock: plain http pages, other browsers, other devices.
- **Account check** (`active_cons`, best effort, ARVIO #867): asked only to protect the other viewers, where the account can be asked
  (Xtream, and an M3U whose entries are Xtream stream URLs): on a cold start (30 s without a stream of ours), after a "full" answer,
  and on an ambiguous reconnect. **Never on a channel change after an answer that was not full.** A full account is asked again every
  2 s, 6 s at most in all, then "This account is full" (Retry, Play anyway; no stream opened). No answer to the first question =
  open; silence after "full" stays full. Play anyway first shows "may disconnect another viewer on this account"; that one attempt
  skips the check, and a refusal ends it. Plain M3U, Stalker and the user's own server never ask. A stop or a newer play cancels it.
- **No waits between our streams** (as ARVIO, `IptvPlaybackConnections.kt`; this replaces the released-session rule of rounds 1-4).
  The old stream's requests are cancelled, that close is awaited, and the next stream opens at once: no fixed time, and no waiting for
  the panel's counter. **Not guaranteed:** a panel may count a closed stream for seconds (measured on a real one); a strict one can
  then refuse the next open (458), which gets the single 4 s retry above, and a long lag ends in `stream-limit`.
- **Android: the close cancels the requests** (`native/modules/stream-connections`, on react-native-video's experimental plugin API,
  no patch). Each source has its own OkHttp client (a child of React Native's). Closing refuses its later calls and cancels the open
  ones off the main thread. A newer source sends nothing until the one before it is cancelled (1 s safety bound, then an error, never
  a second stream). The newest source wins; none may use the network after a close until the app allows it. DASH and SmoothStreaming
  manifests use the same client. Recheck `setSrc` and `buildMediaSource` after every react-native-video update.
- **Close before open.** Every load gets an `AbortSignal`; a new play, a reconnect, the alternate swap and stop abort it, call
  `player.stop()` (engine destroyed: hls.js `destroy()`, mpegts.js `unload()`/`destroy()`, `<video>` `removeAttribute('src')` +
  `load()`) and release the lease before the next acquire. mpegts.js 1.8.2's FetchStreamLoader does not abort its fetch on Chrome while
  buffering (`fetch-stream-loader.js:174-185`): `config.customLoader` (typed in `mpegts.d.ts`, on the exported `BaseLoader`) supplies a
  fetch loader whose `abort()` always calls `AbortController.abort()` (`packages/player-web/src/engines/mpegts-loader.ts`).
- **Live recovery** belongs to the PlaybackController (the player runs with `maxReconnects: 0`): a channel that played and drops
  (network/timeout errors, stall watchdog, live EOF, and a status-0 `NETWORK_CORS` on a URL that already played) gets 3 reconnects per
  channel in 5 minutes after 2 s, 5 s and 10 s; Retry starts a fresh budget. The stream is stopped and the lease released before the
  wait. Offline (`navigator.onLine`): wait ≤ 30 s for `online`, then reconnect without asking the panel. A reset/EOF on a healthy
  network (looks like an eviction) on a limited Xtream account: ask `admit` every 3 s for ≤ 15 s and reconnect only when a slot is
  free, else "account full". A MANIFEST_PARSE after the stream played is a drop, not a reason to swap formats.
- **User-Agent.** Native: a per-source `userAgent` setting (TiviMate, OwnTV `ProfileEntities.kt:62`), default = the platform's.
  Web/TV: the field is shown disabled with the `NETWORK_HEADERS_UNSUPPORTED` explanation. RN transport always passes
  `credentials: 'omit'` (R-stalker §3.2) and enables Android cleartext / iOS ATS exceptions.

### 2.5 EPG, metadata and store contracts (summary)

```ts
// @monktv/epg-xmltv  (SAX through src/sax.ts so htmlparser2 can be swapped for sax, J2)
export function ingestXmltv(body: ByteReaderLike, sink: EpgSink, o: { owned: ReadonlySet<string>; window: [number, number];
  gunzip?: () => Promise<GunzipLike>; nameIndex?: ChannelNameIndex; limits?: XmltvLimits }): Promise<{ channels: number; programmes: number; dropped: number; capped: boolean }>;
export interface XmltvLimits { channels: 100_000; programmes: 2_000_000; fieldBytes: 65_536; depth: 32; perChannel: 400 } // R-iptvapps §2
export interface EpgSink { channel(id: string, names: readonly string[], icon?: string): void;
                           programmes(batch: readonly EpgProgram[]): void | Promise<void> }

// @monktv/catalog-store
export interface CatalogStore {
  open(): Promise<OpenReport>;                              // manifests, GC of orphans, format checks
  snapshot(source: SourceId): Snapshot | undefined;
  writer(source: SourceId, kinds: readonly MediaKind[]): CatalogSinks & { commit(): Promise<SyncReport[]>; abort(): void };
  derive(source: SourceId): Promise<void>;                  // gen x.1: cleanTitle, group, reps, folded haystack, 'name' order
  row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
  search(q: string, o: { kinds: readonly MediaKind[]; limit: number; source?: SourceId; focus?: MediaKind; prev?: SearchToken }): Promise<SearchResult>;
  epg: { writer(source: SourceId): EpgSink & { commit(): Promise<void> };
         window(ch: readonly number[], from: number, to: number): Promise<EpgWindow>; nowNext(ch: readonly number[]): Promise<EpgWindow>;
         horizon(source: SourceId): number;                 // max(stop) over owned channels, drives refresh (§5.6)
         desc(ch: number, start: number): Promise<string | undefined> };
  episodes(source: SourceId, series: RemoteId): Promise<readonly EpisodeRow[]>;  // m3u-only mode
  details: TtlCache<ItemKey, MovieDetail | SeriesDetail>;   // 7 d
  meta: TtlCache<MetaId, Partial<MetaRecord>>;              // §4.4; match cache: TtlCache<ItemKey, MetaMatch | null>
  user: UserState;                                          // favorites, history, progress (EpisodeKey), hidden/renamed groups, PIN hash, EPG matches
}
export interface SearchResult { hits: readonly SearchHit[]; token: SearchToken /* carries prior idxs per section */ }
export interface EpgWindow { ch: Uint32Array; start: Uint32Array; stop: Uint32Array; title: readonly string[]; offsets: Uint32Array }
export interface Backend {  // the only per-platform part: ./idb, ./sqlite, ./memory
  getChunks(keys: readonly string[]): Promise<(ArrayBuffer | undefined)[]>;
  putGeneration(source: SourceId, manifest: Manifest, chunks: ReadonlyMap<string, ArrayBuffer>): Promise<void>; // atomic swap
  deleteOrphans(): Promise<number>;
  kv: { get(k: string): Promise<unknown>; set(k: string, v: unknown): Promise<void>; del(k: string): Promise<void> };
  secrets: { get(k: string): Promise<string | undefined>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };
}
```

Search: when the query extends the previous one, `uf.filter(haystack, needle, prevIdxs)` (documented, `uFuzzy.d.ts:15-19`); the
focused section is searched and posted first, the others after. `name` order uses the folded ASCII key with plain `<`; one
`Intl.Collator` at most, created once; never `localeCompare` per comparison. `Intl.DateTimeFormat` instances for EPG/HUD are
created once and reused. The metadata contract is in §4.3.

### 2.6 Play resolution → `PlayerSource`

```ts
export interface PlayRequest { ref: ItemRef; row: RowView; episode?: { rid: RemoteId; ext?: number };
                               catchup?: { start: number; durationSec: number }; alternate?: boolean /* one-shot format swap */ }
```

`PlayResolver.resolve` (UI thread) returns the player's own `PlayerSource` (`packages/player-core/src/types.ts:94-116`):
`{ id: ItemKey, url, live, hints: { filename: '<rid>.<ext>' }, metadata: { title, artworkUrl }, headers? (M3U extras, native builds only),
no refresh (each controller attempt resolves again), meta: { monktv: ItemRef } }`. For Xtream and M3U it makes **no network call**
(asserted by the conformance kit), so zap cost is a resolver call plus `player.load`.

- Xtream live: `{base}/live/{u}/{p}/{id}.{ext}` with credentials path-encoded (ARVIO `A/data/repository/IptvPlaybackUrlResolver.kt:18-33`);
  the scheme and port **typed by the user** are kept, never rebuilt from `server_info` (R-data §2: server claims http:80, real is https:443).
- **Live format** precedence: lesson > user preference (per source) > `ts` with one connection (§2.4: always, except on the user's own server) > detection `formatHint` (`output=m3u8|hls` → m3u8, `output=ts|mpegts` → ts)
  > `target.liveFormats` order. `account.outputs` is **only a tie-break and never a gate**, and an empty or missing list means "unknown/all":
  panels misreport it (OwnTV `OC/database/entity/ContentEntities.kt:135-145`, `OC/parser/XtreamClient.kt:833-838`). Target orders:
  web `m3u8` (hls.js/native) then `ts` (mpegts.js); Tizen/webOS `m3u8` (native `<video>` per caps `engineOrder`) then `ts`; Android `ts`
  (Media3); iOS/tvOS `m3u8` only. After an UNSUPPORTED_*/MANIFEST_PARSE/NETWORK_GONE error, `alternate: true` gives the other format once
  (ARVIO Web `AW/lib/liveTvPlayback.ts:130-145`); if the alternate works (its first `playing`, through `PlayResolver.played`, never at
  resolve time), the lesson `nohls:{source}:{rid}` (or `nots:…`) is stored for 7 days
  (OwnTV `LiveStreamQuirks.rememberNoHlsVariant`, `owntv_core/player-core/src/test/.../ProviderLessonsTest.kt:40`), so the next zap starts
  with the working format.
- Movies `{base}/movie/{u}/{p}/{id}.{container_extension}`, episodes `{base}/series/{u}/{p}/{episode_id}.{ext}` (R-data §2). MKV/AVI on
  web and TV is a documented limitation reported by `canPlay`; VOD with unknown codecs gets an "unknown" badge, not "playable".
- M3U: `Locator` → URL (template + credential record, or prefix + suffix), extras → headers (native only).
- **Catch-up**: M3U `catchup`/`catchup-source` grammar (ARVIO `IR:2398-2490`, StreamVault `SV/repository/M3uCatchUpUrlBuilder.kt:15,91-132`)
  and Xtream `/timeshift/{u}/{p}/{durMin}/{YYYY-MM-DD:HH-MM}/{id}.{ts|m3u8}` with the start in **server-local** time. No URL-shape probing
  up front: play `/timeshift/…`; only on failure try the next shape (`timeshift.php`, at most 2 more), **through `ConnectionGuard`** with the
  previous stream stopped (these are media connections, not API calls); remember the working shape per source (`LessonStore`, 30 d).
- **Time**: server-local conversion uses `server_info.timezone` (IANA) with `Intl.DateTimeFormat({timeZone})` per programme start when the
  runtime accepts the zone (try/catch once, cached), so programmes across a DST change are right; otherwise the fixed offset from
  `timestamp_now` vs `time_now` (player_api), or ARVIO's short-EPG `start` vs `start_timestamp` (`IR:10215-10223`). Device clock skew =
  server epoch (`timestamp_now` or HTTP `Date`) − `Date.now()`, applied to the now-line, progress bars and the catch-up window (TVs without NTP).
- Stalker: `create_link` in the UI-thread resolver immediately before `load()`, never cached (live tmp links last 5 s, R-stalker §1.6):
  one call per controller attempt, and no `refresh` (the player would ask for a link outside the controller's checks). Requests with
  identity use `redirect: 'manual'` and follow same-origin hops only; another origin is the typed `moved` error with that origin.

### 2.7 Sync model and threads

- **First add:** probe → `sync(['live'])` → commit **gen 1 with raw names and provider order** → Live usable → `store.derive()` builds
  gen 1.1 in the background (cleanTitle over 9k + 31k rows, `group`, `reps`, folded haystack, `name` order) and posts only the new columns
  to the UI (no re-read) → `sync(['movie','series'])` → derive → EPG last. The category on screen is fetched first (`firstCategory`, OwnTV
  `OC/sync/CatalogPriority.kt:9-29`). M3U sources call `sync(['live','movie','series'], …)` once: **one download, one pass**, every kind fed
  in the same pass, kinds absent from the file are left untouched (OwnTV `OC/sync/M3uSyncer.kt:32-40`).
- **Account state first.** Before any sync and before the runtime fallback, `account()` / the probe's `user_info.status` is checked:
  expired, banned or disabled → account screen with `exp_date`, no list download (a 75 MB / 7 s-TTFB get.php must not start for a dead account).
- **Refresh:** lists older than 24 h (ARVIO `IR:1058-1060`), after first paint and idle, never while playing or hidden. Xtream has no delta
  API: refetch (≈2.3 MB brotli for the three lists, R-data §8), hash each normalized row (FNV-1a), skip the commit when nothing changed
  (OwnTV: unchanged re-sync about 4x faster, R-iptvapps §3.1), otherwise build gen N+1 and swap. M3U/XMLTV use `If-None-Match` /
  `If-Modified-Since` (ARVIO `IR:9214-9247`). "A refresh must never blank Live TV" (ARVIO `IR:4704-4730`): readers keep gen N until N+1 commits.
- **Threads (web/TV).** One classic data worker runs source root entries, parsers, packing, IDB writes, EPG ingest and search. The UI
  thread runs descriptors, resolvers, the player and the hot-column read at start. RPC is a small typed `postMessage` protocol
  (`apps/iptv/app/src/data/rpc.ts`); only plain data and ArrayBuffers cross it.
- **Worker build recipe** (the judge's probe: `worker.format:'iife'` with `import()` fails, Vite `config.js:26681-26691`; with
  `renderModernChunks:false` the `new URL()`/`?worker` file is not emitted; polyfills are not injected into workers). We build the worker
  as a **separate Vite library build**: `vite build -c vite.worker.config.ts` with `build.lib = { entry: 'src/worker/data.worker.ts',
  formats: ['iife'], name: 'MonkTVDataWorker', fileName: () => 'data-worker.js' }`, `build.target: 'chrome68'`; Vite sets
  `inlineDynamicImports` for iife output itself (`vite/dist/node/chunks/config.js:33488` in 7.3.1). The worker entry starts with explicit
  `core-js/actual/*` imports for what it uses (`array/flat`, `global-this`, `object/from-entries`, `promise/all-settled`, `string/match-all`).
  The EPG addon (htmlparser2 + fflate + ingest) is a second iife library build, `epg-addon.js`, loaded with the classic-worker API
  `importScripts('./epg-addon.js')` on first EPG ingest, so it stays out of the worker's start cost. The app creates the worker with
  `new Worker('./data-worker.js')` (classic). es-check (`es2017 --checkFeatures --ignorePolyfillable=core-js`), size-limit and the notices
  scan run on both files directly; e2e opens the tizen and webos dists from `file://` and asserts the worker answered `ping` and the EPG
  addon loaded. "Classic `new Worker` works from the packaged `.wgt`/`.ipk` origin" is **check #1 of the device gate**.
- **No-worker fallback** (Worker constructor throws or `ping` times out after 3 s): the same modules run on the UI thread, but
  (a) `JSON.parse`/`res.json()` are never used there: big JSON goes through the streaming parser from the first byte, in 8 ms slices;
  (b) first sync runs behind a blocking "Updating catalog" screen, never while lists are interactive; (c) automatic refresh is off and
  the user is offered "Update now" (same blocking screen) when lists are > 72 h old. Documented.
- **RN native (phase 2):** Hermes has no Worker; a 12 MB `JSON.parse` would freeze the JS thread 0.5-1 s on a Fire TV Stick, so RN uses
  the streaming parser in slices from the start; react-native-worklets is evaluated on device.

### 2.8 Bounded ingest and admission caps

- **Body reading.** Lists are fetched with `as: 'bytes'` and counted. `IngestLimits.jsonParseMaxBytes` by DeviceClass: tv-low 24 MB,
  tv 48 MB, phone/tablet 48 MB, desktop/native-TV 96 MB. Below the cap the chunks are concatenated and `JSON.parse`d in the worker
  (12.1 MB / 31k rows: 21-29 ms desktop). If `Content-Length` or the running count exceeds the cap, the buffered and remaining chunks
  are fed to `@streamparser/json@0.0.26` (`new JSONParser({ paths: ['$.*'], keepStack: false })`, documented API; 181-218 ms for the
  same file, bounded memory and sliceable; MIT, 0 deps, release 2026-08-21) through `@monktv/source-core/json-stream` (lazy). The bench is
  re-run in the perf spec (§6).
- **Per-category fallback** (Xtream): when the bulk request errors (5xx incl. non-standard 512, timeout) or truncates (parse error at
  EOF), fetch `get_*_streams&category_id=X` one at a time in the background lane without clearing what the bulk delivered (dedupe by rid);
  loop guard as OwnTV (`owntv_core/core/src/main/java/tv/own/owntv/core/sync/XtreamSyncer.kt:399-425`): if one category returns about the
  whole bulk count (panel ignores `category_id`) or 3 categories in a row fail, stop and keep what we have, `partial: true`.
- **Admission caps** (`IngestLimits.maxRows`): tv-low live 60k / movie 80k / series 20k; tv 150k / 150k / 40k; phone/tablet/desktop/native
  400k live and 500k total (StreamVault caps, R-iptvapps §1.3). Rows beyond the cap are not packed; the section is committed with
  `manifest.partial = { cap, seen }` and the UI shows a typed "catalog too large for this device (N of M shown)" message, never an OOM.
  The response-size hard stop is 4 × `jsonParseMaxBytes` (StreamVault 96/80/100 MB, `OkHttpXtreamApiService.kt:62-66`).
- **M3U at TV scale** (75 MB, 273k entries, 86 % episodes, R-data §1): the tokenizer streams lines and keeps the `#EXTINF` line buffered
  until its URL line, classifies by URL path first (`/series/`, `/movie/`, `/live/`) and runs the attribute regexes only for rows that are
  kept. In Xtream mode episodes are skipped; in "m3u-only" mode they go to cold per-series chunks (`EpisodeSink`). Max line length 64 KiB.
- **Huge fixture** (300k live, 150k VOD, 30k series, 100 MB / 7-day XMLTV, 75 MB M3U) asserts caps, no OOM under
  `--js-flags=--max-old-space-size=256` for the TV build, and the worker-heap budget (§6).

---

## 3. M3U → Xtream upgrade rule

Implemented as `@monktv/source-xtream/descriptor` `detect()` + root `probe()`, orchestrated by `addSource()` in source-core, which runs
every descriptor's `detect` and orders candidates by `score`, then `priority` (§2.3). No plugin knows another: the Stalker shape is
claimed by `@monktv/source-stalker/descriptor` with a higher score, and xtream simply loses.

**Detection (pure, on save and on every load of a legacy config):**

1. Trim; decode `&amp;` → `&` (OwnTV `OC/parser/XtreamM3uLink.kt:24`); decode a legacy base64 URL if the input has no `://` and decodes to one (ARVIO `IR:2068-2081`).
2. Accept the ARVIO input forms (`IR:1866-1925`): a full URL; a `host user pass` triplet separated by spaces/newlines (`IR:2135-2169`);
   `xtream://`, `xstream://`, `xtreamcodes://`, `xc://` prefixes; a host without a scheme defaults to `http://` (`IR:2180-2206`).
3. URL form: `pathname` ends (case-insensitive) with `/get.php`, `/player_api.php` or `/xmltv.php` (`IR:1886-1897`, `AW/lib/iptv.ts:671-674`),
   **and** a non-blank username from `username|user|uname` and password from `password|pass|pwd` (`IR:2114-2127`).
   Credentials embedded in a stream URL (`/live|movie|series/U/P/ID.ext`) are also recognized (`IR:8806-8818`) and offered as "use this account?".
4. **Stalker shape (stalker descriptor, score 95):** the StreamVault conjunction (`SVd/usecase/ValidateAndAddProvider.kt:555-570`):
   path ends in `/get.php` **and** `username` non-blank **and** `type` is `m3u|m3u_plus` **and** `password` starts with `live.php?` **and**
   a `stream` + `extension` route is present (top level or nested in the password's query); or the path ends in `/play/live.php` with a
   stream route. Then the MAC (top-level `mac=`, nested, or in the route) must match the MAC pattern, else a validation error. A bare
   `mac=` on an otherwise normal get.php does **not** claim: it goes through the normal Xtream probe. A claim → native builds use
   `@monktv/source-stalker`; web/TV get `available:false, reason:'transport-unsupported'` and the "needs the Android/iOS app" message.
   No Xtream request is made for a Stalker claim.
5. Base URL = scheme + authority + path prefix before the `.php` file (keeps sub-path panels, `IR:2171-2178`); scheme and port exactly as typed.
   `output=m3u8|hls` → hint m3u8, `output=ts|mpegts` → hint ts (StreamVault maps only ts/m3u8, `:639-643`; it drops the sub-path base,
   `:631-636`, which we keep). Precedence user preference > hint > target order (§2.6).

**Probe (exactly one request, on save):** `GET {base}/player_api.php?username={enc}&password={enc}` with no `action`, no headers,
timeout 15 s, foreground lane. Credentials are `encodeURIComponent`-ed (the `@iptv/xtream-api` bug, R-libs (b)).

| Probe outcome | Behavior |
|---|---|
| JSON with `user_info.auth == 1` (number or string) and status active | Store a `SourceRecord { plugin:'xtream', cfg:{ base, formatHint }, secretsKey }` with `fallback = { plugin:'m3u', inputKey }`; user, pass and the original get.php URL go to the credential record only (redacted everywhere, wiped on remove). Record `max_connections`, `allowed_output_formats` (informative), `exp_date`, `status`, `server_info.timezone`, server offset and clock skew. EPG URL = `{base}/xmltv.php?…` (ARVIO `PartnerIptvDelivery.kt:75-77`, per R-data §2). Show "Upgraded to Xtream API: movies, series, guide and ratings available" |
| JSON with `auth == 1` but status expired/banned/disabled | Show the account state and `exp_date`; keep the record, no list download |
| JSON with `auth == 0` | Show "provider rejected these credentials"; let the user keep it as M3U anyway (the M3U will most likely fail too) |
| Network error, timeout, non-JSON, HTTP 4xx/5xx | Keep as **plain M3U** with `upgrade = { plugin:'xtream', nextProbeAt }` on the record; re-probe at most once per 24 h on refresh (OwnTV keeps M3U on probe failure, `OC/setup/SourceImporter.kt:253-287`) |
| CORS/opaque failure on web/TV | Same as above, plus the typed `NETWORK_CORS` explanation (the get.php will usually fail the same way) |
| Stalker shape (step 4) | Stalker path, no Xtream request |

**Runtime fallback (ARVIO `IR:5328-5359`):** after the account check passes (§2.7: an expired/banned account never triggers it), if a
later Xtream live sync fails twice or returns an empty list while the M3U fallback exists, `resolveSourceRecord` switches the record to
`mode:'degraded'` and syncs from the M3U, **same SourceId, same rids** (§2.1), so user state keeps matching (degraded mode banner: no TMDB ids, ratings, added dates, plots or guide URL,
R-data §2). Unlike ARVIO, the m3u parser classifies `/movie/` and `/series/` URL paths and `Name (Year) S01 E01` titles (100 % match
in R-data §2), so movies and series do not pollute Live. ARVIO never probes at save and re-derives the type from a string
(`A/ui/screens/settings/SettingsScreen.kt:2757-2770`); storing a typed source is the improvement R-arvio §6.1 recommends.

---

## 4. Metadata linking

### 4.1 Layers (first that answers wins per field)

1. **Provider data (keyless, always, Italian for this provider):** name, poster/cover (85-89 % are already `image.tmdb.org` URLs,
   resized by swapping the `w600_and_h900_bestv2` segment), rating, added; on the detail screen `get_vod_info` / `get_series_info`
   give plot, flat cast, director, genre, runtime, one backdrop, trailer (R-data §6).
2. **Cinemeta (keyless, opt-in toggle during onboarding, disclosed in Settings and About: it sends the IMDb ids you browse to a
   community service with no SLA):** IMDb rating, structured cast, director, logo, episode titles/stills; English only, no SLA,
   failures are non-fatal (R-libs (d)). Used for ratings/cast/logo, not for plot when the provider plot exists in the user's language.
3. **TMDB (only when the user enters a v3 key):** localized title/plot (`language=` from the device locale), credits with photos,
   backdrops, logos, external ids. `api_key` query parameter keeps requests simple (no preflight).

No bundled TMDB key in v1: ARVIO bundles one from CI and had to disable its proxy for cost (`arvio/repo/app/build.gradle.kts:87-89`).
TMDB's terms require attribution: the About screen and the detail screen show the TMDB notice and logo when TMDB data is displayed.

### 4.2 Matching order

1. **Provider TMDB id** (84.7 % of movies, 84.1 % of series, R-data §3) → `tmdb:movie|tv:{id}`, O(1), no search. For Cinemeta, the
   IMDb id comes from TMDB `external_ids` when a key exists; otherwise step 3.
2. **Provider IMDb id** when present → TMDB `/find/{imdb}?external_source=imdb_id`, or Cinemeta directly.
3. **Cleaned title + year search:** `cleanTitle()` (port of ARVIO `IptvTitleNormalizer`, `IR:207-336`): pipe tags `^\|(?:[A-Za-z0-9]{1,6}\|)+`,
   explicit language-prefix list anchored to known codes (`IT:` excluded because "IT: Chapter Two" is a title, `IR:231-245`; R-data §4
   shows `SAS:`/`DOA:` are titles too), `[...]`/`(...)`, year extraction, release tags (`FHD`, `4K`, `SUB ITA`, `HEVC`, `[K]`…), Unicode
   folding (ß, ø, æ… then NFD), lowercase, collapse. TMDB `search/movie|tv?query=&year=` (ARVIO's TMDB-side search has no year check,
   `A/data/repository/MediaRepository.kt:2588-2635`; we add it). Keyless: Cinemeta `/catalog/{type}/top/search={q}.json`, then fetch the top candidate's meta
   and, when the provider gave a TMDB id, require `moviedb_id` to equal it.
4. **Scoring** (`@monktv/meta-core` `scoreMatch`): token similarity of cleaned titles (max of Jaro-Winkler and token Dice, as OwnTV
   `OC/epg/EpgMatcher.kt`), year +20 same / +8 ±1 / −25 otherwise, accept ≥ 65 and ≥ 8 points ahead of the runner-up (ARVIO `IR:12918-12985`).
   Below threshold: no match; the item keeps provider data. Never drop an item (ARVIO does, R-arvio §2).
5. **Versions:** movies are grouped only when the provider TMDB ids match **and** the cleaned titles agree (`titlesAgree` in source-core `names`, token Dice
   ≥ 0.8 or Jaro-Winkler ≥ 0.92; the same helpers feed meta-core `scoreMatch`), or, without
   TMDB ids, by identical cleaned title + year (24,985 streams → 18,487 TMDB ids, R-data §4). A mis-tagged id therefore never hides a different
   film behind the picker. Computed in `store.derive()` (gen x.1) with per-category representative lists (`reps`). One card,
   a version picker (4K / FHD / SUB ITA / container) with each version's `canPlay` verdict for this device.

### 4.3 Contract

```ts
// @monktv/meta-core
export type MetaField = 'title' | 'plot' | 'cast' | 'images' | 'logo' | 'ratings.imdb' | 'ratings.tmdb' | 'trailer' | 'episodes' | 'genres';
export type MetaId = `tmdb:movie:${number}` | `tmdb:tv:${number}` | `imdb:${string}`;
export interface MetaQuery { kind: 'movie' | 'series'; ids: { tmdb?: number; imdb?: string }; title: CleanTitle; year?: number; lang: string }
export interface MetaMatch { id: MetaId; score: number; via: 'provider-id' | 'external-id' | 'title-year' }
export interface ImageRef { host: 'tmdb' | 'metahub' | 'provider'; path: string }  // size chosen at render (§4.5)
export interface MetaRecord { id: MetaId; lang: string; title?: string; overview?: string; year?: number; runtimeMin?: number;
  genres?: string[]; cast?: { name: string; role?: string; photo?: ImageRef }[]; director?: string[]; poster?: ImageRef;
  backdrop?: ImageRef; logo?: ImageRef; ratings?: { imdb?: number; tmdb?: number }; trailerYt?: string; imdb?: string; tmdb?: number }
export interface MetaProvider {
  readonly id: string; readonly apiVersion: 1; readonly needsKey: boolean; readonly languages: 'any' | readonly string[];
  readonly provides: readonly MetaField[];
  lookup(q: MetaQuery, ctx: MetaContext): Promise<MetaMatch[]>;       // ids first, search last
  fetch(id: MetaId, want: readonly MetaField[], ctx: MetaContext): Promise<Partial<MetaRecord>>;
}
export interface MetaContext { http: HttpRouter; signal: AbortSignalLike; lang: string; deviceClass: DeviceClass; baseUrl?: string /* tests */ }
export interface MergePolicy { order: readonly ('provider' | string /* provider id */)[]; preferProviderPlotWhenLang: string }
export interface MetaView extends MetaRecord { sources: Partial<Record<MetaField, string>> /* which layer won each field */ }
export interface MetaProviderEntry { id: string; descriptor: { label: string; needsKey: boolean; settings: readonly SettingField[]; secrets: readonly string[] };
                                     load(): Promise<MetaProvider> }   // lazy, so a disabled provider costs no bytes
export function mergeMeta(provider: MovieDetail | SeriesDetail, records: readonly Partial<MetaRecord>[], policy: MergePolicy): MetaView;
```

### 4.4 When, caching, rate limits

- **When:** never in bulk. Grids and rails draw provider posters only. Enrichment starts for the focused item after 300 ms of focus
  rest (hero/backdrop/logo) and fully on detail open. With 31k movies this means tens of requests per session, not thousands.
- **Caches:** match results `match:{ItemKey}` → `{id, score, at}` 30 d, negative 24 h; records `meta:{MetaId}:{lang}` 7 d; provider
  detail 7 d. Persisted in the store's `meta`/`details` caches with LRU caps (TV 3k entries, native/web 20k), plus React Query in
  memory (`staleTime` = TTL). Error responses are never cached (ARVIO `A/network/OkHttpProvider.kt:290-293`).
- **Rate limits:** TMDB documents that it rate-limits (developer.themoviedb.org/docs) without a ceiling we verified, so we self-limit:
  4 concurrent with priority lanes (immediate 2 / deferred 1 / background 1, after ARVIO `A/network/TmdbPriorityDispatcher.kt:39-55`), honor
  429 `Retry-After`. Cinemeta: 2 concurrent, honor `Cache-Control: max-age=10800`. These budgets are separate from the IPTV host budget.

### 4.5 Image sizes per device class

`DeviceClass = 'tv-low' | 'tv' | 'phone' | 'tablet' | 'desktop'`; `tv-low` = Tizen ≤ 2021, webOS ≤ 6, or an Android TV with ≤ 1.5 GB RAM.
TMDB widths from its configuration (posters 92/154/185/342/500/780, backdrops 300/780/1280), never `original` (R-stack §1.6):

| Slot | tv-low | tv | phone/tablet | desktop |
|---|---|---|---|---|
| grid/rail poster | w185 | w342 | by `PixelRatio` × slot (w185-w342) | w342 |
| focused/hero poster | w342 | w500 | w500 | w500 |
| backdrop | w780 | w1280 | w780 | w1280 |
| cast | w185 | w185 | w185 | w185 |
| episode still / logo | w300 | w300 | w300 | w300/w500 |

Provider TMDB-hosted art is rewritten to these sizes; other provider hosts are used as-is. Native: expo-image `memory-disk` with
`recyclingKey`; web/TV: `<img decoding="async">` with explicit width/height (`loading="lazy"` does not exist on Chromium 68/69, so the
virtualizer carries the load), ≤ 60 mounted posters, `drawDistance` one row above and below on TV.
**Decoded-image budget:** 60 mounted w342 posters ≈ 42 MB decoded (342×513×4), w185 ≈ 12 MB, hence w185 on tv-low. Provider live logos
cannot be resized (no proxy): 5k sit on one provider CDN (R-data §3), often large PNGs decoded at full size by Chromium 68; the live smoke
samples ≤ 20 logos sequentially for byte size and dimensions and the result is documented. Dead logo hosts get a 24 h negative cache
and an initials placeholder; http logos on the https web origin are blocked or auto-upgraded by Chrome (documented, §5.10).
**Held keys:** while a key repeats faster than 8 Hz, cells render placeholders and `<img src>` is set only after ~120 ms of rest, so a
20 Hz scroll does not queue hundreds of decodes.

---

## 5. App architecture

### 5.1 Stack (from R-stack, pinned)

Native (phase 2): `expo@58.0.25`, `react-native` = `npm:react-native-tvos@0.88.1-0`, `@react-native-tvos/config-tv@0.1.7`, `react@19.3.0`,
React Navigation 7.5.1 / native-stack 7.21.0, `expo-image@58.0.18`, `expo-sqlite@58.0.17`, `expo-secure-store@58.0.3` (credentials),
`expo-keep-awake` (version pinned when the native shell lands).
Web/TV: `react-native-web@0.21.4` + `react-dom@19.3.0` on **`vite@7.3.8`** (2026-11-09; bumped from 7.3.1 in one dedicated change that
also bumps the player fixtures `fixtures/apps/{web,web-video-only,tizen,webos}`) + `@vitejs/plugin-react@5.2.0`, TV with
`@vitejs/plugin-legacy@7.2.1` (last 7.x; `chrome 68`, `renderModernChunks:false`, crossorigin strip as in the player TV fixtures),
`@noriginmedia/norigin-spatial-navigation@3.4.0`, app-owned stack. Shared: `@legendapp/list@3.7.2` (the version R-stack probed; 3.9.x is
evaluated by the perf spec before any bump), `zustand@5.1.0`, `@tanstack/react-query@5.107.1` (metadata only).
**No Electron dependency or target until the user answers U4.** Packaging: Tizen Studio CLI (`.wgt`), `@webos-tools/cli@3.2.6` (`.ipk`).
Storage choice change vs R-stack: `idb@8.0.4` instead of `idb-keyval` because the store needs multi-store transactions for the atomic
generation swap; it is still a 1.35 kB wrapper.

### 5.2 Folder layout

```
(repository root)
  pnpm-workspace.yaml            # + 'apps/iptv/*'
  packages/{source-core,source-m3u,source-xtream,source-stalker,epg-xmltv,meta-core,meta-tmdb,meta-cinemeta,catalog-store,subs-srt}/
  fixtures/iptv/                 # synthetic generator + edge corpora (§7.1); never real provider data
  tests/iptv-mock/server.mjs     # mock Xtream/Stalker/M3U/XMLTV/TMDB/Cinemeta (§7.2)
  tests/live-smoke/              # opt-in live smoke (§7.4)
  apps/iptv/
    app/                         # @monktv-app/iptv: shared screens/logic, no bundler, no native deps
      src/contracts/             # app-internal seams (§5.18), type-only
      src/testing/               # FakeDataClient + fake player for screen tests
      src/screens/{home,live,guide,movies,series,detail,search,settings,onboarding,player}/index.tsx   # each exports `Screen`
      src/data/                  # RPC client, worker host, SourceRecord wiring, sync scheduler, ConnectionGuard, lessons
      src/platform/              # keys, lifecycle, keep-awake, storage seams (.web/.tizen/.webos/.native)
      src/ui/  src/focus/  src/nav/  src/image/  src/player/  src/shell/
      package.json "imports": { "#app-plugins/ui": …, "#app-plugins/worker": … }   # .d.ts for tsc, alias per target in Vite
    native/                      # Expo app (Metro), phase 2; targets/{phone,tv}/plugins.{ui,worker}.ts
    web/                         # Vite app; targets/{web,tizen,webos,vidaa}/plugins.{ui,worker}.ts + tsconfig.json each
                                 # vite.config.ts (app), vite.worker.config.ts (data-worker.js), vite.epg.config.ts (epg-addon.js)
                                 # src/worker/data.worker.ts, src/worker/epg-addon.ts
```

The plugin registry is split by thread: `plugins.ui.ts` imports only `*/descriptor`, `*/resolver` and meta/subtitle entries (lazy
`load()`); `plugins.worker.ts` imports source root entries. Both end in `satisfies AppPluginsUi` / `satisfies AppPluginsWorker`, and each
target has its own `tsconfig.json` so `tsc` checks every target's wiring. The UI bundle therefore never carries a sync client.

### 5.3 Sections and navigation

| Section | Content | Data path |
|---|---|---|
| Home | Continue watching (movies + next unwatched episode, §2.1), favorite channels with now/next, recently added movies and series (`order('added')`) | snapshot + `user` |
| Live TV | 3 panes: category rail (Favorites, History, Catch-up, All, custom, provider groups with counts; default: provider order, 'Saga: …'-style editorial runs of > 20 categories collapsible) · channel list (number, logo, name, now + progress) · preview pane. Preview is **opt-in "OK previews first"** (OwnTV) because each preview is a connection. Separator rows render as headers. Rail focus changes apply after **200 ms of focus rest** (holding Down does not rebuild a 9k list per step). Number entry up to 6 digits with name preview, `0` = last channel (StreamVault `SVp/PlayerZapActions.kt:18-27,195-252`). Channel numbering modes: provider `num` / per group / 1..n file order when `tvg-chno` is absent (StreamVault `SVp/PlayerZapActions.kt:366-371`). Variant groups (`group` column) get a "choose feed" picker | snapshot, `epg.nowNext` for visible rows only |
| Guide | EPG grid **scoped to the selected group** (same rail as Live), opens at now with the now-line at 1/3, preview on top (TiviMate/OwnTV layout); every channel of the group is listed, channels without data get one "No information" block; archive channels show "Earlier" days from `epg.archive` | `epg.window` |
| Movies / Series | category rail + poster grid over `reps(cat)`, sorts provider/added/name/rating; detail with resume, versions, cast; series → seasons → episodes (`detail()` on open) with per-episode progress, watched marks (≥ 90 %), "mark season watched", auto-next countdown (stretch) | snapshot + lazy detail + meta |
| Search | one field, results grouped Live / Movies / Series, uFuzzy (`intraMode:1`, latinized), 150 ms debounce on TV, ≤ 50 per section, focused section first; digits also match channel numbers; adult/locked items excluded | `store.search` in the worker |
| Settings / Sources | add source (remote-friendly fields, §5.15), detection and probe result, account status/expiry/connections, EPG sources and offsets (per source and per channel), metadata providers (Cinemeta opt-in, TMDB key), parental PIN (5 tries then 5 min lockout) and locked groups, hide/rename/reorder groups, player preferences, per-source UA (native), diagnostics with redacted log export | kv + secrets store; forms generated from descriptors' `form`/`settings` |
| Player | full screen, HUD, zap (debounced), mini-guide, audio/subtitle pickers, catch-up "watch from start"; aspect/zoom modes and sleep timer are backlog | `@monktv/player-web` / native |

Navigation: React Navigation on native; on web/TV an app-owned zustand stack with a Back ladder (Back closes the IME first, then overlay →
leaves pane → pops screen → asks to exit; on tvOS Menu at the root exits, store guideline), History API only in the `web` target.

**Multi-source.** One active source at a time with a source-switcher pill (OwnTV); channel numbers are per source. Search and Favorites
offer "All sources" (results tagged by source; duplicates across sources are not merged in v1). Each source has its own ConnectionGuard.

### 5.4 Focus

Native TV: react-native-tvos focus engine (`hasTVPreferredFocus`, `TVFocusGuideView`, `nextFocus*`). Web/TV: norigin `useFocusable`
on RNW host refs; EPG time-aligned movement through norigin's documented `onArrowPress` override; on tv-low `init({ throttle: 100,
throttleKeypresses: true })` (norigin `docs/guides/performance.md`). Focus state never lives in React state per cell: one focused index per
list in zustand, so a key press re-renders two cells, not the list. `scrollToIndex({ animated: false })` on TV.

### 5.5 Virtualization and EPG grid

Legend List everywhere with `getFixedItemSize`; grids are lists of rows of N posters; `data` is the index view (§2.2). Legend List
documents `data` as an array: the perf spec measures a `Uint32Array` view against a plain `number[]` copy (`Array.from`, 31k ints ≈ 250 kB)
and keeps the typed array only if it works and is not slower. `keyExtractor` returns the row index as string; `recycleItems` on and off are
both measured. A category swap is measured as a data change and as a keyed remount; the faster one wins (Legend List recomputes positions
for every item on data change, `react-native.web.mjs:3674-3800`). `#root { display:flex }` is mandatory (without it all 31,000 cells
mounted, R-stack §2.3). EPG: vertical Legend List of channel rows; horizontal is a `windowStart` snapped to 30 min plus a 2 h width on TV,
each row rendering programmes found by binary search in its `start/stop` arrays; no nested horizontal scroller (ARVIO
`AW/components/livetv/GuideGrid.tsx:11,227`, ARVIO Android `A/ui/screens/tv/live/GuideRenderWindow.kt`). Now/next ticking: one minute timer
updates a single "now" atom; only visible rows subscribe.

### 5.6 EPG data

Sources in priority order: user XMLTV URLs, provider `xmltv.php`, M3U `url-tvg`/`x-tvg-url`. Ingest filters `<programme>` by the owned
epg-id set while parsing (OwnTV: 10-20x fewer rows, `OC/repository/EpgRepository.kt:334-337`), keeps now−2 h … +3 d on TV / +7 d native,
applies `tvg-shift` and per-source/per-channel offsets, parses the `+HHMM` offset, enforces `XmltvLimits`, and runs the dedupe pass: sort
by start, drop exact duplicates, merge same-title overlaps, keep-first for different-title overlaps, drop "EPG non disponibile" fillers
(R-data §7). `desc` is stored cold (`epg.desc`). Channel matching: exact normalized id → normalized name (OwnTV thresholds: auto ≥ 0.92,
suggest ≥ 0.74, number mismatch never matches, so `+1/+2` timeshift channels and RAW/HEVC/FHD variants are not cross-attached); 791 of
992 provider ids are not XMLTV-style, so the name pass matters. Matches persist in `user`; suggestions (0.74-0.92) get a "Match EPG"
review list (stretch).
- **Freshness:** refresh EPG when `epg.horizon(source) < now + 12 h` or every 12 h, whichever first; checked at app start after first
  paint and by an in-app timer every 30 min (web TVs have no background tasks); conditional GET; paused while playing.
- **Short EPG:** only for visible channels that **have** an `epg_channel_id` but no XMLTV rows (≈ 700 of 9,086; without an id the panel
  returns nothing), negative cache 8 h per stream, background lane, ≤ 6 requests/min, ≤ 24 channels per screen (ARVIO caps at 24,
  R-arvio §1.6); titles are base64; use `start_timestamp`/`stop_timestamp`, never the local strings (R-data §7).
- **Archive:** for an archive channel's "Earlier" / catch-up day view, `get_simple_data_table&stream_id=` on demand, foreground lane,
  cached per channel-day (OwnTV `OC/parser/XtreamClient.kt:525-540`, "often several days more than xmltv.php carries"; StreamVault
  `SV/remote/xtream/XtreamProvider.kt:534`). This provider's xmltv.php covers only −24 h…+24 h (R-data §7).

### 5.7 State and storage

- zustand: UI, focus indexes, nav stack, player session. React Query: metadata and provider detail only. The catalog is the snapshot.
- Native: `expo-sqlite` for snapshot BLOBs, EPG day blobs, caches, user state; `expo-sqlite/kv-store` for prefs; `expo-secure-store`
  for every field a descriptor lists in `secrets`, plus the fallback get.php URL and secret URL prefixes.
- Web/TV: `idb` (stores `chunks`, `manifests`, `cache`, `user`, `secrets`); `localStorage` (try/catch) for tiny prefs. There is no secure
  storage on web/TV: credentials sit in IndexedDB, are wiped on "remove source", and this is documented (shared-TV risk, §10).
- Logging always goes through `@monktv/player-core` `redactUrl`/`redactHeaders` (README "Privacy") plus the descriptors' `secrets`; source
  configs are never logged. Backup/export of settings (secrets excluded) is backlog.

### 5.8 Startup path (warm, snapshot present)

1. `index.html`: inline dark background and `#root{display:flex}`, one classic script (TV) or module (web).
2. Entry chunk renders the shell, reads prefs synchronously (localStorage / kv), and **in parallel** (a) opens IDB with `idb` on the UI
   thread and reads the manifest plus the **hot columns of the last section** (≈ 10 ms of record reads), (b) boots the data worker, whose
   script parse and IDB open are therefore off the critical path.
3. The UI renders the last screen with focus restored. No network on this path.
4. Optional "resume last channel": `resolve` from the snapshot row, `ConnectionGuard.acquire`, `player.load`.
5. After first focus + idle: lazy chunks for other screens, warm columns, EPG now/next for visible rows, then the stale-check refresh
   (paused while playing).

Cold start (no snapshot): onboarding → add source → probe → live sync → Live screen; VOD/series fill in with a progress chip.

### 5.9 Per-platform builds

The build table in R-stack §5 applies, with the support status of the banner at the top (TV and VIDAA best effort until the device gate).
The plugin set per target is §1.4 of this document, resolved by `#app-plugins/ui|worker` → `targets/<target>/plugins.{ui,worker}.ts`, and
the player preset by `#monktv-preset`. `BuildTarget` (§2.3) is a constant per target, so `liveFormats`, `canSetForbiddenHeaders` and
`deviceClass` are tree-shaken constants, not runtime sniffing (tv vs tv-low on Tizen/webOS is read once from the platform version API and
cached; it only selects limits and image sizes). Tonight: `web` and `tizen`; `webos` if its acceptance passes; `vidaa` later.

### 5.10 Network realities (documented, not worked around)

| Build | Xtream / M3U / XMLTV API | Stalker | http provider from the app | Streams |
|---|---|---|---|---|
| RN native | yes (no CORS; `credentials:'omit'`) | yes (phase 2) | yes with cleartext/ATS exceptions | any engine |
| Web, https origin | only if the provider sends `Access-Control-Allow-Origin` **and** serves https | no | **blocked** (mixed content) | `<video src>` needs no CORS; hls.js/mpegts.js need CORS on playlists and segments; an https→http redirect is mixed content |
| Tizen / webOS packaged (`file://`) | if ACAO (plan on server CORS being required, R-stalker §3.1) | no | allowed per caps policy, device gate pending (docs/decisions.md Q7) | same CORS rule |
| VIDAA (hosted https) | if ACAO + https | no | blocked | same |

A tested provider sends ACAO `*` and serves https **for the API endpoints only; no media stream was opened**.
Xtream live/VOD URLs commonly 302 to an http:// edge addressed by IP, sometimes with a token (ARVIO Web handles exactly this,
`AW/lib/liveTvPlayback.ts:281-299` `isInsecureIpMedia`, `:155-158`). Such a redirect is classified as `NETWORK_MIXED_CONTENT`
(`params.redirect:true`) where the final URL is observable (fetch `Response.url`, hls.js/mpegts.js loader URLs), else as a network error
with that hint. The web build is declared working for this provider only after the opt-in live smoke's single muted open of a live, a
movie and a timeshift URL (§7.4). Logos/posters on http hosts in the https build are auto-upgraded or blocked by Chrome (empty tiles →
initials placeholder). Missing ACAO → `NETWORK_CORS` with a message naming the provider host as `HOST` and the fix ("ask your provider or
use the Android/iOS app"); for most IPTV panels this is the expected web/TV outcome. Custom headers (`#EXTVLCOPT` user-agent/referrer)
on web/TV → the player's `NETWORK_HEADERS_UNSUPPORTED`. Recording is native-only (no remux on web/TV). No proxy server, no remux,
no transcoding. **No http-hosted app origin** (recommended answer to U3): it would send provider credentials from a non-secure page
and exists only to get around mixed-content blocking (Vibo has to tell users to click through "Connection is not secure",
`peers/vibo/webplayer.html:84`).

### 5.11 Provider etiquette in the UI

Zap: an isolated CH± tunes at once; a press within 1.5 s of the previous press, or within 4 s (`ZAP_BURST_WINDOW_MS`) of the last tune
that opened a stream, is part of a burst and tunes 500 ms after the key rests (OwnTV `OA/features/live/ZapTuneDelay.kt:3-34`: 13 streams in
3.6 s locked an account), so a burst costs one open even with a pause before it (A-real-after R1: 3 slow zaps, then 3 fast presses 3.5 s
later had cost 2 opens). The 500 ms never wait for a close. One stream in all, the preview pane included (§2.4); the
previous stream is aborted, stopped and released before the next `load` (§2.4 close before open). Background sync and EPG pause while a
session may hold a stream (loading, playing, buffering, ready, paused) or the app is hidden; a request already in flight finishes (API
only, never a stream). No speculative stream requests, ever: no warm-ups, probes or prefetch of stream URLs when a list, a detail page,
the versions picker or a menu opens or the focus moves; `canPlay` badges use a synthetic URL; onboarding never GETs a pasted stream URL
(a short `/u/p/id` URL goes to the Xtream probe, an HLS playlist is rejected as a channel list). The preview pane and full screen are
one stream (layout only).

Newest action: only the PlaybackController decides which play action is the newest. `play()` takes a request, or a function that reads
it (row, progress write), and counts as the newest from the call on. Every newer press, CH±, stop and Retry replaces a press that still
reads, and a press replaces a waiting CH±. A stream opens (`load`) only when nothing is pending: otherwise it gives its lease back, waits,
and passes the checks again if it is still wanted. A live channel that already plays or opens is never opened again (OK on it cancels a
waiting CH±). `play()` answers whether the caller should show it now. With an `AbortSignal` (the screen is left) it answers as soon as
the session starts, so the Player (or the preview) opens at once and shows the wait or the error: it never waits for the stream to
load. An abort, or a newer press that plays nothing, only drops the press that still reads; it never stops a session.
In Live, Back while a channel is read, or opens in the preview pane, cancels it and does nothing else. The bar of a film can be dragged
(touch and mouse): it seeks once, where it is let go, and stays there until the film gets there. Seek presses add up: each one
starts from where the film is going, not from the time the player still reports, and seeks at once (`seekBy`; the bar uses `seekTo`).
CH± without a live channel to step from changes nothing: a press that still reads, and the digits in Live, go on. After a refresh CH±
first looks up the playing channel (local data). Only Live and Player show video: going to any other screen stops what plays and drops
what waits for show.

### 5.12 Lifecycle and the single player surface

- Web/Tizen/webOS: `visibilitychange` + `pagehide` (and webOS relaunch via `webOSRelaunch`); RN: `AppState`. On hide: save progress,
  `player.stop()`, release the lease, pause sync and timers. On show: re-acquire, re-resolve (Stalker/tmp links need it), resume timers,
  run the stale checks. If hide found an error, or a film or recording that had ended, show brings that back and opens nothing: only
  Retry, Play or another press does. Hide also ends an automatic retry or alternate format on its way. A press that still reads at show
  goes first; what hide saved runs only if that press plays nothing.
- One persistent player layer mounted once at the root, outside the screen stack. Preview pane → fullscreen → Guide mini-player resize and
  move that layer; the `<video>` is never re-parented (the HTML spec pauses a media element removed from the document; TVs usually have one
  hardware decoder; OwnTV "OK goes full screen with no reload", R-iptvapps §4).

### 5.13 Keep-awake / screensaver

Per-target seam `platform/keepAwake.{web,tizen,webos,native}.ts`, active only while video plays: web → Wake Lock API (secure context
only, feature-detected); Tizen → `webapis.appcommon.setScreenSaver(…SCREEN_SAVER_OFF/ON)` (Samsung Product API, needs `$WEBAPIS/webapis/webapis.js`;
device-gate check); webOS → no public web-app API is known to us, media playback is expected to inhibit it (device-gate check; Jellyfin's
`'screensaver'` flag, `peers/jellyfin-webos/frontend/js/webOS.js:31`, refers to Jellyfin's own screensaver, not the system's); native →
`expo-keep-awake`. Unit test: the seam is called on play/pause/stop/hide.

### 5.14 Remote-control key map

| Action | Tizen | webOS | Android TV / Fire TV | Apple TV | Web |
|---|---|---|---|---|---|
| Back | 10009 | 461 | KEYCODE_BACK | Menu | Escape / Backspace |
| CH+ / CH− | 427 / 428 (`ChannelUp/Down`, registerKey) | 33 / 34 | KEYCODE_CHANNEL_UP/DOWN | swipe up/down in fullscreen | PageUp / PageDown |
| Digits 0-9 | 48-57 (registerKey) | 48-57 | KEYCODE_0-9 | none → on-screen number pad | 0-9 |
| Info / Guide | 457 `Info` / 458 `Guide` (registerKey) | 457 | KEYCODE_INFO / KEYCODE_GUIDE | long-press select | i / g |
| Color keys | 403-406 (registerKey) | 403-406 | KEYCODE_PROG_RED… | none | F1-F4 |
| Play/Pause/FF/RW/Stop | 415/19/417/412/413 (registerKey; `MediaPlayPause` 10252) | 415/19/417/412/413 | KEYCODE_MEDIA_* | play/pause | Space, arrows |

Tizen keys are registered with `tizen.tvinputdevice.registerKey` in the tizen target only (Jellyfin registers the media keys this way,
`peers/jellyfin-tizen/tizen.js:183-189`; channel, digit, info and color keys use the same documented call; codes are confirmed with
`tizen.tvinputdevice.getKey()` at the device gate).
Fire TV and Siri remotes have no digit or channel keys: in fullscreen Up/Down zap, Left opens the channel list, Right the last-30 list (OwnTV
scheme, R-iptvapps §4), and an on-screen number pad exists. Key codes are constants per target; the e2e uses them.

### 5.15 TV onboarding and text input

Separate remote-friendly fields generated from the descriptors' `form` (Xtream: server, user, password; M3U: URL; Stalker: portal + MAC,
native only), not one free-text URL box; a "paste a full link" field remains for keyboards and phones. The IME opens on OK, Back closes the
IME before anything else, and norigin focus is suspended while it is open. Phone pairing over a LAN page (OwnTV `USER_GUIDE.md:62,172`,
StreamVault `ProviderQrPairingManager.kt:34,105`) is native-TV only (phase 2: Tizen/webOS web apps cannot listen on a socket); a cloud
relay would be a server and is user decision U7.

### 5.16 Distribution (documented before calling a build shipped)

- Tizen: sideloading needs a Samsung author certificate and a distributor certificate bound to the TV's DUID (Tizen Studio Certificate
  Manager); store distribution goes through Seller Office review.
- webOS: Developer Mode is a time-limited session that must be extended in the Developer Mode app (verify the current limit at the
  device gate); store distribution through the LG Seller Lounge.
- Play, App Store and Amazon Appstore: IPTV players must not bundle content; the listing and the first-run screen carry the "bring your
  own playlist" disclaimer.

### 5.17 Accessibility and i18n (baseline)

UI strings go through a catalog (Italian and English tonight); dates/times via the cached `Intl.DateTimeFormat`; TMDB `language` chain
lang → lang-REGION → en (Nuvio, R-arvio §5). Flag-emoji category names (near-universal for the tested provider, R-data §4) may render as tofu
on Tizen 2020/webOS 5 system fonts: on `tv-low` a leading regional-indicator pair is mapped to its two-letter code; the TV e2e takes a
visual snapshot. Focus changes set `aria-label`s that TV screen readers announce.

### 5.18 App-internal seams (`apps/iptv/app/src/contracts/`, type-only)

```ts
export interface DataClient {                     // implemented over RPC to the worker (web/TV) or in-thread (RN, tests)
  sources(): readonly SourceRecord[]; activeSource(): SourceId | undefined; setActiveSource(id: SourceId): void;
  addSource(input: SourceInput): Promise<AddSourceResult>; removeSource(id: SourceId): Promise<void>;
  section(source: SourceId, kind: MediaKind): SectionView | undefined;  // hot columns on the UI thread
  row(source: SourceId, kind: MediaKind, i: number): Promise<RowView>;
  detail(ref: ItemRef): Promise<MovieDetail | SeriesDetail>;
  search(q: string, o: SearchOptions): Promise<SearchResult>;
  epg: { nowNext(source: SourceId, idx: readonly number[]): Promise<EpgWindow>; window(source: SourceId, idx: readonly number[], from: number, to: number): Promise<EpgWindow>; archive(ref: ItemRef): Promise<EpgProgram[]> };
  user: UserState; sync: { status(): SyncStatus; refresh(source: SourceId): Promise<void>; on(cb: (s: SyncStatus) => void): () => void };
}
export interface SectionView { kind: MediaKind; count: number; categories: readonly Category[]; name(i: number): string; icon(i: number): string | undefined;
  flags: Uint8Array; ext: Uint8Array; num?: Uint32Array; members(cat: number): Uint32Array; reps(cat: number): Uint32Array;
  order(sort: SortKey, cat?: number): Uint32Array; rev: number }
export interface PlaybackController {             // owns the single player layer (§5.12), the lease and the zap debounce
  play(req: Omit<PlayRequest, 'row'> & { row?: RowView }): Promise<void>; zap(delta: 1 | -1): void; stop(): Promise<void>;
  layout(mode: 'hidden' | 'preview' | 'mini' | 'full', rect?: Rect): void; state(): PlaybackState; on(cb: (s: PlaybackState) => void): () => void;
  canPlay(row: RowView): 'yes' | 'no' | 'unknown' }      // from the player's canPlay with the build's caps table
export interface ScreenProps { params?: Record<string, string | number>; nav: Nav }
export interface Nav { push(screen: ScreenId, params?: ScreenProps['params']): void; back(): boolean; replace(screen: ScreenId, params?: ScreenProps['params']): void }
export type ScreenId = 'home' | 'live' | 'guide' | 'movies' | 'series' | 'detail' | 'search' | 'settings' | 'onboarding' | 'player';
export interface AppServices { data: DataClient; playback: PlaybackController; keys: KeyMap; target: BuildTarget;
  plugins: { sources: readonly SourceDescriptor[]; meta: readonly MetaProviderEntry[] };    // descriptors only (forms, detect)
  meta?: { view(ref: ItemRef, row: RowView, detail?: MovieDetail | SeriesDetail): Promise<MetaView | undefined> }; // stretch
  diagnostics: { log(): readonly string[] /* already redacted */ }; locale: 'it' | 'en'; marks: (name: PerfMark) => void }   // each screen owns screens/<id>/strings.ts {it,en}
export type PerfMark = 'app:first-focus' | 'source:probed' | 'catalog:live-ready' | 'catalog:all-ready' | 'nav:category-painted' | 'zap:load-called' | 'nav:back-focused' | 'search:results';
```

Every screen is `screens/<id>/index.tsx` exporting `Screen: (p: ScreenProps) => JSX.Element` and reads `AppServices` from a React
context (`useServices()`). `src/testing/fake-data.ts` implements `DataClient` over in-memory arrays generated from the fixture generator
with `--scale small`, so screen units test without the worker.

---

## 6. Performance budgets and how they are measured tonight

Fixture size for all budgets: the synthetic "user-scale" catalog (9,086 live / 30,809 VOD rows / 7,463 series, 4,448 EPG channels with
35.7k programmes, §7.1) served by the mock with brotli. CPU proxies: "6x" = Chromium CDP `Emulation.setCPUThrottlingRate {rate: 6}`
(R-stack's proxy); **"tv-low proxy" = rate 20** (R-data estimates 10-30x, R-libs 5-10x for 2020 SoCs), reported alongside a 15x run.
Gates: 1x budgets fail the build; 6x and 20x are reported and compared with the previous run (±20 % alert) until real-TV numbers exist.
Desktop numbers are proxies; the real-TV gate is §7.5. The cheapest real low-end CPU is a Fire TV Stick (Lite or 4K) running the web
build in its WebView (later the RN app); it is the first hardware to buy, before any Tizen/webOS set.

| Metric | Budget 1x / 6x (20x reported) | Measured by |
|---|---|---|
| Warm start → first focused cell (snapshot in IDB) | ≤ 800 ms / ≤ 2,000 ms | `performance.mark('app:first-focus')` in Playwright, `file://` TV builds and `web` |
| First run: probe OK → Live list interactive (gen 1, raw names) | ≤ 1,500 ms / ≤ 4,000 ms | marks `source:probed` → `catalog:live-ready` |
| VOD + series ingested (background) | ≤ 1,500 ms / ≤ 8,000 ms after live | mark `catalog:all-ready`; long tasks on the UI thread during ingest: none > 50 ms at 1x |
| XMLTV ingest (14 MB shape, gzip) with channel filter | ≤ 500 ms / ≤ 3,000 ms in the worker | worker marks, posted back |
| Big-JSON streaming parse (12 MB VOD list, forced over the cap) | report; ≤ 8x `JSON.parse` time | worker marks (judge bench 181-218 ms vs 21-29 ms) |
| Key → second frame, 31k grid and 9k list | p90 ≤ 50 ms / ≤ 100 ms | keydown → 2× rAF, 60 presses (R-stack probe method), **real cell** (poster `<img>`, title, badges, focus scale) |
| Category-rail focus rest → list/grid repainted (9k "All", 4,230-item VOD category) | ≤ 100 ms / ≤ 250 ms | `nav:category-painted` after the 200 ms rest |
| Zap key → `player.load` called (isolated: > 4.5 s after the last open, so no debounce, §5.11) | ≤ 50 ms / ≤ 150 ms; resolver makes 0 requests. Closer zaps (`zapSurfToLoadMs`, incl. the 500 ms wait): report only | `zap:load-called`; mock `/__stats` |
| CH± → first video frame (mock HLS and TS fixtures) | ≤ 1,500 ms at 1x, report at 6x | `requestVideoFrameCallback` where present, else `playing` |
| Back from player → list focused | ≤ 150 ms / ≤ 400 ms | `nav:back-focused` |
| Held-key scroll (20 Hz, 10 s) | ≤ 5 % frames > 50 ms at 4x; ≤ 1 image request per 120 ms rest | rAF histogram + `longtask` + request log |
| EPG window shift / channel page | ≤ 60 ms / ≤ 150 ms | marks around `windowStart` change |
| Search keystroke → results (excl. debounce) | ≤ 30 ms / ≤ 100 ms | `search:results` |
| JS heap, full catalog + EPG loaded (UI thread) | ≤ 40 MB; snapshot ≤ 6 MB | CDP `HeapProfiler.collectGarbage` + `Runtime.getHeapUsage` |
| Worker heap, peak during user-scale ingest / steady | ≤ 64 MB / ≤ 24 MB | CDP worker target |
| Huge fixture (TV build, `--js-flags=--max-old-space-size=256`) | no OOM, caps applied, typed message shown | huge perf spec |
| Decoded images | ≤ 60 mounted posters; w185 on tv-low | DOM count + size attribute check |
| Mounted list cells | ≤ 80 per screen | DOM count |
| Snapshot write / read (IDB) | ≤ 60 ms / ≤ 40 ms (Chromium, Firefox, WebKit, 1x) | store benchmark spec |
| Initial UI JS (gzip), TV incl. polyfills | target ≤ 200 kB, **report-only tonight** (R-stack probe: 185 kB without screens/player); player preset, every screen except Live, and the worker are lazy | size-limit on `dist/tizen`, `dist/webos` |
| Data worker / EPG addon (gzip) | report-only tonight; targets ≤ 45 kB / ≤ 30 kB | size-limit on `data-worker.js`, `epg-addon.js` |
| Initial UI JS (gzip), web | target ≤ 180 kB, report-only tonight | size-limit on `dist/web` |
| Native JS bundle | report only | `expo export -p android` size (phase 2) |

Harness: `apps/iptv/web/tests/e2e/perf.spec.ts` runs Chromium only (CDP), muted (`--mute-audio`, player `muted: true`), builds `web` and
`tizen` (from `file://`), writes `test-results/perf.json`. Firefox and WebKit run the functional specs and the IDB timings. Before §5.5 is
frozen, a list probe re-runs R-stack's measurement with the real cell, `Uint32Array` vs `number[]` data, `getFixedItemSize`, index keys,
`recycleItems` on/off and a category swap (R-stack's 34 ms p90 came from a text-only probe, `w1-stack/vite-tv/src/App.jsx:5-20`).

---

## 7. Test strategy

### 7.1 Synthetic fixtures (in repo, deterministic)

`fixtures/iptv/gen.mjs --seed N --scale small|user|huge` writes nothing from the real provider; names come from word lists, patterns
are reproduced from R-data counts:
- Xtream JSON for all actions: user-scale sizes; one-row-per-(stream,category) VOD duplicates; string/number mixes; `"0"`/null/24 null
  categories; junk extensions; flag-emoji category names; `XX:` prefixes, `[FEED]` tags, quality tokens, `+1` timeshift names, separator
  rows; `(YYYY) FHD/4K/SUB ITA` VOD names; TMDB ids on ~85 % with duplicate ids (versions) and a few **mis-tagged** ids; ids ≥ 2^31 and
  > 65k epg ids in `huge`; `get_series_info` with empty `seasons[]`, first-stream ffprobe objects (including an attached-pic PNG "video"),
  2 and 1,700-episode series; base64 short EPG with local strings + epoch; `get_simple_data_table` with 7 days; `player_api.php` bare with
  `auth`, `status` (active/Expired/Banned), `max_connections`, `allowed_output_formats` (including empty and lying), `server_info.timezone`,
  server time pairs.
- M3U_plus: same catalog incl. episodes (scales to 273k entries / ~75 MB for the TV stress run), Xtream-shaped and short `/U/P/ID` URLs,
  plain non-Xtream URLs, BOM+CRLF variant, `tvg-shift`, `tvg-rec`, `timeshift=`, `tvg-chno`, `catchup*`, plus the 16-case edge corpus from
  R-libs (a) re-written as our own files (peer test files are not copied).
- XMLTV: 4,448 channels, 435 with programmes, `+0100` offsets, ±24 h, exact duplicates, same-title and different-title overlaps, filler
  rows, entities, CDATA, a DST-crossing week (Europe/Rome, last Sunday of October and March); gz and plain; `huge` 100 MB / 7 days.
- Stalker: handshake/get_profile (status 0/1/2), 14-item pages, both series shapes, `create_link` with `ffmpeg ` prefix, XUI direct
  `play/live.php…play_token` cmds, `Authorization failed.` bodies; get.php Stalker exports (conjunction) and a normal get.php with a stray `mac=`.
- An **adult fixture** source (is_adult=1 and keyword categories) because the real provider has none (R-data §4).
- SRT corpus for §1.5: the R-srt 24 cases re-written as our own files plus trailing-space/tab/NBSP on index and timing lines, CRLF + trailing
  space, CR-only, UTF-16LE/BE with BOM, windows-1252, a 10k-cue file.
- Media: the existing `fixtures/gen.sh` streams (synthetic, silent or muted) are reused for play URLs.

### 7.2 Local mock server

`tests/iptv-mock/server.mjs`, `node:http` only, same toggle style as `tests/server.mjs` (`/x/<k=v;…>/…`):
`/get.php`, `/player_api.php?action=*` (incl. `&category_id=`), `/xmltv.php`, `/live|movie|series|timeshift/u/p/…` and short `/u/p/id`
(mapped to fixture media), `/stalker_portal/server/load.php`, `/c/`, `/lists/*.m3u`, `/tmdb/3/*`, `/cinemeta/*`, `/subs/*`
(plugins take a `baseUrl` option for tests). Toggles: `cors=off`, `auth=0`, `status=Expired`, `ttfb=ms`, `get884`, `enc=gzip|br|none`,
`maxconn=N` (counts concurrent streams; HTTP 458 above), `rate=429&retry=s`, `empty=live`, `bulk=512|truncate` (bulk list fails or is cut;
per-category works), `ignorecat=1` (panel ignores `category_id`), `drip=kbps`, `redirect=cross-host|http-edge`, `scale=small|user|huge`.
`/__stats` reports **max concurrent API requests per lane**, **max concurrent streams** and **max streams + API** per account, plus a
request log; e2e asserts them against §2.4, and that zapping 10 times in 3 s opens ≤ 3 streams. `/__reset` clears stats. Ports differ
from the player server (4100 http, 4101 second host for cross-host, 4543 https) so both can run.

### 7.3 Layers

- **Unit (vitest, Node):** M3U tokenizer (edge corpus, streaming chunk boundaries at every byte offset of a small file), Xtream
  normalizers, `detectInput` score/priority table (every §3 row incl. `&amp;`, triplet, prefixes, Stalker conjunction vs stray `mac=`,
  sub-path base, `output=mpegts`), rid derivation (Xtream-shaped, short form, tvg-id, hash, `#n`), URL/catch-up builders (server offset,
  IANA zone, DST fixtures, clock skew), Stalker URL discovery and cmd stripping, `cleanTitle`/channel names (R-data patterns,
  `IT:`/`SAS:` traps), `scoreMatch`, version grouping (mis-tagged id stays separate), EPG dedupe and timezone, columnar pack/unpack round
  trip (Uint16/Uint32 widths, f64 rids), hot/cold split, sort orders, CSR, reps, search ranking and `prev` idxs, admission caps, format
  version discard, orphan GC, quota fallback, SRT corpus; store contract run against `./memory`, and against `./idb` in Playwright (real
  IndexedDB, three engines). The **conformance kit** runs for every source plugin. Type tests with `expect-type`; TMDB wire types checked
  for assignability against `tmdb-ts`, Xtream wire types against `@iptv/xtream-api`, both as devDependencies only.
- **Integration (Node + mock):** each plugin's `probe`/`sync`/`detail`/`resolve` over the real `fetch`, through `HttpRouter` lanes;
  Xtream bulk → per-category fallback with loop guard; M3U single pass feeding three sinks; fallback identity test (favorite survives
  Xtream → degraded → Xtream).
- **E2E (Playwright, muted):** `web` (Chromium, Firefox, WebKit) and `tizen`/`webos` from `file://` (Chromium, with/without
  `--allow-file-access-from-files`), D-pad with the §5.14 key codes: worker `ping` and EPG addon loaded from `file://`; add get.php
  source → upgrade; probe failure → M3U with re-probe; expired account → account screen, no list request; Stalker link on web →
  limitation message; Live zap + number entry; category rail debounce; Movies grid → detail → versions; offline warm start from
  snapshot; `cors=off` → `NETWORK_CORS` UI; `redirect=http-edge` → `NETWORK_MIXED_CONTENT` UI; visibility hidden → lease released.
  Stretch specs: Guide, Series → episodes → resume, Search, PIN lock.
- **Contents and size:** extend `tests/preset-contents.mjs` to app dists with allow/deny per target and per thread (§1.4); es-check per
  file (`es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt` for TV app chunks and both worker files, R-stack §1.3;
  `es2017 --module …` for package dists); size-limit entries; notices per target incl. the worker files.
- **Lint:** `apps/iptv/app` has `no-restricted-imports` (`react-dom`, `react-native-web` internals, plugin root entries) and
  `no-restricted-globals` (`window`, `document`, `localStorage`) outside `*.web.ts(x)`/`platform/`, so shared code stays Metro-safe.
- **Long session (stretch):** a fake-timer soak (2 h simulated, real zaps against the mock) for leaks, minute ticks without list
  re-render, EPG midnight rollover.

### 7.4 Opt-in live smoke test

`MONKTV_LIVE_M3U_FILE=/abs/path pnpm smoke:live` (Node, not a browser; skipped unless the variable is set; never in CI):
- Reads the file (one get.php URL) in memory; never prints, logs or writes host, user or password; every URL in output goes through
  `redactUrl` and is shown as `HOST/***`.
- One global semaphore: one request at a time, ≥ 250 ms apart, 15 s timeouts. Sequence: `detectInput` → probe (1) → 3 category lists
  → 3 stream lists → 1 `get_vod_info` → 1 `get_series_info` (smallest) → 1 `get_short_epg` → 1 `get_simple_data_table` (an archive
  channel) → ≤ 20 logo HEAD/GETs sequentially for size and dimensions; `MONKTV_LIVE_XMLTV=1` adds `xmltv.php`.
- `MONKTV_LIVE_PLAY=1` only: read `active_cons`/`max_connections` from the probe and **refuse unless ≥ 2 slots are free**; then, one at a time,
  open a live, a movie and a timeshift URL with `redirect:'manual'` and a 64 KiB range read (no decoding, no audio device), recording
  status, redirect scheme/host class (`https`/`http`/`ip`) and CORS headers; then read `active_cons` again around one API call (§2.4).
- Output: counts, timings, fill rates, caps hit, snapshot size and the redirect classes only, to `test-results/live-smoke.json`
  (gitignored). The script ends by scanning its own output and logs for the credential substrings and fails if any is found.

### 7.5 Device gate (when hardware exists, U5)

In order: (1) classic `new Worker('./data-worker.js')` and `importScripts` from the packaged `.wgt`/`.ipk` origin; (2) IndexedDB
availability and quota there; (3) V8 code caching of `file://` scripts (cold vs second start); (4) RNW render + norigin focus on
Chromium 68/69; (5) the R-stack §6 budgets (start ≤ 4 s, key-to-paint p90 ≤ 100 ms, no OOM in 10 min, EPG shift ≤ 150 ms); (6) keep-awake;
(7) key codes; (8) hls.js/mpegts.js playback and `<track>` VTT rendering. Fire TV Stick WebView runs the same list first.

---

## 8. Build order and the cut line for tonight

Parallel agents work in separate worktrees by the build units in the orchestrator's plan (one owner per directory; shared root files
belong to `w0-scaffold`; the lockfile is produced once by w0, later units do not add dependencies). The cut line decides what must be
green tonight; stretch units are built in parallel but merged only if their own acceptance passes, and never block the MUST set.

**MUST tonight (skeptic's cut, all gates):** source-core (incl. `./testing`, `./json-stream`), source-xtream (+ get.php upgrade),
source-m3u, source-stalker `./descriptor`, catalog-store core + `./memory` + `./idb`, fixture generator + mock (user scale), apps/iptv
`app` + `web` with Onboarding/Settings (add source, upgrade result, account state), Live (list + zap, no preview, now/next only if the
EPG package is merged), Movies grid (provider art only); targets `web` and `tizen` (`file://`); perf spec for warm start, 9k list,
31k grid, category swap, zap → load; contents/es-check/size (report) for app and worker; live smoke without playback.

**STRETCH tonight (separate units, merge if green):** epg-xmltv + EPG addon + Guide; meta-core/cinemeta/tmdb + detail enrichment;
Series detail/episodes + progress UI; Search screen; `webos` target; `@monktv/player-subs-srt` package (standalone); huge-fixture perf run.

**NEXT:** `vidaa` target, auto-next, Match-EPG review UI, profiles/Kids, reminders, backup/export, multiview, trailer playback, aspect/zoom,
sleep timer. **Phase 2:** native app (Expo prebuild, `./sqlite`, source-stalker client, player-native, LAN pairing, keep-awake native),
opensubtitles, debrid, Electron (if U4).

## 9. Open decisions

Judges, closed in round 3: J1 approved (own M3U/Xtream/Stalker/TMDB/Cinemeta integration code, with the conditions in §0); J2 htmlparser2
behind the one-file SAX adapter; J3 SRT = `subsrt-ts@2.1.3` in a lazy plugin (§1.5).
User: (U1) `subtitleConverters` public API addition (until then the app converts and passes VTT); (U2) TMDB: user key only (recommended)
vs a bundled key; (U3) http-hosted web origin: **recommended no** (§5.10); (U4) Electron or no desktop in v1 (nothing Electron is built
until answered); (U5) real Tizen 2020 / webOS 5 sets and a Fire TV Stick for the device gate (otherwise TVs stay "best effort");
(U6) default single stream per account vs using all 3 for preview; (U7) phone pairing for TV onboarding through a cloud relay (a server)
or native-LAN only (recommended); (U8) Cinemeta opt-in default (recommended: asked during onboarding, off until accepted).

---

## 10. Judges (round 3)

Design: performance 7 (approve), API/DX + plugins 6.5 (not approved), IPTV practitioner 7 (not approved), skeptic 7 (approve),
completeness 6 (not approved); mean 6.7. Under the round-2 rule (pass only with no rejection and mean ≥ 7), the draft did not pass;
this document is the rewritten form, with every must-change below integrated. SRT: 4 of 4 judges picked B (§1.5); means A 2.25,
B 7.1, C 3.4, D 5.75.

| # | Judge | Must-change (short) | Handling |
|---|---|---|---|
| P1 | perf | Bounded Xtream ingest, streaming parser above a cap, per-category fallback, admission caps | Adopted: §2.8 (caps per DeviceClass, `@streamparser/json@0.0.26`, OwnTV loop guard, typed "too large") |
| P2 | perf | Store M3U play URLs (cold column, credentials out of chunks) | Adopted: `Locator` + `UrlTemplate` §2.1, cold column §2.2 |
| P3 | perf | No-worker fallback must not freeze; worker-at-packaged-origin first gate check | Adopted: §2.7 (streaming parser, blocking screen, no auto refresh), §7.5 check 1 |
| P4 | perf | Defer cleaning/grouping after first live commit | Adopted: gen 1 raw → `derive()` gen 1.1, columns posted without re-read (§2.7) |
| P5 | perf | Budgets for category switch, zap → load, Back → focus; rail debounce | Adopted: §6 rows, 200 ms rail rest (§5.3) |
| D1 | DX | Worker build recipe does not build/ship | Adopted with a different recipe than the judge's preferred `?worker&inline`: separate Vite **library** iife builds (`data-worker.js`, `epg-addon.js` via `importScripts`), explicit core-js, es-check/size/notices on the files, `file://` e2e (§2.7). Reason: no duplicate string copy in the entry chunk, es-check sees the code, worker off the UI critical path |
| D2 | DX | `sync(kinds, sinks)`; one M3U download for all kinds | Adopted (§2.3, §2.7) |
| D3 | DX | URL column with credential-free templates | Adopted (= P2) |
| D4 | DX | resolvePlay cannot live in the worker; split SyncSession / PlayResolver | Adopted: `./resolver` on the UI thread with `RowView` in `PlayRequest`; refresh closures UI-side (§2.3, §2.6) |
| D5 | DX | Descriptors for plugins a build leaves out | Adopted: `./descriptor` per plugin, `DetectResult.available:false` (§1.2, §2.3) |
| I1 | IPTV | Do not gate live format on `allowed_output_formats`; per-channel lesson | Adopted: tie-break only, 7-day lesson (§2.6) |
| I2 | IPTV | Qualify "works everywhere"; classify mixed-content redirects; smoke opens | Adopted: §5.10, §2.4, §7.4 (opens only with ≥ 2 free slots) |
| I3 | IPTV | M3U data model has no URL | Adopted (= P2) |
| I4 | IPTV | Stable ItemKeys across upgrade/fallback | Adopted: one rid rule for both plugins, same SourceId, migration test (§2.1, §2.3) |
| I5 | IPTV | Archive schedule via `get_simple_data_table` | Adopted (§5.6, `epg.archive`) |
| I6 | IPTV | Catch-up shapes through ConnectionGuard, no up-front probing | Adopted (§2.6) |
| I7 | IPTV | EPG refresh tied to horizon | Adopted: horizon < now+12 h or 12 h (§5.6) |
| S1 | skeptic | Cut scope tonight | Adopted with one change: the cut line is in §8 as MUST; because tonight runs parallel isolated units, the skeptic's NEXT items that are self-contained packages run as STRETCH units that cannot block MUST |
| S2 | skeptic | Stalker-in-get.php conjunction | Adopted, verified at `SVd/usecase/ValidateAndAddProvider.kt:555-570`; MAC validity is checked after the claim (as StreamVault does), not as part of it (§3) |
| S3 | skeptic | TV support status in DESIGN | Adopted: banner at the top, §5.9 |
| S4 | skeptic | Snapshot buffer ownership | Adopted: ownership table §2.2 |
| S5 | skeptic | Remove the Electron pin | Adopted (§5.1, U4) |
| C1 | completeness | Worker model contradiction, worker-heap budget | Adopted (§2.2, §6) |
| C2 | completeness | Identity across fallback | Adopted (= I4) |
| C3 | completeness | Episode identity and progress model | Adopted: `EpisodeKey`, cadence, ≥ 90 %, resume, next episode (§2.1); auto-next UI is NEXT |
| C4 | completeness | Lanes and combined connection accounting | Adopted with a stated assumption for `max_connections = 1` (API next to the single stream), checked by the live smoke (§2.4) |
| C5 | completeness | Lifecycle; single persistent player surface | Adopted (§5.12) |
| C6 | completeness | Screensaver / keep-awake | Adopted with a correction: Jellyfin's `'screensaver'` is its own screensaver; Tizen uses `webapis.appcommon.setScreenSaver`, webOS is a device-gate check (§5.13) |
| C7 | completeness | Remote key map | Adopted (§5.14); Tizen codes confirmed at the device gate |
| C8 | completeness | TV onboarding and text input | Adopted: form fields from descriptors, IME/Back rule, LAN pairing native-only, relay = U7 (§5.15) |
| C9 | completeness | Plugin settings contract | Adopted: `form`, `settings`, `secrets` on descriptors and meta entries (§2.3, §4.3) |
| C10 | completeness | Subtitle-provider contract | Adopted: `SubtitleProvider` in meta-core, id lookups only, no moviehash (§2.3) |
| C11 | completeness | Multi-source aggregation | Adopted minimal: one active source + switcher, "All sources" for Search/Favorites (§5.3) |
| C12 | completeness | EPG freshness, short-EPG cap, archive, cold desc | Adopted (§5.6, §2.5) |
| C13 | completeness | Ingest limits incl. XMLTV caps, huge fixtures | Adopted (§2.8, `XmltvLimits`, §7.1) |
| C14 | completeness | Zap latency budget, resolver sync | Adopted (§6, conformance kit) |
| C15 | completeness | Persistence versioning and recovery | Adopted (§2.2) |
| C16 | completeness | DST and clock skew | Adopted (§2.6); ARVIO offset citation corrected to `IR:10215-10223` |
| C17 | completeness | Distribution per platform | Adopted (§5.16); the webOS Developer Mode limit is to be verified, not asserted |

Should-change items adopted: AppPlugins typed and split by thread, SourceRecord, numeric scores, secrets, peer dependencies, typed sinks
and caches, `archiveDays` column, episode sink, host-routing client, `onRevoke`, conformance kit, 20x proxy and Fire TV Stick, list
re-probe with the real cell, norigin throttle and held-key image policy, decoded-image budget and logo sampling, collator/Intl reuse,
uFuzzy `prev` idxs, UI-thread hot read at start, M3U URL-path-first tokenizing, per-section widths, huge fixture, group representatives,
short-EPG throttle, per-source UA, `output=mpegts`, `tvg-shift`/`tvg-rec`/`timeshift`/`tvg-chno`, group-scoped Guide with "No information"
rows, account check before fallback, DST, series parity items (model now, auto-next later), stream-limit retry, vite 7.3.8, U3 → no,
Cinemeta opt-in with disclosure, fallback URL in the credential record, version grouping guard, smoke slot check, report-only initial-JS
and per-package budgets, lint for Metro safety, J1/J2 rulings, channel numbering modes, flag-emoji rule, i18n baseline.
Deferred to NEXT (tracked in §8, not dropped): profiles/Kids, reminders, multiview, pause-live beyond the HLS DVR window (never a local
buffer on web/TV), trailer playback, aspect/zoom, sleep timer, backup/export, long-session soak (stretch), tmdb reverse index and
watchlist, recording (native-only, documented on web/TV).

Remaining risks (accepted, tracked): RNW below its documented floor on every TV; packaged-origin Worker/IDB/code-cache unverified;
Hermes has no worker (streaming parser in slices on RN); M3U-only providers cost 30-60 s first syncs on TV Wi-Fi; provider logo CDNs can
dominate jank with no allowed mitigation beyond fewer mounted logos; the desktop-to-TV factor is unmeasured; server-side HLS sessions
may outlive `player.stop` on 1-3 connection accounts; most IPTV panels lack ACAO, so web/TV will often end at `NETWORK_CORS`; credentials
in plain IndexedDB on shared TVs; Cinemeta/TMDB have no SLA (always non-fatal); subsrt-ts has one maintainer and a 3-year release gap
(re-checked every bump, swappable behind `srtToVtt`); owning parsers means growing the edge corpus with every bug report.
