# TV / device web-runtime capabilities for a client-side media engine

Researched 2026-11-26 from vendor developer docs, MDN browser-compat-data and WebKit/Apple docs.
Every cell carries a source tag (see [Sources](#sources)) or `unverified`. Tags work like this:

- `[S1]` means the vendor document states it directly.
- `inf[M1]` is **inferred**: the vendor publishes the Chromium version, and that version is at or above the upstream Chromium release that shipped the feature (per MDN BCD). Vendors strip or disable features in TV forks. LG warns that its engine "may not agree" with MDN for some functions [L1]. Treat every `inf` cell as "probably, test on device".
- `unverified` means no primary source was found.

Upstream Chromium baselines used for inference [M1]: WebAssembly MVP **57**, `crossOriginIsolated` **87**, Wasm SIMD **91**, WebCodecs (all four classes) **94**, MSE-in-Worker (`MediaSource.handle`) **108**. SharedArrayBuffer/Wasm threads: desktop Chrome 68/74, Chrome Android 88/89, **Android WebView: not supported**.

---

## 1. Web-platform capability table

| Platform / version | Web engine | MSE | EME / DRM | WebAssembly | Wasm SIMD | Wasm threads / SAB | WebCodecs (VDec / VEnc / ADec / AEnc) | Workers | Typical RAM / CPU class |
|---|---|---|---|---|---|---|---|---|---|
| **Tizen 2018** (Tizen 4.0) | Chromium M56 [S1] | Yes [S1]; MSE limited to FHD [S2] | Yes, PlayReady/Widevine via EME [S1] | No. Officially from 2020 only [S3] (M56 < 57) | No inf[M1] | No | No inf[M1] | Yes inf[M1] | App memory cap 300 MB (FHD) / 380 MB (UHD) [S6]; CPU unverified |
| **Tizen 2019** (5.0) | M63 [S1] | Yes [S1], FHD-only [S2] | Yes [S1] | Not officially supported (WASM "from Tizen 5.5") [S3]; MVP may exist in engine (inf[M1]) | No inf[M1] | unverified | No inf[M1] | Yes | same [S6] |
| **Tizen 2020** (5.5) | M69 [S1] | Yes, FHD-only [S2] | Yes [S1] | **Yes** [S3] | No (M69 < 91) inf[M1] | Samsung's WASM Player samples build with `-pthread -s USE_PTHREADS=1` [S4b], so threads work in packaged apps; COOP/COEP need unverified | No inf[M1] | Yes | same [S6] |
| **Tizen 2021** (6.0) | M76 [S1] | Yes, FHD-only [S2] | Yes [S1] | Yes [S3] | No inf[M1] | Yes (pthreads) [S4b] | No inf[M1] | Yes | same [S6] |
| **Tizen 2022** (6.5) | M85 [S1] | Yes, FHD-only [S2] | Yes [S1] | Yes [S3] | No inf[M1] | Yes [S4b] | No inf[M1] | Yes | same [S6] |
| **Tizen 2023** (7.0) | M94 [S1] | Yes, FHD-only [S2] | Yes [S1] | Yes [S3] | Yes inf[M1] | Yes [S4b] | Engine ≥ 94, but **not listed by Samsung**: unverified | Yes | same [S6] |
| **Tizen 2024** (8.0) | M108 [S1] | Yes, FHD-only [S2]; MSE-in-Worker inf[M1] | Yes [S1] | Yes [S3] | Yes inf[M1] | Yes [S4b] | unverified (engine ≥ 94) | Yes | same [S6] |
| **Tizen 2025** (9.0) | M120 [S1] | Yes, FHD-only [S2] | Yes [S1] | Yes [S3] | Yes inf[M1] | Yes [S4b] | unverified | Yes | same [S6] |
| **Tizen 2026** (10.0) | M130 [S1] | Yes, FHD-only [S2] | Yes [S1] | Yes [S3] | Yes inf[M1] | Yes [S4b] | unverified | Yes | same [S6] |
| **webOS 4.x** (2018-19) | Chromium 53 [L1] | Yes (PR 2016 spec level) [L2] | Yes. PlayReady 3.0, Widevine 3.2.1/14 [L2] | No (53 < 57) inf[M1] | No | No | No | Yes inf[M1] | unverified |
| **webOS 5.x** (2020) | Chromium 68 [L1] | Yes (REC) [L2] | Yes. PR 4.0, WV 16 [L2] | Engine ≥ 57. A forum report says it failed on a 5.4.3 TV [L5]: unverified | No inf[M1] | unverified | No | Yes | unverified |
| **webOS 6.x** (2021) | Chromium 79 [L1] | Yes [L2] | Yes. PR 4.0, WV 16 [L2] | Yes inf[M1]; worked in the 6.0 simulator [L5] | No inf[M1] | unverified | No | Yes | unverified |
| **webOS 22** | Chromium 87 [L1] | Yes [L2] | Yes. PR 4.4, WV 16 [L2] | Yes inf[M1] | No (87 < 91) | unverified (87 has `crossOriginIsolated` inf[M1]) | No | Yes | unverified |
| **webOS 23** | Chromium 94 [L1] | Yes [L2] | Yes. PR 4.4, WV 16 [L2] | Yes inf[M1] | Yes inf[M1] | unverified | inf[M1] (engine = 94); not documented by LG | Yes | unverified |
| **webOS 24** | Chromium 108 [L1] | Yes [L2]; MSE-in-Worker inf[M1] | Yes. PR 4.4, WV 17 [L2] | Yes inf[M1] | Yes inf[M1] | unverified | inf[M1] | Yes | unverified |
| **webOS 25** | Chromium 120 [L1] | Yes [L2] | Yes. PR 4.4, WV 17 [L2] | Yes inf[M1] | Yes inf[M1] | unverified | inf[M1] | Yes | unverified |
| **webOS 26** | Chromium 132 [L1] | Yes [L2] | Yes. PR 4.6, WV 17 [L2] | Yes inf[M1] | Yes inf[M1] | unverified | inf[M1] | Yes | unverified |
| **Hisense VIDAA U5 … U9/latest** | "Chromium-based"; version varies by chipset [V1, secondary copy]. One MT9602 device reported Chromium 111 [V2, secondary]. No per-U-version table found | Yes, HTML+MSE demo in guide [V1] | Widevine (EME/DASH/CENC) + PlayReady [V1]; U5 Widevine/PlayReady [V3, secondary] | unverified | unverified | unverified | unverified | unverified | Example: MT9602 armv7l, 1.2 GB RAM [V2, secondary] |
| **Android TV / Google TV System WebView** | Updatable Chromium WebView; version = current Chrome on updated devices (unverified per device) | Yes (WebView 4.4.3+) [M1] | Yes, Widevine (WebView 43+) [M1] | Yes (57+) [M1] | Yes (91+) [M1] | **No**: SAB and Wasm threads `false` for WebView [M1] | Yes, all four (94+) [M1] | Yes [M1] | 1 GB/1080p and 1.5 GB/2160p "low-RAM" classes; app target ≤ 280 MB total on 1 GB [A1] |
| **Fire OS 7/8 WebView** (Android 9 / 10-11 [F1]) | Amazon WebView (AWV), custom Chromium build [F3]; Chromium version unverified | Yes inf (Chromium) | unverified for WebView (native apps: Widevine/PlayReady) | inf (Chromium-based) | inf | Probably **No** (same WebView model) inf[M1] | inf, if AWV ≥ 94: unverified | Yes | Stick 4K Plus (2025): Fire OS 8, 2 GB [G4] |
| **Amazon Vega OS** (Fire TV Stick 4K Select, 2025; later sticks) | React Native app model. A **WebView component exists**: "uses the Chromium engine", version unstated [G1] | Yes, in the **RN Vega Media Player** (W3C HTMLMediaElement + MSE + EME) [G2]. WebView MSE: unverified | WebView: Widevine L1/L3, PlayReady SL2000/3000 via `requestMediaKeySystemAccess` [G1] | RN/Hermes: unverified (likely none). WebView: unverified | unverified | unverified | unverified (not mentioned in [G1]) | unverified | 1 GB RAM (Stick 4K Select) [G4]; JS heap limit 200 MB on TV profiles [G3] |
| **iOS/iPadOS WKWebView** | WebKit | iPhone: **ManagedMediaSource only**, iOS 17.1+ [M1, I1]. Plain MSE only on iPad (13+) [M1]. MMS needs an AirPlay alternative source or remote playback disabled [I1] | FairPlay via EME (MediaKeys 12.2+) [M1] | Yes (11+) [M1] | Yes (16.4+) [M1] | SAB/threads 15.2+ **only when cross-origin isolated** [M1]. Bundled-content COOP/COEP via custom scheme handler: unverified | VDec/VEnc 16.4+; **ADec/AEnc 26+** [M1] | Yes [M1] | WebContent-process memory limits: unverified |
| **tvOS** | **No WKWebView**: Apple lists WKWebView for iOS, iPadOS, Mac Catalyst, macOS, visionOS only [I2]. Experimental upstream Blink port exists, no JIT, Wasm interpreted [I3] | n/a | n/a | n/a (Igalia port: interpreter only [I3]) | n/a | n/a | n/a | n/a | n/a |
| **Desktop Chrome / Edge** | Blink | Yes [M1] | Widevine (Edge: + PlayReady) [M1] | Yes [M1] | Yes [M1] | Yes with COOP/COEP (68/74+) [M1] | All four 94+ [M1] | Yes; MSE-in-Worker 108+ [M1] | n/a |
| **Desktop Safari** | WebKit | MSE + MMS (17+) [M1] | FairPlay [M1] | Yes [M1] | 16.4+ [M1] | 15.2+ with COI [M1] | VDec/VEnc 16.4+, ADec/AEnc 26+ [M1] | Yes; `MediaSource.handle` 18+ [M1] | n/a |
| **Desktop Firefox** | Gecko | Yes (42+) [M1] | Widevine [M1] | Yes [M1] | 89+ [M1] | 79+ with COI [M1] | All four **130+ desktop; not on Firefox Android** [M1] | Yes; no `MediaSource.handle` [M1] | n/a |

## 2. Native players reachable from web apps and what they play

Legend: ✔ documented, ✘ documented as unsupported or absent from the official list, ? unverified.

| Platform | Native player API for web apps | MKV | HEVC (Main10) | H.264 Hi10P | AC3 | E-AC3 | DTS | TrueHD | Notes |
|---|---|---|---|---|---|---|---|---|---|
| **Tizen 2018-2026** | **AVPlay** (`<object type="application/avplayer">`; local/HTTP/HLS/DASH/Smooth; multi-audio `setSelectTrack`; external subs) [S5]. **Tizen WASM Player** `ElementaryMediaStreamSource`: the app demuxes (e.g. FFmpeg in WASM) and feeds elementary-stream packets to the TV's HW pipeline [S4]. Plus `<video>`+MSE | ✔ [S2] | ✔ Main/Main10; "HEVC: supported only for MKV/MP4/TS containers" [S2] | ✘ (only H.264 BP/MP/HP listed) [S2] | ✔ [S2] | ✔ as "DD+" [S2] | **✘ every year 2018-2026**: "The DTS Audio codec is not supported on 20xx TVs" (2023: "not supported since 2023 TV models running Tizen 7.0") [S2] | ✘ not listed [S2] | WMV/VC-1/WMA dropped on 24TV_BASIC4 and 2025+. RA/RV/RMVB dropped 2026+ [S2]. MPEG-2, MPEG-4 ASP, AV1, VP9, Opus listed [S2] |
| **webOS 4.x-26** | HTML5 `<video>` on the native webOS media pipeline (file URLs and MSE). No separate AVPlay-like object documented (unverified) | ✔ (4.0 onward) [L3] | ✔ HEVC; Main/Main10 [L3] | ✘ (H.264 BP/MP/HP only) [L3] | ✔ "Dolby Digital" [L3] | ✔ "Dolby Digital Plus" [L3] | Dev docs list DTS in MKV for 4.0-22. From 23 it is footnoted "available in specific models only" / "some models may not support DTS" [L3]. Press: DTS removed on 2020-2022 models, back in 2023, **dropped again on 2025 models** [L4, secondary] | ✘ not listed [L3] | Opus in MKV from webOS 24 [L3]. AV1 in MKV from 5.0 [L3]. FLAC only as standalone .flac [L3] |
| **VIDAA** | HTML5 video + MSE/EME [V1]. Native player API: unverified | ? | ? | ? | ? | ? | ? | ? | No public codec list found |
| **Android TV / Fire OS** | Native apps: MediaCodec/ExoPlayer. In the RN-native plan libVLC/mpv decodes anyway; WebView only matters for a web fallback | (n/a for native) | | | | | | | WebView MSE codecs follow Chrome-Android platform decoders: unverified per device |
| **Vega OS** | **Vega Media Player** (RN, W3C-style): URL mode flat files incl. MKV, MP4, AVI, MOV, TS, WebM, FLAC. MSE mode for HLS/DASH/Smooth (fMP4, TS, WebM). Shaka/hls.js/dash.js usable [G2] | ✔ URL mode [G2] | ✔ Main10 L5.1 [G2] | ? | ✔ [G2] | ✔ [G2] | **HDMI passthrough only** (DTS, DTS-HD) [G2] | ? not mentioned [G2] | Vega WebView lists `.mov` unsupported; HW video VP8/VP9/H.264/H.265, SW Theora/MPEG-4 Part 2 [G1] |
| **iOS / tvOS** | AVPlayer (native, outside the web engine) | ✘ (AVFoundation does not play MKV: unverified here) | ✔ | ✘ | ✔ | ✔ | ✘ | ✘ | Native side uses libVLC/mpv in the user's plan |

## 3. Which fallback-chain steps are feasible per platform

Chain under evaluation: **(1) direct** (hand the URL to the native or `<video>` player) → **(2) remux** (demux MKV/AVI/TS in JS or WASM, rewrap to fMP4 for MSE, or feed ES to a native ES API) → **(3) audio transcode in WASM** (DTS/TrueHD/etc. to AAC/Opus/PCM, video still remuxed) → **(4) video transcode/decode in WASM**.

| Platform | (1) Direct | (2) Remux | (3) Audio transcode (WASM) | (4) Video transcode / SW decode |
|---|---|---|---|---|
| Tizen 2018-2019 | **Yes** via AVPlay: MKV/MP4/TS with H.264/HEVC + AC3/E-AC3/AAC [S2,S5] | Yes, JS-only remux to fMP4 into MSE (≤ FHD [S2]). No WASM officially [S3] | **No** (no official WASM). Pure-JS decoding of DTS is impractical | No |
| Tizen 2020-2026 | Yes (same) | **Yes, best option is Tizen WASM Player**: FFmpeg-WASM demux and ES packets go straight to the HW decoders, no fMP4 rewrap, not bound to the FHD MSE limit (unverified whether EMSS has the same cap) [S4]. Alternatively MSE | **Yes, and required for DTS** (absent 2018-2026 [S2]) and TrueHD (not listed). Threads available [S4b]. SIMD from 2023 inf. Must fit the 300/380 MB app cap [S6] | No for real-time transcode. HW decode exists for nearly everything except Hi10P. SW Hi10P/MPEG-4 ASP 720p in WASM on a TV SoC: unverified, likely too slow |
| webOS 4.x | Yes: `<video>` plays MKV/HEVC/AC3/E-AC3 [L3]. DTS per model | Yes via JS remux into MSE [L2] | No (Chromium 53, no WASM) | No |
| webOS 5-22 | Yes (DTS missing on 2020-22 models [L4]) | Yes (JS or WASM) | Yes, probably. WASM present inf, but threads unverified and no SIMD (< 91). Single-thread DTS-core decode is light; TrueHD heavier: test | No |
| webOS 23-26 | Yes (DTS model-dependent; dropped again 2025 [L3,L4]) | Yes | Yes. SIMD inf. WebCodecs `AudioEncoder` (AAC/Opus) may replace a WASM encoder inf, unverified | No transcode. WebCodecs VideoDecoder for HW decode inf, unverified |
| VIDAA | unverified | Probably (MSE documented [V1]) | unverified (WASM not documented) | No |
| Android TV / Fire OS (WebView path) | n/a (native libVLC/mpv is the primary path) | Yes (MSE) | Yes, single-threaded only (no SAB in WebView [M1]). WebCodecs AudioEncoder available [M1] | No transcode; WebCodecs HW VideoDecoder available [M1] |
| Vega OS | **Yes**: Vega Media Player URL mode plays MKV/HEVC/AC3/E-AC3 [G2] | Possible via MSE mode inf[G2]. JS demux to fMP4 must stay under the 200 MB JS heap [G3] | Needed for DTS (passthrough only [G2]). WASM in RN/Hermes unverified, so this is the weakest link. Could run inside the Chromium WebView [G1] if it has WASM (unverified) | No |
| iOS WKWebView (17.1+) | Only MP4/MOV/HLS with Apple codecs | Yes: remux to fMP4 into **ManagedMediaSource** [M1,I1] | Yes. WASM+SIMD [M1]. Threads only if cross-origin isolated. AudioEncoder 26+ [M1] | Possible small-scale: WebCodecs VideoEncoder 16.4+ HW [M1], but battery/thermal heavy. Not real-time for HD from WASM decode |
| tvOS | n/a: no web engine [I2]. Native libVLC/mpv only | n/a | n/a | n/a |
| Desktop Chrome/Edge | MP4/WebM (H.264, VP9, AV1, HEVC where HW) | Yes (MSE, MSE-in-Worker) | Yes: WASM threads+SIMD with COOP/COEP, plus WebCodecs AudioEncoder [M1] | Feasible: WASM/WebCodecs decode of MPEG-4 ASP/WMV/Hi10P to canvas, or WebCodecs re-encode at 720p. CPU-bound; measure |
| Desktop Safari | MP4/MOV/HLS, HEVC | Yes (MSE/MMS) | Yes (COI for threads) | Feasible, as Chrome; AudioEncoder needs 26+ |
| Desktop Firefox | MP4/WebM; HEVC unverified | Yes | Yes (COI for threads) | Feasible via WASM/WebCodecs (130+) |

### Reasoning summary

1. **TVs cannot do step 4.** Tizen caps app memory at 300-380 MB [S6], Android TV targets 280 MB on 1 GB devices [A1], and Vega caps the JS heap at 200 MB [G3]. Add SoC-class CPUs (unverified, but consistent with the RAM classes) and real-time software video transcode is out of reach. Formats needing SW video decode (H.264 Hi10P, absent from every TV spec [S2,L3]; MPEG-4 ASP/WMV on models that dropped them [S2]) must be reported as unplayable on TV-web. The alternative is a native app path or the forbidden server.
2. **Step 3 (audio) is the important one and is feasible from Tizen 2020+ / webOS 5+.** DTS is the single biggest gap. Samsung documents it missing on every model year 2018-2026 [S2]. LG lacks it on 2020-22 and 2025+ models [L3,L4]. Vega has it only as passthrough [G2]. TrueHD is listed nowhere. Audio-only WASM decode→encode (or decode→PCM via AudioWorklet) is cheap compared with video and fits the memory caps if streamed in chunks.
3. **Step 2 (remux) works everywhere MSE exists.** That covers Tizen 2017+, webOS 3+, VIDAA, WebViews and iOS 17.1+ via MMS. On Samsung, the Tizen WASM Player (ElementaryMediaStreamSource) is a stronger target than MSE: it takes app-demuxed elementary streams directly into the HW pipeline [S4], and Samsung documents MSE as FHD-only [S2].
4. **Step 1 (direct) is unusually strong on TVs.** AVPlay and webOS `<video>` play MKV + HEVC Main10 + AC3/E-AC3 natively [S2,L3]. The engine should probe first (`canPlayType`, AVPlay track info) and fall back to remux and audio-transcode only for the failing track.
5. **Inferred cells must be tested on hardware.** That means WebCodecs on Tizen 2023+/webOS 23+, SAB/COOP-COEP in packaged webOS apps, and anything VIDAA. LG explicitly warns that MDN compatibility may not match [L1]. A capability probe page (`typeof VideoDecoder`, `crossOriginIsolated`, `WebAssembly.validate` with a SIMD module, `MediaSource.isTypeSupported` per codec) should run on each device.

## Sources

- **[S1]** Samsung, Web Engine Specifications (Chromium per model year; MSE/EME rows): https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html
- **[S2]** Samsung, TV Video Specifications per year (containers, codecs, DTS notes, "MSE supports resolutions up to FHD"): https://developer.samsung.com/smarttv/develop/specifications/media-specifications/2018-tv-video-specifications.html (replace 2018 with 2019…2026)
- **[S3]** Samsung, WebAssembly overview ("support WebAssembly from Tizen5.5 (2020 year's models) onwards"): https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/overview.html
- **[S4]** Samsung, Tizen WASM Player overview (ElementaryMediaStreamSource; app-side demux "e.g. using FFmpeg"): https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/tizen-wasm-player/overview.html and https://developer.samsung.com/onlinedocs/tv/tizen_wasm_player/index.html
- **[S4b]** Samsung, Sample WASM Player Application (`-pthread -s USE_PTHREADS=1 -s PTHREAD_POOL_SIZE=1`): https://developer.samsung.com/smarttv/develop/extension-libraries/webassembly/tizen-wasm-player/sample-wasm-player-application.html
- **[S5]** Samsung, Using AVPlay: https://developer.samsung.com/smarttv/develop/guides/multimedia/media-playback/using-avplay.html
- **[S6]** Samsung, HW Resource Management (memory cap UHD 380 MB / FHD 300 MB): https://developer.samsung.com/smarttv/develop/ai-tv-platform-standards/hw-resource-management.html
- **[L1]** LG, Web API and Web Engine (Chromium per webOS version): https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine
- **[L2]** LG, Streaming Protocol and DRM (MSE/EME/PlayReady/Widevine by version): https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm
- **[L3]** LG, Video and Audio Formats per version: https://webostv.developer.lge.com/develop/specifications/video-audio-40 (also -45, -50, -60, -220, -230, -240, -250, -260)
- **[L4]** (secondary) HDTVTest, LG drops DTS on 2025 TVs; DTS absent 2020-22, restored 2023: https://www.hdtvtest.co.uk/news/lg-quitely-drops-support-for-dts-sound-on-its-2025-t-vs
- **[L5]** (secondary) LG developer forum, "Is Web Assembly supported?": https://forum.webostv.developer.lge.com/t/is-web-assembly-supported/3026
- **[V1]** (secondary copy of an official doc) VIDAA WebApp Development Guide: https://www.scribd.com/document/825727528/WebApp-Development-Guide-for-VIDAA. The original https://www.vidaa.com/wp-content/uploads/2020/12/WebApp_Development_Guide_for_VIDAA.pdf now returns 404
- **[V2]** (secondary) "alvidaa: root access to VIDAA OS" (Chromium 111, MT9602, 1.2 GB): https://carteakey.dev/blog/alvidaa/alvidaa/
- **[V3]** (secondary) NAGRA CONNECT Player SDK smart-TV DRM matrix (VIDAA U5 Widevine/PlayReady): https://docs.nagra.vision/connect-player-sdk-5-for-browsers/5.28.x/Default/smart-tv-apps
- **[M1]** MDN browser-compat-data v8.1.10 (2026-11-19), entries `api.VideoDecoder/VideoEncoder/AudioDecoder/AudioEncoder`, `api.MediaSource`, `api.ManagedMediaSource`, `api.MediaSource.handle`, `api.MediaKeys`, `javascript.builtins.SharedArrayBuffer`, `webassembly.api`, `webassembly.fixed-width-SIMD`, `webassembly.threads-and-atomics`, `api.crossOriginIsolated`: https://github.com/mdn/browser-compat-data. Human-readable pages, e.g. https://developer.mozilla.org/en-US/docs/Web/API/VideoDecoder#browser_compatibility and https://developer.mozilla.org/en-US/docs/Web/API/ManagedMediaSource#browser_compatibility
- **[A1]** Android Developers, Memory optimization for TV (device RAM classes, 280 MB target): https://developer.android.com/training/tv/playback/memory
- **[F1]** Amazon, Fire OS Overview (Fire OS → Android API levels): https://developer.amazon.com/docs/fire-tv/fire-os-overview.html
- **[F3]** Amazon, Web/Hybrid App FAQ (Amazon WebView = custom Chromium build): https://developer.amazon.com/docs/fire-tablets/web-hybrid-app-faq.html
- **[G1]** Amazon Vega, Overview of WebView (Chromium engine, DRM, formats): https://developer.amazon.com/docs/vega/2.0/overview-of-webview.html
- **[G2]** Amazon Vega, Media Player (W3C HTMLMediaElement/MSE/EME; containers; HEVC; Dolby; DTS passthrough only): https://developer.amazon.com/docs/vega/2.0/media-player.html
- **[G3]** Amazon Vega, JavaScript crash: memory (200 MB JS heap on TV): https://developer.amazon.com/docs/vega/2.0/javascript-crash-memory.html
- **[G4]** Amazon, Fire TV streaming media player specs (Stick 4K Select: Vega OS 1.1, 1 GB; Stick 4K Plus: Fire OS 8, 2 GB): https://developer.amazon.com/docs/device-specs/device-specifications-fire-tv-streaming-media-player.html
- **[I1]** WebKit, Features in Safari 17.1 (Managed Media Source on iPhone; AirPlay condition): https://webkit.org/blog/14735/webkit-features-in-safari-17-1/
- **[I2]** Apple, WKWebView documentation (platform availability excludes tvOS): https://developer.apple.com/documentation/webkit/wkwebview
- **[I3]** Igalia, "Blink for Apple tvOS: 2026 Update" (no system WebView on tvOS, no JIT, Wasm interpreted): https://blogs.igalia.com/gyuyoung/?p=1031
