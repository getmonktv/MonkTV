# IPTV app e2e + perf (unit w4-e2e-perf)

Playwright suite for `apps/iptv/web/dist/{web,tizen,webos}` (DESIGN `pkg-design/w3/DESIGN.md` §6, §7.3). Always silent:
Chromium `--mute-audio`, Firefox `media.volume_scale = 0`, and every page is opened with `?muted=1` (the player starts
muted; WebKit has no mute flag, so this is its only guard). System volume is never touched.

```sh
pnpm iptv:build                 # dist/web, dist/tizen, dist/webos (global-setup builds a missing dist too)
pnpm iptv:e2e                   # chromium + firefox + webkit functional, tizen/webos from file:// (2 Chromium projects)
pnpm iptv:e2e:chromium          # what CI runs
pnpm iptv:perf                  # Chromium perf at 1x/6x/15x/20x + held key + big JSON + huge → test-results/perf.json
TUO_PERF_RATES=1,6 TUO_PERF_HUGE=0 pnpm iptv:perf   # subset
TUO_E2E_REBUILD=1 pnpm iptv:e2e                     # force the dist rebuild
```

`global-setup.ts` starts the synthetic mock (`tests/iptv-mock`, ephemeral ports; scale per URL with `/x/scale=user/`) and a
static server (`static-server.mjs`) for `dist/` over http and https (the mock's self-signed cert). Specs that stop the
mock (offline warm start) or need a fresh one start their own instance.

| Spec | What |
|---|---|
| `functional.spec.ts` | get.php → upgrade; probe failure → M3U + re-probe note; `status=Expired` → account screen, no list request (`/__stats`); Stalker link → limitation; `cors=off` → `NETWORK_CORS`; https page + `redirect=http-edge` → `NETWORK_MIXED_CONTENT`; Live rail debounce, number entry, zap, 10 zaps in 3 s ≤ 3 stream opens, streams + API ≤ max(max_connections, 2), hidden → lease released, Back → focused; Movies grid → detail → versions; offline warm start from the snapshot; sync reaches idle |
| `tv-file.spec.ts` | tizen and webos from `file://`, with (`worker` thread, ping) and without (`ui` in-thread fallback) `--allow-file-access-from-files`; EPG addon loaded; warm start |
| `stretch.spec.ts` | Guide, Series → episodes, Search, PIN; each skipped while its screen is a placeholder |
| `perf.spec.ts` | DESIGN §6 rows per CPU rate; 1x budgets fail, 6x+ reported with a ±20 % comparison against the previous `test-results/perf.json` |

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
- **List probe variants (§5.5)**: `GRID_OPTIONS` and the Live `listData` param are compile-time/nav knobs with no runtime
  hook in the built dist, so the harness measures the shipped defaults and records the w3 finding (Legend List 3.7.2 draws
  no cells with a `Uint32Array` `data`) in `perf.json.listProbe`. A runtime switch in the app would let w5 measure all four.
- **CPU throttling covers the page target only**: the data worker runs unthrottled, so worker-side timings at 6x/15x/20x
  (ingest, EPG) are optimistic proxies.
- **Big JSON** is measured in Node (the test runner) over the mock's user-scale `get_vod_streams` body: `JSON.parse` vs
  `@tuo/source-core/json-stream` in 64 KiB chunks; the in-worker number needs worker marks the app does not post yet.
- **Grid before the warm start**: the perf run measures the Movies grid on the cold-start session, because Movies after a
  reload hits React error #185 (app bug, expected-failure spec `known bug: warm start → Movies grid mounts`).
- **Huge run is report-only for the caps message**: OOM is asserted; the banner is recorded in `perf.json.huge`
  (`capsMessageShown`), because `SyncStatus.partial` stays empty although the tv-low caps apply (app bug, DECISIONI).

## Not yet

- Grid key → 2×rAF: the harness cannot prove that norigin focus entered the grid (`gridFocused: false`), so the number is a
  lower bound; the VOD category-swap mark (`categoryPaintedVodMs`) is not captured.
- Worker marks for ingest/XMLTV (the numbers come from sync phase transitions observed on the UI thread).
- List-probe variants need a runtime switch in the app.
- `TUO_LIVE_PLAY=1` live smoke: implemented, not executed (needs explicit user approval).
