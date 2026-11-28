# @tuo-app/iptv-web

Vite build of the IPTV app (`apps/iptv/app`, react-native-web) for **web**, **Samsung Tizen** and **LG webOS**, plus the
classic data worker and the EPG addon per target (DESIGN `pkg-design/w3/DESIGN.md` §2.7, §5.2, §5.9). Tizen and webOS are
**best effort, not supported** until the device gate (§7.5) passes on real sets.

## Build

```sh
pnpm --filter @tuo-app/iptv-web build          # web, tizen, webos
pnpm --filter @tuo-app/iptv-web build:tizen    # one target
```

Each target writes `dist/<target>/`:

| File | What | How |
|---|---|---|
| `index.html`, `assets/*` | the UI (RNW app, screens as lazy chunks, Live eager; player preset and engines lazy) | `vite build --mode <t>` (`vite.config.ts`) |
| `data-worker.js` | classic iife, global `TuoDataWorker`: data host (store, sync, scheduler, source root entries) | `vite build -c vite.worker.config.ts --mode <t>` |
| `epg-addon.js` | classic iife, global `TuoEpgAddon`: `@tuo/epg-xmltv` + `./gunzip` | `vite build -c vite.epg.config.ts --mode <t>` |
| `config.xml` (tizen), `appinfo.json` (webos) | platform manifests from `targets/<t>/public/` | copied by Vite |

- Aliases: `react-native` → `react-native-web`; `#app-plugins/ui` → `targets/<t>/plugins.ui.ts`; `#app-plugins/worker` →
  `targets/<t>/plugins.worker.ts`; `#tuo-preset` → `@tuo/player-web/presets/<t>`.
- web: `build.target ['chrome68','edge79','firefox78','safari15']`, ES modules.
- tizen/webos: `@vitejs/plugin-legacy` `{ targets: ['chrome 68'], renderModernChunks: false }` (classic SystemJS chunks, usage-based
  core-js polyfills) plus the crossorigin strip of the player TV fixtures, so the app runs from `file://`.
- Workers: library builds, `formats: ['iife']`, target chrome68 (+ es2017, see Deviations); `data.worker.ts` starts with explicit
  `core-js/actual/*` imports because plugin-legacy does not polyfill workers.
- `targets/<t>/plugins.ui.ts` (descriptors of m3u/xtream/stalker, m3u/xtream resolvers, meta entries) and `plugins.worker.ts`
  (m3u/xtream root entries) end in `satisfies AppPluginsUi` / `AppPluginsWorker`; `pnpm exec tsc -p targets/<t>/tsconfig.json`
  checks each target's wiring.

At runtime the UI creates `new Worker('./data-worker.js')` and expects `ping` within 3 s. If the constructor throws (desktop
Chromium on plain `file://`, CSP) or the ping times out, the **same** `data-worker.js` is loaded as a classic `<script>` and runs on
the UI thread (`TuoDataWorker.startInThread()`): streaming JSON from the first byte, a blocking "Updating catalog" screen during the
first sync, no automatic refresh. The UI bundle never contains a sync client. The worker loads `epg-addon.js` with
`importScripts` on the first EPG ingest (fallback: a classic `<script>`).

## Checks

```sh
for t in web tizen webos; do pnpm exec tsc -p apps/iptv/web/targets/$t/tsconfig.json; done
node_modules/.bin/es-check es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt 'apps/iptv/web/dist/tizen/**/*.js'
node apps/iptv/web/scripts/check-contents.mjs                 # UI bundle: no source roots, htmlparser2, fflate, @streamparser/json
pnpm exec playwright test -c apps/iptv/web/tests/smoke/playwright.config.ts
(cd apps/iptv/web && ../../../node_modules/.bin/size-limit)   # report-only budgets (.size-limit.json)
```

The smoke test (Chromium, `--mute-audio`, `?muted=1`) builds web + tizen when their dist is missing (`TUO_SMOKE_REBUILD=1`
forces it), serves the mock at small scale, opens `dist/tizen/index.html` from `file://` with and without
`--allow-file-access-from-files`, and asserts: worker ping (with access) or the in-thread fallback (without), onboarding first,
add the mock `get.php` → `added` → Live renders with rows, the EPG addon loaded, sync idle, no page errors.

## Sizes (gzip, report-only; wave 3 review build, 2026-11-28)

