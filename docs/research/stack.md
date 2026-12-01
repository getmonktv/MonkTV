# R-stack: app stack for the IPTV/media app on top of @monktv/player

2026-11-28. Versions come from `npm view <pkg> time` and are pinned to releases published on or before 2026-11-14 (at least 2 weeks old). Weekly downloads come from api.npmjs.org (week 2026-11-20..26). Library behaviour comes from Context7 or the official docs, and the probes in §2 were run on this Mac. Peer evidence is cited as `peers/<repo>/path:line`, under `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/peers`.

## 0. Recommendation in one table

| Layer | Native (Android, Android TV, Fire TV, iOS, tvOS) | Web (browsers, Electron) and TV web (Tizen, webOS, VIDAA) |
|---|---|---|
| Framework | **Expo SDK 58** (`expo@58.0.25`), with `react-native` = `npm:react-native-tvos@0.88.1-0` and `@react-native-tvos/config-tv@0.1.7` (`EXPO_TV=1` prebuild for TV) | **react-native-web@0.21.4** + `react-dom@19.3.0` |
| React | `react@19.3.0`, the version Expo 58 pins in bundledNativeModules. Use one copy in the whole workspace | same |
| Bundler | Metro, through Expo CLI | **Vite 7.3.1** + `@vitejs/plugin-react@5.2.0`. TV builds add `@vitejs/plugin-legacy@7.2.1` (`targets ['chrome 68']`, `renderModernChunks:false`), the same recipe as the player's TV fixtures. **Not Expo web** (§1.2) |
| Navigation | `@react-navigation/native@7.5.1` + `native-stack@7.21.0` (+ `react-native-screens@4.30.1`, `react-native-safe-area-context@5.11.1`) | An app-owned stack (zustand) plus a Back-key ladder. React Navigation costs +80 kB gzip on TV (§2.3) |
| Focus / D-pad | The native focus engine of react-native-tvos (`focusable`, `hasTVPreferredFocus`, `TVFocusGuideView`, `nextFocus*`) | **`@noriginmedia/norigin-spatial-navigation@3.4.0`** on RNW host refs (verified §2.3) |
| Lists and grids | **`@legendapp/list@3.7.2`** (`/react-native` entry). `@shopify/flash-list@2.3.2` is the fallback if device tests show problems | `@legendapp/list@3.7.2` (the same entry resolves to its web build; verified with 31k items, §2.3) |
| EPG grid | Rows virtualized with Legend List. Columns are a time window computed per row, with no nested horizontal list (§4) | same |
| Images | `expo-image@58.0.18` (memory and disk cache, `recyclingKey`) | `<img loading="lazy" decoding="async">` in `Img.web.tsx` (HTTP cache). No expo-image on web |
| UI state | `zustand@5.1.0` | same |
| Remote data (TMDB, metadata plugins) | `@tanstack/react-query@5.107.1` | same |
| Storage | `expo-sqlite@58.0.17`, with blobs and `expo-sqlite/kv-store` | `idb-keyval@6.3.0` (IndexedDB blobs); `dexie@4.4.7` only if indexed queries become necessary |
| Player | react-native-video path (engines.md §0, phase 2) | `@monktv/player-web` + `presets/{web,tizen,webos}` chosen at build time |
| Desktop | n/a | `electron@45.3.2` loading the `web` build. Packaging: `@electron-forge/cli@8.0.1` |
| TV packaging | n/a | Tizen: `tizen package -t wgt` (Tizen Studio CLI, not on npm). webOS: `@webos-tools/cli@3.2.6` (`ares-package`) |

The source is one codebase: screens, logic and plugins are shared TS/React using RN primitives (`View`, `Text`, `Pressable`, `Image`). Only about six small seam modules (`*.native.tsx` / `*.web.tsx`) differ: focus, navigation renderer, image, storage, player view and key handling. The bundlers differ because each platform requires its own: Metro is mandatory for native, and on web only Vite and plugin-legacy produce a documented Chromium-68 `file://` build (§1.2).

## 1. Evaluation

### 1.1 Expo SDK + react-native-tvos vs bare RN

