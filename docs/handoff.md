# Handoff

## Current code

- `apps/iptv/app`: shared screens and logic (React Native, React Native Web)
- `apps/iptv/web`: web, Tizen and webOS (Vite). `apps/iptv/native`: Android and iPhone (Expo)
- `packages/` (used as TypeScript source, no build step): `player-*`, `source-*` (Xtream, M3U, Stalker, Jellyfin), `stremio-addon`, `meta-*`, `catalog-store`, `epg-xmltv`
- Engines: web and TV use `<video>`, hls.js and mpegts.js (web also Shaka). Android uses Media3 (react-native-video). iPhone uses
  libmpv (MPVKit).

## To fix

- **Sources:** no user order and no fallback to the next source. Library sources and Stremio add-ons use separate logic.
- **Setup:** the app requires a source first, then opens Live instead of Home. TMDB needs the user's key and Cinemeta is opt-in.
  Decide how to offer a full catalog without setup: a bundled key can be extracted.
- **Content:** the Movies and Series screens still show the provider's catalog.
- **Player:** its logic is split between packages and the app. `player/controller.ts` does too much. One place, ideally the
  player package, must enforce the one-connection rule.
- **Complexity:** `data/worker-main.ts` and `catalog-store` are large, and there are too many tools. Check what is still needed.
- **Subtitles:** the app never passes external files to the player. On web it accepts only WebVTT. On Android it also accepts SRT and
  TTML (untested). Styled ASS is missing.
- **Platforms:** tvOS, desktop, VIDAA and Vega OS are missing.
- **Web size:** initial JS is ~228 kB gzipped (TVs ~252 kB).
- **App ids and saved data** still use the old name (`dev.tuo.*`, `tuo-*`). Settle them before release; changing them later loses user data.
- **Before release:** the APK uses a debug key, MPVKit is LGPL, TMDB's free API is non-commercial and needs
  attribution, and third-party license notices must be added.
- Some comments still use section numbers (`§5.3`) from a deleted design doc: ignore and remove them.

## Not verified

- **No APK or IPA has been built since the restructure and rename**; only their JavaScript bundles were. Build both first.
- The one-connection browser tests (`pnpm iptv:e2e:connections`) have not run since the rename.
- No real TV, phone or tablet was tested. Android ran only on emulators, iPhone only on the simulator, TV builds only in Chromium.
- Stalker and Jellyfin were tested only with mocks.
- iOS refused an app signed with a free Apple team (`0xe8008018`, `0xe8008024`). Cause unknown.
- The iPhone app crashed once in Apple's audio code (`AURemoteIO::Start`) just after the Mac woke from sleep. Cause unproven.
- On Android, video can freeze while audio continues. react-native-video does not report rendered frames.

## Traps

**Connections**
- Servers can count a closed stream for several seconds (up to 17 s measured). A cancelled Xtream `/live` request can count too.
- Opening one MP4 or MKV can take 2–3 requests. They must never overlap.
- A full account may return 403, 429 or 458, or kick another viewer. Do not retry it through another version or source on the same account.
- mpegts.js 1.8.2 does not always abort its fetch; `player-web` uses its own loader.
- Media3 retries by itself, and react-native-video may open a source that was already replaced. See `modules/stream-connections`.
- FFmpeg (so mpv too) opens the new request **before** closing the old one when seeking. `modules/mpv-player` avoids this for
  direct files, but mpv handles HLS itself. VLCKit and URLSession were tried and failed.
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code.
- Recheck all of this after every player update. Count requests on the server, including blocked ones: if a proxy blocks overlaps,
  "max 1" proves nothing.

**Playback**
- Native players report the old position until a seek lands. Add repeated presses to the target, not to the current position.
- MPVKit reads the Metal layer size only once. A 1×1 layer gives sound on a black screen.
- mpv logs contain URLs: never expose them. FFmpeg does not verify TLS certificates by default.
- Media3's FFmpeg extension cannot be added through react-native-video: AC-3, DTS and TrueHD depend on the device.

**Web and TV**
- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS. Browsers cannot set `User-Agent` or `Cookie`, so no Stalker.
- TV builds target Chromium 68 and run from `file://`: classic scripts, no `crossorigin`, and workers may not start.
- `player-core/caps-data` is research, not device tests. Its iPhone data does not describe mpv.

**Sources and catalogs**
- Catalogs can be huge (measured: 9k channels, 30k movie rows, 75 MB M3U). Stream them and never block the UI. Row indexes change on refresh.
- If an M3U link contains an Xtream login, use the Xtream API and keep M3U as fallback. Keep the scheme and port the user typed.
- Almost every M3U row can contain credentials. A Stremio add-on's whole URL is secret.
- Match titles by TMDB id, then by title and year. Never autoplay an uncertain match.
- Stalker: use only the identity the user entered, and create a link only on Play.
- Jellyfin: DVD and Blu-ray folders start ffmpeg even with `static=true`; exclude them.
- MDBList's keyless JSON is undocumented and has no CORS. It returns TMDB ids, so cards still need TMDB.

**Testing**
- `device-tests/ui.sh` and `android-ui.sh` use the real UI. The other drivers skip it and only check playback and requests.
- If the Mac sleeps during a test, the result is invalid.
