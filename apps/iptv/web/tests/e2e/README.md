# IPTV app e2e + perf (unit w4-e2e-perf)

Playwright suite for `apps/iptv/web/dist/{web,tizen,webos}` (DESIGN `docs/design/iptv-app.md` §6, §7.3). Always silent:
Chromium `--mute-audio`, Firefox `media.volume_scale = 0`, and every page is opened with `?muted=1` (the player starts
muted; WebKit has no mute flag, so this is its only guard). System volume is never touched.

```sh
pnpm iptv:build                 # dist/web, dist/tizen, dist/webos (global-setup builds a missing dist too)
pnpm iptv:e2e                   # chromium + firefox + webkit functional, tizen/webos from file:// (2 Chromium projects)
pnpm iptv:e2e:chromium          # what CI runs
pnpm iptv:perf                  # Chromium perf at 1x/6x/15x/20x + held key + big JSON + huge → test-results/perf.json
MONKTV_PERF_RATES=1,6 MONKTV_PERF_HUGE=0 pnpm iptv:perf   # subset
MONKTV_E2E_REBUILD=1 pnpm iptv:e2e                     # force the dist rebuild
```

`global-setup.ts` starts the synthetic mock (`tests/iptv-mock`, ephemeral ports; scale per URL with `/x/scale=user/`) and a
static server (`static-server.mjs`) for `dist/` over http and https (the mock's self-signed cert). Specs that stop the
mock (offline warm start) or need a fresh one start their own instance.

| Spec | What |
|---|---|
| `functional.spec.ts` | get.php → upgrade; probe failure → M3U + re-probe note; `status=Expired` → account screen, no list request (`/__stats`); Stalker link → limitation; `cors=off` → `NETWORK_CORS`; https page + `redirect=http-edge` → `NETWORK_MIXED_CONTENT`; Live rail debounce, number entry, zap, 10 zaps in 3 s ≤ 3 stream opens, streams + API ≤ max(max_connections, 2), hidden → lease released, Back → focused; Movies grid → detail → versions; offline warm start from the snapshot; sync reaches idle |
| `tv-file.spec.ts` | tizen and webos from `file://`, with (`worker` thread, ping) and without (`ui` in-thread fallback) `--allow-file-access-from-files`: Xtream preview, one source, EPG addon loaded; one channel plays (no resolver error, HUD over the video); Back shows Live with the layer hidden; section menu to Movies, Settings and Live; warm start |
| `stretch.spec.ts` | Guide, Series → episodes, Search, PIN; each skipped while its screen is a placeholder |
| `perf.spec.ts` | DESIGN §6 rows per CPU rate (warm start, ingest, 9k list, 31k grid, Live/VOD category swap, zap → load, CH± → first video frame, Back, EPG window shift, search, UI/worker heap incl. the worker peak during ingest, mounted cells); held key at 4x; §5.5 list probe; tv-low w185 posters; big JSON; huge. 1x budgets fail (unmeasured rows too), 6x+ reported with a ±20 % comparison against the previous `test-results/perf.json` |

Keys follow DESIGN §5.14 (web column): arrows, Enter, Escape = Back, PageUp/PageDown = CH±, digits.

## Deviations

- **Servers through `globalSetup`, not Playwright `webServer`**: ephemeral ports so parallel checkouts (and the player
  e2e on 4000/4100) never collide; the URLs reach the specs through `process.env`.
- **WebKit mixed content**: WebKit surfaces a blocked https→http redirect as an opaque access-control failure, so the
  app shows `NETWORK_CORS`; the WebKit project accepts either code and records an `engine-difference` annotation.
- **Probe failure fixture**: the mock has no "player_api only fails" toggle, so the spec uses a get.php under a path where
  `player_api.php` 404s (not this protocol); the M3U fallback is the same URL.
- **Visibility**: headless browsers stay visible, so the lifecycle spec overrides `document.visibilityState` and fires
  `visibilitychange` (what the app listens to).
- **List probe variants (§5.5)**: the app reads `?listprobe=liveData:typed|gridData:array|recycle:1|swap:data` once at
  start (`app/src/listProbe.ts`; defaults = the shipped choice). The `list probe` perf test warm-starts each variant,
  measures the 9k list, the Live swap, the 31k grid and the VOD swap at 1x, and records the per-knob winner in
  `perf.json.listProbe`.
- **Focus**: screens are entered with the D-pad from the section menu. Focus is read from norigin
  (`__monktv.focus.current()`) and from the cells' `data-focus="1"` (rendered with the focus style), never from
  `document.activeElement` (norigin does not move DOM focus). A key run whose presses do not all move the focused cell
  records null, which fails the 1x gate.
- **Images**: the synthetic catalog's art points at image.tmdb.org; perf pages route that host to a 1×1 PNG.
- **CPU throttling covers the page target only**: the data worker runs unthrottled, so worker-side timings at 6x/15x/20x
  (ingest, EPG) are optimistic proxies.
- **Big JSON** is measured in Node (the test runner) over the mock's user-scale `get_vod_streams` body: `JSON.parse` vs
  `@monktv/source-core/json-stream` in 64 KiB chunks; the in-worker number needs worker marks the app does not post yet.
- **Huge run**: no OOM through the whole ingest (sync idle with movie and series sections, under
  `--max-old-space-size=256`) and the "catalog too large" banner are asserted; caps and counts go to `perf.json.huge`.

## Not yet

- Worker marks for ingest/XMLTV (the numbers come from sync phase transitions observed on the UI thread).
- `MONKTV_LIVE_PLAY=1` live smoke: implemented, not executed (needs explicit user approval).
