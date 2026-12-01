# R-stalker: Stalker/Ministra (MAG) portal protocol, JS libraries, and which platforms can speak it (plus Xtream/M3U/XMLTV CORS)

Date: 2026-11-28. Scope: research only. No portal was contacted and the tested provider was not touched.

Evidence prefixes:
- `peers/` = `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/peers/`
- `SV/` = `peers/streamvault/data/src/main/java/com/streamvault/data/remote/stalker/`
- `OC/` = `peers/owntv_core/core/src/main/java/tv/own/owntv/core/stalker/`
- `AW/` = `peers/arvio/repo/web/`, and `AA/` = `peers/arvio/repo/app/src/main/kotlin/com/arflix/tv/data/api/`
- `MW/` = the public Stalker Middleware server source (Infomir), read from the GitHub mirror `iptvhakr/stalker_portal@master`. It ships under the proprietary "Stalker Middleware License Agreement" and `server/lib/core/stb.class.php` is ionCube-encoded, so the handshake/get_profile server code cannot be read.
- `KP/` = Kodi `kodi-pvr/pvr.stalker@Piers` (GPL-2.0, last push 2026-11-17), files `src/stalker/*` and `lib/libstalkerclient/*`.

Downloaded copies are in `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/w1-stalker/` (`portalsrc/`, `kodi/`, `pk/`, plus RN networking sources).

---

## 0. Verdict

1. **Stalker cannot work from browser JavaScript.** It needs `Cookie: mac=…` and a MAG `User-Agent`. `Cookie` is a forbidden header everywhere, and Chromium silently drops a `User-Agent` set from fetch. Ministra also sends no CORS headers (`MW/server/load.php:6-9`, `MW/server/lib/ajaxbackend.class.php:29`). This rules out hosted web, RN Web in a browser, Tizen and webOS packaged web apps that use plain fetch, and the Electron/Tauri renderer. ARVIO Web does Stalker only through its own server proxy (`AW/lib/stalker.ts:5-9`, `AW/app/api/proxy/route.ts:35-43`). Under our rules this is a browser limitation: **document it, do not proxy it.**
2. **Stalker works on RN native** (Android, Android TV, Fire TV, iOS, tvOS), with one non-obvious requirement: `fetch(..., { credentials: 'omit' })`. Otherwise RN's cookie jar overwrites or mangles our hand-set `Cookie: mac=` header (section 3.2).
3. **webOS can get Stalker later** through a documented LG JS service (Node.js bundled with the app; webOS 5/6 ship Node v8.12.0). **Tizen cannot get it** for a normal developer: the web service app needs partner-level certification. Tizen/webOS Stalker should be "not supported", or a later webOS-only add-on.
4. **There is no Stalker library on npm worth using** (section 2). We write the client ourselves as `@monktv/iptv-source-stalker`. The protocol is small: about 15 GET calls returning `{"js": …}`. The hard part is compatibility, and StreamVault (`SV/`) and OwnTV (`OC/`) are the references.
5. **Xtream, M3U and XMLTV need no special headers**, so they are CORS "simple" GETs. They work in a browser or TV web build only when the server sends `Access-Control-Allow-Origin` and, for an https page, serves https. The tested provider sends `access-control-allow-origin: *` on get.php, player_api.php and xmltv.php (`pkg-design/w3/R-data.md:22`). That is a property of this provider, not of IPTV in general, which is why ARVIO Web tries direct first and falls back to its proxy (`AW/lib/iptv.ts:831-836`).

---

## 1. The protocol

All calls are `GET {apiBase}?type=…&action=…&JsHttpRequest=1-xml`. The answer is JSON `{"js": <payload>, "text": "<server debug output>"}` (`MW/server/lib/ajaxbackend.class.php:5-32`). `load.php` just dispatches `DataLoader($_REQUEST['type'], $_REQUEST['action'])` (`MW/server/load.php:19-25`).

### 1.1 Endpoint discovery (`portal.php`, `server/load.php`, `/c/`)

Users paste many shapes: `http://h:8080/c/`, `http://h/stalker_portal/c/`, a bare host, or the `.php` itself.