- **Expo 58.0.0** was released 2026-09-29. The latest is 58.1.0 (2026-11-26, too new), so pin **58.0.25** (2026-11-12). Its `bundledNativeModules.json` pins `react-native 0.88.1`, `react 19.3.0`, `react-native-web ~0.21.4`, `expo-image ~58.0.18`, `expo-sqlite ~58.0.17`, `@shopify/flash-list 2.3.2`, `react-native-screens ~4.30.1` and `expo-router ~58.0.31`.
- **TV:** the Expo "Building for TV" guide says that for SDK 56+ `react-native` is aliased to `npm:react-native-tvos@<rn>-stable`, and an SDK upgrade then upgrades the TV dependency too. The `0.88-stable` dist-tag currently points to `0.88.1-0` (2026-11-03); pin that exact version. `@react-native-tvos/config-tv@0.1.7` (peer `expo >=52`) applies TV changes on `EXPO_TV=1 npx expo prebuild --clean`.
  - The guide's TV-supported list includes Image, SQLite, FlashList, Video, Reanimated, SafeAreaContext, Localization, NetInfo, SecureStore, Svg and FileSystem.
  - Expo Router is not in that list, although a `with-router-tv` starter exists. Fire TV is not mentioned; Fire OS is Android, so the Android TV build applies.
  - react-native-tvos had 110k downloads/week and config-tv 64k/week.
- **Why Expo over bare RN:** config plugins (react-native-video flags, ATS/cleartext, TV manifest), `expo prebuild` for phone and TV variants from one app config, and `expo export` (which runs without Xcode or the Android SDK, §5). Bare RN gives no capability we need, and we would hand-maintain four native projects.
- **Vega OS** (new Fire TV) is a separate Amazon RN runtime (engines.md §0) and out of scope for this stack. Fire OS 7/8 devices use the Android TV APK.

### 1.2 Does Expo web support TV-web packaging (file://)?

Not as a documented feature. I tested it (§2.1):

1. `web.output: "single"` emits `<script src="/_expo/...">` (absolute). From `file://` this resolves to `file:///_expo` and fails with `ERR_FILE_NOT_FOUND`.
2. `experiments.baseUrl: "."` produces `./_expo/...`. The docs show only `"/my-root"` and call the field experimental. With it the bundle ran from `file://` in desktop Chromium.
3. **Fatal for TVs:** the default output is **ES2022 syntax**. es-check reports `OptionalChaining, NullishCoalescing, LogicalAssignment, PrivateClassFields, globalThis, PromiseAllSettled`. Part of it is in Metro/Expo's own prelude (`s[u]??=new Set`, `process=globalThis.process||{}`), so polyfills loaded by the app cannot help with the unguarded `globalThis`.
   - Expo documents `browserslist` only for CSS.
   - Adding `@babel/preset-env {targets:{chrome:'68'}}` to `babel.config.js` lowered the syntax to ES2019. The prelude's bare `globalThis` remains, and on Chromium 68-70 it needs a shim script before the bundle. That is an undocumented setup.
4. Expo Router uses browser-history URLs and is Metro-only, which is a poor fit for an `index.html` opened from `file://`.

So TV web and open web build with **Vite**, which the player package already uses with a tested `file://` recipe (README "Build targets", `fixtures/apps/tizen/vite.config.ts`). Expo stays native-only.

### 1.3 Old Chromium: what the TVs run and what breaks

| Target | Engine (official docs) |
|---|---|
| Tizen 2020 (5.5) / 2021 (6.0) / 2022 (6.5) / 2023 (7.0) / 2024 (8.0) / 2025 (9.0) / 2026 (10.0) | Chromium **M69** / M76 / M85 / M94 / M108 / M120 / M130 (developer.samsung.com web-engine-specifications) |
| webOS 5.x (2020) / 6.x (2021) / 22 / 23 / 24 / 25 / 26 | Chromium **68** / 79 / 87 / 94 / 108 / 120 / 132 (webostv.developer.lge.com web-api-and-web-engine) |
| VIDAA | **No public engine table** (search found only the 2020 VIDAA WebApp guide PDF, which gives no version). Unknown until probed on a device |

The floor is therefore **Chromium 68** (webOS 5). Tizen 2020 is M69, not 76. The player's `chrome 68` target is correct.

