# Peer comparison: OwnTV, ARVIO, Stremio, Jellyfin clients, Kodi, VLC vs. Player Lab

Written 2026-11-26. It is based on three read-only research passes over shallow clones of the peers, plus our own
`app/ENGINE.md`, `docs/research/tv-capabilities.md` and `docs/review-round1.md`. No peer code was built or run.

**How claims are marked**
- Peer claims come from those research reports. File references point into the clones under
  `$PEERS = /private/tmp/claude-501/-Users-orls--t3-scratch-2026-11-25-con-gpui-si-puo-fare-4209d13d/2b259a50-45de-4605-8c62-38e11f9520f3/scratchpad/peers`.
  The clones are temporary, so the upstream URLs are in [Sources](#sources).
- **[checked]**: I re-read the cited file for this document. That covers:
  - the OwnTV and OwnTV_Core `LICENSE` files (GPLv3);
  - the ARVIO `LICENSE` (Apache-2.0, no NOTICE file at the root);
  - the stremio-video `package.json` (MIT) and `stremio-core/LICENSE.md` (MIT);
  - `stremio-web/LICENSE.md` (GPL-2.0) and the mediabunny `package.json` (MPL-2.0);
  - Stremio's `withStreamingServer.js` probe logic, `supportsTranscoding.js` and `TizenVideo.js` AVPlay calls;
  - ARVIO's `HevcDvRpuStripper.kt` (strips NAL types 62/63);
  - our `src/engine/*.ts` (no HDR, DV, PGS or passthrough handling).
- **(unverified)**: neither the research reports nor I checked it at the source. This includes everything I add
  from general knowledge, mainly the Kodi and VLC cells that the reports do not cover.
- Everything else is as reported by the research pass, with its file:line citation, and was not re-checked here.

---

## 1. Comparison table

### 1a. Reach and engines

| Project | Platforms | UI stack | Engine(s) | How the engine/path is chosen |
|---|---|---|---|---|
| **OwnTV** (+ OwnTV_Core, OwnTV_Mobile) | Android TV / Google TV / Fire TV; phone app on the same core. No web, Tizen, webOS or Apple | Kotlin, Compose for TV, Room, Koin. Core is published as Maven artifacts (`:core`, `:player-core`) with no UI; each app supplies its own HUD | **libmpv** (own GPL build: FFmpeg 9.0.2, libplacebo, libass, dav1d) **and ExoPlayer** (Media3 1.11.1) behind one `PlaybackEngine` interface | `LiveRouting.decide`: DRM forces Exo, then a per-channel pin, then provider "lessons" (7-day expiry), then the setting (EXO_FIRST for live, MPV_FIRST for VOD). Ladders try each rung at most once within a budget for the whole tune: `LiveLadder`, `LiveStartRungs`, `StartFailureLadder`, `FrozenPictureLadder` |
| **ARVIO** | Android TV / phones (native); a self-hosted Next.js web app for desktop, iOS and TV browsers | Compose + tv-material (Android); React 19 / Next.js 15 (web). No code is shared between them | Android: **ExoPlayer 1.9** + Jellyfin `media3-ffmpeg-decoder` (extension mode ON, i.e. FFmpeg as fallback). Web: `<video>`, hls.js, dash.js, mpegts.js | Android: one engine; the MediaSource type comes from URL or content type. Per-URL recovery ladders: an audio ladder (block the crashed decoder, then FFmpeg, alternate track, PCM, constrained channels, no audio) and a black-video watchdog at 4.5/7/9 s (HEVC, AVC, DV strip, skip source) |
| **Stremio** | Web, Tizen, webOS, Titan/NetTV, Vidaa, Windows shell, Android, iOS | Rust core (`stremio-core`, MIT), compiled to WASM for web. React UI (`stremio-web`, GPL-2.0). Windows shell: WebView2 + libmpv | `stremio-video` (MIT) wrappers: HTMLVideo, **TizenVideo (AVPlay)** [checked], **WebOsVideo (luna `com.webos.media`)** [checked], ShellVideo (mpv over IPC), Chromecast | `selectVideoImplementation.js` picks by platform. `withStreamingServer` sends `/hlsv2/probe` to the streaming server; it plays direct only if the container, every codec, the channel count and the audio-track count all pass and there are no embedded subs. Otherwise the server transcodes to HLS [checked]. **Transcoding is disabled on Tizen, webOS, Titan, NetTV and Qt** [checked] |
| **Jellyfin clients** (web, Tizen, webOS, androidtv, Findroid, Wholphin, Swiftfin) | Web, Tizen/webOS (wrapping the web client), Android TV, Android, iOS/tvOS | jellyfin-web (JS); androidtv (Kotlin/Media3); Swiftfin (SwiftUI) | Web: hls.js + `<video>`. androidtv: Media3 + FFmpeg decoder + libass-media3. Findroid/Wholphin: Exo or libmpv. Swiftfin: AVPlayer or mpv (earlier VLCKit) | The **server** decides from a declarative **DeviceProfile**: DirectPlay, Transcoding, Codec and Subtitle profiles; Tizen/webOS version gates (`browserDeviceProfile.js:9-145`); VideoRangeType lists. androidtv adds `KnownDefects.kt`, a per-model defect list. Wholphin routes HDR to Exo when mpv is preferred |
| **Kodi** | Windows, macOS, Linux, Android, iOS, tvOS, webOS (sideload, v21+). No Tizen | Own C++ GUI (skins) | Own VideoPlayer on FFmpeg; MediaCodec on Android | Settings plus per-codec capability checks inside VideoPlayer (unverified at code level). DV P7 is converted to P8.1 with libdovi in `BitstreamConverter.cpp:468-530` |
| **VLC / libVLC** | Desktop, Android/Android TV, iOS/tvOS (VLCKit), UWP. No TV-web | Native per platform | libVLC (FFmpeg plus its own modules; MediaCodec/VideoToolbox HW decode, unverified) | Module priority/probing inside libVLC (unverified) |
| **Player Lab (ours)** | Desktop web (Chrome/Edge/Safari/Firefox) verified. TV-web (Tizen, webOS, VIDAA, WebViews) **planned, untested**. Native planned: React Native + libVLC/mpv | Framework-agnostic TS engine (`src/engine/`), no UI framework yet | Browser `<video>`/MSE + **Mediabunny** (MPL) + **WebCodecs** + **libav.js** (LGPL FFmpeg WASM, dav1d) | Runtime probes per track (`canPlayType`, `MSE.isTypeSupported`, MediaCapabilities, `VideoDecoder.isConfigSupported`). Tiers: **direct → remux → remux+audio-transcode → video-transcode → libav.js → unsupported** (refuses below 1.05x realtime). Two one-shot runtime fallbacks: Mediabunny → libav, and decode error → video transcode |

### 1b. Audio, video, subtitles, sources, server, license

| Project | Passthrough / audio | HDR / Dolby Vision | Subtitles | Sources | Server needed? | License |
|---|---|---|---|---|---|---|
| **OwnTV** | Exo: passthrough when allowed. mpv: **never** bitstreams; it decodes to multichannel LPCM because Realtek passthrough reports no clock. A session-wide `AudioOutputPolicy` latch forces stereo PCM on any sink error, stalled clock or run of underruns. Custom `StereoDownmix` matrix. Clock-shift audio delay | `target-colorspace-hint` + zero-copy `mediacodec_embed`, so the TV does HDR10/HLG. `SdrVariants` picks SDR HLS variants. No DV 7/8 logic; a DV5 tint was fixed in the libmpv build. AFR via `preferredDisplayModeId` and `Surface.setFrameRate`, with fps measured from PTS | libass (text/ASS, CEA-608/708). **PGS/VobSub/DVB: hands over to ExoPlayer** instead of GL compositing. OpenSubtitles through their own Worker proxy | M3U, Xtream, Stalker, local backup (enum + `when` dispatcher). XMLTV EPG, catch-up. Widevine/ClearKey (Exo only) | No (IPTV panels only; no transcoding at all) | **GPL-3.0** (app, core); libmpv binaries GPLv3 |
| **ARVIO** | Automatic passthrough (DefaultAudioSink capabilities); FFmpeg-first is refused so bitstreaming is kept. No downmix setting (#577 open). Audio delay as a **video-clock offset** | `DolbyVisionBaseLayerPolicy` (display + codec probe): native, strip to HDR10, or strip + tonemap. **DV7: RPU/EL NALs 62/63 stripped** in a vendored MKV extractor [checked]. libdovi 7→8.1 is present but disabled. AFR Off/Always with measured fps (~350 samples) | Media3 parsers for SRT/VTT/SSA (**no libass**). PGS/VobSub/DVB bitmaps rendered. Subtitle addons; AI translate and auto-sync | Stremio addons, debrid, Telegram, Plex/Jellyfin/Emby, IPTV (M3U/Xtream/Stalker + EPG), CloudStream (sideload). `AddonRuntime` interface; everything normalizes to a Stremio-shaped `StreamSource` | Android: no, but it uses Plex/Jellyfin server transcodes when present. Web: unsupported files "require an external player or a real transcoding service" | **Apache-2.0** (root and web). Caveats: CloudStream is linked in the sideload flavor (likely GPL, unverified); bundled FFmpeg is LGPL; Jellyfin FFmpeg decoder license unverified |
| **Stremio** | Web: browser only. Shell: mpv (spdif settings unverified) | No client-side HDR/DV logic found (unverified) | Server extracts embedded ASS and **font attachments** (`withStreamingServer.js:113-133`); `withHTMLSubtitles` overlay; the Windows shell has native mpv ASS | Addons (`trait AddonTransport`), torrents/magnets via the server, YouTube, archives | **Yes** for anything not directly playable (closed-source `server.js` with FFmpeg). On TVs there is no transcoding, so those files fail | core/video **MIT** [checked]; web UI **GPL-2.0** [checked]; server closed |
| **Jellyfin clients** | androidtv: `isPassthroughPlaybackSupported` + `BitstreamAudioMode` fed into the profile. Web: browser decides | Profiles carry VideoRangeType (SDR, HDR10, HDR10+, HLG, DOVI variants); per-model DV P7 / DV+HDR10+ defects; HDR override modes. Known: DV7 needlessly transcoded or black on Tizen/Android TV (#5316) | Web: **libass-wasm** (40 MB cap) + **libbitsub PGS WASM**; subs delivered "External" by the server. androidtv: libass-media3 | Jellyfin server only | **Yes** (the server is the transcoder) | web/androidtv/Wholphin GPL-2.0; Findroid GPL-3.0; tizen/webos/Swiftfin **MPL-2.0** |
| **Kodi** | Android AudioTrack IEC61937 incl. TrueHD/DTS-HD (`AESinkAUDIOTRACK.cpp:64-68,341-391`) | HDR via MediaCodec surface; **DV P7 → P8.1 (libdovi)**; `adjustrefreshrate` AFR | libass and PGS (unverified) | VFS: SMB, NFS, WebDAV, FTP, UPnP; PVR add-ons (IPTV Simple, Stalker) | No | GPL-2.0-or-later |
| **VLC** | SPDIF/HDMI passthrough option (unverified) | HDR passthrough or tone mapping depends on platform (unverified) | libass, PGS, DVB, CEA-608 (unverified) | SMB, NFS, UPnP, FTP/SFTP (unverified) | No | libVLC LGPL-2.1+; apps GPL-2.0 (de facto GPLv3 on some platforms) |
| **Player Lab** | **No passthrough.** Copies AC-3/E-AC-3 when MSE accepts it (WebKit); otherwise decodes AC-3/E-AC-3/DTS/TrueHD (WebCodecs, @mediabunny WASM, or libav.js) and re-encodes to AAC/Opus, 5.1 kept or downmixed. **Verified bug: 5.1 channel order is scrambled on the WebCodecs AAC path** (Chrome, Chromium, WebKit; centre comes out FR, SR dropped) (`review-round1.md`) | **None** [checked: no HDR/colour/DV code in `src/engine`]. Copy paths pass HDR through to whatever the browser does. The video-transcode path probably flattens 10-bit PQ to 8-bit H.264 without tone mapping (unverified). No AFR | WebVTT (Mediabunny). **ASS via libav.js extraction + JASSUB**, only for files ≤ 64 MB, detected by URL extension. **No PGS/VobSub/DVB**; no MKV font attachments (default Liberation Sans only) | One source type: a "dumb" HTTP Range URL (NAS/WebDAV). Needs CORS + `Access-Control-Expose-Headers: Content-Range` when cross-origin | **No, by design** | Own code (license not yet chosen); deps MPL-2.0 + LGPL-2.1 (FFmpeg WASM, fribidi) + ISC (libass) + BSD (dav1d). No GPL found in the bundle (`review-round1.md`) |

---

## 2. What they do that we should copy

Ordered by value to us. "License" says whether the code can be taken (C), or only the idea (I).

| # | Idea | Where it is | License | How it maps onto our engine |
|---|---|---|---|---|
| 1 | **TV-native player wrappers** for the direct tier: AVPlay (`open`, `getTotalTrackInfo`, `setSelectTrack('AUDIO'/'TEXT')`, `seekTo`, `setDisplayRect`) and webOS luna `com.webos.media` `selectTrack` via the element's `mediaId` | `stremio-video/src/TizenVideo/TizenVideo.js:23-650`, `WebOsVideo/WebOsVideo.js:7-20,189-224,731` [checked] | **C** (MIT) | We have no AVPlay/luna integration, and `canPlayType === 'probably'` sends TV files into heavier tiers (`review-round1.md`). These wrappers become the direct-tier sink on Tizen/webOS, and the AVPlay track APIs replace our MKV track probing there |
| 2 | **Composable video decorators**: a base implementation wrapped by `withStreamingServer` and `withHTMLSubtitles` | `stremio-video/src/StremioVideo/selectVideoImplementation.js`, `withHTMLSubtitles/` | **C** (MIT) | Split `Engine` into a *planner* (probe + ladder) and *sinks*: `NativeElementSink`, `MseSink`, `AvplaySink`, `EmssSink` (Tizen WASM Player), and later a native RN sink. Subtitles (JASSUB) become a decorator over any sink |
| 3 | **Fallback ladders as pure, unit-tested decision objects**: each rung tried at most once, plus a time budget for the whole tune | OwnTV `player-core/.../LiveLadder.kt:24-29,80-102`, `StartFailureLadder.kt:11-48`, `FrozenPictureLadder.kt:11-19` | **I** (GPLv3) | Our runtime fallbacks are hard-coded, fire once each, and "repeated errors are not handled" (`ENGINE.md` open problems). Write a `Ladder` (state → next rung) in TS with table-driven tests; the same module can drive web and RN |
| 4 | **Continuous watchdogs** that step down a rung: no first frame (ARVIO: 4.5/7/9 s), frozen picture (OwnTV: reconnect → fresh decoder → other engine), audio clock not advancing | ARVIO `PlayerScreen.kt:3587-3640`; OwnTV `FrozenPictureLadder.kt` | **C** for ARVIO (Apache), **I** for OwnTV | We already measure first frame and dropped frames (`requestVideoFrameCallback`) but nothing acts on them. 772/2315 dropped frames at 4x went unreported (`review-round1.md`) |
| 5 | **Learned "lessons" with expiry** (per provider, 7 days) | OwnTV `ProviderLessons.kt` (EXPIRY_MS), `LiveRouting.kt:22-65` | **I** | Remember per device + codec signature ("MSE said yes, decoder threw on HEVC Main10") and per host ("no exposed Content-Range"), and start the next load at the right rung. localStorage is enough (per device) |
| 6 | **Declarative device profile + per-model defect list** | jellyfin-web `browserDeviceProfile.js:9-145,1232-1340`; jellyfin-androidtv `KnownDefects.kt:8-24` | **I** (GPL-2.0) | Turn `tv-capabilities.md` into a versioned JSON profile (per Tizen/webOS year: DTS ✘, Hi10P ✘, MSE FHD cap, WASM/SIMD/threads) consulted *before* probing, because TV probes lie ("maybe"). Build the data from vendor docs we already cite, not from Jellyfin's code |
| 7 | **Device-sized buffer budget in bytes** (a fixed 256 MiB cache got OwnTV OOM-killed on real TVs) | OwnTV `core/.../PlayerBudget.kt:12`; Android 14+ memory polling | **I** | `MseSink` limits are time-based only (30 s ahead / 15 s behind). A 40-80 Mbit/s 4K remux would buffer 225-450 MB, above the Tizen 300/380 MB cap, Android TV's 280 MB target and Vega's 200 MB JS heap. Add a byte cap from the device profile and `performance.memory`/`deviceMemory` where present |
| 8 | **Session-wide audio safety latch** | OwnTV `AudioOutputPolicy.kt:25-99,215-250` | **I** | If an audio error, stalled audio clock or channel/encoder failure happens, force stereo AAC for the rest of the session instead of retrying 5.1 on every file. It also contains the 5.1 channel-order bug while the fix lands |
| 9 | **Own downmix/reorder matrix with tests** (OwnTV found Media3's constant-power matrix wrong for 3–6 channels) | OwnTV `StereoDownmix` (in `AudioOutputPolicy`/`player-core`, exact file unverified) | **I** | Our verified bug is a plane-order mismatch (FFmpeg order FL FR FC LFE SL SR, while the encoder reads the AAC order). Own the reorder/downmix step before `AudioEncoder.encode`, and test it with the per-channel probe file from the review |
| 10 | **Audio delay as a clock/timestamp shift** (still works with passthrough) | OwnTV `AudioDelayClock.kt` / `DelayedClockAudioSink`; ARVIO `AiSubtitleRenderersFactory.kt:517-527` | **I** / **C** | In remux/transcode paths we own the timestamps, so add an audio PTS offset in the Mediabunny/libav output. Direct `<video src>` cannot do it (it would need the remux path) |
| 11 | **Measure fps from PTS** when the stream declares none | ARVIO `util/FrameRateUtils.kt:77-135`; OwnTV `FrameRateController.kt` | **C** (ARVIO) / **I** | Fixes our hardcoded `fpsGuess = 24` (`libav-pipeline.ts:67,144`, `libav-decoder.ts:17`), which snaps 25/29.97 fps content onto a 24 fps grid. The same value later feeds AFR on native |
| 12 | **DV handling by policy**: DV not displayable → strip RPU/EL NALs (62/63) and relabel `dvh1`/`dvhe` → `hvc1`/`hev1` (HDR10 base layer); P7 FEL → base layer | ARVIO `player/dv/HevcDvRpuStripper.kt` [checked], `DolbyVisionBaseLayerPolicy.kt:25-140`, `docs/dolby-vision-compat.md` | **C** (Apache-2.0) | Fits our remux tier naturally: we rewrite samples anyway. Port the stripper logic to TS over Mediabunny packets. Kodi's libdovi P7→P8.1 is a later step (libdovi license and WASM viability unverified) |
| 13 | **Probe-then-decide with an explicit all-of check** (container, every codec, channels, audio-track count, embedded subs) | `stremio-video/src/withStreamingServer/withStreamingServer.js:44-79` [checked] | **C** (MIT) | We already do this per track. Copy the extra checks: channel count vs. `AudioContext.destination.maxChannelCount`, and "embedded ASS present ⇒ do not hand to a `<video src>` that would drop it" |
| 14 | **Font attachments for ASS** | Stremio server extracts them (`withStreamingServer.js:113-133`) | **C** (MIT, for the client side) | libav.js can read MKV attachment streams; pass them to JASSUB `fonts`. Today every ASS file renders in Liberation Sans |
| 15 | **Bitmap subtitles** (PGS/VobSub/DVB) | jellyfin-web libbitsub PGS WASM (`plugin.js:1482`); OwnTV handoff to Exo; ARVIO renders natively | **I** (GPL); libbitsub license unverified | Decode `hdmv_pgs_subtitle`/`dvd_subtitle`/`dvb_subtitle` with libav.js (needs those decoders in our variant; unverified that they are in) → canvas overlay, sharing JASSUB's overlay layer |
| 16 | **Exportable playback/compatibility report** | OwnTV error log; ARVIO `PlaybackCompatibility.kt:137-149` | **C** (ARVIO) / **I** | We have `state().log`/`metrics`. Add a "copy report" (device profile + probe results + ladder trace), and the on-device capability probe page that `tv-capabilities.md` §3.5 already asks for |
| 17 | **Pluggable source interface** rather than one URL type | ARVIO `AddonRuntime` → `StreamSource` (`Models.kt:416`); Stremio `trait AddonTransport` | **C** (ARVIO Apache; stremio-core MIT) | Keep "dumb HTTP" as the default, and add an optional Jellyfin/Plex/Emby adapter that uses the server's direct stream and sends *our* profile so it transcodes only when our ladder says "unsupported". Prefer that to ARVIO's empty profile (`HomeServerRepository.kt:2365-2380`) |

Native-only ideas, for the RN phase (ideas only unless marked):
- Route by content: DRM → platform player (OwnTV: mpv has no CDM). HDR/DV → platform player (Nuvio `AutoPlaybackEngineResolver.kt:7-44`: libmpv "would improperly tonemap it to SDR"; Wholphin `PlaybackViewModel.kt:252`). ASS-heavy → libVLC/mpv.
- Zero-copy video output by default, GL path only as a rescue (OwnTV `vo=mediacodec_embed`).
- Image-subtitle handoff between engines (OwnTV `OwnTVPlayer.kt:2187-2215`).
- Media3's FFmpeg *audio* extension placed after MediaCodec, so it only handles DTS/TrueHD/MP2 the chip cannot decode. OwnTV vendors the Apache-2.0 Java part (`ffmpeg/FfmpegLibrary.java`) and links an FFmpeg build.
- Async MediaCodec queueing off and decoder fallback on (OwnTV `ExoRenderers.kt:25-68`; ARVIO `AiSubtitleRenderersFactory.kt:107-160`). Both cite Amlogic/Realtek hangs and macroblocking.
- AFR via `preferredDisplayModeId` with a `Surface.setFrameRate` fallback (ARVIO `FrameRateUtils.kt:170-200`, `PlayerScreen.kt:2709-2735`).

---

## 3. Where our approach differs: better, worse, different

**Better**
- **Only zero-server "any file" path on the web.** Stremio and Jellyfin both fall back to a server. Stremio disables transcoding on every TV runtime [checked], and ARVIO's web app says unsupported files need an external player or a transcoder. Ours plays 19/19 test files on 5 desktop browsers with nothing but HTTP Range.
- **Minimal work per track.** Only the failing track is touched: audio-only transcode while video is copied. Server-based peers usually transcode or remux the whole file.
- **Evidence-based testing.** PSNR against reference frames, a 440 Hz tone at the output, and an adversarial verification pass. The peers' reliability knowledge comes from issue trackers and changelogs (OwnTV #25, #284, #313, #321; ARVIO #575, #577).
- **Licensing is clean.** Nothing GPL ships. OwnTV is GPLv3 throughout, which rules out App Store/tvOS distribution in practice.

**Worse (gaps the peers have closed)**
- **TV direct play.** Stremio drives AVPlay and luna; Jellyfin gates on TV version. We have neither, and we demand `'probably'`. On TVs, whose native pipelines play MKV + HEVC Main10 + AC-3/E-AC-3, we would remux or transcode needlessly.
- **Resilience.** The peers run multi-rung ladders, watchdogs and learned lessons. We have two one-shot fallbacks and no frozen-picture or audio-stall detection.
- **Audio.** No passthrough. 5.1 channel order is broken on the WebCodecs path. No downmix control, audio delay or safety latch.
- **HDR/DV.** ARVIO, Jellyfin and Kodi all have explicit DV policies. We do nothing, and our video-transcode tier probably destroys HDR (unverified).
- **Subtitles.** No PGS/VobSub/DVB. ASS only works for files ≤ 64 MB, is detected by URL extension, and has no embedded fonts.
- **Old TV runtimes.** Our bundle targets es2022 and cannot parse on Tizen 2018-21 or webOS 4-6.
- **Memory.** Buffering is time-based, and in-flight decoded frames are unbounded (411 MB peak), above every TV cap.

**Different (neither better nor worse, but it shapes the roadmap)**
- The peers are native-first, and their "web" is either a thin wrapper (jellyfin-tizen/webos) or a separate codebase (ARVIO). We are web-first, with native planned. Their experience suggests our web engine's real value on TVs is the **remux + audio-transcode** tiers (DTS is missing on every Samsung 2018-2026 and on LG 2020-22/2025+). The video-transcode tier will not reach TVs (`tv-capabilities.md` §3.1), and no peer attempts it client-side.
- The peers' "transcode" means a server; ours means in-browser encode. That only pays off on desktop or laptop-class CPUs.
- **Our native plan (libVLC/mpv only) is the outlier.** Every serious Android/Apple peer either uses the platform player as primary (ARVIO, Jellyfin androidtv) or pairs it with mpv and routes between them (OwnTV, Findroid, Wholphin, Nuvio, Swiftfin). The reasons are DRM (mpv has no CDM), HDR/DV output (zero-copy surface; mpv's GL path tone-maps to SDR), passthrough reliability, and AFR. OwnTV also shows the cost: two engines produced a 6,122-line `OwnTVPlayer.kt` and a 3,992-line `LivePreviewEngine.kt`.

---

## 4. Licensing implications of reusing their code

| Source | License | What we may do | Obligations / risks |
|---|---|---|---|
| OwnTV, OwnTV_Core, OwnTV_Mobile [checked]; OwnTV_libmpv binaries | **GPL-3.0** | **Ideas only.** Copying *or translating* (Kotlin → TS is still a derivative) would make the distributed app GPLv3 as a whole, with full corresponding source owed. GPLv3 conflicts in practice with App Store/tvOS terms and with any proprietary or permissive license for us | Re-implement from the behaviour described here, not by porting code line by line. Do not link their libmpv build (GPL FFmpeg `--enable-gpl --enable-version3`) |
| Findroid, Nuvio (GPL-3.0); stremio-web [checked], jellyfin-web, jellyfin-androidtv, Wholphin (GPL-2.0); Kodi (GPL-2.0+) | GPL | **Ideas only**, as above. GPL-2.0-only code cannot even be combined with Apache-2.0 code | Jellyfin's device-profile *facts* (which TV year supports which codec) are not copyrightable. Re-derive them from vendor docs (`tv-capabilities.md` already does) rather than copying `browserDeviceProfile.js` |
| ARVIO [checked] | **Apache-2.0** | Copy, modify and relicense into our app (proprietary or permissive), including the DV stripper/policy, fps measurement, watchdog thresholds and compatibility report | Keep the Apache-2.0 text and copyright notices, mark modified files, and carry any NOTICE content (there is no root NOTICE file [checked]). The patent grant ends if we sue over patents. **Check the provenance of each file**: the sideload flavor links CloudStream (probably GPL-3.0, unverified), so never copy from that path. The vendored Media3 files are Apache-2.0 (fine). The FFmpeg tarball in `third_party/` is LGPL |
| stremio-core, stremio-video [checked] | **MIT** | Copy freely, including the TizenVideo/WebOsVideo wrappers and the decorator structure | Keep the copyright + permission notice in the source/about screen. `server.js` is closed: do not take it |
| jellyfin-tizen, jellyfin-webos, Swiftfin; mediabunny (already used) [checked] | **MPL-2.0** | Use and modify. Can be combined with proprietary code | File-level copyleft: publish our modifications to *those files* (this already applies to our `scripts/patch-mediabunny.mjs` change, which we should upstream) |
| libVLC; FFmpeg built without `--enable-gpl`; libav.js variant; libmedia (LGPL-3.0); fribidi | **LGPL** | Use as a separate, replaceable library | Web: a separate `.wasm` plus a source/build offer. **Signed TV/iOS packages** (`.wgt`, `.ipk`, `.ipa`) make relinking by the user hard. LGPL-3.0's "installation information" clause is stricter than 2.1, so prefer LGPL-2.1 components on locked platforms. Needs counsel (already flagged in `review-round1.md`). Our libav build must be made reproducible (pinned commit, emsdk version, recorded configure line) to honour the source offer |
| mpv | GPL by default; LGPL with `-Dgpl=false` | Native only, LGPL build only | Many mpv features (some filters, libplacebo parts) need the GPL build (unverified which ones). Check any MPVKit/libmpv-android binary's configure flags before use |
| Patents (separate from copyright) | n/a | n/a | HEVC/AC-3/E-AC-3/DTS/TrueHD *software decoders* shipped inside our app may need patent licensing. Platform decoders (MediaCodec, AVPlayer, TV pipeline, WebCodecs) are covered by the vendor. This favours platform-player-first on native, too |

Rule of thumb: **MIT/Apache/MPL code we can take; LGPL we can link; GPL we can only read for ideas.** The highest-value copyable code is in stremio-video (TV wrappers) and ARVIO (DV, fps, watchdog, compatibility report).

---

## 5. Recommended changes to architecture and roadmap

### Architecture

1. **Split the planner from the sinks.** `Planner` (probe + device profile + lessons + ladder) emits a `Plan` (sink + per-track actions). Sinks:
   - `NativeElementSink`: `<video src>`.
   - `AvplaySink` (Tizen) and `WebOsSink` (luna track selection), both based on MIT stremio-video.
   - `MseSink`: today's sink.
   - `EmssSink`: Tizen WASM Player `ElementaryMediaStreamSource`. This avoids the FHD MSE cap, but whether it has its own cap is unverified.
   - Later, `RnNativeSink`.

   Subtitles and the audio delay are decorators. This puts the TS planner in a position to be shared verbatim by web and React Native.
2. **A `Ladder` module.** It is pure and table-tested, tries each rung at most once, and has a time budget for the whole tune. It is fed by **watchdogs**: no first frame within N s, frozen `mediaTime`, audio clock stalled, decode error, buffer underrun storm. That replaces the two hard-coded fallbacks.
3. **Device profile + lessons.** A JSON profile generated from `tv-capabilities.md`, plus a `KnownDefects` list, consulted before probing. On TV, a `'maybe'` from `canPlayType` is attempted directly when the profile says the codec is listed, with the watchdog as the safety net. Lessons persist per device/host/codec signature with a 7-day expiry.
4. **Memory budget in bytes.** Size it per device: cap `MseSink` look-ahead by bytes and cap in-flight decoded frames in the libav path.
5. **Audio policy object.** It owns:
   - the channel reorder and downmix matrix, tested per channel;
   - the session safety latch;
   - target choice. On TVs, *copy* AC-3/E-AC-3 (the TV's native path can reach ARC). For DTS/TrueHD, transcode to **AC-3/E-AC-3 5.1** with FFmpeg's LGPL encoder in libav.js where MSE accepts `ac-3`/`ec-3`, so soundbars keep 5.1, and fall back to AAC stereo otherwise. Whether TVs pass MSE AC-3 through to ARC is unverified; test it.
6. **Native plan: platform player first, libVLC second.**
   - Android: Media3/ExoPlayer is the primary engine (DRM, HDR/DV, passthrough, AFR, tunneling), with the Media3 FFmpeg audio extension (LGPL FFmpeg build) for DTS/TrueHD/MP2.
   - Apple: AVPlayer is primary (HLS/MP4/HEVC/DV/FairPlay).
   - **libVLC (LGPL)** is the fallback for MKV/AVI/WMV/ASS/odd codecs, or LGPL-built mpv if its rendering quality is needed.
   - Routing lives in the shared TS planner (the rules in §2, native-only ideas).

   This matches what OwnTV, Nuvio, Wholphin and Swiftfin converged on, and avoids shipping software decoders that carry patent exposure.

### Roadmap (proposed order)

**P0: correctness (before any new feature)**
- Fix the 5.1 channel order on the WebCodecs path. Add the per-channel probe file to the matrix.
- Replace `fps = 24` with fps measured from PTS (ARVIO/OwnTV approach).
- Byte-based buffer and frame-in-flight caps.
- Detect subtitles by probe, not URL extension. Do not start libav.js for MKVs without ASS.
- Make the libav build reproducible (pin libav.js commit, emsdk, record configure) for the LGPL offer.
- Correct ENGINE.md figures that the review refuted.

**P1: TV path (the actual product gap)**
- Legacy build target (es2017 + polyfills) or declare Tizen ≤ 2021 / webOS ≤ 6 out of scope.
- On-device capability probe page + exportable report. Run it on real Tizen 2020/2023/2025, webOS 22/24 and Android TV WebView.
- `AvplaySink` / `WebOsSink` direct tier (from stremio-video, MIT), with profile-driven `'maybe'` handling and a first-frame watchdog.
- Ladder + watchdogs + lessons.
- Audio policy (copy AC-3 on TV; DTS → AC-3/E-AC-3 or AAC; latch). Add a TV-runtime emulation project to the matrix: no WebCodecs, no SAB/threads, no COOP/COEP, memory cap.
- `EmssSink` spike on Tizen 2020+.

**P2: parity features**
- HDR/DV awareness: read colour metadata; never route HDR through the 8-bit video-transcode tier (report "unsupported" or "SDR, colours wrong" instead); DV RPU/EL strip + relabel in the remux tier (port of ARVIO, Apache-2.0).
- PGS/VobSub/DVB via libav.js → canvas overlay.
- MKV font attachments to JASSUB; progressive ASS extraction for files > 64 MB.
- Audio delay via PTS shift.
- Optional Jellyfin/Plex/Emby source adapter that sends our profile.

**P3: native (React Native)**
- Shared planner package.
- ExoPlayer/AVPlayer primary + libVLC fallback.
- AFR (`preferredDisplayModeId` / `Surface.setFrameRate`) with measured fps.
- Zero-copy output by default.
- Image-subtitle handoff between engines.
- Async-queueing-off and decoder-fallback defaults for Amlogic/Realtek.

**Explicitly not recommended**
- Copying any OwnTV, Jellyfin, Findroid, Nuvio or Kodi code.
- Pursuing the video-transcode tier on TVs (memory and CPU caps, no WebCodecs encoder on most models, no threads in Android WebView).
- A two-engine state machine without the ladder/planner split (OwnTV's 6k-line player file is the warning).

---

## Sources

- OwnTV: https://github.com/ahXN00/OwnTV, https://github.com/ahXN00/OwnTV_Core, https://github.com/ahXN00/OwnTV_libmpv, https://github.com/ahXN00/OwnTV_Mobile. Issues #25, #245, #284, #313, #320, #321, #372
- ARVIO: https://github.com/ProdigyV21/ARVIO (issues #575, #577), mirror https://gitlab.com/arvio1/ARVIO
- Stremio: https://github.com/Stremio/stremio-core, https://github.com/Stremio/stremio-video, https://github.com/Stremio/stremio-web, https://github.com/Stremio/stremio-shell-ng
- Jellyfin: https://github.com/jellyfin/jellyfin-web, https://github.com/jellyfin/jellyfin-tizen, https://github.com/jellyfin/jellyfin-webos, https://github.com/jellyfin/jellyfin-androidtv (issue #5316), https://github.com/jarnedemeulemeester/findroid, https://github.com/damontecres/Wholphin, https://github.com/jellyfin/Swiftfin
- Nuvio: https://github.com/tapframe/NuvioStreaming
- Kodi: https://github.com/xbmc/xbmc. VLC: https://github.com/videolan/vlc
- Web/WASM: https://github.com/zhaohappy/libmedia, https://github.com/Vanilagy/mediabunny
- Ours: `app/ENGINE.md`, `docs/research/tv-capabilities.md`, `docs/review-round1.md`, `app/src/engine/*.ts`