| App | Candidate order | Evidence |
|---|---|---|
| StreamVault | explicit `.php` kept as is. `/c` or `/c/index.html` maps to `base/server/load.php`, then `base/portal.php`. A bare base tries `/server/load.php`, `/stalker_portal/server/load.php`, `/portal.php`, `/stalker_portal/portal.php` | `SV/StalkerUrlFactory.kt:37-69` |
| StreamVault, bare base | one unauthenticated `GET /` with no MAC/cookies; if it redirects to `…/c/`, that path reveals the install base | `SV/OkHttpStalkerApiService.kt:4170-4225` |
| OwnTV | `.php` first. Otherwise strip `/c`, then `portal.php`, `stalker_portal/server/load.php`, `server/load.php` | `OC/StalkerClient.kt:1195-1216` |
| ARVIO Web | strip `/c`, `/server/load.php`, `/portal.php`, then try input, `/stalker_portal`, `/portal`, origin | `AW/lib/stalker.ts:13-26` |

- The first candidate whose `handshake` returns a `token` wins and is remembered per source (`OC/StalkerClient.kt:151-175`).
- **Redirects:** OkHttp drops `Authorization` on a cross-host redirect, so OwnTV re-targets every later call at the landed host (`OC/StalkerClient.kt:155-157`). StreamVault strips `Authorization`, `Cookie`, `X-User-Agent`, `X-Device-Id` and `X-Signature` on cross-origin redirects (`SV/StalkerTransport.kt:262-279`).
- `Referer` is `{base}/c/` (`SV/StalkerUrlFactory.kt:85-94`, `AW/lib/stalker.ts:5`).
- **Recommendation:** use StreamVault's order (the newer `server/load.php` family first, then `portal.php`), with the `GET /` redirect hint only when adding a source, and a request budget of about 6 probes.

### 1.2 Required headers

Every peer converges on the same set:

| Header | Value | Evidence |
|---|---|---|
| `User-Agent` | `Mozilla/5.0 (QtEmbedded; U; Linux; C) AppleWebKit/533.3 (KHTML, like Gecko) MAG200 stbapp ver: 2 rev: 250 Safari/533.3` (Kodi, ARVIO). OwnTV default is `ver: 4 rev: 2721`, overridable per source. StreamVault builds it from the model and image version | `KP/src/stalker/HTTPSocket.cpp:22-23`, `AA/StalkerApi.kt:51`, `OC/StalkerClient.kt:1029-1031`, `SV/OkHttpStalkerApiService.kt:4500-4501` |
| `X-User-Agent` | `Model: MAG250; Link: WiFi` | `KP/src/stalker/SAPI.cpp:395`, `OC/StalkerClient.kt:869`, `AA/StalkerApi.kt:53`, `SV/OkHttpStalkerApiService.kt:4531` |
| `Cookie` | `mac=<URL-encoded MAC>; stb_lang=en; timezone=<IANA>`, plus any `Set-Cookie` the portal returned | `KP/lib/libstalkerclient/request.c:140-142`, `OC/StalkerClient.kt:868`, `SV/OkHttpStalkerApiService.kt:2977-2997` |
| `Authorization` | `Bearer <token>`, on every call after the handshake | `KP/lib/libstalkerclient/request.c:146-147`, `OC/StalkerClient.kt:871`, `SV/OkHttpStalkerApiService.kt:1642` |
| `Referer` | `{base}/c/` | `SV/OkHttpStalkerApiService.kt:1638`, `KP/src/stalker/SAPI.cpp:394` |
| `Accept` | `*/*` | `SV/OkHttpStalkerApiService.kt:1639` |

- **MAC:** 6 hex pairs, normally upper-case and usually with Infomir's OUI `00:1A:79` (`peers/streamvault/domain/src/main/java/com/streamvault/domain/util/ProviderInputSanitizer.kt:116`, `AW/lib/stalkerPortals.ts:18-20`).
- A few portals return an empty 200 unless `mac=` is also in the query. StreamVault retries once with it, only for handshake, get_profile, do_auth and create_link (`SV/OkHttpStalkerApiService.kt:1691-1722`).

### 1.3 Session: handshake, optional do_auth, get_profile