- **React 19.3:** there is no official browser list. `react-dom-client.production.js` passes es-check ES2017 syntax. It guards `queueMicrotask`, `reportError` and `AbortController` with `typeof` checks, and `Promise.allSettled` appears only on the Navigation-API path. Nothing unguarded breaks on Chromium 68.
- **RNW 0.21:** the docs state known support for **Chrome/Edge 96+, Firefox 94+, Safari 15.1+**, so every TV below Tizen 2024 / webOS 24 is outside its documented support. Its dist uses `Array.prototype.flat` (StyleSheet, Chrome 69) and `globalThis` (AssetRegistry, Chrome 71).
  - `plugin-legacy`'s usage-based core-js injected `es.array.flat`, `es.global-this`, `es.promise.all-settled` and `web.queue-microtask` into `polyfills-legacy` (24.5 kB gzip), and es-check ES2019 then passed.
  - This uses only documented tooling. Running below RNW's stated baseline is still a **documented limitation that the device gate must clear** (§6). It must not be presented as supported.
- **Expo Router:** not used on web (§1.2).
- **Third-party libs at the TV target:**
  - zustand: ES2019 clean.
  - query-core `modern` build: has `?.` and private fields, which plugin-legacy lowers.
  - Dexie: `WeakRef`/`FinalizationRegistry` are feature-detected (dexie.mjs:4132). `BigInt` appears only in bigint add/subtract ops.
  - All TV chunks get `es-check es2019 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt`. The player's `es2017` check stays for its own dist; app chunks legitimately keep ES2018/2019 syntax, which Chromium 68 parses.
- **Peer precedent:** jellyfin-web transpiles down to Chrome 27 with Babel preset-env and core-js 3.51.0 (`peers/jellyfin-web/package.json:108,149-163`).

### 1.4 Spatial navigation and focus

| Option | Facts | Verdict |
|---|---|---|
| **norigin-spatial-navigation 3.4.0** (web) | 2026-10-23, 59.7k/wk, MIT. README lists Tizen, webOS, VIDAA, Vizio and Titan as supported. Hook API (`useFocusable`, `FocusContext`, `setFocus`), deps `-core@^4.2.0` / `-react@^3.3.0` | **Use on web/TV web.** Works with RNW refs (§2.3) |
| norigin RN package 3.1.5 | **35 downloads/wk**, peer `react-native: 0.84.0` pinned exactly (we are on 0.88) | Reject |
| react-tv-space-navigation 5.2.0 (bamlab, RN + web, LRUD) | Last stable 2025-07-10, 6.0.0-beta1 2025-07-17, 2.1k/wk. README lists "virtualizing rows does not work well" as a critical issue and says React 19 + Expo support is "in progress" | Reject: stale, and broken exactly where we need it (hundreds of rows) |
| react-native-tvos focus engine (native) | Part of the RN TV fork we already use; drives the tvOS focus engine and Android focus natively | **Use on native TV** |
| spatial-navigation-polyfill (WICG) | Stremio pins a GitHub fork at a commit (`peers/stremio-web/package.json:51`, `src/App/App.js:3`) | Reject: not a maintained npm release |
| Own geometric engine | Jellyfin `focusManager.js:233` (`nav()` by bounding rects), ARVIO `web/lib/tvNav.ts:1-30,71` (geometric, Back codes 10009/461) | Shows the pattern. We use norigin instead of writing it |

Seam: `src/focus/Focusable.web.tsx` wraps `useFocusable` around a RNW `View` ref, and `Focusable.native.tsx` wraps `Pressable` with the tvOS props. Keys live in `keys.web.ts`:
- Tizen Back 10009, webOS Back 461 (`peers/jellyfin-web/src/scripts/keyboardNavigation.js:55,57`; ARVIO tvNav.ts:71).
- Tizen media keys need `tizen.tvinputdevice.registerKey(...)` (`peers/jellyfin-tizen/tizen.js:183-185`). The call is made only in the tizen build, through the target alias.
- EPG movement aligned to time uses norigin's documented `onArrowPress` override.

### 1.5 Lists and grids (31k movies, 9k channels, 7.5k series)

| Lib | Facts | Verdict |
|---|---|---|
| **@legendapp/list 3.7.2** | 2026-11-07, 1.77M/wk, MIT, peer `react:*`. v3 exports `./react-native` (with a `browser` condition that maps to its web build) and `./react` (pure React DOM). `recycleItems`, `numColumns`, `drawDistance` | **Use everywhere.** Verified virtualizing on RNW (§2.3) |
| @shopify/flash-list 2.3.2 (Expo pin) | 3.4M/wk. v2 is **New-Architecture only** (throws otherwise). Its docs say nothing about web support | Native fallback only |
| recyclerlistview 4.2.3 | Last release 2025-03-15 | Reject (stale) |
| react-window 2.5.3 / @tanstack/react-virtual 3.14.26 | DOM-only, 8.3M and 44M/wk. ARVIO web uses react-virtual for lists and its guide (`web/components/ui/VirtualList.tsx:5,28`, `GuideGrid.tsx:227`) | Not needed: Legend List covers RN and web with one API. Keep react-virtual as the documented fallback for a web-only grid |

