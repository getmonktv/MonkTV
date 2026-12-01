# @monktv-app/iptv-web

Vite build of the IPTV app (`apps/iptv/app`, react-native-web) for **web**, **Samsung Tizen** and **LG webOS**, plus the
classic data worker and the EPG addon per target (DESIGN `docs/design/iptv-app.md` §2.7, §5.2, §5.9). Tizen and webOS are
**best effort, not supported** until the device gate (§7.5) passes on real sets.

## Build

```sh
pnpm --filter @monktv-app/iptv-web build          # web, tizen, webos
pnpm --filter @monktv-app/iptv-web build:tizen    # one target
```

Each target writes `dist/<target>/`:

| File | What | How |
|---|---|---|
| `index.html`, `assets/*` | the UI (RNW app, screens as lazy chunks, Live eager; player preset and engines lazy) | `vite build --mode <t>` (`vite.config.ts`) |
| `data-worker.js` | classic iife, global `MonkTVDataWorker`: data host (store, sync, scheduler, source root entries) | `vite build -c vite.worker.config.ts --mode <t>` |
| `epg-addon.js` | classic iife, global `MonkTVEpgAddon`: `@monktv/epg-xmltv` + `./gunzip` | `vite build -c vite.epg.config.ts --mode <t>` |
| `config.xml` (tizen), `appinfo.json` (webos) | platform manifests from `targets/<t>/public/` | copied by Vite |

- Aliases: `react-native` → `react-native-web`; `#app-plugins/ui` → `targets/<t>/plugins.ui.ts`; `#app-plugins/worker` →
  `targets/<t>/plugins.worker.ts`; `#monktv-preset` → `@monktv/player-web/presets/<t>`.
- web: `build.target ['chrome68','edge79','firefox78','safari15']`, ES modules.
- tizen/webos: `@vitejs/plugin-legacy` `{ targets: ['chrome 68'], renderModernChunks: false }` (classic SystemJS chunks, usage-based
  core-js polyfills) plus the crossorigin strip of the player TV fixtures, so the app runs from `file://`.
- Workers: library builds, `formats: ['iife']`, target chrome68 (+ es2017, see Deviations); `data.worker.ts` starts with explicit
  `core-js/actual/*` imports because plugin-legacy does not polyfill workers.
- `targets/browser.ui.ts` (descriptors of m3u/xtream/stalker, m3u/xtream resolvers, meta entries) and `targets/browser.worker.ts`
  (m3u/xtream root entries) list only the plugins DESIGN §1.4 gives to all three targets. Each `targets/<t>/plugins.*.ts` adds its
  target, and any plugin only that target has, and ends in `satisfies AppPluginsUi` / `AppPluginsWorker`;
  `pnpm exec tsc -p targets/tsconfig.json` checks every target's wiring.

At runtime the UI creates `new Worker('./data-worker.js')` and expects `ping` within 3 s. If the constructor throws (desktop
Chromium on plain `file://`, CSP) or the ping times out, the **same** `data-worker.js` is loaded as a classic `<script>` and runs on
the UI thread (`MonkTVDataWorker.startInThread()`): streaming JSON from the first byte, a blocking "Updating catalog" screen during the
first sync, no automatic refresh. The UI bundle never contains a sync client. The worker loads `epg-addon.js` with
`importScripts` on the first EPG ingest (fallback: a classic `<script>`).

## Checks

```sh
pnpm exec tsc -p apps/iptv/web/targets/tsconfig.json
node_modules/.bin/es-check es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt 'apps/iptv/web/dist/tizen/**/*.js'
pnpm test:preset-contents   # per target and thread; UI bundle: no source roots, htmlparser2, fflate, @streamparser/json
pnpm exec playwright test -c apps/iptv/web/tests/e2e/playwright.config.ts --project=tv-file-access --project=tv-file-plain
pnpm size                   # report-only app budgets (the `iptv app` entries of the root package.json)
```

The TV file test (`tests/e2e/tv-file.spec.ts`: Chromium, `--mute-audio`, `?muted=1`) builds each target whose dist is missing
(`MONKTV_E2E_REBUILD=1` forces it), serves the mock at small scale, opens `dist/tizen/index.html` and `dist/webos/index.html`
from `file://` with and without `--allow-file-access-from-files`, and asserts: worker ping (with access) or the in-thread
fallback (without), onboarding first, add the mock `get.php` → `upgraded` → Live renders with rows, the EPG addon loaded,
sync idle, one channel plays under the HUD, Back to Live, the section menu, warm start, no page errors.

## Sizes (gzip, report-only; wave 3 review build, 2026-11-28)

`pnpm size` from the workspace root (the `iptv app` entries). Lazy chunks are emitted as `assets/chunk-*.js`, so the
`index-*.js` / `index-legacy-*.js` globs match only the entry chunk.

| Entry | Measured | Target |
|---|---|---|
| web initial UI JS (`index-*.js`) | 219.2 kB | ≤ 180 kB (over by 39 kB) |
| tizen / webos initial UI JS incl. polyfills (`index-legacy-*.js` + `polyfills-legacy-*.js`) | 243.3 / 243.2 kB | ≤ 200 kB (over by 43 kB) |
| `data-worker.js` | 74.9 kB | ≤ 45 kB (over) |
| `epg-addon.js` | 37.9 kB | ≤ 30 kB (over) |