1. `type=stb&action=handshake&token=` returns `js.token` and often `js.random` (`SV/OkHttpStalkerApiService.kt:186-232`, `OC/StalkerClient.kt:177-182`). A 200 without a token is ambiguous (throttle or wrong endpoint), so try the next candidate (`SV/OkHttpStalkerApiService.kt:212-231`).
2. `type=stb&action=get_profile` with the Bearer token. Full MAG parameter set: `hd=1`, `ver=<ImageDescription…>`, `num_banks`, `sn`, `stb_type` (e.g. MAG250), `client_type=STB`, `image_version` (216/218), `video_out=hdmi`, `device_id`, `device_id2`, `signature`, `auth_second_step`, `hw_version` (`1.7-BD-00`), `not_valid_token=0`, `metrics={"mac","sn","model","type":"STB","uid","random"}`, `hw_version_2`, `timestamp`, `api_signature`, `prehash`, `stb_lang`, `locale` (`SV/OkHttpStalkerApiService.kt:2938-2975`, `SV/OkHttpStalkerApiService.kt:3055-3067`, `KP/lib/libstalkerclient/stb.c:25-58`). MAG preset strings are in `SV/StalkerPortalRecipes.kt:42-73`.
3. Read `js.status` from get_profile:
   - `0`: OK.
   - `2`: run `type=stb&action=do_auth&login=…&password=…`, then get_profile again with `auth_second_step=1`.
   - `1` (or anything else): blocked; show `msg`/`block_msg` (`KP/src/stalker/SessionManager.cpp:91-124`).
   - StreamVault POSTs the do_auth form first, then falls back to query parameters (`SV/OkHttpStalkerApiService.kt:3013-3053`). OwnTV runs do_auth only when the source has a login (`OC/StalkerClient.kt:215-229`).
4. **Device identity (`sn`, `device_id`, `device_id2`, `signature`).**
   - Most portals check only the MAC.
   - Strict portals bind a MAC to a registered device and answer `status:1` with "Device conflict - device_id mismatch". Those also need the right `stb_type`; OwnTV retries once with the UA's model (`OC/StalkerClient.kt:186-212`, `SV/OkHttpStalkerApiService.kt:2354-2384`).
   - **No peer fabricates these values.** StreamVault and OwnTV send them only when the user enters them (`SV/OkHttpStalkerApiService.kt:4455-4458`, `:4525-4528`; `OC/StalkerAuthManager.kt:15-22`). Kodi defaults to `sn=0000000000000` and empty ids (`KP/lib/libstalkerclient/stb.c:31-44`).
   - Community scripts that derive sn/device_id/signature from MD5/SHA-256 of the MAC are not used by any peer and are unverified. Recommendation: optional user-supplied fields only.
   - `hw_version_2` is a hardware hash (`gSTB.GetHashVersion1`) that we cannot compute, so send it empty, as StreamVault does (`SV/OkHttpStalkerApiService.kt:2963-2965`).
5. Optional calls, all best-effort:
   - `stb/get_localization` and `stb/get_modules` (`SV/OkHttpStalkerApiService.kt:290-411`).
   - `account_info/get_main_info` for the expiry. Portals put it in `end_date`, `exp_date`, `expire_billing_date`, `tariff_expired_date`, or even `phone` (`OC/StalkerExpiry.kt:4-20`, `AA/StalkerApi.kt:130-137`).

### 1.4 Keep-alive: watchdog `get_events`

- The canonical call is `type=watchdog&action=get_events&init=0&cur_play_type=<n>&event_active_id=0` (`KP/lib/libstalkerclient/watchdog.c:24-62`).
- Server side it updates `users.keep_alive`, `ip`, `now_playing_type` and `last_watchdog`, and returns pending messages (`MW/server/lib/watchdog.class.php:20-85`). This is how the portal decides a box is online.
- Kodi runs a watchdog thread every `profile.timeslot` seconds (`KP/src/stalker/CWatchdog.cpp:40-78`, `KP/src/stalker/SessionManager.cpp:102-103`, `:221-223`).
- OwnTV does **not** ping. It trusts the token for `watchdog_timeout` seconds, clamped to 1-15 min with a 5 min default, then re-handshakes early (`OC/StalkerAuthManager.kt:165-184`).
- StreamVault calls `type=stb&action=get_events` once, only for strict recipes (`SV/OkHttpStalkerApiService.kt:413-430`). That `type=stb` form does not match Ministra's routing (watchdog is its own class) and is unverified.
- **Recommendation:** OwnTV's TTL model, plus one-shot re-handshake on auth failure (`OC/StalkerAuthManager.kt:53-112`), plus a `type=watchdog` ping every `timeslot` seconds **only while playing**. The ping is cheap and matches real boxes. Avoid handshake storms: concurrent callers share one re-auth (`OC/StalkerAuthManager.kt:78-95`).

### 1.5 Live TV