Rules:
- Use fixed item sizes, as Vibo's slot list does (`peers/vibo/app.js:37`, `rowHeight`, `spare:4`).
- Render rows of N posters as one list item. Grids are lists of rows.
- Data arrays hold **indexes/ids into the columnar snapshot** (R-data.md §8), never 31k objects in React state.
- On a focus change the list scrolls with `scrollToIndex`.

### 1.6 Images

- **TMDB sizes** (configuration API): posters `w92 w154 w185 w342 w500 w780 original`, backdrops `w300 w780 w1280 original`, logos up to `w500`, profiles `w45 w185 h632`, stills `w92 w185 w300`.
- **TV picks at 1920x1080:**
  - Poster rail and grid at about 200-260 px wide: **w342**.
  - Focused or hero poster: w500.
  - Backdrop: **w1280** (w780 on TVs flagged low-memory).
  - Cast: w185. Episode still: w300. Logo: w300.
  - Never `original`.
  - Phones pick by `PixelRatio`.
- **Native:** `expo-image@58.0.18` (TV-supported per the Expo guide), with `cachePolicy="memory-disk"` and `recyclingKey` inside recycled cells.
- **Web/TV:** plain `<img>` with `loading="lazy" decoding="async"` and an explicit width/height. The HTTP cache does the caching; TMDB is CDN-cached. This keeps expo-modules-core out of the Vite build.

### 1.7 State, data, storage

- **zustand 5.1.0** (91.8M/wk; ESM passes es-check ES2019): UI and session state plus the web navigation stack.
- **@tanstack/react-query 5.107.1** (87M/wk): TMDB and metadata-plugin requests (dedupe, staleTime, retry). It is **not** used for the catalog, which lives in a columnar snapshot owned by the sources layer (R-data.md §8).
- **jotai 3.0.2:** not needed.
- **Native storage:** `expo-sqlite@58.0.17`. It stores snapshot blobs, details/EPG caches with TTL, and `expo-sqlite/kv-store` for preferences.
- **Web/TV storage:** `idb-keyval@6.3.0` (15.9M/wk, about 0.6 kB) stores ArrayBuffer snapshots and keyed detail caches, with `localStorage` for small preferences.
  - `expo-sqlite` on web needs WASM plus COOP/COEP headers for SharedArrayBuffer (Expo docs). A `file://` package cannot send headers.
  - Move to `dexie@4.4.7` only if indexed queries prove necessary.
- **Ingest off the UI thread:**
  - Web/TV: a Vite worker. Use `?worker&inline` or `worker.format: 'iife'` in TV builds, because Chromium 68 has no module workers (those arrived in Chrome 80). Desktop Chromium blocks `file://` workers without a flag, which also needs device proof. Vibo ships an `epg-worker` (`peers/vibo/app.js:31`).
  - Native: open item. react-native-worklets 0.13.0 is in Expo 58, but whether it can run parsing on a separate runtime is to be evaluated with the sources task.

### 1.8 SolidJS + Lightning 3 as a TV-web-only UI?

- `@lightningjs/renderer` 3.12.0 (2026-11-14; 6k/wk) plus `@lightningtv/solid` 3.2.5 (2026-04-10; 2.8k/wk). The README claims support from Chrome 38 up, a Canvas2D fallback and deployment on "10M+ embedded devices".
- On old TVs this is a **better-documented fit than RNW**, whose documented floor is Chrome 96.
- Costs:
  - A second UI codebase for TV web: no RN components, its own focus system, no DOM and no accessibility tree, SDF fonts.
  - Video must be layered under the canvas.
  - The ecosystem is roughly 300x smaller.
- **Verdict:** do not start with it. Keep it as **plan B for the tizen/webos builds only**, and switch only if the device gate (§6) fails on Tizen 2020 or webOS 5 hardware. The player package is unaffected because it only needs a `<video>`.

