# Handoff

What is verified where, how to build, what the owners must decide, and the traps. Layout and mechanisms:
[architecture.md](architecture.md).

## State per platform

- **Web.** `pnpm e2e` (Chromium keys and taps) and `pnpm e2e:iphone` (WebKit) cover every screen and source kind but Stalker; `pnpm e2e:player`: one stream in Chromium and WebKit. Picture in picture: `pnpm e2e` 12b floats the video in Chromium, keeps the one stream while hidden and closes it with the window. Never run: Firefox, Safari proper (its PiP and Media Session buttons), real IPTV panels.
- **Tizen, webOS.** Builds contain only their code and pass es-check. `pnpm perf` (webOS build, Chrome/68 user agent, 9k channels) within budget at 1× and 6×. `scripts/old-engines.ts` (Dec 2026): in Chromium 38, 53 and 68 the remote's focus stays on screen through Home, the title page, Movies' rows and grid, Search, Library, TV's channels and guide, Settings, and the pointer then the arrows. MKV: TV engines answer nothing to `canPlayType('video/x-matroska')` (an LG said "cannot play MKV"), so TV builds try it after a source's other files, and a failure before any data counts as `unsupported` (the next candidate). Never run: a TV (LG's engine has its own fonts and media pipeline; MKV on a real LG, Samsung or Hisense), video in those Chromium builds (no H.264), `wgt.sh` / `ipk.sh` (no CLI or Samsung certificate here).
- **iPhone, iPad.** The owners build and use it (Dec 2026). Never run: most features below on a device; see the list.
- **Android phone, Android TV.** `apk.sh` builds the TV APK (Gradle passes; its last check no longer takes `react-native-webview` for `react-native-web`, not rerun since). Never run: any Android device; no phone APK built.
- **Apple TV.** `tvos.sh` builds the unsigned IPA; Simulator driven with the Siri Remote: Home, focus, live and films play under mpv, one stream. Never run: a real Apple TV (signing, 4K/HDR, audio), subtitles, the Playback sheet.
- **VIDAA.** `pnpm e2e:vidaa` (VIDAA user agent, remote key codes); boots in Chromium 88. Key codes come from community ports. "Type on your phone" through `serve:vidaa` (Dec 2026): a phone context fills Xtream through the real relay. On a real U06.12 TV (55A56FEVS, Dec 2026), installed as a tile by the DNS installer: the app starts and the remote moves; arrows, OK and Back send 37–40, 13 and 8; its keyboard window (docs/platforms.md) left the remote stuck in a field, now `keyboardOverlay` (V5 replays it; seen working on the TV: after the keyboard the arrows move on). Its engine reported its pixel ratio (1.5) as the visual viewport's pinch-zoom scale, which react-native-web multiplied into the window's size: the layout was drawn for 1920×1080 inside the 1280×720 page (seen with a ruler overlay: the page itself fills the screen; the viewport meta changes nothing). vidaa.ts sets that scale to 1 (V6); not yet seen on the TV.
- **Desktop.** `app.sh` builds `MonkTV.app` (macOS arm64), driven like a user: live, zaps, films behind redirects, HEVC + AC3 MKV, one stream. Picture in picture (Dec 2026):
  built, never looked at on screen (the small window on top, moving and sizing it, other apps' full-screen Spaces, the
  window's visibility while its flags change). Never run: Windows and Linux (`desktop.yml` never run), other Macs (needs Developer ID), gamepads, subtitles, HDR.
- **Vega OS.** Vega Virtual Device: Home, remote, M3U added, live TS/HLS and MP4 play, one stream. Never run: a real Fire TV, every source kind but M3U, MKV, tracks, performance, a text field since `keyboardOverlay` also hands a field back to the remote when the keyboard closes (Dec 2026).

**Not verified on any device** (built and tested only in browsers or simulators): trailers from the extracted stream
(expo-video on iOS, react-native-video on Android), player gestures (brightness, volume, 2×, PanResponder under real
fingers), the Playback sheet's native options (mpv `sub-*`, Media3 `subtitleStyle`), skip segments (IntroDB is native
only), Up Next and the next episode in mpv and Media3, the Episodes / Sources / channel panels with a remote, Android
TV's Watch Next row and "Type on your phone", haptics (expo-haptics: iOS generators, Android view feedback) and the
held press's sink on iOS (seen only in a browser with `?look=apple`), reordering by drag on native (PanResponder inside a ScrollView), an add-on's Set up QR code scanned from a real TV, Liquid Glass and the system tab bar (its four tabs and its search tab: `role: 'search'` set apart, iOS 27's prominent tab, and Search started from the tab left), the phones' pull-down to Search (iOS's rubber band offset and haptic, Android's drag heuristic under its stretch: only the DOM's touches in Chromium), Browse's pager under a real finger (its rows and hero swipe inside it), the edge swipe, sheet drag, Android
predictive back and ripple, `setAppearance`, voice search (no real recognizer in tests), profiles' PIN entry on a TV
or iPhone keyboard, the Cards layout on a real TV, the start-up deletion of earlier builds' linked accounts
(dropOldAccounts) on a device that had one, MDBList rows, add-on and Jellyfin subtitle files on iOS (not implemented on Android), a profile's photo from the system
picker (expo-image-picker and expo-image-manipulator on iPhone, Android and Android TV; Qt WebEngine's file dialog),
the avatars' WebP on Vega (Amazon does not list its Image's formats), the film redirect reuse in
`HttpSource.swift` and `StreamConnections.kt`, and its behaviour on Tizen and webOS, and Live's channels and guide read
page by page from storage (measured only in Chromium, up to the mock's 300k channels; never on a TV's IndexedDB, the
native SQLite store or Vega's AsyncStorage), and the cards' release dates and "No source" (seen only in Chromium, phone
and TV sizes; Hermes' and Vega's `Intl` short months never checked), and the guide status (only the mock's guides
in Chromium; never a real panel's or playlist's XMLTV, a real timeout or a browser's CORS refusal of a guide), and the live controls (pause, ±10 s, Back to live, the media keys: only
in Chromium against the mock; never on a TV's Chromium 68 MSE, a real panel holding a paused stream, mpv, Media3 or
Vega, which pause but report nothing held, so they show no ±10 s and Back to live opens the channel again).

**Open gaps**: Stalker portals' own guide is not read (no guide, no link offered); one guide link per source
(ARVIO takes several, tried in order); iOS still uses our own page stack (next: react-native-screens' native stack per tab; iPad's own tab bar
or sidebar); channel groups cannot be renamed or locked; favourite channels cannot be reordered; iOS refuses an HLS
master with a separate audio playlist; native low-end detection (RAM under 1.75 GB, `expo-device`) never ran on a slow stick, and Vega has none; Android TV's remote
microphone key opens Google's assistant, not the app; an earlier build's account tokens may remain in the iOS Keychain
after it was deleted and this one installed (no record names them, so the start-up deletion cannot find them).

## Building

- **TMDB key**: native bundles take it only from the repo-root `.env.local` (`MONKTV_TMDB_KEY=<key>`) of the Mac that
  bundles; without it Metro stops (`expo start`, `ipa.sh`, `apk.sh`, Xcode's Release bundle step). `NO_TMDB=1` builds
  on Cinemeta on purpose (shell, or `export NO_TMDB=1` in `apps/native/ios/.xcode.env.local`). A key from the shell
  does not reach an Xcode started from the Dock. Scripts print only `TMDB key: bundled | missing`.
- **After pulling native changes**: `pnpm install`, then `pnpm --filter @monktv/native prebuild:ios` (or
  `prebuild:android`, `prebuild:tv`). Without it the app crashes at launch or on the title page.
- **IPA**: `apps/native/scripts/ipa.sh <out.ipa>` builds unsigned (sign it to install; a free Apple account's profile
  lasts 7 days, trust the developer in Settings › General › VPN & Device Management). Simulator builds keep signing on,
  or the keychain refuses the app and saving a source fails.
- **Store builds**: `MONKTV_TRAILER_EMBED=1` (environment of `ipa.sh` / `apk.sh` / `expo start`, or
  `apps/native/ios/.xcode.env.local`): no trailer extraction, YouTube's player instead. The scripts print `trailers:
  extracted | YouTube player only` and fail on a mismatch.
- **Vega**: SDK via `curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash`, `pnpm --filter
  @monktv/vega build`, `vega run-app <vpkg>` (wipes data; `vega device install-app -p` keeps it). The VVD reaches the
  Mac at `10.0.2.2`.

## Open decisions for the owners

- **App id** `tv.monk.app` (Tizen `tvmonkapp0.MonkTV`) is a placeholder: settle it before the first release.
- **Licences**: MPVKit is LGPL (iOS, Apple TV); the desktop app built with Homebrew's mpv and FFmpeg is GPL (an LGPL app
  needs mpv `-Dgpl=false` and an LGPL FFmpeg). Third-party notices are missing (the avatars' MIT licence sits beside
  them in `packages/app/src/ui/avatars/LICENSE`). TMDB's free API is non-commercial and
  needs attribution.
- **Signing**: Android uses the debug key (a release key is needed); desktop needs Developer ID + notarization (Mac)
  and a code-signing certificate (Windows); Apple TV and TestFlight need the paid team.
- **Google TV Watch Next** shows an app's programs only once Google certifies it.
- **VIDAA install**: its store takes only partners' hosted HTTPS apps. Without Hisense: serve `dist/vidaa` over http://
  on the home network and open it in the TV's browser or with a community installer. Tried on a U06.12 TV (Dec 2026):
  the VIDAA DevKit (store search 27753790) installs but needs a `securecode.key` from Hisense (partners only); Sidee
  (the TV's MQTT control channel) pairs, but the TV ignores its app install, lists apps by placeholder (`url65`) and
  its launch opens Vewd's about page, not the URL. Left: the DNS installer of stremio-vidaa-tv (tested on U06.29).

## Traps

**Connections**

- Servers can count a closed stream for several seconds (up to 17 s measured). A cancelled Xtream `/live` request can count too.
- Opening one MP4 or MKV can take 2–3 requests (start, index, start again; a seek adds one). They must never overlap.
- XC_VM / Xtream Codes panels count a connection for every redirect they hand out and keep it ~10 s.
- A full account may return 403, 429 or 458, or kick another viewer. Never retry it through another source on the same account.
- mpegts.js 1.8.2 does not always abort its fetch: `packages/player` uses its own loader.
- The browser's `<video>` re-requests a progressive file by itself after a drop and hides the HTTP status: a refused
  reconnect reads as 'network'. Accepted.
- hls.js: `strictErrors` overrides a private method; a unit test fails if an update removes it.
- Media3 retries by itself, and react-native-video may open a source already replaced (`StreamConnections`).
- FFmpeg (so mpv) opens the new request **before** closing the old one when seeking: `mpv-player` avoids it for direct
  files, but mpv handles HLS itself. VLCKit and URLSession were tried and failed.
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code.
- Recheck all of this after every player update. Count requests on the server, including blocked ones.

**Playback**

- Native players report the old position until a seek lands: add repeated presses to the target.
- MPVKit reads the Metal layer size only once: a 1×1 layer gives sound on a black screen. mpv `sub-add` needs a loaded file.
- Media3 logs nothing in release builds; never pass react-native-video's `debug` prop. mpv logs contain URLs: never expose them.
- Media3's FFmpeg extension cannot be added through react-native-video: AC-3, DTS and TrueHD depend on the device.
- YouTube refuses an embed without a Referer (error 152/153): WebViews load with `baseUrl https://<app id>`. Nothing may
  be drawn over a YouTube player; its chrome is hidden only by geometry (`embedFrame`).
- InnerTube answers change: a client that worked returns a bot check. Test with `curl` before blaming the player.

**Web and TV**

- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS. Browsers cannot set `User-Agent` or
  `Cookie`, so no Stalker.
- TV builds target Chromium 68 (webOS: 38, ES5, with `src/webos3-polyfills.ts`) from `file://`: classic scripts, no `crossorigin`, workers may not start. es-check covers
  syntax only: feature-detect missing APIs by hand, and run `scripts/old-engines.ts` (a missing DOM method fails
  silently: react-native-web skips the measure, Legend List the scroll).
- Chromium reads a variable font (`woff2-variations`) from 62, and 38 skips woff2: TVs ship Onest's static woff2 and
  woff (`apps/web/src/onest-tv.css`). In the 38, 53 and 68 snapshots every weight draws in Onest; never seen on a TV.
- Fire TV ignores the Android TV launcher banner; its store listing sets one.

**Sources and catalogs**

- Catalogs can be huge (9k channels, 30k movie rows, 75 MB M3U): stream them, never block the UI. Row indexes change on refresh.
- An M3U link with an Xtream login: use the Xtream API, M3U as fallback. Keep the scheme and port the user typed.
- Almost every M3U row can contain credentials. A Stremio add-on's whole URL is secret.
- Match titles by TMDB id, then by title and year. Never autoplay an uncertain match.
- Stalker: only the identity the user entered; create a link only on Play.
- Jellyfin: DVD and Blu-ray folders start ffmpeg even with `static=true`; exclude them.
- MDBList's keyless JSON is undocumented and has no CORS (native only).

**Testing**

- Run `pnpm fixtures` before browser tests: without `test-streams/` the IPTV mock answers 503 for media. A worktree uses
  the main checkout's through `tests/test-streams.ts`.
- A Mac that sleeps during a test invalidates it. A killed run can keep its Vite port: kill it or move the ports
  (`MONKTV_E2E_PORT`, `MONKTV_PERF_PORT`, `MONKTV_PERF_WEB_PORT`, `MONKTV_PERF_FRONT_PORT`).