- **Genres:** `itv/get_genres` returns `[{id,title}]` (`OC/StalkerClient.kt:243-245`).
- **All channels in one call:** `itv/get_all_channels` (`MW/server/lib/itv.class.php:639-648`). On a 12k-channel portal OwnTV found it far faster than paging; some portals cap or deny it, so fall back to paging (`OC/StalkerClient.kt:709-745`). The payload is either a bare array or `{data:[…], total_items}`. ARVIO Web also passes `p=` and stops on `total_items` (`AW/lib/stalker.ts:45-58`).
- **Paged:** `itv/get_ordered_list&genre=<id>&p=<n>&fav=0&force_ch_link_check=0` (`SV/OkHttpStalkerApiService.kt:715-733`, `OC/StalkerClient.kt:702-706`). The page size is hard-coded at **14** (`MW/server/lib/ajaxresponse.class.php:35`, `:42`). 9,000 channels means about 640 sequential requests, so get_all_channels must come first.
- **Row fields used:** `id`, `name`, `number`, `logo` (often relative to the portal origin, `OC/StalkerClient.kt:1005-1006`), `tv_genre_id`, `cmd`, `use_http_tmp_link`, `wowza_tmp_link`, `flussonic_tmp_link`, `nginx_secure_link`, `tv_archive`/`tv_archive_duration` (`MW/server/lib/itv.class.php:1197-1250`, `AW/lib/stalker.ts:50-56`).

### 1.6 Playback: `create_link`, cmd prefixes, temporary links

- **Call:** `type=itv&action=create_link&cmd=<row.cmd>&series=0&forced_storage=undefined&disable_ad=0&download=0` for live. For VOD/episodes use `type=vod`, `forced_storage=0` and `series=<episode number>` (`SV/OkHttpStalkerApiService.kt:1303-1344`, `OC/StalkerClient.kt:752-766`, `AA/StalkerApi.kt:715-733`).
- **Result:** `js.cmd`, e.g. `ffmpeg http://…`. Strip the solution prefix (`ffmpeg `, `ffrt `, `ffrt2 `, `ffrt3 `, `auto `) (`OC/StalkerClient.kt:1176-1177`, `:1224-1231`).
- **Errors:** `js.error` can be `nothing_to_play` or `link_fault` (`MW/server/lib/itv.class.php:118-174`, `SV/OkHttpStalkerApiService.kt:1349-1360`).
- **The server parses `cmd` as `/ch/(\d+)`** (`MW/server/lib/itv.class.php:118`), so a placeholder like `ffmpeg http://localhost/ch/12345_` is normal. ARVIO and OwnTV skip create_link only when the stripped cmd is already a real URL:
  - ARVIO: `use_http_tmp_link=0` and no wowza/flussonic flags (`AW/lib/stalker.ts:52`).
  - OwnTV: a non-localhost host with a query string or file extension, e.g. XUI's `…/play/live.php?mac=…&stream=…&play_token=…` (`OC/StalkerClient.kt:1264-1278`).
  - Calling create_link on those XUI rows blanks the stream id and returns HTTP 405 (`OC/StreamUrlResolver.kt:34-48`).
  - Series episodes always go through create_link (`OC/StreamUrlResolver.kt:38-42`).
- **Temporary links expire fast.**
  - Live tmp links are cached for `tv_tmp_link_ttl` seconds, **default 5** (`MW/server/lib/itv.class.php:416-422`).
  - VOD nginx links last `vclub_nginx_tmp_link_ttl`, default 7,200 s (`MW/server/lib/vod.class.php:271`).
  - So **call create_link immediately before `player.load()` and never cache or prefetch it** (`OC/StreamUrlResolver.kt:9-10`, `OC/StalkerClient.kt:747-751`). On playback failure, make one fresh session and create_link again (`AW/lib/stalker.ts:62-77`).
- **`play_token`** in direct cmds changes on every list fetch. Compare cmds without it, or each resync rewrites the whole list (`OC/StalkerClient.kt:1233-1262`).
- **Media headers:** ARVIO forwards portal cookies only to same-origin stream hosts, and sends just the UA elsewhere (`AW/lib/stalker.ts:74-76`). Our player already models `source.headers`. Tizen AVPlay can set `COOKIE` and `USER_AGENT` through `setStreamingProperty` in the IDLE state (Samsung AVPlay API reference). Browsers cannot (`packages/player-core/src/evaluate.ts:385`).

### 1.7 VOD and series