## 2. Probes run tonight (scratch, reproducible)

Probe dir: `/private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/w1-stack`. Browser runs use the repo's Playwright 1.65.1 Chromium with `--mute-audio`.

### 2.1 Expo web export (`expo-web/`, expo 58.0.25, RN 0.88.1, RNW 0.21.4, react 19.3.0)

- `expo export -p web` produced one bundle of 443 kB minified / **129.5 kB gzip** (hello world + FlatList). es-check: **ES2022** syntax.
- `file://`:
  - Default build: fails (`ERR_FILE_NOT_FOUND`, absolute `/_expo` path).
  - With `experiments.baseUrl: "."`: renders and the click works in desktop Chromium.
- With `@babel/preset-env` chrome 68 in `babel.config.js`: syntax drops to ES2019. Unguarded `globalThis` remains in the Metro prelude.
- `expo export -p android` works **without the Android SDK** (Hermes `.hbc`, 1.5 MB).

### 2.2 Vite TV build (`vite-tv/`): RNW + Legend List + norigin, plugin-legacy chrome 68, `base:'./'`, crossorigin strip as in the player fixtures

- Output: `index-legacy` 513.8 kB minified / **160.2 kB gzip**, plus `polyfills-legacy` 66.1 kB / **24.5 kB gzip**.
- Source share: react-dom 620 kB, @legendapp/list 398 kB (single file), RNW 158 kB (tree-shaken: StyleSheet, View, Text, AppRegistry, responder), lodash-es 129 kB (via norigin-core), norigin-core 83 kB.
- `es-check es2019 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt`: **passed**.

### 2.3 Behaviour (Playwright Chromium, `file://`)

- **31,000 posters** (5,167 rows x 6): focus `m0` → 60x ArrowDown + ArrowRight → `m361` (correct). **66 cells mounted.** No errors.
- Gotcha: the first run had `#root` without `display:flex`. The list got unbounded height and mounted all 31,000 cells, and 60 key presses took 34 s. Expo's template sets this; the app's `index.html` must set it too.
- Key to two frames: p50 33 ms / p90 34-35 ms at 1x and at **6x CPU throttle**. Ready in 83 ms (1x) and 453 ms (6x). JS heap 12.8-13.6 MB. This is a desktop proxy only, not a TV number.
- Adding `@react-navigation/native 7.5.1` + `native-stack 7.21.0` (`vite-nav/`) works from `file://` with D-pad, but grows `index-legacy` to **240.6 kB gzip (+80 kB)**. It pulls RNW Animated and more (RNW source 158 → 570 kB) plus `@react-navigation/core` 170 kB. Hence the own stack on web.

## 3. Folder layout

`pnpm-workspace.yaml` gains the glob `apps/iptv/*`. Plugins live in `packages/` and are covered by other tasks.