`size-limit` (`pnpm --filter @tuo-app/iptv-web size`). Lazy chunks are emitted as `assets/chunk-*.js`, so the
`index-*.js` / `index-legacy-*.js` globs match only the entry chunk.

| Entry | Measured | Target |
|---|---|---|
| web initial UI JS (`index-*.js`) | 219.2 kB | ≤ 180 kB (over by 39 kB) |
| tizen / webos initial UI JS incl. polyfills (`index-legacy-*.js` + `polyfills-legacy-*.js`) | 243.3 / 243.2 kB | ≤ 200 kB (over by 43 kB) |
| `data-worker.js` | 74.9 kB | ≤ 45 kB (over) |
| `epg-addon.js` | 37.9 kB | ≤ 30 kB (over) |

The earlier table (152.7 / 179.1 kB) was measured before the screens and the player controller were wired and is
superseded. What the entry carries (minified, before gzip, from its source map): react-dom ≈ 205 kB, @legendapp/list
≈ 166 kB, react-native-web ≈ 71 kB, norigin + lodash-es ≈ 52 kB, @tuo/player-core ≈ 25 kB (error table, track helpers),
then the eager Live screen, shell, controller and data client (≈ 45 kB together). The meta clients are no longer in it: the
registries import `@tuo/meta-tmdb/descriptor` and `@tuo/meta-cinemeta/descriptor`, whose `load()` imports the client on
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
- **`@tuo/*` resolution for `targets/`.** The source/meta packages are dependencies of `@tuo-app/iptv`, not of this package (no
  new dependencies allowed), so `vite.shared.ts` resolves bare `@tuo/*` imports of this package's files as if imported from
  the app (`this.resolve` with another importer), and `targets/<t>/tsconfig.json` maps them with `paths` to the same dist
  `.d.ts`. Adding them as dependencies of `@tuo-app/iptv-web` (w0) would make both unnecessary.
- **Onboarding in the smoke test** is driven through the real onboarding UI (language, paste-a-link, §3 result, metadata
  step, then Live); the `window.__tuo` debug handle is only read for worker, sync and EPG-addon state. The shell sends a
  device without sources to onboarding; onboarding leaves by itself, so the §3 result and the Cinemeta opt-in step are shown.
- **Settings backend** (`services.settings`, read by Settings/Onboarding): public prefs are JSON values in localStorage
  (`tuo:set:<key>`, in-memory fallback). Secret values typed there (e.g. a TMDB key) stay in memory for the session only,
  because the DataClient has no RPC to the worker's IDB `secrets` store yet. What reads the other keys
  (`app/src/screens/settings/prefs.ts`): per-source settings (format preference, User-Agent) are merged into the resolver
  cfg by the PlaybackController; EPG URLs, the per-source EPG URL override and the source/channel offsets go to the data
  host (`setEpgPrefs` RPC; XMLTV URLs are tried user first, then the provider's; a change re-ingests the guide);
  "OK previews first" becomes the Live screen's `okPreviews` param; the default audio/subtitle languages are applied once
  per session when the tracks are known. Metadata toggles are read by Settings/Onboarding only (enrichment is stretch).
- `plugins.worker.ts` also exports `descriptors` (every descriptor, incl. the Stalker one) and `inBuild` next to the default
  `satisfies AppPluginsWorker` object: the worker runs `addSource`/detect and must know the Stalker shape to refuse it without
  an Xtream request.
- Tizen/webOS `deviceClass` is read once at start (`app/src/platform/deviceClass.ts`): Tizen from
  `tizen.systeminfo.getCapability('http://tizen.org/feature/platform.version')` (≥ 6.5, i.e. 2022+ sets, → `tv`, else
  `tv-low`); webOS stays `tv-low` until the device gate verifies a version source (the documented `webOS.deviceInfo()` needs
  LG's webOSTV.js, which is not shipped). The data worker has no platform API: it starts as `tv-low` and takes the UI
  thread's class from `init`. `tv-low` selects w185 posters, the tv-low ingest caps and the norigin key throttle.

## Not yet

- Web (https) and webOS are built and checked (tsc, contents, size) but the smoke test opens only the tizen dist.
- Size targets of the two worker files (above).
- Real-device checks (§7.5): Worker/`importScripts` from the packaged origin, IDB quota, key codes, keep-awake.