- **Categories:** `vod/get_categories` and `series/get_categories` (`OC/StalkerClient.kt:249-257`, `SV/OkHttpStalkerApiService.kt:746-748`, `:890-892`).
- **Lists:** `{vod|series}/get_ordered_list&category=<id>&sortby=added&p=<n>`, 14 per page (`OC/StalkerClient.kt:453-465`, `SV/OkHttpStalkerApiService.kt:906-937`).
  - There is no "all VOD" call. 31k movies means about 2,200 pages.
  - OwnTV fetches page 1 of every category at setup and drains the rest in the background (see `R-iptvapps.md:77`). StreamVault built a whole resumable index worker for this (`peers/streamvault/data/src/main/java/com/streamvault/data/sync/StalkerIndexWorker.kt`, `StalkerIncrementalIndexExecutor.kt`).
- **Two series shapes** (`OC/StalkerClient.kt:80-137`):
  - (a) `series/get_ordered_list&movie_id=<show>` returns season rows. Each row carries a `series` array of episode numbers and one shared `cmd`. Play an episode with `vod/create_link&series=<ep>` (`OC/StalkerClient.kt:469-481`).
  - (b) Ministra's 3-level VOD tree: `vod/get_ordered_list&movie_id=<show>&season_id=0&episode_id=0` lists seasons, and further `season_id`/`episode_id` calls list episodes and their files (`OC/StalkerClient.kt:484-488`, `SV/OkHttpStalkerApiService.kt:869-875`, `:979-987`, `OC/StreamUrlResolver.kt:54-65`).
  - A `type=vod` row with `is_series=1` is a show filed among the films (`OC/StalkerClient.kt:100`).

### 1.8 EPG

- **Now/next:** `itv/get_short_epg&ch_id=<id>&size=<n>` (`MW/server/lib/itv.class.php:1375-1388`, `OC/StalkerClient.kt:262-270`, `SV/OkHttpStalkerApiService.kt:1198-1200`).
- **Bulk:** `itv/get_epg_info&period=<n>`.
  - On genuine Ministra the unit is **hours**: the window is `now + (period+2) h`, default 3 (`MW/server/lib/itv.class.php:1276-1282`, `MW/server/lib/epg.class.php:572-581`). StreamVault sends hours (`SV/OkHttpStalkerApiService.kt:1288-1300`). OwnTV treats it as days (7, then 3, then 1) (`OC/StalkerEpgLoader.kt:32`). Portals clearly differ, so probe.
  - The payload is keyed by channel id, or is an array, or wraps either in `data` (`OC/StalkerClient.kt:397-414`, `AW/lib/stalker.ts:87-90`).
  - Measured by OwnTV: **9 MB in about 1 s** on a 12k-channel portal. Parsing while the socket stayed idle caused "unexpected end of stream", so OwnTV downloads to a file first, closes the connection, then streams the parse (`OC/StalkerEpgLoader.kt:19-35`, `OC/StalkerClient.kt:366-395`).
- **Per-day grid:** `epg/get_simple_data_table&ch_id=<id>&date=YYYY-MM-DD&p=<n>`, paged with `total_items`/`max_page_items` (`OC/StalkerClient.kt:275-308`). It is also used for catch-up via `tv_archive/create_link` (`OC/StalkerClient.kt:145`).

### 1.9 Failure signals to classify

- Plain-text body `Authorization failed.`: the session expired or the portal is throttling. Back off and re-handshake; do not treat it as a bad MAC (`KP/src/stalker/SAPI.cpp:21`, `:428-431`; `OC/StalkerClient.kt:51-53`, `:1172-1174`).
- `not_valid_token`, "invalid token", "empty token": re-auth (`SV/OkHttpStalkerApiService.kt:2283`, `:2581-2616`).
- get_profile `status:1`, with `block_msg` or "device_id mismatch": a fatal account problem. Surface it and do not cache the session (`OC/StalkerClient.kt:198-202`).
- `create_link` with an empty `cmd` is treated by OwnTV as an expired token (`OC/StalkerClient.kt:761-762`).

### 1.10 Variants worth knowing

- **XUI/Xtream panels that emulate Stalker** at `/c/` are common in resale IPTV. They return direct `play/live.php?mac=…&stream=…&play_token=…` cmds (see 1.6).
- A **"Stalker export inside get.php"** (the password field holds `live.php?…mac=…`) must be routed to Stalker, not upgraded to Xtream (`peers/streamvault/domain/src/main/java/com/streamvault/domain/usecase/ValidateAndAddProvider.kt:543-570`, cited in `R-data.md:43`).
- **Ministra API v3** (OAuth-style login, password and access/refresh token) is a separate, newer protocol. StreamVault has an experimental provider (`SV/MinistraApiV3Provider.kt:27-50`, `:129-181`). Skip it for v1.
- **Throttling:** StreamVault serializes per-provider traffic, with background requests every 5 s, prefetch every 0.5 s, and 15 min rate-limit cooldowns (`SV/StalkerRequestCoordinator.kt:615-629`). A MAC is normally one box, i.e. one stream at a time. Our rule: one in-flight request per portal and no parallel paging.