```
packages/player/
  packages/                      # existing: core, web, subs-ass (+ future player-native)
  packages/plugin-*/             # sources (m3u, xtream, stalker), metadata (tmdb...), subtitles: separate packages
  apps/iptv/
    app/                         # @monktv-app/iptv: shared source, no bundler, no native deps
      package.json               # deps: zustand, @tanstack/react-query, @legendapp/list; peers: react, react-native
      src/
        screens/                 # home, live (ChannelList, EpgGrid), movies, series, detail, search, settings, player
        ui/                      # Poster, Rail, Grid (Legend List wrappers), theme, sizes (tmdb.ts)
        focus/                   # Focusable.native.tsx | Focusable.web.tsx, FocusRoot.*, keys.web.ts
        nav/                     # routes.ts (typed route model), useNav.native.ts (React Navigation) | useNav.web.ts (zustand stack + Back ladder; History API only in the `web` target)
        image/                   # Img.native.tsx (expo-image) | Img.web.tsx (<img>)
        storage/                 # kv.native.ts (expo-sqlite/kv-store) | kv.web.ts (localStorage); blobs.native.ts (expo-sqlite) | blobs.web.ts (idb-keyval)
        player/                  # PlayerView.native.tsx (phase 2) | PlayerView.web.tsx (@monktv/player-web + '#monktv-preset')
        plugins/registry.ts      # imports '#app-plugins' (resolved per target)
      test/                      # vitest: nav stack, focus model, tmdb sizing, storage contract with fake stores
    native/                      # Expo app (Metro)
      package.json               # expo 58.0.25, react-native=npm:react-native-tvos@0.88.1-0, expo-image, expo-sqlite, react-navigation, screens, safe-area, react-native-video
      app.config.ts              # APP_TARGET=phone|tv → plugins: @react-native-tvos/config-tv (tv), expo-build-properties, react-native-video plugin, cleartext/ATS
      metro.config.js            # expo default + pnpm watchFolders + resolver.resolveRequest('#app-plugins' → targets/<APP_TARGET>/plugins.ts)
      react-native.config.js     # per-target autolinking exclusions (documented `dependencies.<pkg>.platforms`)
      targets/{phone,tv}/plugins.ts
      index.ts                   # registerRootComponent(Root)
    web/                         # Vite app
      package.json               # react-dom, react-native-web, norigin, idb-keyval, @monktv/player-web (+ peers per preset), vite, plugins; electron + forge as devDeps
      vite.config.ts             # --mode web|tizen|webos|vidaa|electron: alias react-native→react-native-web, '#monktv-preset', '#app-plugins';
                                 # extensions ['.web.tsx','.web.ts',...]; legacy() only for tv modes; crossorigin strip; worker.format 'iife' for tv
      index.html                 # #root {display:flex} (§2.3)
      targets/
        web/      plugins.ts
        tizen/    plugins.ts, config.xml, icon.png      → dist-tizen/ → tizen package -t wgt
        webos/    plugins.ts, appinfo.json, icons      → dist-webos/ → ares-package → .ipk
        vidaa/    plugins.ts                            → dist-vidaa/ (hosted https; device-unverified)
        electron/ plugins.ts, main.ts, preload.ts, forge.config.ts
      tests/e2e/                 # Playwright: web.spec (chromium/firefox/webkit), tv-file.spec (file:// dist-tizen/webos), perf.spec (CPU throttle), contents (sourcemap allow/deny)
```

Why three packages rather than one: the native app never installs Vite, RNW, norigin or idb-keyval; the web app never installs Expo or native modules; and Metro and Vite each have one config with no shared `babel.config.js`. Platform files (`.native`/`.web`) are used **only inside the app's own relative imports**. Metro resolves them for relative paths, and Vite resolves them through `resolve.extensions`. They are never behind an `exports` map, which avoids the Metro limitation found in GIUDICI-02 P4.

## 4. EPG grid (2D) design

- Vertical: a Legend List of channel rows (fixed height). Only channels with guide data get a timeline; R-data.md §7 found 1,330 of 9,086.
- Horizontal: **no nested scroller**. A `windowStart` state (snapped to 30 min) and a width (for example 2 h on TV) define the visible slice. Each row renders only programmes intersecting `[windowStart, windowEnd)`, found by binary search over that channel's sorted `Uint32 start/stop` arrays (R-data.md §8). Left/right beyond the edge shifts `windowStart` by one step and re-renders the visible rows.
- Peer precedent:
  - ARVIO virtualizes rows and draws a fixed 4 h window (`peers/arvio/repo/web/components/livetv/GuideGrid.tsx:11,227,287`).
  - Jellyfin pages channels 500 at a time (`peers/jellyfin-web/src/components/guide/guide.js:234-240`).
  - OwnTV native uses a `LazyColumn` (`peers/owntv/app/src/main/java/tv/own/owntv/features/epg/GuideStage.kt:725`).
- Focus moves up/down to the programme overlapping the current time cursor, using norigin `onArrowPress` on web and `nextFocus*` / `TVFocusGuideView` on native.

## 5. Per-platform build outputs (only what each platform can use)

