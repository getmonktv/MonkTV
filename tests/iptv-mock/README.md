# IPTV mock server

`node:http`/`node:https` only, data from `fixtures/iptv/gen.mjs` (synthetic). Used by the plugin integration tests,
the conformance kit and the e2e suite (DESIGN §7.2).

```js
import { startMock } from '../../tests/iptv-mock/server.mjs';
const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 }); // 0 = ephemeral ports
// defaults: scale 'small', port 4100, port2 4101 (second host), httpsPort 4543 (self-signed), user 'u1', pass 'p@ss/1'
m.url, m.url2, m.httpsUrl; m.stats(); m.reset(); m.fixture(scale); await m.close();
```

```sh
node tests/iptv-mock/server.mjs --scale user [--port 4100 --port2 4101 --https-port 4543]
curl -s localhost:4100/__stats
```

## Routes

| Route | Notes |
|---|---|
| `/player_api.php?username&password[&action=…]` | bare auth and every action (`get_*_categories`, `get_live_streams`, `get_vod_streams`, `get_series` with `&category_id=`, `get_vod_info`, `get_series_info`, `get_short_epg`, `get_simple_data_table`). Wrong credentials → `{"user_info":{"auth":0}}`. |
| `/get.php?username&password&type=m3u_plus[&output=ts\|m3u8]` | the catalog as M3U_plus; 401 on wrong credentials, 403 when the account is not Active |
| `/xmltv.php?username&password` | XMLTV of the scale |
| `/panel/…` | the three files above under a sub-path panel |
| `/live/U/P/ID.ts`, short `/U/P/ID` | endless chunked MPEG-TS (the fixture `.ts` looped; 512 KiB burst, then 4 Mbps or `drip`) |
| `/live/U/P/ID.m3u8` | live HLS sliding window over `test-streams/hls_live_src`, segments under `/hlsr/<session>/`. Counted as **one stream per HLS session** (credentials + stream id + client address), open from the first playlist request until no playlist or segment request arrives for `hlsidle` ms (default 6 s = 3 target durations), like a panel's server-side HLS session |
| `/movie/U/P/ID.ext`, `/series/U/P/EPISODE_ID.ext` | the fixture mp4 (or webm served as `video/x-matroska` for `.mkv`) with Range |
| `/timeshift/U/P/MIN/YYYY-MM-DD:HH-MM/ID.ts`, `/streaming/timeshift.php` | the fixture `.ts` with Range |
| `/play/live.php?mac&stream&extension` | XUI direct Stalker link (MAC checked) |
| `/stalker_portal/server/load.php`, `/server/load.php`, `/portal.php`, `/stalker_portal/portal.php`, `/install/server/load.php` | Stalker API (MAC cookie + Bearer token); `/c/`, `/stalker_portal/c/` portal page |
| `/media/live.ts`, `/media/hls/index.m3u8`, `/media/movie.mp4`, `/media/catchup.ts` | plain non-Xtream URLs used by M3U entries |
| `/lists/plain.m3u`, `/lists/bom-crlf.m3u`, `/lists/<corpus file>.m3u` | plain lists and the M3U edge corpus |
| `/lists/catalog.m3u[?output=m3u8]` | the account's catalog as a plain M3U (no get.php to upgrade from); entries keep the `/x/<toggles>` prefix |
| `/tmdb/3/*` | `configuration`, `trending/movie/week`, `movie/now_playing`, `movie/popular`, `movie/top_rated` (`page`), `movie/{id}`, `tv/{id}`, `tv/{id}/season/{n}`, `search/movie\|tv`, `find/{imdb}`; `api_key=tmdb-test-key` |
| `/cinemeta/meta/{movie\|series}/{imdb}.json`, `/cinemeta/catalog/{type}/top/search={q}.json`, `/cinemeta/catalog/movie/{top\|imdbRating}[/skip={n}].json` | `Cache-Control: max-age=10800` |
| `/subs/search?imdb&langs`, `/subs/<id>.vtt\|.srt` | synthetic subtitles |
| `/logos/*` | a 1x1 PNG |
| `/__stats`, `/__reset` | counters (below) |
| `/__drop[?down=<ms>]` | drops every open stream (TS/progressive sockets destroyed, HLS sessions ended); `down` also destroys new stream sockets on arrival for that long (network outage) |

Credentials are compared exactly after URL decoding (query via `URLSearchParams`, path segments via
`decodeURIComponent`), so `p@ss/1` must be path-encoded as `p%40ss%2F1`. Stream URLs from Stalker `create_link` use
`stbuser`/`stbpass`. Media comes from the repo-root `test-streams/` (found by walking up, or `MONKTV_TEST_STREAMS`);
when it is missing the stream routes answer 503 `media missing: run pnpm fixtures`.

## Toggles

Path prefix `/x/<k=v;k=v>/<route>` (as in `tests/server.mjs`; `;` or `&` separated, URL-encoded or not):

