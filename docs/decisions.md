> Working notes, newest rounds further down, partly in Italian. "DESIGN §x" is [design/iptv-app.md](design/iptv-app.md), "GIUDICI-0x"
> and "DOMANDE-01" are in [reviews/](reviews/). `A-*`, `R-data` and `w*/units` were private notes (tests with a personal account) and are
> not in this repository. Paths in older entries may predate the current layout (`packages/core` is now `packages/player-core`, and so on).

# Decisioni approvate e dove sono implementate

Fonti: `docs/reviews/questions-01.md` (l'utente ha approvato tutte le proposte Q1-Q9), `docs/reviews/review-02.md` (verdetto e build spec), più il requisito "ogni pacchetto ed installazione ha solo ciò che può usare". Stato al 2026-11-27.

## Requisito trasversale: ogni build contiene solo ciò che la piattaforma usa

- Un preset per ogni target pacchettizzato: `packages/player-web/src/presets/{web,tizen,webos}.ts`. Ognuno esporta esattamente `{ caps, engineOrder, engines }`. Gli adapter sono importati staticamente; le librerie restano `import()` lazy dentro gli adapter.
- Tabelle caps separate per target: `@monktv/player-core/caps/{web,tizen,webos}`. Il root `.` e `./probe` di `@monktv/player-web` non importano nessuna tabella e nessun peer. Lo verifica `tests/no-peer-imports.mjs`, che ora blocca anche `media-captions`, `jassub` e `@monktv/player-core/caps/*`.
- Verifica sul bundle: `tests/preset-contents.mjs` legge i pacchetti da tutte le `sources` delle sourcemap delle fixture (`fixtures/apps/{web,web-video-only,tizen,webos}`) e le confronta con liste allow/deny generate dai preset e dalle tabelle caps. Non usa plugin del bundler.

## Q1: target supportati

- Tizen 2020+, webOS 5+, browser evergreen, Safari 17.1+ completo, iOS 15-17.0 best effort.
- `dist` di core, web e subs-ass compilati con tsdown `target: ['es2017','chrome68','safari15']`: `?.`, `??`, campi di classe e object spread vengono trasformati, `import()` resta. Config in `packages/*/tsdown.config.ts`.
  - **Scostamento dal build spec:** lo spec indicava `['chrome68','safari15']`. Con quel target però Chromium 68 tiene object spread e optional catch binding (ES2018/2019), e `es-check es2017` fallisce sia sulla dist sia sulle chunk TV. Ho aggiunto `es2017` per rispettare la decisione Q1 dell'utente ("build target ES2017"). Il costo è un helper `_objectSpread2` per pacchetto, circa 0,5 kB in tutto.
- Fixture web: Vite `build.target ['chrome68','edge79','firefox78','safari15']`. Fixture TV: `@vitejs/plugin-legacy@7.2.1` con `targets ['chrome 68']` e `renderModernChunks: false` (chunk SystemJS classici, code splitting mantenuto, polyfill in base all'uso).
  - **`file:` e `crossorigin`:** plugin-legacy mette `crossorigin` sui due `<script>`. Da `file:` (origine `null`) Chromium desktop li blocca per CORS e il player non parte. Le config TV aggiungono un plugin con l'hook documentato `transformIndexHtml` (`order: 'post'`) che toglie l'attributo solo da `vite-legacy-polyfill` e `vite-legacy-entry`. `tests/e2e/tv-file.spec.ts` apre le due dist da `file://` (con e senza `--allow-file-access-from-files`) e verifica player + chunk `hls-legacy`. Su TV veri non è verificato: è un punto del gate dispositivi (spec 17).
- es-check (`scripts/es-check.sh`, `pnpm es-check`) gira su ogni chunk, terze parti incluse:
  - dist: `es2017 --module --checkFeatures --ignore DynamicImport`. `import()` è voluto.
  - TV: `es2017 --checkFeatures --ignorePolyfillable=core-js --ignore BigInt`. BigInt compare solo nel feature-detect di core-js; un letterale BigInt farebbe fallire il parse ES2017.
  - web: `--checkBrowser --browserslistQuery "chrome >= 68, safari >= 15"` mappa su ES2018 e rifiuta `import()`. Ho applicato il fallback previsto dallo spec, `es2020 --module --checkFeatures --ignorePolyfillable=core-js`. hls.js usa `Error(msg, {cause})` e Shaka usa API recenti dietro feature-detect: es-check segnala entrambe le cose come uso di API, non come sintassi.
- Lint con `eslint-plugin-compat` e browserslist `chrome >= 68, safari >= 15`: `eslint.config.js`, `pnpm lint:compat`. Gli usi già protetti da feature-detect sono annotati con `eslint-disable-next-line compat/compat -- feature-detected`.

## Q2: sottotitoli SRT con media-captions

- **Il gate è fallito.** Dettagli in `docs/research/media-captions.md`: ultima release 2024-07-29, `latest` = 0.0.18, ultimi commit 2024-07.
- Di conseguenza la v1 supporta solo WebVTT. Un sidecar SRT o ASS senza parser fallisce con un errore tipizzato non fatale `UNSUPPORTED_SUBTITLE_FORMAT`. È il codice già presente nella tassonomia; lo spec lo chiamava 'SUBTITLE_FORMAT_UNSUPPORTED'. Routing in `packages/player-web/src/player.ts` (`addSidecar`).
- TTML, SRT e SSA restano disponibili solo con Shaka (comportamento invariato).
- Test e2e: `tests/e2e/v1.spec.ts` ("SRT sidecar: typed ...").

## Q3: licenza MIT

- `"license": "MIT"` in core, web e subs-ass. Ogni pacchetto ha `LICENSE` e `THIRD_PARTY_NOTICES`, generati da `scripts/notices.mjs` (`pnpm notices`) con la licenza letta dal `package.json` installato e il testo copiato dal file LICENSE del pacchetto.
- Ogni fixture ottiene il proprio `dist/THIRD_PARTY_NOTICES` dalle sourcemap (`pnpm fixtures:build`), quindi contiene solo ciò che quel bundle include.
- La nota LGPL di JASSUB, con il link al sorgente della versione esatta, compare solo in `packages/player-subs-ass/THIRD_PARTY_NOTICES`.

## Q4: ASS opzionale

- Pacchetto `@monktv/player-subs-ass` (`packages/player-subs-ass`) con `jassub@2.5.38` come dipendenza regolare, caricata con `import()`. Verifica fatta il 2026-11-27: release del 2026-11-16, circa 47.000 download a settimana, API controllata su Context7.
- `assRenderer({ workerUrl, wasmUrl, modernWasmUrl })` usa le opzioni documentate di JASSUB. Worker e WASM restano file separati, non modificati e sostituibili, mai inline.
- Si attiva solo se rileva OffscreenCanvas, WebAssembly e Worker (`assRendererAvailable`). Altrimenti il player passa al percorso testuale dell'engine e, senza parser (Q2), produce l'errore tipizzato.
- Hook generico in core: `PlayerOptions.subtitleRenderers` / `SubtitleRenderer`.
- I preset e le fixture TV non lo referenziano: `tests/preset-contents.mjs` mette in deny `jassub` e `@monktv/player-subs-ass` per tizen e webos.

## Q5: funzioni web

- Subpath separati, tutti con feature-detect e senza UA sniffing: `@monktv/player-web/features/fullscreen` (requestFullscreen o webkitEnterFullscreen), `/media-session`, `/pip` (requestPictureInPicture o webkitSetPresentationMode), `/airplay` (WebKitPlaybackTargetAvailabilityEvent).
- AirPlay con hls.js su ManagedMediaSource segue hls.js API.md: su MEDIA_ATTACHED aggiunge un `<source type="application/x-mpegURL">` e imposta `disableRemotePlayback = false`; dopo il rientro da MEDIA_DETACHED richiama `attachMedia()` e `startLoad()`. È implementato in `features/airplay.ts` (`hlsjsAirplay`) e si attiva con `engineConfig.hlsjsSetup`. Così resta fuori dall'adapter (budget 5 kB) e fuori dai preset.
- I preset non importano mai features; le fixture TV mettono in deny `features/pip` e `features/airplay`. Chromecast arriverà come plugin.
- Test e2e: "features: ... feature-detected" in `tests/e2e/v1.spec.ts`.

## Q6: demo

- `apps/demo` usa `presets/web` e le features. `base` viene da `DEMO_BASE` per la pubblicazione https per branch (`apps/demo/vite.config.ts`). Nessuno step di deploy e nessun define specifico per preset.
- Le sorgenti localhost e 127.0.0.1 sono marcate come solo-test nel codice della demo.
- Le fixture tizen e webos girano solo in CI. React e RN Web sono in fase 2.

## Q7: app TV pacchettizzate e mixed content

- `mixedContentReport()` in `packages/player-core/src/evaluate.ts` calcola `isMixedContent` in modo deterministico da `isSecureContext`, protocollo della pagina e schema dell'URL. L'esito (blocked / auto-upgraded / allowed) viene dalla policy della tabella caps (`origin.mixedContent.{element,fetch}`), con `policyId` e `confidence`. Senza tabella l'esito è `unknown`, mai indovinato.
- Il report è in `CanPlayResult.mixedContent` e nei `params` della reason `NETWORK_MIXED_CONTENT`.
- Packaging (.wgt/.ipk) rinviato. La confidence potrà diventare `device-verified` solo dopo test per runtime su dispositivo.

## Q8: HLS nativo prima

- Web: `nativeHlsFirst()` in `packages/player-core/src/select.ts`. Il nativo va primo solo con `canPlayType(m3u8)` più `ManagedMediaSource`, oppure quando non esistono né MSE né MMS (iOS 15-17.0); negli altri casi va prima hls.js.
- Fallback automatico a hls.js se il nativo fallisce (`player.ts`, `onFatal`). Se l'app richiede tracce audio (`source.needsAudioTracks`) e l'elemento non espone `audioTracks`, il nativo viene saltato.
- hls.js usa `preferManagedMediaSource: true` quando esiste ManagedMediaSource; la condizione è un feature-detect, senza UA.
- Tizen/webOS: `engineOrder.hls = ['html-video','hlsjs']` nelle tabelle generate. Con header o `requestFilter` passa comunque a hls.js.
- Test unit in `packages/player-core/test/caps-tables.test.ts`; test e2e "Q8 HLS engine order" (incluso il progetto WebKit).

## Q9: budget di dimensione

- Correzione preliminare: `packages/player-web/src/probe.ts` non importa più `caps/web`. `createPlayer`/`probeCapabilities` ricevono `caps` dall'opzione.
- Ho dovuto rendere compatto il formato delle tabelle: ogni cella distinta compare una sola volta in `C[]`.
- size-limit (`package.json`): una voce per engine (<= 5 kB), una per tabella caps (<= 6 kB), lo scenario `web-video-only` (<= 20 kB, misurato sul build della fixture) e voci di solo report con gzip e minified per ogni chunk dei preset.
- **Non rispettato:** `engine shaka` 5,36 kB e `shaka-dash` 5,35 kB superano 5 kB di circa 0,36 kB. Vedi "Non fatto".
- La vecchia voce "web ." (limite 6 kB, ora 7,42 kB) è diventata solo report, perché il budget Q9 è lo scenario complessivo.

## Build spec GIUDICI-02 (P1-P5)

- **P1:** core ha zero dipendenze runtime e nessun branch di piattaforma. `packages/player-core/tsconfig.json` usa `lib: ["ES2020"]` senza DOM; i tipi host sono strutturali (`AbortSignalLike`, `BlobLike`, `MediaElementLike`).
  - Un `import()` di un peer che fallisce diventa `ENGINE_NOT_INSTALLED` con `params.package` (`importPeer` in `engines/common.ts`). Lo spec diceva `details.package`; `PlayerError` ha `params`.
  - La matrice degli export è testata da `tests/exports.mjs` ed è documentata nel README insieme al perimetro della garanzia. Le versioni dei peer testati sono in `devDependencies` e in `testedPeers`.
- **P2:** preset come sopra; percorso subset documentato nel README e usato dalla fixture `web-video-only`. Shaka è escluso dai preset TV (opzione A) in attesa della domanda 1.
- **P3:** `scripts/gen-caps.ts` (`pnpm gen:caps`, `pnpm gen:caps:check` in CI) genera `packages/player-core/src/caps/{base,web,tizen,webos}.ts` come dati `as const satisfies CapsTable`. Ogni cella ha `confidence`; le risposte del probe runtime hanno la precedenza (`capabilitiesFromTable`). Ogni tabella include `engineOrder` e la policy di origin/mixed content. Nessuna tabella vidaa, safari o electron.
- **P4:** rinviato alla fase 2, non costruito. Invarianti mantenuti: core senza DOM, nessun branch `Platform.OS` runtime.
- **P5:** fixture e controlli CI in `.github/workflows/player.yml` alla radice del repo (job `check` con `pnpm check`, poi job e2e; unico workflow).

## Aperto (domande all'utente, GIUDICI-02 §5)

1. Serve DASH/DRM sulle TV nella v1? In attesa della risposta Shaka è escluso dai preset TV.
2. Abbiamo televisori veri o solo emulatori? Il gate per il supporto TV (smoke test dei build tizen/webos: caricamento chunk da origine pacchettizzata, incluso il comportamento di `crossorigin` sugli script legacy, playback hls.js e mpegts.js, memoria) **non è stato eseguito**, quindi il supporto TV non è dichiarato.

## IPTV app (DESIGN w3)

Source of truth: `docs/design/iptv-app.md` (final after judge round 3). Status on 2026-11-28, measured by unit w4-e2e-perf
on desktop Chromium (Apple silicon). Desktop numbers are proxies until the device gate (§7.5) runs on real sets.

**TV best effort.** RNW 0.21 documents Chrome/Edge 96+, Firefox 94+ and Safari 15.1+. Tizen 2020-2023 and webOS 5-23 are below
that floor and run only through the plugin-legacy core-js polyfills. The tizen and webos builds are **best effort, not
supported** until the device gate passes on real TVs (U5). Plan B stays Lightning 3 + Solid.

### Implemented (MUST, §8)

| Area | State |
|---|---|
| source-core (+ `./testing`, `./json-stream`), source-xtream (+ get.php upgrade), source-m3u, source-stalker `./descriptor` | done, with unit and integration tests; size budgets frozen at the first measurement + 10 % |
| catalog-store core + `./memory` + `./idb` | done; warm start from the snapshot needs no network |
| fixture generator + mock (small/user/huge) | done |
| apps/iptv app + web: Onboarding/Settings, Live (list + zap), Movies grid | done; e2e green on Chromium, Firefox and WebKit; tizen/webos open from `file://` with the worker and with the in-thread fallback |
| targets web, tizen (`file://`), webos | built; contents, es-check and size checked |
| perf harness (warm start, 9k list, 31k grid, category swap, zap → load) | `pnpm iptv:perf` writes `test-results/perf.json`; every §6 row with a 1x budget is measured and passes (an unmeasured row fails the gate) |
| contents / es-check / size for the app and the workers | `pnpm test:preset-contents`, `pnpm es-check`, `pnpm size` (app/worker entries report-only) |
| live smoke without playback | run once (below) |

**STRETCH:** epg-xmltv + EPG addon + Guide, meta-core/cinemeta/tmdb, Series → episodes, Search, PIN, the webos target and
`@monktv/player-subs-srt` are merged, and their stretch e2e specs pass. The huge-fixture run passes on the tizen build under
`--max-old-space-size=256`: the whole ingest finishes (sync idle after live, VOD and series, 6.8 s) without OOM, the tv-low caps
apply to all three kinds (live 60,000 of 300,000, movie 80,000 of 121,000, series 20,000 of 30,000) and the three "catalog too
large" banners are shown.

### Measured (synthetic user scale: 9,086 live / 30,809 VOD rows, 24,985 after the per-category dedupe / 7,463 series)

Method (fixed in the wave-4 review): screens are entered with the D-pad from the section menu, like a remote. Focus is read
from norigin (`__monktv.focus.current()`) and from the cells' `data-focus="1"`, which renders with the focus style. Every one of
the 60 presses of a key run must move the focused cell, otherwise the row is null and fails the 1x gate. All four rates moved
60/60 on both the list and the grid. The key value is the time to the frame after the first frame that shows the move, which
equals keydown → 2×rAF when the move renders in the first frame. Warm start is the first painted frame with a focused live row,
taken from the DOM; the app's `app:first-focus` mark is recorded beside it and now fires only once norigin holds a focused cell.

| §6 row | 1x (budget) | 6x (budget) | 15x | 20x |
|---|---|---|---|---|
| warm start → first focused cell (DOM) / `app:first-focus` | 80 / 97 ms (800) | 250 / 254 ms (2,000) | 719 / 733 ms | 1,102 / 1,150 ms |
| probe OK → Live ready | 579 ms (1,500) | 630 ms (4,000) | 757 ms | 917 ms |
| Live ready → all ingested | 1,051 ms (1,500) | 946 ms (8,000) | 837 ms | 1,238 ms |
| UI long tasks > 50 ms during ingest | 0 (0) | 4 | 5 | 6 |
| XMLTV ingest (worker) | 327 ms (500) | 262 ms (3,000) | 259 ms | 282 ms |
| key → second frame p90, 9k list (60/60 moved) | 32.5 ms (50) | 33.2 ms (100) | 61.5 ms | 126.7 ms |
| key → second frame p90, 31k grid (60/60 moved) | 32.9 ms (50) | 32.8 ms (100) | 91.8 ms | 125.2 ms |
| rail rest → repainted, Live 9k "All" | 14 ms (100) | 67 ms (250) | 155 ms | 311 ms |
| rail rest → repainted, VOD (983-title category and back to 24,964 "All") | 6 ms (100) | 26 ms (250) | 85 ms | 144 ms |
| zap → `player.load` (median of 3 CH+) | 10 ms (50) | 21 ms (150) | 57 ms | 52 ms |
| CH+ → first video frame (requestVideoFrameCallback, mock TS, muted; max of 3) | 26 ms (1,500) | 76 ms | 321 ms | 315 ms |
| Back → list focused | 17 ms (150) | 118 ms (400) | 336 ms | 506 ms |
| EPG window shift (Left past the first programme → `epg:window-shifted`, p90 of 4) | 14 ms (60) | 24 ms (150) | 90 ms | 129 ms |
| search keystroke → results, debounce (60 ms) excluded | 7 ms (30) | 15 ms (100) | 48 ms | 54 ms |
| UI heap after GC | 10.4 MB (40) | 10.3 MB | 10.3 MB | 10.4 MB |
| worker heap, peak during ingest (sampled every 100 ms, no GC) / steady after GC | 54.6 / 1.6 MB (64 / 24) | 45.5 / 1.6 MB | 45.4 / 1.6 MB | 45.3 / 1.6 MB |
| mounted list cells / grid cells / posters | 19 / 25 / 25 (80 / 80 / 60) | same | same | same |
| held key 20 Hz for 10 s at 4x (grid, focus walked 200 rows) | 0 % of frames > 50 ms (≤ 5 %), 0 long tasks, 0 image requests while held, 25 posters requested in the first 120 ms of rest (the one batch after the rest; report) | | | |
| tv-low posters (tizen build, `file://`) | deviceClass `tv-low`, all 24 mounted TMDB posters requested as `w185` | | | |
| big JSON (12.5 MB VOD list, Node) | streaming 216 ms vs `JSON.parse` 33 ms = 6.6x (target ≤ 8x, report; 6.6-8.2x across runs) | | | |
| initial UI JS gzip (report) | web 219.6 kB (target 180), tizen/webos 243.7 / 243.6 kB (target 200) | | | |
| data-worker.js / epg-addon.js gzip (report) | 74.9-75.0 kB (target 45) / 37.9 kB (target 30) | | | |

Caveats: CDP throttling slows only the page target, so the worker-side rows (ingest, XMLTV) do not scale with the rate. The
15x/20x rows vary by up to ±60 % between runs on this machine (perf.json `alerts`), so the 20x proxy is a rough number. The
fixture's largest VOD category has 983 titles (the 4,230-title category of §6 comes from the real catalog); the swap back to the
24,964-title "All" is the heavier case and is included in the row. Provider art in the synthetic catalog points at
image.tmdb.org; the perf pages route that host to a 1×1 PNG, so no request leaves the machine and decode cost is not measured.

**List probe (§5.5), measured.** The app reads `?listprobe=` once at start (`apps/iptv/app/src/listProbe.ts`), so the perf spec
warm-starts each variant on the same snapshot and measures the 9k list, the Live swap, the 31k grid and the VOD swap at 1x.
Scores are the summed rows each knob touches; the resolution is one 60 Hz frame (16.7 ms).

| Knob | Measured (ms) | Rule (§5.5) | Ships |
|---|---|---|---|
| Live `data`: Uint32Array vs `Array.from` copy | 48.5 vs 47.7 | typed kept if it works and is not slower | **Uint32Array** (default changed from the copy: it renders and is not slower in Chromium; w3-live's "no cells" finding was jsdom-only) |
| grid `data` (row offsets): Uint32Array vs Array | 38.7 vs 38.9 | same | **Uint32Array** |
| `recycleItems` off vs on | 87.2 vs 84.7 | the faster one wins | **off** (2.5 ms apart, within one frame) |
| category swap: keyed remount vs data change | 20.8 vs 16.1 | the faster one wins | **keyed remount** (4.7 ms apart, within one frame; the remount also resets scroll and focus) |

`perf.json.listProbe` holds the per-variant rows and the decisions. A measured winner that differs from what ships is reported
as an annotation, not a failure, because one run is one sample.

**Live smoke (§7.4), without PLAY, run once.** 31 requests, never more than 1 in flight, 11.5 s in total. Detection `xtream`
(score 90, M3U fallback kept). The catalog has the size of the `user` scale of the synthetic fixture. No device-class cap is hit (tv-low caps are 60k/80k/20k). 20 logos sampled: all https, about 43 kB each (450x464),
4 failed. Self-scan clean: no host, user or password in the output or in `test-results/live-smoke.json`. Redirect classes were
not measured, because no stream was opened (PLAY needs explicit approval).

### Defects found by w4

Fixed at the wave-4 integration:

1. **Warm start → Movies crashed** with React error #185 (maximum update depth): `sync.status()` returned a fresh object on
   every call while no worker status had arrived, so `useSyncExternalStore` looped. The data client now keeps one status
   object per source and swaps in a copy only when sections or records change. Regression spec
   `warm start → Movies grid mounts` (functional, three engines) and a unit test in `apps/iptv/app/src/data/host.test.ts`.
2. **Huge fixture: caps applied, no message.** The sources apply the admission caps themselves and report them in
   `SyncReport.capped`, but the store only recorded caps it hit itself, so `manifest.partial` and `SyncStatus.partial` stayed
   empty. The store writer now takes the source's report (`StoreWriter.capped`) and the worker passes it before commit; the
   huge perf spec asserts the "catalog too large" banner (§2.8).

Fixed in the wave-4 review:

3. **Perf rows measured idle frames.** The harness checked focus through `document.activeElement`, but norigin does not move DOM
   focus, so focus never entered the grid and the grid, held-key and VOD-swap rows measured nothing. The harness now navigates
   with the D-pad and requires every press to move the focused cell. Unmeasured rows fail the 1x gate.
4. **`app:first-focus` fired on the first shell paint**, before any row was focused, or even rendered. It now waits until norigin
   holds a registered focus key.
5. **OK after a Live category change did nothing** when the category starts with a group header: the focus reset to position 0,
   which is a header with no focusable. The list now moves the focus to the first channel, and the rail's OK focuses the list
   after the new list has rendered.
6. **`data-focused` collision**: the grid cells wrote `data-focused` through `dataSet`, which is also the attribute norigin sets
   on the node it focuses. The cells now use `data-focus`.

Still open:

7. **WebKit** shows `NETWORK_CORS` instead of `NETWORK_MIXED_CONTENT` for an https→http redirect, because the engine hides the
   redirect. On WebKit the spec accepts both codes.
8. The initial UI JS and the worker files are over their report-only size targets (table above).

### One stream, always (2026-11-30)

**This replaces every device limit and every wait between our streams in the section below** (Auto/1/2/3/No limit, the
released-session rule, "Freeing the previous channel"), which stays as history. Decided by the user: one connection and only one,
and no fixed time between two streams, as ARVIO does. The current rules are in DESIGN §2.4 and §5.11.

- **How.** A press closes the old stream first: its requests are cancelled and that close is awaited. Then the next one opens at
  once. No setting changes this. Copying ARVIO's limits (Auto = 2) was the mistake.
- **What still waits, and why.** CH± bursts (500 ms after the last press); the backoff after drops and refusals; the panel check
  that protects other viewers (cold start, after "full", ambiguous reconnect; 6 s at most before an open, 15 s on a reconnect); on
  the web, up to 1.5 s for another tab's lock. None of them frees the old channel.
- **What cannot be guaranteed.** A panel may count a closed stream for seconds. A strict one then refuses the next open; the
  app retries once after 4 s, and a longer lag ends in an error. Other devices and browsers, and plain http pages (no Web Locks),
  are not seen. A film can need several requests one after the other (MKV: start, index, data), so a panel that is slow to count
  can refuse one of them.
- **Seen in the strict web spec** (`connections.spec.ts` X-A: 3 connections, another viewer, a closed stream counted 1.5 s more).
  Zaps 700 ms apart: the panel refused 3 of 7 requests (one per press and one retry) and the last channel played. Our streams never
  overlapped and the other viewer stayed. The spec now allows refusals there, with at most 7 requests; none at 2 s apart.
- **Back in Live while a channel opens** used to move the focus only, and the channel opened anyway. It now cancels the opening.
- **Contract of every player:** `stop()` waits for a close already in progress. A second `stop()` that returns early would let
  two streams overlap (the two `it.fails` cases in `playback.test.ts`). Both players have a test for it.

### Provider connections (ARVIO #849 / #866 / #867 parity)

Requirement: the app never uses more provider connections than the account allows, and never kicks another viewer off a
shared line. Audit notes: A-code, A-mock, A-real; DESIGN §2.4, §2.6, §5.11 updated. Fixed:

1. **Close before open on Chromium, Tizen, webOS.** mpegts.js 1.8.2's FetchStreamLoader does not abort its fetch on Chrome
   while buffering, so on a zap the old TS stream stayed open until its next chunk (6-46 ms on the mock, 0.3-0.9 s on real
   edges, unbounded on a stalled source). `packages/player-web/src/engines/mpegts-loader.ts` is a `config.customLoader` (typed in
   mpegts.d.ts, built on the exported `BaseLoader`) whose `abort()` always aborts. The mpegts engine also unloads the `<video>`
   like the other engines. `WebPlayer.stop()` advances the load token, so a `load()` still in preflight never opens a stream.
2. **Per-source "Connection limit on this device"**: Auto (default; round 2: ARVIO's 2 with 2+ free, else 1) / 1 / 2 / 3 /
   No limit, with the provider allowance on its own line (Settings → Sources). Account identity from the saved cfg
   (`accountIdentity`: Xtream host + user + pass, Stalker host + portal path + MAC, M3U host + path + query, an M3U of Xtream
   entries = that account), so duplicate playlists and redirects share one budget; the strictest limit wins.
3. **Account check before a cold tune** (worker RPC `admit`: uncached user_info, ≤ 2.5 s, shared, fail-open; skipped while a
   stream is held or within 10 s of its release, see round 2; never for M3U/Stalker/No limit). Full → "This account is full"
   with Retry and Play anyway, no stream opened.
4. **Live recovery in the controller** (`maxReconnects: 0` on the player): 3 per channel in 5 min at 2/5/10 s, stop + release
   before every wait, offline wait ≤ 30 s, eviction-like drops reconnect only when the panel shows a free slot (≤ 15 s), a
   refusal on a reconnect ends it, status-0 failures of a URL that already played stay in the budget, no format swap after a
   drop. Retry starts a fresh budget.
5. **Limit errors**: the controller read `params.status`, the engines report `params.httpStatus`, so 458/509 never took the
   bounded limit path; fixed (only `params.httpStatus` is read). Each startup error is handled once (event, not also the
   rejected `load()`). The Xtream source has no `refresh` any more (it returned the same URL and the player reopened it at
   once after 401/403/404).
6. **HLS at limit 1 → ts** (Xtream and M3U Xtream templates, above the detection hint, below the user's explicit choice and
   lessons); at a limit ≥ 2 the HLS sessions released in the last 10 s count against the account when the next format is
   picked. The format-swap lesson is stored only once the alternate played (`PlayResolver.played`).
7. **Lease bookkeeping**: one controller-level lease, a superseded run never releases a newer one (since wave 3 a close releases
   only the lease it began with), the previous one is released before the next acquire (phantom leases at limit ≥ 2 are
   gone). Background sync stays paused in `ready`/`paused`.
8. **No stream probes**: a short `/u/p/id` stream URL pasted at onboarding goes to the Xtream probe (player_api.php, score 60), an
   HLS playlist is not accepted as an M3U channel list, and extension-less Xtream short URLs in M3U live rows get a ts hint
   (they were played by `<video>` with Range and failed).

Tests: `apps/iptv/app/src/data/playback.test.ts` ("provider connections": rapid channel and version changes at limits 1 and 2,
overlapping plays, duplicate-account playlists and redirects, HLS at 1 and 3, the account check incl. cancellation and the 2.5 s
cap, drops, offline, eviction, refusals, abort signals, browsing opens nothing, preview → full screen keeps the stream),
`packages/player-web/test/mpegts-loader.test.ts`, `packages/source-core/test/account.test.ts`, resolver/detect/probe tests in
source-xtream and source-m3u, `functional.spec.ts` (max 1 stream while zapping), and `connections.spec.ts` with `CONN_STRICT=1`
(max ≤ allowance and no overlap in every step, browsing opens 0 streams, every zap plays on a strict max-1 panel, 3 drops recover
and the 4th shows the error, account full opens nothing and keeps the other viewer, a 3 s outage recovers):
`CONN_STRICT=1 pnpm exec playwright test -c apps/iptv/web/tests/e2e/playwright.config.ts --project=connections`.

Round 2 (A-mock-after, `A-real-after.md`): the client never held two streams, but the panel counted more,
because it registers a connection on every `/live` request (302 to the edge) and releases a cancelled one seconds later. Fixed:

1. **Zap bursts cost one open** (A-real-after R1 (a)). A CH± within 1.5 s of the previous press or within 4 s of the last tune that
   opened a stream waits for the key to rest (500 ms); an isolated press still tunes at once. The real sequence (3 zaps 2 s apart,
   then 3 presses 300 ms apart 3.5 s later) now opens 4 streams, not 5, and the fast burst opens one.
2. **Released-session rule** (R1 (b)(c), mock R1, real R2). Every stream released in the last 10 s (`RELEASE_LAG_MS`, TS, HLS and
   VOD alike) and the other viewers of the panel's last answer (`others = max(0, active_cons − the
   stream held then)`, best effort, errs high) count against the allowance. With no slot left the controller asks the panel (room →
   go), polls it every 1 s while our released streams may still be counted (≤ 10 s), then shows "account full". Why 10 s: measured
   on the real panel, a cancelled `/live` request stayed counted for seconds (active_cons 3 with 1 stream held), a version switch's
   previous stream ~10 s, Back 2.2 s; ARVIO saw 1-3 s and 5-7 s. **Trade-off** (real R2, version switch near full): on a line with no
   spare slot (1 connection, or the others fill it) a channel change or version switch asks the panel and waits until it dropped the
   previous stream (about 1-3 s, at most 10 s) instead of counting allowance + 1 for a moment, which on an XC_VM-style panel evicts
   the oldest connection, often another household viewer. With room to spare an isolated zap sends no request and waits for nothing;
   a run of zaps fills the 10 s window quickly, so from about the third zap each open asks the panel once (one user_info, 100-160 ms
   measured on the real panel). Without a known allowance (M3U, Stalker) the rule only steers the format.
3. **Auto = ARVIO #866 as merged** (R1 (d)): 2 when the allowance is known and the last answer (≤ 60 s) showed 2+ free, otherwise 1
   (round 1 used the allowance, which ignores who else is watching). The settings line says so.
4. **Play anyway** (R2): only behind the warning "may disconnect another viewer on this account" and an explicit confirm; one attempt
   that skips the checks, a refusal ends it with no automatic retry, and reconnects and retries check again. Fixed on the way: the
   player's full-screen tap layer covered Retry / Play anyway for pointer and touch input whenever the HUD was hidden.
5. **No-check window 10 s, not 60 s** (R3): only while a stream is held or within 10 s of its release; a play after Back and
   browsing is a cold tune. A reconnect inside a live recovery is not a cold tune, but it always goes through the open gate, also
   after the eviction check (round 4, item 4): only Play anyway skips the checks.
6. **Limit retry asks first** (R4): the 4 s retry after a 458/509/403/429 asks the panel when it can; still full → "account full"
   with no second stream request.
7. **Onboarding API** (R6, real R3): the first sync reuses the add-time probe's user_info (≤ 30 s) and shares one in-flight
   user_info per source with `admit`; the stale check skips a source whose run is in progress, and an EPG run asked for during a run
   joins it, so onboarding sends 1 user_info and 1 XMLTV (was 2 + 2).
8. **Mock and spec** (R5): `tslag=<ms>` models the panel release lag for TS and progressive streams; the strict panels use 1500 ms;
   `connections.spec.ts` gains X-A (max 3 HLS with another viewer, zaps at 2 s and 700 ms), X-C (another device takes the slot 20 s
   after Back) and X-B (Play anyway: warning, Cancel, confirm), with `streamDenied == 0` strict (X-B confirm: exactly 1).
   Result, `CONN_STRICT=1`, all 13 accounts green (23.5 min): 0 refused stream requests in every zap step, strict max-1 panels with
   the 1.5 s lag included (zap ×6 @2 s: 3-4 opens, @700 ms: 2 opens, max 1); X-A max 3 with the other viewer connected throughout
   (was 2/6 and 5/6 refused); X-C account full with 0 stream requests; X-B 0 requests until the confirm, then exactly 1 (458) and
   no retry; onboarding 1 user_info + 1 XMLTV on every Xtream account.

Tests: `playback.test.ts` (a panel model with other viewers and release lag: burst timing, allowance 1 waits for the panel, X-A,
others, version switch near full, past-10 s full, M3U, Auto, Play anyway, R4, X-C, the 10 s window), `scheduler.test.ts` (EPG
join, stale check during a run), `host.test.ts` (one user_info at onboarding), `player.test.tsx` (warning, Cancel, OK = Retry,
no tap layer over the buttons), `tests/iptv-mock/test/mock.test.ts` (`tslag`).

Round 3 (A-mock-round2 N1/N2, `A-real-round2.md` F1-F3):

1. **The device limit caps the panel count** (F1). The local estimate is `min(effective limit, allowance − others) −
   released`, so Auto = 2 keeps this device at 2 on the panel (the lag model reached 3 of max 3 with one stream held).
2. **Every open on an account that can be asked asks first** (F3): a cold tune, a zap, a version switch, a play after Back
   (one user_info, 100-160 ms on the real panel; N4's cost is accepted for this). The answer is exact at that moment, so
   the open goes only when `active + 1 <= max` (no eviction, whatever `others` was) and our streams the panel may still
   count (released in the last 20 s, at most `active − others`) + 1 fit the device limit. A reconnect inside a live
   recovery asks in that gate only when the local estimate has no room; a free slot in the eviction check does not skip
   the gate (round 4, item 4). No answer in 2.5 s: the local estimate decides.
3. **A lag past 10 s is not "account full"** (N2). While part of the panel's count may be ours the controller polls every
   1 s for up to 20 s after our newest release (`RELEASE_WAIT_MAX_MS`; the real panel took 16.8 s from Stop to 0) and the
   player shows "Freeing the previous channel on the provider…" (`PlaybackState.waiting`). "Account full" comes only when
   the other viewers alone fill the account. `others` (since wave 3 the `active` of the stored answer; nothing is held when
   the panel is asked) is bounded by each answer (`active − ours released ≤ others ≤ active`, exact with none of ours in
   the window), so our lingering streams never become "other viewers"; Auto reads the answer with them credited back. A
   458/509 refusal registered no connection and is not counted as ours.
4. **M3U** (N1). An M3U whose entries are Xtream stream URLs gets that panel's `player_api.php` user_info (the Xtream
   plugin's documented `account()` on the template's base, user and pass, the identity `accountIdentity` already used; ARVIO
   #866 `resolveXtreamCredentials`): `canAdmit`, the allowance and the open gate as for Xtream. A plain M3U (no panel to
   ask) at a finite limit waits out its released stream for 3 s (`UNASKED_RELEASE_LAG_MS`, ARVIO's 1-3 s, Back 2.2 s).
   Trade-off: on a plain M3U with Auto (= 1) a channel change waits up to 3 s; "No limit" removes the wait.
5. **Bursts** (F2): no extra debounce (open user decision). The first press of a fast burst still tunes at once; with 1-4
   the burst's second open can no longer push this device past its limit on the panel: it waits until the panel dropped
   one of ours (lag model, 8 s: 6 x 150 ms → 2 opens, `active_cons` max 2, the second open after 7 s of "freeing"), and
   on a real panel the first press is often superseded while its user_info (100-160 ms) is in flight. A debounce of
   about 300 ms on every CH± would make that burst one open with no wait, at the cost of 300 ms on every isolated zap
   (and the 50 ms `zapToLoadMs` perf budget).
6. **Spec**: `connections.spec.ts` gains X-D (M3U of Xtream entries on a strict max-1 panel with a 1.5 s lag, TS and HLS
   lists: zaps at 2 s and 700 ms, Back then play at once), X-I (max 1, lag 12 s, one CH+) and X-J (max 3, lag 12 s,
   another viewer, zaps), all with `streamDenied == 0`, never past the allowance and no "account full" as strict checks.
7. **Measured** (mock, `CONN_STRICT=1`): X-D M3U of Xtream entries, strict max 1, lag 1.5 s, TS and HLS lists: 0 refused
   in zaps at 2 s and 700 ms and in Back → play (was 3/6, 5/6 and 1), every run ends playing; X-I: "freeing" for about
   12 s, then playing (was "account full" at 10 s); X-J: zaps at 2 s and 700 ms end playing with the other viewer
   connected, 0 refused, panel max 3 (was "account full {3, 3}"). Lag model `maxcons=3;tslag=8000;redirect=cross-host`
   (A-real-round2 script): `active_cons` max 2 in every zap step (was 3), 0 overlaps, Back → 0 after 8.4 s.

Tests: `playback.test.ts` ("round 3": X-I, X-J, F1 with Auto and limit 1, F2 burst after a rest, F3 viewers joining
mid-session, plain M3U wait, M3U of Xtream entries; updated: every open asks, 20 s cap), `host.test.ts` (an M3U of Xtream
entries: `canAdmit`, `admit` answers from the panel with one user_info, the allowance reaches playCfg),
`player.test.tsx` ("Freeing the previous channel" instead of Loading).

Still open: a request already in flight when Play is pressed (an XMLTV download) finishes next to the stream (API, not a
stream socket); a plain (non-Xtream) HLS URL cannot switch to ts at limit 1; a viewer who joins between the panel's
answer and our open is not seen (one round trip); a panel that answers no user_info leaves the local estimate (10 s
window) in charge; an M3U source still downloads its list twice at onboarding (probe + first sync, API only); a real
account was not tried again after rounds 2 and 3.

Round 4 (simplify review, wave 1, app part; the player's side is in the package unit of the same wave). Every item had a
test that failed first. No warm-up, probe or debounce was added; the 1.5 s, 4 s and 500 ms zap windows, the burst rule and
the immediate isolated press are unchanged.

1. **One owner for a pending CH±.** A press whose key still rests, or whose row is being read, is cancelled by stop, hide,
   revoke, a play or Retry (it used to open its channel after them). A press while the first row is still read counts from
   the channel shown, and only the newest press opens (it was two opens, both of the wrong channel).
2. **Progress never delays a close.** The position is read before the session is cleared and the write is not awaited: a
   failed or stuck write kept the stream and its lease. stop() clears the session first, and an older stop that resolves
   late no longer releases the newer play's lease or resets its status and layout. Statuses and errors without a session
   are ignored.
3. **Close first.** Every start aborts the load, stops the player and releases the lease before it waits for playCfg or the
   resolver import, so a source that cannot start leaves nothing open and the old stream cannot fail inside the new session.
4. **Eviction check.** Not full means "go to the gate", not "skip it": with limit 1, max 3 and an 8 s lag the reconnect put
   this device at 2. It can cost one more user_info and waits like any open (≤ 20 s, or 10 s without a complete answer).
5. **Hidden app.** While hidden, play() only keeps the newest request (never as Play anyway): no cfg, panel request, history
   or load. Show starts at most one normal checked play; stop() drops it and the layout saved by hide. A layout a screen
   chose while hidden wins, also during a slow close; otherwise show restores the one saved by hide, also for a play made
   while hidden (a channel picked in Player, which does not set its layout again). Dropping or restoring it regardless left
   a stream with a lease and no picture behind Player.
6. **The cfg of the catalog.** After an M3U refresh that reordered the templates a live row opened `/movie/U/P/10.ts`, and an
   old `canAdmit` or account could skip the panel check. The controller caches playCfg with the section objects (a commit
   replaces the changed ones, and when only the templates, session or allowance changed since the first playCfg, one is
   posted again), chooses it at the press and reads it while the old stream closes (one call per catalog, none per
   zap). A row keeps the cfg of its first open for every later attempt (alternate, retries, reconnect, show, Watch from start).
7. **The worker's side.** The templates of the committed rows stay in memory; a refresh replaces them only after its commit (a
   failed commit keeps the old ones); all callers share one session. When the list moves to another
   Xtream account the old panel session, allowance and requests are dropped, and a late answer of the old panel changes
   nothing. The rows are posted before the sync record is written. A refresh with no templates keeps the saved ones.
8. **Plays that are still starting.** Live, Guide, Home, Search and Detail share a private hook (`screens/start-play.ts`): the
   newest press wins whatever the order of the rows, and leaving the screen (in Live also changing the source) drops a press
   that reads its row and stops a play() that is still opening, preview measurement included. A finished or replaced press
   never stops a stream; the newest press answers for a replaced one that is still opening. **Visible effect:** leaving
   cancels the play instead of showing Player later. In Player, Stop, Back, CH±, Retry, Play anyway, Watch from start and a
   newer pick cancel a channel pick whose row is still read; Back to the preview pane keeps its stream. In Live, CH± drops
   an OK whose play() has not been called (the old row used to come back and replace the zapped channel: one open too many
   and the wrong channel) and the digits typed before it (their timer used to play the older number after the zapped
   channel, one open too many). With nothing to step from CH± does nothing: the OK goes on and the digits stay. An older
   play that the dropped OK had replaced is the one shown, so no stream stays open without a picture.
   **A close in progress is not a stream.** As soon as a close starts (stop, revoke or hide), together with the session,
   `state()` loses its `ref` and the layout is 'hidden': nothing is left to step from or to reuse. The status and the
   activity change only when the close ends, so background sync stays paused. Before, during a slow close (seen at 80 and
   500 ms) screens decided from the old state: CH± in Live dropped the OK and did nothing itself, and an OK on the closing
   channel opened Player with no stream (after Back, after leaving and coming back, after a revoke); while hidden, show
   played an older choice. Now that OK plays, after the close. Without a `ref` Player keeps the item of the last `row`, so
   its source, its VOD keys and Back to the preview pane stay the same (hide, until show). Its channel picks and Watch from
   start set the full-screen layout again, because a revoke hides it (a pick after one played with no picture).

Tests: `playback.test.ts` ("connection round 4"), `host.test.ts` ("an M3U of Xtream entries whose list changes", with a
controllable backend and fetch), `start-play.test.tsx`, and the Live, Player, Guide, Home, Search and Detail screen tests
with delayed rows, writes and plays (Live also with the real controller and a delayed account check, and with the real
Shell, Player and controller and closes of 80 and 500 ms).

Former limits of 2 and 5, gone with wave 3: they came from the controller's private play by index, without a row, which
no screen used (they all pass the row, as CH± does). Hide during its row read while a stream was open kept that stream
for show, not the newer request. If its row failed during a slow stop, the stream was closed but its lease and the
'playing' status stayed until the next play or stop. play() now always has its row and replaces the session at once.

Known limits of 8 (all closed in round 5): on Guide, Home, Search and Detail the Shell handles CH±, so a press there whose row is still read can
play after it. In Live, an older CH± burst whose 500 ms rest ends while a newer OK still reads its row opens its channel
first: one stream too many, then the OK's channel plays (seen with CH+ twice in 100 ms, OK 300 ms later and a 400 ms row:
1004, 1005, 1008). An OK on the channel still playing calls no play(), so there the waiting CH± wins and its channel stays
(seen with the OK up to 300 ms after CH±). The controller drops a waiting CH± only at play(), Retry, stop, hide or revoke,
and the screens cannot tell it earlier; a later unit moves the newest-action rule into the controller. With OK previews
first, going from Live to Home while the app is hidden does not drop the play kept for show, which then plays in the
preview layout behind Home: the Shell stops only a preview it can see (found by random scripts that move between screens
while hidden).

Known limits of 6 and 7: a row read that is in flight during a commit can arrive after the new hot event, and an uncached
playCfg read can cross a commit, so that one open may mix old rows with new templates. After a failed commit (or a crash
before it) a restart reads the newer saved templates with the older rows, as before. A full fix needs catalog versions in
the row and cfg answers.

Wave 3 (simplify review, `player/controller.ts` around one session object). The gate rules, counts, windows (1.5 s, 4 s,
500 ms; 3, 10, 20 and 60 s), strict inequalities and bounded recovery are the same:

- **Structure.** The Session object replaces the token: work goes on after an await only while `sess === s`. It has one
  `phase` (starting, playing, recovering), its request with the row's index, and its account's record (released streams,
  last answer, limit per source), which playlists on one account share. `run()` starts a session and `attempt()` is each
  try; Play anyway's skip is an argument of the first one, never part of the request. One gate loop (the eviction check
  stays a separate loop before it), one close sequence (`closeStream`) and one `resume` (the request and layout for show).
- **One slot in the controller's own guard.** There is one player surface and one lease; the gate, not the meter,
  enforces the account and device limits.
- **The index comes with the request** (CH± starts there), so there is no worker lookup. Watch from start has none and
  keeps the one of the current session of the same item. Without one CH+ starts from the first channel of the list.
- **What changed.** On a revoke the stream counts as released when its close ends, not at the revoke: an open after it can
  wait longer by the length of that close, never less. A revoked lease is still never released again by the controller (the
  guard took it back). After a failure the lease is released before the error is shown and background sync resumes (it
  was after, in the same step; the stream was already closed). A final limit error is one state update instead of two in
  the same step. A stop before any play no longer sends playing=false and keep-awake off (nothing was on). An older stop
  that ends after a newer one began can show idle once its own close has ended and no lease is held. `canPlay` asks 10
  questions instead of 15 (films and series share theirs). The default offline wait uses the global 'online' event.

Tests: `playback.test.ts` ("what the one-session rewrite keeps", written first and green on the old code; tests of the
changed points failed on it). Seeded scripts ran the old and new controllers side by side (plays, zaps, stops, hide and
show, retries, revokes, errors, refreshes, partial and late answers, every service and close delayed) after every step.

Round 5 (one place decides the newest action; the known limits of round 4, item 8, are closed). The gate rules, counts,
zap windows and recovery are the same, and no request was added.

- **The mechanism** (`player/controller.ts`). `pending` is the newest press or CH± whose session has not started: a press
  that reads its request, or a CH± whose key rests or that reads its row. A newer one, stop, Retry and every start replace
  it; hide and a revoke drop only a CH± (a press that still reads is saved for show when its row comes). `play()` takes a
  function that reads the request, takes the turn at once, checks it after the wait, and answers whether to show it now.
  `owner` is the press whose screen still has to show the session (it passed an `AbortSignal`): an abort, or a newer
  press that plays nothing, stops that session, never one that is shown. Player passes no signal, because Back to the
  preview pane keeps its stream. `start-play.ts` is only that signal (81 → 11 lines); `turn()`, the orphan logic,
  Player's pick ref, `canZap` and the checks repeated in the screens are gone.
- **Nothing opens while something newer is pending.** Right before `load` a session with a newer press or CH± pending
  gives its lease back (no stream opened on it), waits, and starts again from the checks if it is still wanted. This
  also covers the first open, the reconnect, the limit retry and the alternate format.
- **No second open of the same live channel.** OK (from any screen) on the one that plays or opens, and CH+ then CH-, keep
  its stream. After an error, or once a live stream has ended, it opens again.
- **CH± counts channels, not rows.** Separators and locked rows do not count as steps. `zap()` answers whether it acted.

Closed limits, each with a test that failed on the old code (`screens/start-play.limits.test.tsx`, the real app):

- a: a waiting burst opens nothing while a newer OK reads its row (1003, 1004, 1008; it was 1003, 1004, 1005, 1008).
- b: OK on the playing channel cancels a waiting CH± without a reload.
- c: going from Live to another screen while hidden drops the play saved for show (`PlaybackState.saved`).
- d: in Player, CH± with nothing live to step from leaves a pick that reads its row.
- e: on Home (the Shell's CH±) it was 1003, 1004, 1006, now 1003, 1006. **Visible effect:** once a newer press replaces one
  that still opens, there is nothing to step from: CH± does nothing and the newer press plays. Round 4 showed the older
  play on the zapped channel instead. The new rule never opens more streams.
- f: the request keeps the section of its index. After a refresh, CH± first finds the channel by its key; presses add up
  during the lookup and the same actions cancel it. If the section changes while the row is read, it counts again.

Also fixed: show never restarts after an error (including one left by Play anyway) or the end of a film or recording,
and no automatic retry or alternate format opens while hidden or at show. Home's indexes belong to their sections; after
a refresh they are looked up by key (no provider request) and, until found, the cards stay but open nothing. The Guide
opens on the programme on air. Live's feeds come from `data.groupOf`, with the lock asked for every feed. Player shows
"Connessioni X di Y (ultimo dato, HH:MM)" from `data.account`, only when both numbers are known, and never asks for it.

Random tests (`screens/start-play.random.test.tsx`: the real Shell, screens, nav and controller; 8 modes; a small version
runs with the suite, and its header says how to run more) found two regressions during the work, now fixed with their own
tests. The relock looks up the playing item before it stops it; that stop also cancelled an OK pressed after the lock:
`stop({ keepPress: true })` leaves such a press, which asks the lock itself. An index from before a refresh was read in
the new catalog, so a number typed just before it played another channel: `readChannel` takes the section of the index,
and a number is looked up in the rows of the moment its timer ends (before round 5 it played nothing).

Known limits: once the controller has called `load`, it does not hold it back for a newer press that still reads its row:
while the player prepares, that stream can still open, and it closes before the newer one opens (one open more, never two
at once). An abort (stop, leave, hide) still prevents it. Locking again while in Player closes it, which cancels a pick
still reading its row. Between a relock and its local lookup a hidden item can still be on its way to open; it is then
stopped. A viewer who joins between the panel's answer and our open is not seen (round 3). The limits of round 4, items 6
and 7 (a worker that is already on the next catalog), also apply to the new lookups.

### Add-on (2026-11-30)

**Protocol.** `@monktv/stremio-addon` is a client of the documented Stremio add-on protocol, for add-ons that the user adds
by URL. The app includes and suggests none. Only direct http(s) links are used; torrents, YouTube, web pages, Usenet,
archives and other schemes are counted and never opened. A verdict comes from the data alone, with no request to the link.
Headers that a page cannot set give "no", with their names; other headers give "maybe". Catalogue rows are not used yet.

**Privacy.** An add-on receives the title id (season and episode too) and the user's IP address. The disclosure must be
accepted first. A search starts with a press on the title page; never for cards, rows or search results. The automatic
search (`addons:auto`) is off by default and only for films: in a series each step of the episode choice would be a
request. Results of the last title stay in memory, so coming back from the player asks nothing. The whole URL is a
secret: it is only in the secret store (`addon:<id>:url`), and the settings hold the id, name, host, adult flag and
on/off. `installSecrets` and the values of a chosen stream go to the redaction. Each add-on has its own router, whose
fetch uses `no-store` and `no-referrer`. Add-on requests run on the UI thread; only the secrets store gets an add-on URL.

**Parental rule.** Adult add-ons are not asked and not shown until the PIN was entered in this session, also without a
PIN. All results follow the public-content lock. The rule is checked before each request, after each wait, when results
are read and when a stream starts. A relock empties the search, aborts its requests, drops late answers and stops an
add-on stream (its ref is in no catalogue). A manifest that becomes adult hides its add-on before its streams are asked.

**Playing.** `PlayTarget.direct` is a link without a library source; its ref is `addons|<kind>|<IMDb id>` (or
`tmdb-<id>`), so progress belongs to the title. It takes the same path as any play: close first, one lease, the newest
press wins, hide/show, retry, Play anyway. Nobody's link has no account check, and its 403/429/458 is no IPTV limit.

**Account matching.** A link that is an Xtream URL (`/live|movie|series/U/P/ID` or `/U/P/ID`) with the host, user and
password of a configured source has that account's checks and limit; with duplicate sources, the strictest device limit.
`accountIds` in the worker computes the identities from the saved logins (both modes of a source) and M3U templates. It
opens no session and makes no request: `playCfg` can start a due re-probe, so it is read only for one source that
matched. If either call fails, nothing opens. A redirect to an account, another name of its host, and timeshift or
query-string forms are not recognised.

**Account keys.** `digest` in source-core was only 32 bits (its second half followed from the first). It is now 64 bits;
the keys are only in memory, so nothing had to be migrated.

### Ready-made lists, as ARVIO (2026-11-30)

Decided by the user: both TMDB and MDBList, MDBList without a key ("fai come arvio"). No judge reviewed this round.

- **Where a row comes from.** A `ListSource` (meta-core) only says which TMDB ids are in a list; TMDB makes the cards (`byTmdb`,
  12 per row at most, each id once, background lane). `@monktv/meta-mdblist` reads ARVIO's nine lists (`MediaRepository.kt:815-826`)
  from the undocumented `mdblist.com/lists/{user}/{list}/json`. Its terms neither allow nor forbid this. No key, no query string,
  and the TMDB key is never in its context.
- **Every build has ready-made rows.** Android, Tizen and webOS: 16 (MDBList's nine first, in ARVIO's order). Web: 13 from TMDB; MDBList's
  answers have no CORS permission, and there is no server of ours. Not on the web: popular on IMDb (two rows) and most watched.
  Whether an installed Tizen or webOS app may read MDBList was not tried on a TV.
- **When it fails:** one question at a time, so one failed request; then none for 30 minutes. TMDB's own list takes the row, or
  the row is hidden. A refusal is never worked around. Answers are kept in memory only (ids 24 h, cards 6 h).
- **Names.** ARVIO's "Top 10 today" lists have 72 and 99 titles and are headed "most popular on IMDb": they are called that. "Most
  watched" names MDBList, because its page gives no data source. TMDB's trending today is neither.
- **Home looks each title up in the library once** (again when the library or the lock changes), not at every late list.
- Measured on the Android TV emulator with real data (25,000 films): 9 MDBList and 92 TMDB requests for a cold Home, all made
  within about 18 s of the app's start; none while scrolling (images apart). Blocks of 100 ms or more: at most one, 157 ms
  (without lists 0 to 5, worst 253 ms). An earlier run with the Mac at load 15-24 and screenshots had blocks up to 7.2 s: no
  cause was proven. With MDBList failing (500): one request to it, 13 rows. A real 403 was tried in unit tests only (the
  emulator's relay has one host for both services, and the router rests a whole host after a 403).
- Open: collections (services, genres, sagas, decades), choosing and ordering rows, JustWatch attribution before any
  streaming-service row, a TMDB logo next to its notice (TMDB's terms), a cache that survives a restart.

### iPhone (2026-11-30)

The user asked for an IPA and for every device to work, then to see how the others do it. Branch `ios-player`. No judge reviewed it.

- **Engine: libmpv** (MPVKit 1.0.0, LGPL, static), as Nuvio and Swiftfin use. AVPlayer has no raw MPEG-TS and no MKV (Swiftfin's `players.md`).
- **The one-connection rule needs more than mpv.** FFmpeg's HTTP seek, measured on the Mac, sends the new request while the old one is
  open (2 at once; 458 when one is allowed), also with `multiple_requests`. So progressive sources go through mpv's documented `stream_cb` and
  FFmpeg's public `avio` API: `avio_closep`, then `avio_open2` at the new offset (`HttpSource.swift`). Several seeks in a row cost one
  request. HLS stays mpv's (`http_multiple=0`, no reconnects). A new core opens only after every older one is closed, 3 s at
  most, or it is an error (`MpvCore.closeAll`).
- **Tried and dropped.** VLCKit 4 alpha: it opened before it closed on film seeks (`vlc_http_file_seek`). URLSession: suspending a
  data task let 347 MB in within a second; after `becomeStream`, iOS reported the end of a request whose socket stayed open.
- **Background.** iOS suspends JavaScript before it hears of it: the module closes the stream itself on `didEnterBackground`, inside a
  background task. On the simulator iOS took 6-9 s to send it, also with the Mac under load; the close came 1 ms after it.
- **Errors.** mpv returns log messages after other events, so the end waits until all are read: HTTP status and certificate errors
  come from them. The texts have URLs and are never passed on. Certificates are checked against Mozilla's roots (FFmpeg checks none by default).
- **Shared code.** `@monktv/player-native` has two runtimes (MEDIA3, MPV). `MpvVideo.tsx` gives mpv the part of react-native-video's interface
  that it uses. `#native-engine` picks one per build; react-native-video is not in the iPhone app, mpv not in the Android one.
- **Measured on the simulator** (mock panel, silent). Wherever requests at once were counted, never more than one. The module alone: TS and HLS
  zaps, next request 4-16 ms after the close; 10 seeks in a 213 MB MKV in 11 requests; one request and the status for a 458; 30 seeks and 20 zaps
  without growing memory (392 to 330 MB). The real app: zaps (next request 3-7 ms after the close), stop while opening, background and
  return, two small films (their seeks were in the buffer). The same driver on the Android TV emulator: the same, gaps of 41-48 ms, background closed after 88 ms.
- **HLS when the network goes away:** FFmpeg asks for the playlist several times by itself before it gives up: on the simulator 6 times in
  11 ms, one after the other, never two at once, and nothing after mpv's end. On the Mac FFmpeg 9.1 asked 3 to 6 times, and
  `http_persistent`, `max_reload`, `seg_max_retry` and `m3u8_hold_counters` did not change that reliably. No option is known, and FFmpeg
  is not patched. A panel may count each request. Progressive TS (the usual choice with Xtream) makes no request after a drop.
- **Reported by the user (2026-11-30): nothing after "Watch", then sound on a black screen, and a dead bar.** All three were
  reproduced with real taps on the simulator: 5.5 s before the Player opened, black for 45 s while the clock ran, and a drag that did nothing.
  The earlier drivers never opened the Player as a user does, and their "film" pictures showed the first screen: they proved requests only.
  - *Nothing happens* (every platform): `play()` with a signal answered only when the stream had loaded. It now answers when the
    session starts, and the Player shows the wait or the error. There is no session that nobody shows any more, so the code that tracked it is
    gone. Going to a screen without video still stops what opens (the Shell). A second OK on a preview that still opens shows it full screen.
  - *Black picture* (iPhone): MPVKit's Metal context reads the layer's size only when it sets up the video (its issue 3, open), and then the
    layer was still hidden, 1x1. The canvas now has the screen's size, lying down, and never changes; the view scales and centres
    it with mpv's `dwidth`/`dheight`. mpv is not patched. It was tested together with the first fix: neither was isolated as the cause.
  - *The bar* (phones, web) was only drawn. It can be dragged now: one seek, where it is let go. The remote still uses its keys.
  - The module could lose the last duration (a limit of 4 events a second). It was never seen to happen; it is sent now.
- **Touch tests** (`native/device-tests/ui.sh`, XCUITest, silent, pictures looked at). Mock panel behind a slow front (two waits of 600 ms,
  4 MB/s, one film request or 458), final code: Player after 1.0-1.5 s; first picture after 4.4 s (MKV), 5.0 s (MP4 with its index
  at the end; 7.4 s in an earlier run), 5.0 s (4K), 1.2 s (live). Drags to 60 % landed there; the picture also showed lying down. Film requests never overlapped. A real
  account through a local relay (`device-tests/ui/real.mjs`), before the press code was simplified: two films (6.3 and 2.6 GB MP4) played after 7.4 and
  4.0 s, were dragged to 40 % and showed their picture both ways; never more than one request at once, none left open. On 2026-12-01
  (final code) the third film, a 2.5 GB MP4, also played: Player after 1.6 s, clock running after 5.2 s, dragged to 40 % (47:31 of
  1:58:16), picture seen upright, after the drag and lying down; two requests, none left open. The second came
  in the same millisecond in which the first had closed. The relay never lets two streams through, so its `most: 1` alone proves
  nothing; a request sent too early would be listed as "kept back", and none was.
  Its earlier runs proved nothing about the film: a STARTUP_TIMEOUT while the Mac slept (lid closed); one that played nothing, because
  the panel counted a connection that was not ours; one where the touch test itself failed (it looked for the clock while the
  controls were hiding; fixed, and the test now fails when the clock never moves). In another, on 2026-11-30, the Mac slept as the
  film opened and the app ended: Apple's audio code aborts by itself when the audio service does not answer in time
  (`AURemoteIO::Start`, `_ReportRPCTimeout`), called by mpv's `ao_start`. It did not come back in the two later runs, with the Mac awake
  (one of them stopped about 7 s after Watch). Sleep stays the likely cause, not proven, and **it is not known whether an iPhone can
  end the app the same way.** The relay bypasses the app's own HTTPS and redirects to the provider.
- **Not done or not known.** A real iPhone (sound, touch, rotation, battery, memory, background time, hardware decoding, HDR), iPad, Stalker and
  Jellyfin on iPhone, Keychain after sideloading; DASH, SmoothStreaming and sidecar subtitles; LGPL duties before anyone else gets the app.

### Open user decisions (DESIGN §9)

- **U1** `subtitleConverters` public API in the player (until then the app converts SRT and passes VTT).
- **U2** TMDB: user key only (recommended) or a bundled key.
- **U3** http-hosted web origin: recommended **no**.
- **U4** Electron or no desktop in v1 (nothing Electron is built until this is answered).
- **U5** real Tizen 2020 / webOS 5 sets and a Fire TV Stick for the device gate (otherwise the TVs stay best effort).
- **U6** one stream per account by default, or all 3 used for preview.
- **U7** phone pairing for TV onboarding through a cloud relay (a server), or native LAN only (recommended).
- **U8** Cinemeta opt-in default (recommended: asked during onboarding, off until accepted).
- New: may the live smoke run once with `MONKTV_LIVE_PLAY=1`? It opens 3 streams one at a time and needs 2 free slots. It would
  measure the redirect classes that decide whether the https web build works with this provider (§5.10).

## Android (2026-11-30)

One app for phones, Android TV and Fire TV: the shared screens (`apps/iptv/app`) on Expo 58, react-native-tvos 0.88.1-0 and
react-native-video 6.19.3 (Media3 1.8.0). `apps/iptv/native` holds only the Metro entry, the plugin lists and the config;
what differs from the web is in `*.native.ts(x)` next to the web file. `expo prebuild` makes `android/` (not committed).

- **Focus.** norigin is the only focus, with its documented `layoutAdapter` option and our own adapter. No Pressable takes
  Android's focus (one OK = one press), an invisible view keeps the window receiving keys, and closing the keyboard takes
  the focus away from the text field. norigin's own React Native adapter never reports a key as released, so only the
  first OK would work, and it sends a held arrow once.
- **Keys.** One bus (`platform/remote.ts`), in the web's order: screens, then norigin, then the shell. Android sends a press
  when the key is released; a held arrow repeats until it is released (or for 15 s).
- **Player.** Every source has its own native view, and the old one is cleared, reported idle and unmounted before the next
  is mounted: react-native-video can still open a source that was replaced while it was opening. If the idle report does
  not come in 3 s the view is unmounted anyway. `disableDisconnectError` is on because it is the only prop that ends the
  library's retries: with Media3's default policy the emulator showed two requests 2 ms apart for every refused stream.
- **Data.** Expo's fetch (its body is a stream), SQLite for the catalogue, the OS keystore for credentials, expo-crypto for
  the PIN. There is no worker: parsing, commit and derive pause every 8 ms (`platform/slices.ts`,
  `catalog-store/src/slices.ts`), and the stored bytes are the same with and without pauses.
- **Stalker.** Only what the user typed identifies the device. A redirect to another origin gets nothing and is shown to the
  user. The player is ready, and nothing newer may be waiting, before `resolve()`: there is at most one `create_link` per
  attempt. A press during `resolve()` can still waste one. Form-POST login and API v3 are not supported.

Measured on the Android TV emulator (API 34, release build, mock panel with 9,086 live / 24,985 film / 7,463 series rows).
It runs on the Mac's CPU, so these numbers say nothing about a real TV's speed:

- Blocked for 100 ms or more during the first sync: 13 times, 7.7 s in all, worst 1.76 s before the pauses; none after.
- The close cancels the requests itself (`native/modules/stream-connections`, DESIGN §2.4). With one allowed connection, on the
  TV emulator with the mock panel, there was never more than one stream in the panel's count:
  - Direct TS, 3 slow zaps and a burst of 5 CH± presses (6 opens in all): the next stream opened 65-118 ms after the old one closed,
    with no 458. Zaps 1.2 s apart on a panel that answers after 1.5 s; Back and Home while playing; Home soon after OK; Back
    while opening (after the fix above: no stream at all).
  - HLS (a list with HLS addresses only, so the app cannot choose TS): one zap. After it there was no request for the old
    channel. The mock counts a session for 3 s more, so it answered the first open with 458; the retry after 4 s played.
  - TS on a panel that counts a closed stream for 3 s more: the same, one 458 and then it played.
  - A panel that always answers 458 got two requests in all. A 4 s drop: the picture went on from its buffer (about 12 s), then
    one reopen 2 s later. Server off for 45 s: the error screen, and nothing reopened by itself.
  - An MKV film: three requests one after the other to open it; slow and fast seeks landed where they should; no 458. With the
    mock's `drip`, the third got a 458: the mock ends a throttled answer 50 ms after its last byte, which the app already had.
  - A channel's User-Agent and Referer (HLS playlists and segments) did not reach the next channel.
- Not run on an emulator: a close that takes over a second, DASH, SmoothStreaming, and HLS quality changes. Until
  2026-12-01 the new module had been tried on the TV emulator only (see the phone's touch tests below).

Phone emulator (API 34, by touch, before the module above): setup, Live, Home, Guide, Films, a film page and the player work; quick
taps with Back, a double tap (one stream) and a rotation while playing (the stream is not reopened) never had more than
one open stream. The screens keep clear of the system bars, which are hidden over full-screen video. With one allowed
connection the app picks TS, so HLS there needs the user's own format setting (not run). A phone has no CH± keys.

**Touch tests of the normal APK on the phone emulator (2026-12-01)**, after the player fixes described under "iPhone": `device-tests/android-ui.sh`,
real touches, no sound, pictures looked at, the slow mock panel of the iPhone tests (one film request, else 458). One full pass, upright only:

- MKV and an MP4 with its index at the end: "Loading" with the player on screen 0.7 s after the touch (MKV; the MP4's first picture was
  not looked at), picture after 4.4 s and 4.8 s. Both
  were dragged to 60 % while playing, went on from there (0:13 -> 6:14 of 10:00, read while paused) and showed their picture.
- Three requests to open each film and one for the drag, each through the panel and then its redirect: never two at once, no 458,
  none left open. The live channel showed its picture and Back returned to the list. No crash.
- Android cannot list a screen that keeps changing, so the test pauses the film to read it. Its earlier failed runs were the test's
  own faults (it did not scroll to a button, could not read a playing screen, did not expect "In pausa" before the time).
- Not tried: rotation, 4K, sound, a real phone and a real account with this APK.

**The remote on the TV emulator (2026-12-01)**, `device-tests/android-ui.sh <apk> tuo_tv` (the set-up by touch, then keys; no sound; pictures
looked at). The first run found a bug that the request counts could not show: RIGHT four times said "+40 s", but the film moved
29 s between the two readings, about 10 of which were normal playback. Each press started from the time the player reported, and
that stays old until a seek lands. In a test, four presses from 100 s asked for 110, 110, 110.25 and 110.5. It was in the shared
controller, so the double arrows had it too. ARVIO (`SeekInteraction.step`) and Jellyfin for Android TV (`skip`) add each press to the target; ours
now does too, and seeks at once, as ARVIO does for short jumps (Jellyfin waits 800 ms after the last press). The target is forgotten once
the film is within 3 s of it. If a seek lands beside it, after 2.2 s without a press once a seek has landed (2.2 s is ARVIO's time too), at
the latest after 15 s. The bar seeks to a position (`seekTo`), so an unfinished jump cannot move it. ARVIO's pause and preview pictures
for jumps of 20 s or more are not built.
With the fix (mock panel, pictures looked at, no crash; film requests one at a time, no 458 on Android): on the TV emulator RIGHT four times
went 0:07 -> 0:56, and the phone emulator's film and live tests passed again. On the iPhone simulator four touches on "forward" in 1.6 s took
the MKV 51 s and the MP4 50 s further, read about 11 s after the first touch; MKV, MP4, 4K and live all passed. Full check (2,869 tests),
types, lint and the 49 browser tests passed. Not run again: the strict connection specs and the real films. Not tried: a real TV,
phone or iPhone with it.

Known limits:

- A live picture can freeze while the sound goes on, and the app cannot see it: react-native-video does not report rendered
  frames, only the position. Seen with a test file that lacks the keyframe after each join (made with ffmpeg
  `-stream_loop -c copy`): the emulator's decoder did not recover at the next keyframe either. A file without joins played
  for over a minute. Check on a real TV.
- A timestamp that jumps back stops playback; the stall check reopens the channel after 10 s.
- One secret per channel (a different token in every row) needs about 210 keystore entries for 9,000 rows: not timed yet.
- Embedded audio and subtitle tracks work (MKV). Sidecar subtitles, the resume position, Stalker and Jellyfin were not tried on Android; the controls cover part of a subtitle while shown.
- Not built: iOS and tvOS (they need Xcode, and the close sequence has no documented answer there), DRM and RTSP.