| Target | Command (sketch) | Output | Contains | Never contains |
|---|---|---|---|---|
| Android phone/tablet | `APP_TARGET=phone expo prebuild` → gradle/EAS | AAB (ABI splits) | Metro bundle (Hermes), react-native-video/Media3, expo-image, expo-sqlite, phone plugin list | RNW, react-dom, norigin, hls.js/shaka/mpegts, idb-keyval, TV config |
| Android TV / Google TV / Fire TV (Fire OS) | `APP_TARGET=tv EXPO_TV=1 expo prebuild --clean` | APK/AAB (leanback) | as above + TV manifest/banner, TV plugin list | same as above |
| iOS / iPadOS | `APP_TARGET=phone expo prebuild` → Xcode/EAS | IPA | Metro bundle, AVPlayer via react-native-video | web libs |
| tvOS | `APP_TARGET=tv EXPO_TV=1 expo prebuild --clean` | IPA (tvOS target) | as iOS + tvOS focus | web libs, phone-only modules |
| Web (browsers) | `vite build --mode web` | `dist-web/` ESM chunks, browserslist = RNW documented floor (chrome/edge ≥96, firefox ≥94, safari ≥15.1) | RNW, norigin (inactive without keys), `presets/web` (html-video, hls.js, shaka, mpegts, lazy), optional `subs-ass` | Tizen/webOS key code, legacy polyfills, native modules |
| Electron (Win/macOS/Linux) | `vite build --mode electron` + `electron-forge make` | installers | the `web` build + `main.ts` | as web |
| Tizen 2020+ | `vite build --mode tizen` → `tizen package -t wgt` | `.wgt` | legacy SystemJS chunks + usage polyfills, `presets/tizen` (html-video, hls.js, mpegts), Tizen key registration | shaka (until Q1), jassub/subs-ass, `presets/web`, webOS code, features pip/airplay |
| webOS 5+ | `vite build --mode webos` → `ares-package` | `.ipk` | legacy chunks, `presets/webos` | as Tizen, minus Tizen code |
| VIDAA | `vite build --mode vidaa` | hosted https dist | legacy chunks. Player: `presets/web` until a `caps/vidaa` exists (engines.md: Shaka first on VIDAA) | Tizen/webOS code |

How the guarantee is enforced:
- **Web:** the player repo's existing method, extended to the app: `tests/preset-contents.mjs`-style sourcemap allow/deny lists per target, es-check per target, and size-limit with budgets per target.
- **Native:** `expo export -p android|ios --no-bytecode --source-maps` with the same sourcemap allow/deny check, plus `react-native.config.js` autolinking exclusions per `APP_TARGET`.
- Starting TV budget: initial JS ≤ 200 kB gzip including polyfills (measured 185 kB for the probe), with each screen and engine as a lazy chunk.

## 6. Testability tonight (no Xcode, no Android SDK)

**Can verify on this Mac:**
- Vite builds for all five web modes.
- es-check per target.
- Sourcemap allow/deny per target.
- size-limit.
- Playwright Chromium, Firefox and WebKit for `web`. WebKit is not Safari (player README).
- `file://` runs of `dist-tizen`/`dist-webos` in Chromium, with and without `--allow-file-access-from-files` (also covers workers).
- D-pad flows with keyboard events, including keyCodes 10009 and 461.
- Virtualization (count of mounted DOM nodes).
- CPU-throttle (4-6x) latency and heap proxies.
- Vitest for the shared app logic.
- `expo export -p android|ios` (verified working: JS/Hermes bundles plus content checks).
- `expo config --type prebuild` and `EXPO_TV=1 expo prebuild --no-install` to inspect the generated TV manifest and tvOS project files.

**Cannot verify tonight:**
- The real Chromium 68/69/76/79/85 engines. Playwright ships only current Chromium, so syntax and polyfill coverage are checked statically by es-check and core-js usage, not by execution.
- TV GPU, memory and decoders.
- The packaged-origin behaviour of `.wgt`/`.ipk` (crossorigin, workers, mixed content).
- Signing and installing `.wgt`/`.ipk`.
- VIDAA.
- Any native build or run: APK/IPA, Android TV D-pad focus, tvOS focus engine, expo-image caching, react-native-video playback, Legend List vs FlashList on device, Fire TV.

**Device gate (before any TV is declared supported).** On a Tizen 2020 (M69) and a webOS 5 (C68) device, the weakest of each family:
- Cold start to first focus ≤ 4 s.
- Key to paint p90 ≤ 100 ms on the 31k-poster grid and the 9k-channel list.
- No OOM while scrolling a full catalog for 10 min.
- EPG window shift ≤ 150 ms.

If RNW misses these, switch the tizen/webos builds to Lightning 3 + Solid (§1.8) and leave everything else unchanged.

## 7. Open items for the user (product choices only)

1. **Desktop shell:** Electron, recommended for parity with Chrome codecs and engines.md, or no desktop app in v1.
2. **Device gate hardware** (GIUDICI-02 question 2 applies to the app too): without a Tizen 2020 and a webOS 5 TV, the oldest TVs remain "best effort".
