# Handoff

The rewrite is the only code: `apps/web`, `apps/native`, `packages/{app,player,platform,sources,catalog}`
(see [architecture.md](architecture.md)). The old app, its packages and its tooling were deleted.

## State per platform

| Platform                      | Verified                                                                                                                                                                                                                                                                                                            | Not verified                                                                                                                                                                                        |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (Chromium)                | `pnpm e2e`: 19 user-like tests (keys at 1920×1080, taps at 390×844): Xtream, a playlist with a guide link, a Stremio add-on with subtitle files, Jellyfin, edit / update / failed update, start over, the parental PIN; video visible in the screenshots. `pnpm e2e:player`: max one stream in Chromium and WebKit. | Firefox (not installed here), Safari proper, real IPTV panels.                                                                                                                                      |
| Tizen, webOS                  | Builds contain only their own target's code and pass ES2017 (`pnpm check`). `pnpm perf` (webOS build, Chrome/68 user agent, 9k channels): key → second frame p90 ≤ 31 ms at 1× and 6× CPU throttle, 85–125 ms at 20×; no image request while a key is held.                                                         | Never run on a TV, an emulator or Chromium 68 (the perf suite runs in current Chromium). `apps/web/scripts/wgt.sh` and `ipk.sh` were never run: no Tizen or webOS CLI here, no Samsung certificate. |
| Android phone/TV, iPhone/iPad | `expo export` bundles both and they carry no web engines or DOM storage. Types of the native entries pass.                                                                                                                                                                                                          | No prebuild, Gradle or Xcode build since the rewrite. Never run on an emulator or a device. The native modules in `packages/player/native` are not compiled.                                        |
| tvOS, desktop, VIDAA, Vega OS | —                                                                                                                                                                                                                                                                                                                   | Not started.                                                                                                                                                                                        |

Also not done or not verified: MDBList (not implemented), Stalker and Jellyfin only against mocks, no real TMDB or
Cinemeta request in tests (the IPTV mock answers them).

Open gaps (found by review, not fixed yet):

- **Web progressive files reconnect by themselves.** `<video>` re-requests an MP4/MKV after a drop and hides the HTTP
  status, so a refused reconnect reads as 'network'. The fix is a player-layer MSE loader of our own (one request,
  aborted on close), e.g. fragmenting MP4 in the browser; MKV cannot go through MSE. Not started.
- Subtitle files of add-ons show on the web only; the native engines list only the video's own tracks. Jellyfin
  external subtitle files are not listed anywhere.
- Channel groups cannot be hidden, renamed, reordered or locked one by one; no guide time offset.
- Full-screen live TV has no number entry, channel list overlay or last-channel recall ('0').
- Native low-end detection (Fire TV Stick) and the Android TV launcher banner; no diagnostics log.
- iOS mpv opens every rendition of an HLS master with EXT-X-MEDIA (a probe); untested on a device.

Seen with the old app and not rechecked: iOS refused an app signed with a free Apple team (`0xe8008018`,
`0xe8008024`); the iPhone app crashed once in `AURemoteIO::Start` after the Mac woke; on Android, video froze while
audio continued (react-native-video does not report rendered frames).

## Open decisions for the owner

- **App id** `tv.monk.app` (Android, iOS, webOS; Tizen `tvmonkapp0.MonkTV`) is a placeholder. Settle it before the
  first release: changing it later loses user data.
- **Bundled TMDB key**: it ships in every build and can be extracted. Accept it, proxy it (against the rules), or ask
  users for a key and fall back to Cinemeta.
- **TMDB terms**: the free API is non-commercial and needs attribution (Settings shows a text line; the logo rules
  are not checked).
- **MPVKit is LGPL** (iOS engine): check linking and notice duties. Third-party license notices are missing.
- **Android signing**: `apps/native/scripts/apk.sh` signs with the debug key. A release key and its storage are needed.

## Traps

**Connections**

- Servers can count a closed stream for several seconds (up to 17 s measured). A cancelled Xtream `/live` request can count too.
- Opening one MP4 or MKV can take 2–3 requests. They must never overlap.
- A full account may return 403, 429 or 458, or kick another viewer. Do not retry it through another version or source on the same account.
- mpegts.js 1.8.2 does not always abort its fetch; `packages/player` uses its own loader.
- Media3 retries by itself, and react-native-video may open a source that was already replaced. See
  `packages/player/native/stream-connections`.
- FFmpeg (so mpv too) opens the new request **before** closing the old one when seeking. `packages/player/native/mpv-player`
  avoids this for direct files, but mpv handles HLS itself. VLCKit and URLSession were tried and failed.
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code.
- Recheck all of this after every player update. Count requests on the server, including blocked ones: if a proxy blocks
  overlaps, "max 1" proves nothing.

**Playback**

- Native players report the old position until a seek lands. Add repeated presses to the target, not to the current position.
- MPVKit reads the Metal layer size only once. A 1×1 layer gives sound on a black screen.
- mpv logs contain URLs: never expose them. FFmpeg does not verify TLS certificates by default.
- Media3's FFmpeg extension cannot be added through react-native-video: AC-3, DTS and TrueHD depend on the device.

**Web and TV**

- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS. Browsers cannot set `User-Agent` or `Cookie`, so no Stalker.
- TV builds target Chromium 68 and run from `file://`: classic scripts, no `crossorigin`, and workers may not start.
- es-check covers syntax only. Web APIs missing on Chromium 68 (see architecture.md) must be feature-detected by hand:
  eslint-plugin-compat runs under oxlint `jsPlugins` with the same results as ESLint, but it needs ESLint as a peer, so it was dropped.

**Sources and catalogs**

- Catalogs can be huge (measured: 9k channels, 30k movie rows, 75 MB M3U). Stream them and never block the UI. Row indexes change on refresh.
- If an M3U link contains an Xtream login, use the Xtream API and keep M3U as fallback. Keep the scheme and port the user typed.
- Almost every M3U row can contain credentials. A Stremio add-on's whole URL is secret.
- Match titles by TMDB id, then by title and year. Never autoplay an uncertain match.
- Stalker: use only the identity the user entered, and create a link only on Play.
- Jellyfin: DVD and Blu-ray folders start ffmpeg even with `static=true`; exclude them.
- MDBList's keyless JSON is undocumented and has no CORS. It returns TMDB ids, so cards still need TMDB.

**Testing**

- Run `pnpm fixtures` before the browser tests: without `test-streams/` the IPTV mock answers 503 for media.
- If the Mac sleeps during a test, the result is invalid.