---

## 2. JS/TS libraries for Stalker (npm, checked 2026-11-28)

| Search | Result |
|---|---|
| `stalker-api`, `stalker-portal`, `stalker-portal-api`, `stalker-client`, `stalker-iptv`, `stalkerportal`, `iptv-stalker`, `mag-stalker`, `stalker-middleware`, `ministra` | **404, none exist** |
| registry search "stalker portal", "stalker iptv", "stalker mac portal", `keywords:stalker`, "ministra mag iptv" | only unrelated packages (React portals, S.T.A.L.K.E.R. game tools, nginx log parsers). Infomir's own `mag-app-*` packages are 2016 STB UI apps for the portal, not clients |
| GitHub, non-npm | `kodi-pvr/pvr.stalker` (C/C++, GPL-2.0, active 2026-11): good protocol reference, not usable in JS. `Jitendraunatti/Stalker-Portal` (PHP, GPL-3.0): a server-side restreamer that also calls a third-party `workers.dev` URL with the full get_profile query (`config.php:415-416`). **Do not use it or copy from it.** |

**Conclusion:** no maintained JS library exists. A small in-house client (`@monktv/iptv-source-stalker`) is integration code over documented fetch. It is not a hack, and the peers above serve as the spec and test oracle. For comparison, the Xtream/M3U/XMLTV side does have small MIT libraries:

| Package | Version | Weekly downloads | Deps | Notes |
|---|---|---|---|---|
| `@iptv/xtream-api` | 1.4.1 (2025-10-06) | ~1.2k | `camelcase-keys` | |
| `@iptv/playlist` | 1.2.1 (2025-10) | ~0.9k | 0 | |
| `@iptv/xmltv` | 1.0.1 (2023-11) | ~1.1k | 0 | stale |
| `iptv-playlist-parser` | 0.15.2 (2026-03) | ~1.8k | `validator`, `is-valid-path` | |

Scoring those libraries is another workstream's job.

---

## 3. Can a platform speak Stalker, Xtream, M3U and XMLTV?

### 3.1 Browser rules that decide it

- **Forbidden request headers** (JS cannot set them): `Cookie`, `Referer` (only via the `referrer` option), `Origin`, `Host`, `Connection`, `Accept-Encoding`, the `Proxy-*`/`Sec-*` prefixes, and others.
  - `User-Agent` is no longer forbidden in the spec, but **Chrome still silently drops it from fetch** (crbug 571722). Source: MDN "Forbidden request header".
  - Every TV web engine we target is Chromium (Tizen 2020+, webOS 5+), so the Chrome behaviour applies there too.
- **Preflight:** `Authorization` and `X-User-Agent` are allowed but non-safelisted, so they trigger an `OPTIONS` preflight. The server must answer it with `Access-Control-Allow-Headers`. Ministra sends no Access-Control headers at all (`MW/server/load.php:6-9`, `MW/server/lib/ajaxbackend.class.php:29`).
- **Cookies of another origin** cannot be written from JS, and third-party cookies are being phased out, so `mac=` cannot get to the portal through the cookie store either.
- **Mixed content:** an https page cannot fetch `http://` providers (ARVIO: "blocked everywhere; WebKit does not even report it", `AW/lib/liveTvPlayback.ts:155-159`, `:220-223`). Most Stalker portals and many Xtream panels are http. Packaged TV apps load from `file://`, so they are not https pages and this block does not apply there. The outcome comes from the caps tables (docs/decisions.md Q7); it is still on the device gate.
- **CORS for packaged TV apps:**
  - Tizen apps send `Origin: null` or `file://`. The `<access origin>` element in config.xml whitelists network access but does not remove the need for server CORS (Samsung/Tizen forum threads; one 2020 TV ignored `<access>`). Jellyfin-tizen uses `<access origin="*" subdomains="true"/>` (`peers/jellyfin-tizen/config.xml:3`), but Jellyfin servers send CORS anyway.
  - **webOS:** LG says "webOS TV follows the CORS standard… we only provide the method to control the access in the server" (webOS FAQ). An LG staff answer dated 2026-06-18 says packaged apps "do not have a CORS origin" and advises a hosted app for HTTP requests (forum t/28241).
  - Real-world TizenBrew IPTV apps (`milotv`, `tizen-iptv-player`) fetch Xtream directly and tell the user to "check CORS" on failure (`pk/milotv-6.0.4/package/app.js`). That is consistent with server CORS being required.
  - **Plan on server CORS being required on TVs.** Treat any older-firmware leniency as unverified.