The earlier table (152.7 / 179.1 kB) was measured before the screens and the player controller were wired and is
superseded. What the entry carries (minified, before gzip, from its source map): react-dom ≈ 205 kB, @legendapp/list
≈ 166 kB, react-native-web ≈ 71 kB, norigin + lodash-es ≈ 52 kB, @monktv/player-core ≈ 25 kB (error table, track helpers),
then the eager Live screen, shell, controller and data client (≈ 45 kB together). The meta clients are no longer in it: the
registries import `@monktv/meta-tmdb/descriptor` and `@monktv/meta-cinemeta/descriptor`, whose `load()` imports the client on
first use (§4.3). The overshoot is library weight on the warm-start path; it is handed to w4 as measured (candidates:
per-target aliasing of the platform key/keep-awake files, a lighter list on the rail, player-core error-table split).

The worker carries catalog-store (root ≈ 14 kB, README of that package), uFuzzy, idb, `@streamparser/json` (inlined: iife
has no lazy chunks), the source plugins and the core-js modules; splitting store write/read paths is the catalog-store "Not yet".

## Packaging (not signed here, DESIGN §5.16)

- **Tizen (.wgt):** install Tizen Studio CLI; create an author certificate and a Samsung distributor certificate bound to the TV's
  DUID in the Certificate Manager; then `tizen package -t wgt -s <profile> -- dist/tizen` and
  `tizen install -n TuoIPTV.wgt -t <device>`. `config.xml` asks for `internet`, `tv.inputdevice` and `productinfo`. For the
  keep-awake seam the Samsung Product API script (`$WEBAPIS/webapis/webapis.js`) must be added to `index.html` on device builds.
  Store distribution goes through Samsung Seller Office review.
- **webOS (.ipk):** `@webos-tools/cli` (`ares-package dist/webos`, `ares-install`, `ares-launch`). Developer Mode is a
  time-limited session extended in the Developer Mode app (verify the current limit at the device gate). Store distribution
  goes through the LG Seller Lounge. `icon.png` is not shipped yet (add one before packaging).
- Store listings and the first-run screen carry the "bring your own playlist" disclaimer.

## Deviations

- **Extra es2017 lowering of legacy chunks.** plugin-legacy's babel pass targets chrome 68, which parses object spread and
  optional catch binding, so `idb`'s object spread and Rollup's commonjs interop helper (`catch {}`) reached the legacy chunks and
  failed `es-check es2017`. `vite.config.ts` adds one post `renderChunk` pass with Vite's documented `transformWithEsbuild`
  (`target: 'es2017'`, syntax only) on `*-legacy` chunks. Same reason: the worker and EPG builds use
  `target: ['es2017', 'chrome68']` instead of `'chrome68'`.
- **Onboarding in the TV file test** is driven through the real onboarding UI (language, paste-a-link, §3 result, metadata
  step, then Live); the `window.__monktv` debug handle is only read for worker, sync, playback and EPG-addon state. The shell sends a
  device without sources to onboarding; onboarding leaves by itself, so the §3 result and the Cinemeta opt-in step are shown.
- **Settings backend** (`services.settings`, read by Settings/Onboarding): public prefs are JSON values in localStorage
  (`tuo:set:<key>`, in-memory fallback). Secret values typed there (e.g. a TMDB key) are saved in the worker's IDB
  `secrets` store (`uiSecrets` / `setUiSecret` RPC), never in localStorage. What reads the other keys
  (`app/src/settings/prefs.ts`): per-source settings (format preference, User-Agent) are merged into the resolver
  cfg by the PlaybackController; EPG URLs, the per-source EPG URL override and the source/channel offsets go to the data
  host (`setEpgPrefs` RPC; XMLTV URLs are tried user first, then the provider's; a change re-ingests the guide);
  "OK previews first" becomes the Live screen's `okPreviews` param; the default audio/subtitle languages are applied once
  per session when the tracks are known. The metadata toggles choose the
  public catalogue (`app/src/content`): TMDB with its key, else Cinemeta, else none. `?metaBase=<local mock URL>` is test only.
- `plugins.worker.ts` also exports `descriptors` (every descriptor, incl. the Stalker one) and `inBuild` next to the default
  `satisfies AppPluginsWorker` object: the worker runs `addSource`/detect and must know the Stalker shape to refuse it without
  an Xtream request.
- Tizen/webOS `deviceClass` is read once at start (`app/src/platform/deviceClass.ts`): Tizen from
  `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')` (≥ 6.5, i.e. 2022+ sets, → `tv`, else
  `tv-low`); webOS stays `tv-low` until the device gate verifies a version source (the documented `webOS.deviceInfo()` needs
  LG's webOSTV.js, which is not shipped). The data worker has no platform API: it starts as `tv-low` and takes the UI
  thread's class from `init`. `tv-low` selects w185 posters, the tv-low ingest caps and the norigin key throttle.

## Not yet

- Size targets of the two worker files (above).
- Real-device checks (§7.5): Worker/`importScripts` from the packaged origin, IDB quota, key codes, keep-awake.