| Toggle | Effect |
|---|---|
| `cors=off` | no `Access-Control-Allow-Origin` (default `*` on every response) |
| `auth=0` | credentials rejected everywhere |
| `status=Expired\|Banned\|Disabled` | `user_info.status` (and past `exp_date`); list actions return `[]`, get.php/xmltv/streams 403 |
| `ttfb=<ms>` | delay before the response |
| `get884` | get.php answers HTTP 884 |
| `enc=gzip\|br\|none` | force the content encoding (default: negotiated from `Accept-Encoding`, br first) |
| `maxconn=<N>` | HTTP 458 for a stream (or a new HLS session) opened while N streams are open; playlist reloads of an open HLS session are not refused |
| `hlsidle=<ms>` | idle timeout of an HLS session (default 6000) |
| `tslag=<ms>` | panel release lag for TS and progressive streams (default 0): a closed stream stays counted (`active_cons`, `maxconn`) this long after its socket closed, as on the real panel (A-real-after: a cancelled `/live` request is released seconds later). Its timeline entry gets `closed: true` and `last` = the close |
| `rate=429;retry=<s>[;after=<N>]` | 429 with `Retry-After` (after N allowed requests of that class) |
| `empty=live[,movie,series]` | those bulk lists return `[]` |
| `bulk=512\|truncate` | bulk `get_*_streams`/`get_series` (no `category_id`) fail with 512 or are cut mid-JSON; per-category works |
| `ignorecat=1` | `category_id` is ignored (full list) |
| `drip=<kbps>` | throttle the body (and the live TS rate, and `/movie`/`/series` files) |
| `redirect=cross-host\|http-edge` | 302 to `url2` (other host) or to the plain-http port, same path minus the toggle |
| `scale=small\|user\|huge` | catalog for this request |
| `adult=1`, `outputs=empty\|lying`, `maxcons=<N>`, `profile=0\|1\|2` | adult catalog, `allowed_output_formats` variants (lying: claims m3u8 only and `.m3u8` answers 404), `max_connections`, Stalker profile status |
| `ep=load\|portal\|stalker\|install`, `hop=1\|loop`, `hint=1` | Stalker: the only API address that answers; a same-origin 302 to `/stalker_portal/…`, or to itself; `/` redirects to `/install/c/` |
| `macq=1`, `cookie=1`, `login=1`, `device=1` | Stalker: an empty 200 without `mac=` in the query; a `PHPSESSID` cookie is needed (and a `mac=evil` one is offered); login needed (`stbuser`/`stbpass`); a device conflict unless `device_id=typed-device` |
| `rotate=1`, `expire=<N>` | Stalker: a new handshake ends the older token (also with `cookie=1`); with `expire`, each token also dies after N calls (session calls do not count) |
| `noall=1`, `nosec=1`, `repeat=1`, `total=<N>\|none` | Stalker lists: no `get_all_channels`; no series section; page 1 again and again with 9,999 as the total; endless synthetic pages with that total, or bare arrays |
| `link=quoted\|ffrt\|auto\|plain\|relative\|file\|rtmp\|args\|local\|away\|cdn\|none\|nothing_to_play\|link_fault\|other` | Stalker `create_link` answer. Each call is logged as `{cls:'create_link', action:'type\|series\|cmd'}` (MAC masked) |
| `body=html\|empty\|bad\|refused\|nojs`, `code=<status>`, `to2=1`; `on=<type.action>` | Stalker: that body, that status, or a 302 to `url2`; with `on`, only for that call |

Huge responses are streamed (never buffered); smaller scales cache the rendered body and its compressed forms.
The user-scale `get_vod_streams` (12.5 MB) is served in ~110 ms cold and ~15 ms warm locally.

## `/__stats`

```json
{ "maxApiConcurrent": 1, "maxStreams": 1, "maxStreamsPlusApi": 2, "streamOpens": 3, "stream458": 0, "preflights": 0,
  "nonSimple": 0, "apiByAction": { "auth": 1, "get_live_streams": 1, "get.php": 1 }, "byClass": { "tmdb": 2 },
  "requests": [{ "t": 12, "cls": "player_api", "action": "get_live_streams" }, { "t": 40, "cls": "stream", "action": "live" }],
  "inFlight": { "api": 0, "streams": 0 }, "max": { "api": 1, "streams": 1, "streamsPlusApi": 2 } }
```

Account API requests (`player_api`, `get.php`, `xmltv.php`, `stalker`) count from arrival (TTFB included); streams count
from open until the socket closes; metadata/subtitle/logo routes are separate "hosts" and never count. `streams` is the stream timeline: one entry per counted stream
`{id, kind, port, method?, range?, hls?, closed?, t0, t1, last, reqs}` (ms since reset; `t1` null while open; for an HLS session `last` is
the last playlist/segment request and `t1` the idle end; with `tslag`, `last` is the socket close and `t1` the panel-side end). `nonSimple`
counts requests carrying `Content-Type` or `x-*` headers (preflight triggers). The log never holds credentials, query
strings or paths, only `{t, cls, action, status?}`; `__reset` clears everything.