### 3.2 RN native networking

These are facts read from react-native 0.88.1 sources.

- RN `fetch` is `whatwg-fetch` over RN's XHR (`Libraries/Network/fetch.js:15`). It maps `credentials: 'omit'` to `withCredentials=false`, and the default `'same-origin'` leaves RN's XHR default `withCredentials = true` (`Libraries/Network/XMLHttpRequest.js:152`).
- **Android:** only when `withCredentials` is false does RN install `CookieJar.NO_COOKIES` (`ReactAndroid/.../NetworkingModule.kt:383-385`). Otherwise OkHttp's `BridgeInterceptor` runs `requestBuilder.header("Cookie", jarCookies)` whenever the jar has cookies for the URL. That **replaces** our `Cookie: mac=…` (okhttp `BridgeInterceptor.kt:74-77`). Portals that set `PHPSESSID` would therefore lose the MAC on the next call.
- **iOS/tvOS:** with `withCredentials` true, RN pre-fills the Cookie header from `NSHTTPCookieStorage`, then calls `addValue` for our headers. That **appends** with a comma, which breaks cookie syntax (`Libraries/Network/RCTNetworking.mm:318-331`).
- **Rule:** the Stalker transport always uses `credentials: 'omit'` and manages `Set-Cookie` itself, as StreamVault does with a per-session jar (`SV/OkHttpStalkerApiService.kt:2977-2997`, `:3069-3074`). Under this rule, User-Agent, Cookie, Referer, X-User-Agent and Authorization all pass through, and there is no CORS.
- **Cleartext:** Android 9+ blocks http unless `usesCleartextTraffic` or a network security config allows it. iOS/tvOS ATS needs `NSAllowsArbitraryLoads` or per-domain exceptions. Both are needed, because portals and many panels are plain http.
- **Large bodies:** `get_all_channels` and `get_epg_info` (9 MB+) should not be held as one JS string on low-end TVs. Download to a file first, the way OwnTV does (`OC/StalkerClient.kt:366-390`), then stream-parse. The exact RN/Expo file and streaming API is not chosen here; verify it with Context7 when that package is designed.

### 3.3 Matrix

Columns: **Stalker** = portal API with MAG headers. **Xtream** = `player_api.php`. **M3U** = `get.php` or any playlist URL. **XMLTV** = `xmltv.php` or a third-party guide.

| Platform / build | Stalker | Xtream | M3U | XMLTV | Why |
|---|---|---|---|---|---|
| RN Android / Android TV / Fire TV | **yes** | yes | yes | yes | no CORS; any header with `credentials:'omit'`; enable cleartext |
| RN iOS / tvOS | **yes** | yes | yes | yes | same, plus ATS exceptions for http |
| Browser, hosted https (RN Web) | **no** (Cookie/UA forbidden, no CORS on Ministra) | only if the server sends ACAO **and** serves https | same as Xtream | same; `.xml.gz` served as a file needs `DecompressionStream` (Chrome 80+) or a JS inflater | browser rules; ARVIO needs a proxy for this (`AW/lib/iptv.ts:831`) |
| Browser, plain http origin | no | if ACAO is present | if ACAO | if ACAO | no mixed-content issue, but CORS still applies |
| Tizen 2020+ packaged web | **no** (same header limits; web *service* apps need partner certification per Tizen docs) | if ACAO (tested provider: yes) | if ACAO | if ACAO. Chromium on Tizen 2020 and webOS 5 predates `DecompressionStream`, so `.gz` needs a JS inflater | file:// origin, standard CORS |
| webOS 5+ packaged web | **no** in the web layer; **possible** via an LG JS service (Node: v8.12.0 on webOS 5/6, v12 on 22/23, v16 on 24/25, v20 on 26; no native add-ons; services "don't stay running all of the time") | if ACAO, or via the JS service | if ACAO, or service | if ACAO, or service | LG JS-service docs; ES6 is not supported in services on webOS 4.x and below |
| Desktop (Tauri) | yes through `tauri-plugin-http` with the documented `unsafe-headers` feature; forbidden headers are ignored by default; URL allow-list in capabilities | yes | yes | yes | Tauri v2 HTTP client docs |
| Desktop (Electron) | yes from the main process (Node/`net`), not from the renderer | yes | yes | yes | not verified in this report |
| VIDAA | unknown, assume like the browser rows | if ACAO | if ACAO | if ACAO | no first-party docs reviewed |

**Media playback** is a separate question from API access:
- A `<video src>` element and Tizen AVPlay do not need CORS for the stream. MSE engines (hls.js, mpegts.js) do, because they fetch segments.
- Stalker and XUI streams are often raw `.ts` over http, and tmp links can be bound to the box's IP. Even where API proxying is allowed, the stream must come straight from the same device. ARVIO keeps segments off its server for cost reasons too (`AW/tests/NETLIFY-COST-AUDIT.md:55-66`).

---

## 4. Recommendations for the app and plugin design

1. **Package split:** `@monktv/iptv-source-stalker` is a separate plugin that depends on an injected `HttpTransport` with a capability flag `canSetForbiddenHeaders`.
   - Builds whose transport cannot set them (web, Tizen, webOS-web) leave the plugin out and show "Stalker portals need the Android/iOS app" in the add-source UI. This is documented, not worked around.
   - The RN transport sets `credentials:'omit'` and handles cookies itself.
   - A webOS JS-service transport can be a later, optional add-on.
2. **Session:**
   - Discovery order and redirect handling from StreamVault (1.1).
   - The fixed header set (1.2).
   - handshake, then do_auth only when `status==2` or the user gave a login, then get_profile with the full MAG parameters (1.3).
   - TTL from `watchdog_timeout`, one shared re-auth, and a `type=watchdog` ping only while playing (1.4).
3. **Catalog sync** for 9k live, 31k movies and 7.5k series on low-end TVs:
   - Live via a single `get_all_channels` call, falling back to 14-item paging.
   - VOD/series category page 1 at setup, the rest drained in the background with resumable checkpoints and one request at a time.
   - Upsert key `remote id`; compare cmds without `play_token`.
   - Store `cmd`, never a resolved URL.
4. **Play:** `create_link` immediately before `load()`, with no cache (the live TTL can be 5 s). Detect direct XUI cmds and skip create_link for them. On failure, one fresh session and retry, then surface `nothing_to_play` or `link_fault` as typed errors.
5. **EPG:** `get_short_epg` for now/next. Bulk `get_epg_info` is downloaded to a file first and then parsed. Probe whether `period` means hours or days by checking the returned time span.
6. **Xtream, M3U and XMLTV** stay one plugin each. In web and TV builds they rely on provider CORS, which the tested provider has (`R-data.md:22`). Report a missing ACAO as the existing typed `NETWORK_CORS` error (`packages/player-core/src/errors.ts:24`), never a silent fallback.

## 5. Open items for the device gate

- A real Tizen 2020 and webOS 5 TV: does a packaged app's cross-origin fetch to a server **without** ACAO fail? Everything we found says yes; confirm it once.
- Whether `type=stb&action=get_events` (StreamVault) or `type=watchdog` (Kodi, Ministra) is accepted by XUI-emulated portals.
- Whether the `get_epg_info` `period` unit is hours or days on XUI-emulated portals.
- No Stalker credentials are available for testing. All of the above comes from code and docs, not from a live portal.

Sources (web):
- [MDN: Forbidden request header](https://developer.mozilla.org/en-US/docs/Glossary/Forbidden_request_header)
- [webOS TV FAQ: CORS](https://webostv.developer.lge.com/faq/how-to-solve-the-problem-if-cors-occurs)
- [LG forum: CORS with a non-hosted app](https://forum.webostv.developer.lge.com/t/how-are-we-supposted-to-handle-cors-with-a-non-hosted-app/28241)
- [webOS JS Service Basics](https://webostv.developer.lge.com/develop/guides/js-service-basics)
- [Tizen Web Service apps](https://docs.tizen.org/application/web/guides/applications/service-app)
- [Samsung forum: Battling CORS on web app](https://forum.developer.samsung.com/t/battling-cors-on-web-app/29446)
- [Samsung AVPlay API](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/avplay-api.html)
- [Tauri v2 HTTP client](https://v2.tauri.app/plugin/http-client/)
- [kodi-pvr/pvr.stalker](https://github.com/kodi-pvr/pvr.stalker)
- [iptvhakr/stalker_portal (Ministra source mirror)](https://github.com/iptvhakr/stalker_portal)
- [XUI.ONE API docs (community)](https://worldofiptvcom.github.io/xui-one-api-docs)
