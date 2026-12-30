# Architecture

## Layout

```
apps/web           Vite shell: web, Tizen, webOS, VIDAA, and the desktop page.
apps/native        Expo shell: Android phone/tablet/TV, iPhone/iPad, Apple TV (EXPO_TV=1).
apps/desktop       Qt shell (Windows, macOS, Linux): the web app's `desktop` build in Qt WebEngine over libmpv.
apps/vega          React Native for Vega shell: Fire TV on Vega OS (Amazon's React Native 0.83).
packages/app       Shared screens and state (React + React Native primitives; react-native-web on the DOM).
packages/player    The only way to play. Owns the one-connection rule. Web and native engines behind one API.
packages/sources   One Source interface: Xtream, M3U, Stalker, Jellyfin and Emby, Plex, Stremio add-ons. Credentials,
                   indexes, XMLTV.
packages/catalog   Public catalogs: TMDB (bundled key, user override) or Cinemeta; user rows (TMDB, MDBList links);
                   skip segments (IntroDB, AniSkip through ARM); IMDb ratings.
packages/platform  Keys, lifecycle, network, storage (kv + secrets), fetch, locale, speech, images, the device's
                   `look` and chrome, the animation kit, haptics, brightness, launcher row, phone input, photo picker. One
                   entry per target.
```

Each library package's `src/types.ts` (catalog, platform, player, sources) is its contract. Packages are consumed as
TypeScript source (no prebuild).

## Platform selection

Only by **package export conditions**, never by runtime checks on the platform or on a source kind:

- `exports` lists target keys before `default`, with no `browser` key:
  `{ "tizen", "webos", "vidaa", "desktop", "vega", "react-native", "web", "default" }` (`desktop` where a package has
  its own code for the Qt desktop shell: platform, player). `default` is Node (tests): memory storage.
- Vite: `resolve.conditions: [mode, ...defaultClientConditions]`, one build per mode.
- Metro: package exports on; `.android`/`.ios` suffixes apply to relative imports inside the native entry. Build-time
  switches are inlined `EXPO_PUBLIC_*` values (`EXPO_PUBLIC_TV`, `EXPO_PUBLIC_TRAILER_EMBED`) so Metro drops the imports
  a build has not.
- Vega (`apps/vega/metro.config.ts`): the `vega` condition (not `import`: Babel's ESM helpers break Vega's bundle),
  React Native resolved as `@amazon-devices/react-native-kepler`, Amazon's ports for svg and safe-area; platform
  `kepler` (`native/input.kepler.tsx`).
- TypeScript: each package's tsconfig compiles every one of its entries (platform's `react-native` one through
  `tsconfig.native.json`); each shell's sets its conditions (`customConditions`: `web`; `react-native`; `vega` then
  `react-native`), so the app is checked against what each of them resolves. Platform's entries end with
  `satisfies Platform`; the player's are checked against `PlayerEntry` in `packages/player/test/entries.ts`.
- Package `imports` take the same conditions: the player's `#web-extra` gives each web/TV build its add-on to
  `<video>` (`webos` → none, else MSE).
- `tests/build-contents.ts` (in `pnpm check`) proves each bundle carries only its target's code.

## One connection

`playback.open(resolve)` (packages/player) is the only way to open a stream; its rules are in
`packages/player/src/types.ts`: close and confirm before opening, newest call wins, refusals are never retried, engines
never retry by themselves, nothing probes or preloads, hidden means closed (a picture that floats in picture in
picture closes when its window does) and what played or was opening opens again once the app shows: a title where it
was, a live channel live, paused if it was, through `open`'s `reopen` (the controller's own open, with the account
check: the provider may still count the stream that just closed), a live drop reopens only after a real offline →
online change (through the same `reopen`), a live stream buffering for 20 s or ending ends as 'network'. `play/` in
the app is its only caller (oxlint's `monktv/no-playback`).

- Every open stops a running sync first (`beforeOpen`: `sources.stopSync()`), and `resolve` asks the source nothing
  until that sync has stopped with its requests ended (in a worker: its `end`, or terminated after 1 s), so the account
  check and the stream never go out beside a sync's request.
- Xtream's `inUse()` runs inside `resolve`, after the close. With _Warn if the account is in use_ on (default) a full
  account asks: Retry, Open anyway or Cancel. Within `RECENT_MS` (30 s) of our own stream from that source the full
  count is likely that stream: `inUse()` is asked again every `CHECK_MS` (1 s), `SETTLE_CHECKS` (3) times inside the
  same `resolve` (a newer open aborts it), then the dialog asks (no Retry) and the controller keeps asking each second while it
  shows; a free count ends it as Retry. Once `RECENT_MS` passed or a check fails, it stops asking and the dialog turns
  into the one for someone else's stream, with Retry. API calls only, never a stream.
- A film sends only its first request to its URL; later ones (index, seeks, resume) go to where it redirected, because
  XC_VM / Xtream Codes panels count a connection per redirect. One fresh redirect if the target fails; never for live
  (iOS `AvLoader.swift` under AVPlayer and `HttpSource.swift` under mpv, Android `StreamConnections.kt`; Chromium's
  `<video>` does it by itself). Android's sources each have their own OkHttp connections, closed with the source: a
  pooled one the server had already closed failed a film played again after its end at once, as nothing is retried
  ("unexpected end of stream", seen on the emulator). Samsung's AVPlay
  does its own requests and cannot be told: whether it goes back to the given URL is not measured yet.
- **Android** (`native/video.android.ts`, Media3 through react-native-video): the source's format is its type, so
  Media3 never guesses from the URL. A link whose URL does not say its format (`other`: a .php, an .mpd, none) lets
  its first answer say (`FirstAnswer.kt`): a Content-Type ending in `mpegurl` or a body starting `#EXTM3U` is HLS,
  `application/dash+xml` or `<MPD` is DASH, the rest is media for Media3's extractors (TS, FLV, MP4). That answer is
  handed on, a playlist read whole, media still open, so the stream sends no request a known format would not; text
  that is neither stays a refusal (Media3 2003). Measured on a public free list's first answers (17 Dec): 42 HLS, 17
  DASH, 106 TS and 6 FLV links told apart; with ExoPlayer under Robolectric, HLS, DASH, TS and FLV behind such links
  made the requests of the same link played as its known format, one at a time.
- **Android's audio decoders**: Media3 decodes with the device's own (MediaCodec, passthrough to an amplifier), then
  with FFmpeg's for what the device cannot (`native/ffmpeg-audio`: Media3's FFmpeg extension, which Google does not
  publish; androidx/media's sources at react-native-video's Media3 version, FFmpeg 6.1 built by `ffmpeg.sh`, LGPL,
  audio only: MPEG audio of every layer, AC-3, E-AC-3, DTS, TrueHD). Above all broadcast TV's MP2, which no Android
  decoder reads: 37 of a public Romanian list's 203 live channels (Dec 2026). Extensions are ON, not PREFER, so the
  device's decoders stay first. FFmpeg is built once per checkout, the four ABIs in about 2.5 min; its licence ships
  in the APK (`licenses/FFmpeg-LGPL-2.1.txt`) and its source with each release. Its renderer is a second audio renderer holding those tracks, so the
  patched react-native-video lists the stream's audio tracks (`Tracks`), not the first renderer's, and selects one by
  its place there, in the period's order (Tracks lists them renderer by renderer, and a track changes renderer when an
  amplifier's passthrough comes or goes). A track no renderer plays is `playable: false`: neither the preferences nor
  a pick select it (Media3 plays an override as given: a forced undecodable track failed the stream as 4001), and the
  Audio panel says so. A decoder that fails (Media3 4001–4005) names its format: the patch adds the renderer's MIME type
  to the error (`mimeType`), carried as `PlayFailure.codec`, and the screen says "This device cannot play MPEG-2
  video". The engine's libraries and their licences (`licences` of `@monktv/player`) close Settings › Licences.
- **Samsung** (`src/tizen/index.ts`): the set's own player, AVPlay, for every format; the build has no hls.js or
  mpegts.js. Its one player object opens only after the gate's close confirmed `getState() === 'NONE'` (`stop()` then
  `close()`, valid in every state but not while a `seekTo` runs: a close during a seek waits for its answer, at most
  5 s, and confirms only after; callbacks of an older open are dropped by a generation count). A failure closes it at
  once. Only `not-found` and a NOT_SUPPORTED that names a codec (`onerrormsg`'s JSON, Tizen 6.0+) move to
  the next candidate: a non-media answer (an account-full page) also arrives as NOT_SUPPORTED, so without a codec it
  is `unknown`. That JSON holds the URL and the HTTP headers: only the status, the Content-Type (of the last answer, past
  a panel's redirect), the curl code and the codec names are read. A hidden app closes it (the gate), never AVPlay's suspend/restore (restore reuses the stored
  URL, maybe a one-shot token).
- **iPhone, iPad, Apple TV** (`native/video.ios.ts`, `packages/player/native/mpv-player/ios`): AVPlayer
  (`AvPlayerView.swift`) plays MP4 files; mpv (`MpvPlayerView.swift`) plays HLS, MPEG-TS (AVPlayer cannot play an
  endless one: Xtream live and catch-up stay TS), MKV and the rest, and the codecs the catalog names that AVPlayer does
  not decode (`engineFor`, from `Stream.format` and `Stream.codecs`; AV1 only where `VTIsHardwareDecodeSupported`;
  TrueHD with or without Atmos). Both views speak the same props and events, driven by `mpv.ts`, and share one native
  registry (`Streams` in `MpvCore.swift`): a view's start closes and confirms every source of either engine first
  (3 s, else 'network'). AVPlayer's network is `AvLoader`, its asset's resource loader (the URL with `monk+` before
  it), which carries every byte: one URLSession of its own, one request at a time (the newer range goes first, the
  older one goes on from where it got to after it; a range whose bytes all came while the server sends on, a 200 that
  ignored it, is cancelled), the HTTP status, the `notMedia` check (Content-Type, and the file's first 8 bytes: text
  without an MP4 box is a refusal, an MP4 box, Matroska or TS is media) and the redirect rule. Closed: `pause`,
  `cancelLoading`, the item removed, every loading request refused, the task cancelled, then
  `finishTasksAndInvalidate`, confirmed by `didBecomeInvalidWithError` (which comes after the last task's last
  delegate call).
  Trap: a cover inside the file. AVPlayer reads an MP4's index (`moov`) whole, and when it is past about 16 MB (12 plays,
  16 does not; a 4K PNG as cover art is enough) it plays two seconds, says it waits for more and never asks for any.
  `AvLoader` reads the box headers that pass through it; in an index over 4 MB it finds the last box, `udta`, where the
  cover is (16 bytes a request, one per box), and gives AVPlayer the index's size without it and `free`, a box to skip,
  as its type: no offset in the file changes and those MB are never downloaded. A stream whose server counts no connections (`Stream.unlimited`: YouTube) plays in AVPlayer without
  `AvLoader`, HLS included: YouTube's HLS keeps its sound in a playlist of its own, which mpv's variant pick refuses
  (two downloads at once). Before its first picture, if AVPlayer cannot read or decode media whose first bytes were media
  (AVError -11821, -11828, -11829, -11833, -11853, -11855, -11864, a video track not playable, or no audio track
  playable), the view closes and confirms, then says `fallback` and mpv's view plays the same stream inside the same
  open; never after a refusal, nor once JavaScript asked to stop or the app went to the background meanwhile (both
  sides check). AirPlay is off (a receiver would fetch the media itself). A subtitle file is drawn by the view over
  the picture (every file added stays selectable, `sub-delay` moves its cues); the stream's own subtitles ignore the
  delay, and AVPlayer has no audio delay: its view's `ready` names its own `controls`, which the gate keeps in
  `PlaybackState.controls` for that stream, so the Audio panel shows the delay only while mpv plays.
  Trap: HLS is not AVPlayer's here. A segment's loading request accepts only a redirect, so AVFoundation would fetch
  the segments itself: their end after a close cannot be confirmed (mpv's END_FILE comes after its demuxer and its
  FFmpeg I/O are freed), and it would read every rendition of a master playlist and probe variants.
- **mpv, a link that does not say its format** (`other`; iOS `MpvPlayerView.swift`, desktop `Player.cpp`): `HttpSource`
  opens it and reads 512 bytes (`sniff`), read as `answerKind`. A playlist is read whole and goes the HLS way (mpv
  gets its variant, or the playlist itself, which it then asks for again, as for any `.m3u8`); media goes to mpv on
  the same request, its first bytes first; DASH is `unsupported`: Homebrew's FFmpeg has no DASH demuxer, and MPVKit's
  would ask for the manifest again. Measured with libmpv 0.42 headless against a local server: TS and FLV play on one
  request, a 8.7 KB playlist arrives whole on one.
- **A film's request that breaks off halfway** (a server that limits how long one lasts, or closes one that waits: a
  pause, a full buffer) goes on from the same byte on a new one, the old one closed first (types.ts). `HttpSource`
  (mpv), `AvLoader` (AVPlayer) and `ResumeOnly` (Media3's load policy) each do it for their player; HLS on Apple does
  not (FFmpeg reads it). Trap: Media3's errorCount starts from 1 again after a load that progressed, not from 0, so a
  retry allowed on the first error alone resumes only once. Tried with the mock's `cut=<KB>`, which breaks every answer
  off: the bytes and the film arrive whole, one stream at a time.
- **mpv, an input that breaks off for good** (same files). Trap: mpv takes a failed read for the end of the file (END_FILE with no
  error, measured with libmpv 0.42), so a film cut by a dropped connection or a refused seek would count as watched.
  `HttpSource.cut` (the last read failed, or stopped short of the file's size) makes it a failure; an HLS film, which
  FFmpeg reads itself, is one when it ends more than 30 s before its length.
- Subtitle files (`Stream.subtitles`: add-ons, media servers) are fetched only when selected; they are not streams. Engines
  list them after the video's own tracks with `Track.from` (who gives them). Media3 would take one only in a new
  source and Vega's URL mode never: there `captions.ts` (`useLines`, shared with AVPlayer) fetches the picked file and reads its
  cues at the picture's time minus the subtitle delay. Media3's delays come from MonkTV's react-native-video patch:
  `Delays.kt` wraps the text and video renderers to render at a shifted time (the sound is the clock, so the audio
  delay moves the picture). Vega's own captions take no delay (the system draws them): with one shown, its `tracks`
  event names controls without it (`PlaybackState.controls`).
- **MonkTV draws the subtitle lines**, one look on every device: the engine hands over the text
  of each line (`subtitles.ts` `Lines`: the first, and the second language) and the app draws them over the picture,
  the second just above the first and 80 % of its size, in one block (`lineLayout`: 5.33 % of the box's shorter side
  at 100 %, the bottom 8 % of the picture's height above its bottom). One renderer, `captions.ts`, for every build
  (pages draw it with react-native-web). Media3: MonkTV's patch sends every text
  cue on screen and '' when they go (`onTextTrackDataChanged`) and leaves only image cues (DVB, PGS) to its own view.
  The web: the tracks read are `hidden` (the browser keeps their cues and the delay's times but draws none; hls.js
  `subtitleDisplay` off); each one's `cuechange` sends the lines. Measured (Chromium; Android 15 emulator): drawn 2–18 ms after the cue's
  time, 4 changes a second with no long task. mpv (Apple, desktop): `sub-text` and `secondary-sub-text` are handed
  over (`onText`) with `sub-visibility` off; mpv still draws an image subtitle (DVD, Blu-ray, DVB: no text) and, on
  iPhone and iPad, the first line while the picture floats (the app's drawing is not in AVKit's window: `Pip.tell`
  posts `.monktvFloat`); the picture's size comes from mpv's track-list (`demux-w`, `demux-h`). AVPlayer: an
  `AVPlayerItemLegibleOutput` hands over its own track's text and suppresses its drawing but while the picture floats;
  subtitle files are read by the app (`mpv.ts` `files: 'app'`, as on Android), so it pairs one own track with files.
  While the player's bottom controls show, the lines sit above them (`Playback.setSubtitleRoom`, one value for every
  engine's lines: `subtitleRoom`, `lineLayout`). Vega's own captions
  are drawn by the system (no text is handed over): files are drawn two of its lines above them (`above`). The video's own tracks carry what the
  engine knows (`forced`, `sdh`, `commentary`, `channels`, `codec`: mpv's track-list, HLS renditions, `kind` of
  `<video>` and Vega tracks, Media3's MIME type), and a title only when the file has one: the app names languages.
- **Languages** (`packages/player/src/language.ts`): one canonical tag for any way a track, add-on or profile writes a
  language (`languageTag`: ISO 639-1, 639-2 B and T, 639-3, BCP 47, OpenSubtitles' own codes such as `pob`/`spl`/`zht`
  and two-letter `pb`/`ea`/`sx`, a name such as "English"), its language alone (`languageKey`: what preferences and
  the automatic pick compare) and its name in the app's language (`languageName`). Hermes and old TV engines have no
  `Intl.DisplayNames`, so nothing uses it: the codes CLDR replaces and the names in every app language come from CLDR itself,
  packed into `cldr.ts` (English) and `names/<language>.ts` (read by `loadLanguageNames` with the app's own texts) by `node scripts/languages.ts` (devDependencies `cldr-core`, `cldr-localenames-full`, pinned;
  run it after bumping them). Every engine shows the same names, and unit tests see what a phone shows. A tag keeps a
  script only when it is not the language's usual one (`zh-Hant`, `sr-Latn`) and a region only where it reads
  differently (`pt-BR`, `es-419`, `fr-CA`; `en-US` is `en`, `es-ES` is `es`); a region of Chinese says its script.
  Trap: two-letter prefixes are not codes (`ces` is Czech, `ce` Chechen), and some of OpenSubtitles' codes are other
  languages' ISO 639-3 codes: its table comes first.
- A trailer borrows the device's one video with `playback.lend`; `open` stops it and waits first. Other tabs: the slot.
- **Web and TV engine** (`packages/player/src/web/engine.ts`): the `<video>` element, the device's own player; an
  add-on (`mse.ts`: hls.js, mpegts.js) only where that `<video>` cannot take the format from a URL. Chosen before
  opening from static facts (the format, the build's `#web-extra`, `canPlayType`, MSE), never switched while a stream
  plays, never a second engine after a failure: a failure before data ends that open (`unsupported`, or `unknown`
  where the engine cannot tell why), and the Play walk decides what comes next, after the confirmed close. Before the first data `<video>` gives a
  refusal (403, 458), no answer, a page and a stream it cannot decode the same code 4 and events, and Chromium leaves
  the message empty for a stream from another origin (measured 17 Dec, Chromium 151): only a decode error or a message
  naming a codec is `unsupported`, the rest `unknown`. A link that does not say its format (`other`): where the
  add-on runs, its one `fetch` is the stream's first request (`firstAnswer`, read as on Android: `answerKind`); a
  playlist goes to hls.js as the answer to its first load, TS and FLV go on in mpegts.js on that same request, and
  DASH or other media fail as `unsupported` (no DASH player in a browser; `<video>` would need a second request).
  Without an add-on (webOS) a TV's `<video>` takes it. webOS: everything in LG's pipeline, no
  add-on, speed hidden (LG: rates other than 1.0 not supported). VIDAA: MPEG-TS in its own player where its
  `<video>` answers `video/mp2t` (its MSE shows no broadcast H.264 without IDR frames), HLS and the rest as the web. Samsung has its own engine (AVPlay, below). Web and VIDAA: hls.js and mpegts.js wherever MSE
  exists, `<video>` HLS only without MSE: a browser's own HLS hides the status and asks again around a refusal (WebKit,
  measured 11 Dec: after a 458 on a segment it asked every other variant, the refused segment each time; its zaps
  overlapped a segment request with the next playlist). A TV pipeline's live TS has no length and usually no `seekable` window:
  back and ahead are 0 there, and `full` comes only from `buffered`. `close()` stops the stream (attached or not) and confirms
  from the element it ran on: `readyState` 0 and `networkState` not loading right after `load()` (set synchronously by
  the load algorithm); if not, VIDAA's own release (`src = ""`, `load()`) and the check again. An element still loading
  stays unconfirmed at every later close, so the gate opens nothing until it lets go. Duration is sent at `loadedmetadata` too and tracks are read
  again at `canplay` (VIDAA's guide lists no `durationchange` and no track list events).
- "No transcoding" means no server does it: hls.js and mpegts.js repackage TS for MSE inside the browser (web, VIDAA).
- **Live controls** (the full-screen HUD): Restart is the programme on air through catch-up, else the channel opened
  again; Back to live seeks to the end of what the stream holds when that reaches the edge, else opens the channel
  again through `playChannel` (closed first, as every open). Over a past programme it always opens the channel.
- **Pausing live** keeps the one connection: the engine stops reading once it holds `LIVE_BUFFER_S` (30 s) ahead (web:
  hls.js's buffer, our mpegts.js loader waits on the socket's flow control and says `full`; mpv 48 MiB, Media3 its default, never reported; AVPlay has no
  such cap), and plays on from there. `behind` is the wall clock against the
  picture's since the first picture. A live seek goes only inside what the stream holds (`back`/`ahead`: hls.js's
  playlist window, mpegts.js's buffer, 60 s back; AVPlay's HLS DVR window, `GET_LIVE_DURATION`; mpv what it holds,
  128 MiB kept behind (`force-seekable`, `demuxer-cache-state`'s seekable ranges, sent twice a second: a live source
  refuses any other seek, measured with mpv on the mock's live TS, no low-level seek); Media3 a live HLS playlist's
  window only (a live TS cannot seek and would open again from its start); Vega 0), never a new request; mpegts.js's live sync (faster play to the edge) is off once
  the user pauses or goes back, through its private config (`liveConfig`, a unit test checks the seam).

**The system's own controls** (`playback.setNowPlaying`: the player screen's title, episode line and poster, and the
next and previous episode): the gate sends them with the playing state and the position (again only when it jumps;
the system moves it on at the speed) to `engine.system` (`EngineSystem`, apart from picture in picture: TV builds float
nothing but keep it); presses come back as `SystemCommand`. The system's bar dragged to a time comes back as that
time (`{ to }`), never a skip worked out from the position last sent, which is stale by however long it played since.
iPhone, iPad, Apple TV:
`NowPlaying` in `MpvPlayerModule.swift` (MPNowPlayingInfoCenter, MPRemoteCommandCenter: the lock screen, Control
Center, headphones); macOS: `FrameMac.mm` (Now Playing and the media keys; compiled with ARC); Windows and Linux: `NowPlaying.cpp`
(SMTC, MPRIS: its Position moves on at Rate between updates); a browser: its
media session (`web/browser.ts`, MediaMetadata). Android phones and tablets: a Media3 session over a player that only
mirrors the app's (`NowPlaying.kt` in the picture-in-picture module, with its media-style notification: the shade's
media controls, the lock screen, headphones; on Android TV its Now Playing), linked into TV builds for it.

**Volume** (`playback.volume`, the player's slide): on phones and tablets it is the device's media volume
(`native/volume.ts` over the `system-volume` module in `packages/player/native`: MPVolumeView's slider on iOS,
`AudioManager` `STREAM_MUSIC` on Android), followed while the player watches it (the hardware buttons
show the same level); the video stays at its full level. Elsewhere it is the video's own (`videoVolume` in
`gate.ts`), kept across opens; undefined where none can be set (iOS browsers, Node). TV builds link no
`system-volume` (`apps/native/app.config.ts`). Trap: a volume library that sets the audio session (Ambient, mixing
with others) would let the silent switch mute the video: the session is the player's (`.playback`, `.moviePlayback`: mpv
sets it, AVPlayer's view too), so the module never touches it (picture in picture only puts it back, below).
Where each platform stands: docs/platforms.md (The player's volume).

**Picture in picture** (`playback.pip`, `state().pip`; `pip` says how): a browser's own window, the desktop's window
turned small (Devices), and on phones and tablets the system's, which also floats by itself when the user leaves the
app while a stream plays (not paused), as other players do. The gate keeps the stream while it floats (hidden is not
closed), closes it when the window closes while the app is hidden, and keeps it when the user comes back from the window
(`watch(on, restored)`: no close and reopen). It tells the engine what the window needs (`EnginePip.update`: may it
float by itself, paused, a title of known length, a next episode) and turns the window's buttons into its own calls
(`command`: play, pause, skip ±10 s over a title, next episode). `native/pip.ts` maps both phone modules:

- **iPhone, iPad over AVPlayer** (`AvPlayerView.swift`'s `AvPip`): AVKit's own `AVPictureInPictureController` on the
  view's `AVPlayerLayer`. Its buttons act on AVPlayer directly (the view reports the change as paused or resumed), its
  skip interval is AVKit's, and over live `requiresLinearPlayback` hides the skips. The button asks only once the layer
  shows a picture and AVKit says possible (2 s, else why not); a floating stream does not close in the background, the
  window's ✕ there closes it natively.
- **iPhone, iPad over mpv** (`mpv-player/ios/Pip.swift`): AVKit floats only an `AVSampleBufferDisplayLayer` (iOS 15+), and a
  background app may not use the GPU, so mpv's MoltenVK output cannot be floated. While it floats, mpv switches its own
  video output at runtime to `vo=libmpv` with the software renderer (its render context made first; decoding becomes
  VideoToolbox with a copy back, `hwdec=videotoolbox,videotoolbox-copy`, or FFmpeg's): each frame is drawn by the CPU
  into a pixel buffer of the window's size (at most 1280 wide, `sw-fast`) and enqueued to display at once; back in the
  app `vo=gpu-next` returns and the render context is freed after it. Same file, same requests: mpv's runtime `vo`
  change seeks to where it is inside what it holds. `didEnterBackground` does not close a floating stream; the window's
  ✕ in the background closes it natively (JavaScript may be suspended). The system floats only a layer that displays
  a picture: the window's size is the picture's (AVKit's content size, the layer's video rect), and a start without one
  is refused with PGPegasusErrorDomain -1003 (SpringBoard logs "invalid preferredContentSize {0, 0}"; read in Pegasus's
  code), by the button and by leaving the app alike. AVKit's `isPictureInPicturePossible` does not wait for a picture (it
  says yes before the first one). So while a stream plays in the app the layer, under the Metal one, gets mpv's picture
  once a second (`screenshot-raw video bgra`, on mpv's queue, scaled to 960 wide with vImage) and at every pause and
  seek; the button waits for both `isPictureInPicturePossible` (KVO) and the layer's `readyForDisplay` (its notification;
  before iOS 17.4, a picture enqueued) and starts, or after 2 s says why not (`PipRefusal`: the device, the build's
  background mode, the audio session, the view off screen, no picture, the system's no, a failed start with its code;
  -1003 is "no picture"), and the player's toast shows it. The picture: in the foreground mpv's renderer draws it
  (`screenshot-sw=no`, mpv's default: the GPU, as the video), because the CPU path cannot read a VideoToolbox frame
  ("Input image format videotoolbox not supported by libswscale", seen on the Simulator with an HEVC Main 10 film) and an
  iPhone decodes nearly everything so: with the CPU path alone no picture ever reached the layer and
  the button said -1003. In the background (iOS refuses GPU work) and on the Simulator (its Metal driver crashes on
  `pl_tex_download`) only the CPU, which reads frames FFmpeg decoded itself. `UIBackgroundModes` audio
  (AVKit needs it). The audio session must be `.playback` without `.mixWithOthers`: mpv sets it so, but expo-video
  (trailers) sets `.mixWithOthers` whenever none of its players is heard, so the button and auto-float set it back to
  mpv's. No picture from the past (seen on an iPhone: older scenes at both ends): the window opens on a
  picture taken at the moment of the switch (at `willStart`, and by the button before it asks: AVKit flies the layer's
  picture out at once), never on the once-a-second one (except leaving the app with a VideoToolbox frame: no longer in
  the foreground, the CPU cannot read it, so the window opens on the last in-app picture, up to 1 s old); mpv's `vo`
  change then rebuilds the decoder and seeks exactly where it is (hr-seek: the frames before are decoded unseen), so the
  window goes on from there. While it floats the Metal layer is hidden: it holds its last picture from before the window
  (seen: 12 s old on return), so the app, opened again from its icon, shows AVKit's "playing in picture in picture" on
  the frames' layer, as AVKit's own players. Back from the window, `Pip.still` (a layer over the Metal one) shows the
  window's last frames until gpu-next's first picture is on screen: mpv's playback restart after the switch back (sent
  while that picture is being drawn, not yet shown: seen as one black frame) and the drawable's presented handler
  (`Canvas.whenDrawn`; the Simulator's SDK has none: three drawables later). Nothing renders more than before: the
  `still` shows the frames' own pixel buffers. Traps: freeing the render context while mpv uses it disables video; every
  render call on one queue; the switch back waits for mpv's core (never on the main thread); no GPU read back in the
  background or on the Simulator; never ask AVKit to start before the layer displays a picture; not the frames' layer as
  the cover (AVKit draws its placeholder on it until the window has gone).
- **Android** (`native/picture-in-picture`, phone builds only): the module owns the activity's parameters (the
  video's shape, `setAutoEnterEnabled` on 12+, `onUserLeaveHint` before, RemoteActions: 10 s back, play/pause, 10 s
  forward, next, the first ones kept when the system shows fewer); react-native-video moves its picture over the
  activity while it floats and keeps playing past `onPause`. Its own parameter updates are patched out
  (`patches/react-native-video@6.19.3.patch`): they would set play/pause only and auto-enter off. The activity has
  `supportsPictureInPicture` and `smallestScreenSize` in its configChanges (`app.config.ts`): floating must not
  recreate it. Closed with its ✕, the activity is CREATED when the mode ends; brought back, it is STARTED.

**Trailers** come from the catalog as YouTube ids. On the title page the Trailer action plays one full screen
with sound over the page, and Back closes it with the focus still on Trailer; with Settings › Trailers on, a muted
preview plays in the media box after 2 s of rest. One `<Trailer>` at a time. Only the bare picture shows, never
YouTube's chrome, and nothing opens YouTube. Phones, tablets and TV builds take the stream from InnerTube
(`native/youtube.ts`: a guest session's visitor id, then the visionOS, iOS and Quest clients, one request at a
time) and play it cropped in the device's player (`native/clip.*.ts`); on failure the art stays. Store builds
(`MONKTV_TRAILER_EMBED=1`) leave `native/youtube.ts` out and use YouTube's embedded player in a WebView. The web and
VIDAA use YouTube's player framed so its chrome lies outside the box (`embedFrame`). Tizen, webOS and desktop run from
`file://`, which YouTube refuses: art only. The client versions go stale: update them to the current YouTube apps'
versions.

**Downloads** (`play/downloads.ts` in the app: the queue; `Downloads` in the player's `types.ts`: what writes the
file, one per platform). A download counts as a stream, so the queue is part of the one-connection rule: `play/` calls
`hold()` and waits for it (the writer's `stop()` answers once its connection is closed) before any stream opens, and
`release()` when the player closes; a saved file opens through the same `playback.open` with `saved`, which needs no
network, takes no tab slot and leaves the download running. A download asks for its link as Play does (after a sync has
stopped, with the account check) and goes to another file only when one is not there or is no file. What a server that
did not answer stopped is asked for again after 30 s, then less often, and at once when the network changes. Screens
read it through `shell/downloads.tsx` (`sumDownloads`: a title's files as one; the words for each state) and
`useDownloading` (whether anything downloads: the menu's dot, `Tab.dot` on the system's bar).

- Writers go on from the byte reached (`Range`), send a panel one redirect per file as films do, and never take a
  playlist or a page for a film. A file counts as whole only when its length says so.
- iPhone and iPad (`mpv-player/ios/Downloads.swift`): a background `URLSession`, one for any network and one for
  Wi-Fi: iOS goes on with the app suspended and starts it to say it is done. Its own resume data needs an ETag or a
  Last-Modified from the server (Apple's rule), which most panels do not send: a file over http without them is asked
  for in 64 MB pieces, all handed to the system at once, one connection per host, and joined at the end; a stop loses
  the piece that was coming. A server without ranges, or one over https (HTTP/2 would open the pieces together), starts
  over. Files in Application Support, out of backups. Between two files the app has to run, to ask for the next link:
  the queue says how many are left (`Downloads.left`), and from iOS 26 the system lets the app run until none is
  (`BGContinuedProcessingTask`, whose Live Activity shows them). What starts meanwhile in the background goes in a
  session of the app's own, as the system's would put it off; when that time ends, it goes on in the system's from the
  byte reached.
- Android (`stream-connections/…/Downloads.kt`): OkHttp in a `dataSync` foreground service with its notification. A
  headless task runs as long as the service: without one React Native stops JavaScript's timers while the app is not on
  screen, and the queue would end with its first file.
- Desktop (`apps/desktop/src/Downloads.cpp`): Qt's network in the shell, over the web channel's `downloads`; mpv opens
  the file itself, and only files in that folder.
- Browser (`web/downloads.ts`): the page's `fetch` into its private storage (OPFS) in 32 MB parts, played as one Blob;
  only while the page is open, and only from a server that lets pages read it (CORS). The web app itself opens offline
  through its service worker (`apps/web/src/service-worker.ts`), which keeps the build's own files and nothing else.
- Samsung (`tizen/downloads.ts`): the set's own downloader, `tizen.download`, into the app's folder.
- The page of a kept title (`state/saved.ts`: its detail, the seasons with a kept episode, the art as data URLs) and
  its subtitles are in the app's store, written when the download is asked for.

## Data and flows

- **Sources**: one ordered list in kv; the app never sees a credential
  (`platform.secrets`) but in the form of a source's link and sign-in, filled with what is saved (`sourceInput`) and
  gone with the page, and no source request is
  kept in the HTTP cache or sends a Referer (`core/http.ts`: any URL may carry a login). What each gives
  (`SourceEntry.offers`: set by the probe, filled once at load for older entries) splits it, never its kind: those with
  video are the Play order (`sources.enabled()`: Play, Live TV, Search), the rest are Extras (subtitles, Home rows);
  `withAddons()` adds the subtitle extras and the built-ins. Adding never fetches a link
  that may be a stream. Each source syncs every 24 h (a failure after 1 h); at start one that synced before waits 6 min,
  so stored lists show and the start stays light. A sync runs while nothing plays and Play is not working (between
  two candidates, or asking about the stream limit, the video says nothing plays, but Play's next open would wait for
  that sync: `setPlayWorking`); one in a worker (below) also beside a video that has played or paused for 30 s (a
  Refresh at once), never while a stream opens, and a stall stops it and keeps syncs away from the video for an hour
  (`state/sources.ts`). Memory guard: such a sync leaves a mark in kv
  (`app:sync:beside`) until it settles; a mark found at load counts a run that died in it, and after two in a row the
  device syncs only while nothing plays until the app's version changes. Sync uses streaming parsers that yield:
  bodies in chunks of at most 16 KB, JSON lists cut into items for the native `JSON.parse`
  (Stalker's `get_all_channels` too, inside `js.data`: no size cap), lists and guide stored in pages of ~1000 rows
  (`kvSetRows`) into the slot not in use, switched last; where storage refuses a page for room (a TV engine's few MB),
  the previous list goes and the list is stored once. Browsers store values from 8 KB gzipped (`dom/storage.ts`:
  CompressionStream, else fflate, loaded only on engines without it: webOS 3–5, Chromium 68). A sync first drops what memory holds of the old lists; each
  list is stored as soon as it has downloaded and then emptied (`Save`), so the next one downloads without it, and the
  guide gets only the channels' guide ids, shifts and catch-up days (`GuideChannels`). Text parsers copy what they keep
  (`own`): engines share a substring with the piece it was cut from, so kept names would hold the whole body. The
  M3U parser resolves ids at the end from parallel arrays (a repeat is known only then). The XMLTV ingest keeps a
  channel's programmes as parallel arrays (`Progs`) with each title and description once, and drops them as the
  channel's block is made.
- **Sync worker** (`@monktv/sources/thread`; `apps/web` installs it in every build, not under the dev server, whose
  worker would get the page's platform): `setSyncWorker(start)` runs each `Source.sync` in a fresh worker (`serveSync`
  there, on `@monktv/platform/worker`: no DOM), terminated at the sync's end, the only way a TV gives its memory back.
  `sync()` keeps its slots, so `ready()`, `removeSource` and a second sync wait for the worker as for an in-page run.
  The page keeps what both must share: the lane of each server, its spacing and the refusals (`Lane`: the worker borrows
  turns and reports 401/403/429/503), the key manifest (`record`: the worker's names go to the page, so a wipe finds
  them all) and its memory (each step the worker reports drops what it replaced, `synced`, and with each list the M3U
  seal table). The worker posts `end` after its sync settled, so every turn is free by then; an abort it does not answer
  within 1 s (`STOP_MS`) terminates it. It first reads back a value the page stored once (the same storage; once, so
  a full store refuses no write before a sync frees room). One that cannot start, is not ready in 15 s, sees other
  storage, whose page cannot store that value, or fails for a reason that is not the server's moves syncs to the page
  for the rest of the run (`syncPlace()`: `'worker'`, `'page'`, undefined where there is no worker) and rejects with an
  AbortError, which the app takes as a move: that source is due again, in the page. On a page that is not http(s)
  (file://) a worker may not reach other origins where its page may, and a browser says `blocked-here` of that and of
  a server that is down alike, and only the page trying the same server right after tells which: a worker that ends
  so before any server answered it makes that source's next sync a trial (`syncPlace(id)` says `'page'`) and rejects
  with an AbortError, so the app runs the trial under the page's rules, only while nothing plays. In the trial the
  worker tries again (one that reaches a server stays: the server was down), then, if it still reaches none, the page
  at once: a page that gets further (a list, or another failure) moves syncs to the page, one that fails as an outage
  (`blocked-here`, `unreachable`) gives the server's failure and the worker stays, and a trial stopped stays the next
  sync. Every sync in the page, a trial too, starts only while nothing plays.
  What crosses holds no credential: the entry, an origin, a status, a name, a step, progress, a SourceError's fixed
  text.
- **Guide status** (`GuideStatus`, kv `guideStatus`, kinds with `setGuide`): each sync records where the guide links
  came from (`ListKind.lists` gives `GuideLinks`: the user's, the panel's xmltv.php, the playlist's url-tvg, or none),
  whether the source has one of its own, why its links gave nothing (the first link's reason: HTTP status, timeout,
  not XMLTV, no programmes, other channels' ids, only past ones), and of the guide in use the channels with programmes
  of all, the day most of them reach and when it was stored. A failure keeps the earlier guide and its numbers. Never a
  link. The source page, its row ("No guide") and TV's empty guide read it.
- **Sync progress** (`core/progress.ts`, with counts): `Source.sync(signal, progress)`
  hears at most 4 times a second the list at work, downloading or storing, items found (channels, films, series,
  playlist entries, programmes) or rows stored of their total, bytes received and a share of the whole that never goes
  back. Each kind gives its stages with a weight (`ListKind.plan`); inside a stage the share moves only by what is known
  (rows of their total, bytes of a trusted length, categories or guide links done; with no length, items of what the
  last sync found, `syncCounts`, at most 95 %). Content-Length counts the bytes
  sent: it is trusted only when the answer shows no Content-Encoding (a browser hides that header cross-origin, so
  there only for a gzip file, seen by its first bytes), and dropped once more bytes arrive. The app keeps the latest in
  `sources` state (`progress`, of `syncing`); only `ui/SyncProgress.tsx`'s line reads it, so no list re-renders.
- **Live without the lists in memory** (for lists past 10,000 channels): beside a source's channel pages
  the sync stores a header built from the pages as they are written (`core/channels.ts`: category names, per category
  and adult flag the count, catch-up count, first position and common provider tag; runs of positions by category; runs
  of numbers; an index of ids, 12 bytes a channel, read when Favourites, Recent or a search need it and dropped after 3
  min unused). `Source.channels` gives a `ChannelList`: the header in memory, the channels read a page at a time (2
  pages of 1000 kept, and the last 256 channels read one by one, so Favourites and Recent stay readable without their
  pages). Live builds its rail, counts, hidden, locked and adult rules from the header, and a list of rows (`Rows` in
  `live/model.ts`: runs of positions, or the positions of Favourites and Recent found by id) reads the rows it shows;
  virtual lists get positions and each cell reads its row (blank until read); during a scroll the list reads ahead the
  page of the row it heads for (`Rows.prefetch` on RowList's `onAhead`: its speed × 1 s past the view, at most 200 rows,
  so never two pages away). Number entry and CH± use the same runs.
  Channel search scans folded names kept until a minute after the last search. A list stored before headers gets one
  built from its pages once. The guide is read the same way (`PagedGuide`: its channels' index in memory, 2 pages of
  programmes kept and the schedules of the last 128 channels read (twice the rows a list draws), kept apart from their
  pages; `Guide.load` reads a channel's page; `nowNext`/`window` answer undefined until then); its search reads every
  page once and keeps the window's programmes with folded titles a minute after the last search.
  Descriptions are text pages apart (`guideText`, ~32k characters each, a text once per page), and `Guide.description`
  reads the one page a programme needs (4 kept), once the keys rest. A guide stored before them keeps its descriptions
  inline until the next sync; one stored before its page starts finds them by reading it once.
- **Live lists** (`ui/RowList.tsx`, `ui/rowWindow.ts`): the guide grid, the phone list and the player's channel list
  are our own virtual list of rows of one height, not LegendList. Row i sits at i × height in a content as tall as
  every row; only the rows in view are drawn, with 2 rows of margin, by blocks of 8 (one render per block scrolled),
  the focused row's neighbours, and up to a viewport more on the side a fling is heading (its speed × 150 ms), drawn
  in idle time: a scroll frame draws only rows in view not drawn yet. Cells are recycled: a fixed
  pool keyed by position % pool, so a scroll gives cells other positions instead
  of mounting rows; a recycled cell's focus key follows its position (`useRowFocusable`: norigin's hook registers a
  component once, under its first key). Nothing is kept per row, so the list's memory is the same at row 0, after 20,000 rows or after a jump to 99,999, and a jump
  is one scroll. A reveal glides 3 rows or fewer, else jumps. Trap: LegendList keeps a key, a position and sizes for
  every item it was ever given (300k channels held ~45 MB; fed a growing prefix or a trimmed window, it still grows,
  since its size caches keep every key). The content is count × height tall (as LegendList's was): Chromium caps an
  element near 33.5M px, about 520k rows of the guide and 300k of the player's list at 1080p.
- **Candidate order and info** (`sources/src/core/media.ts`): each kind's `find` returns its candidates `best` first
  (sure, not a download first, not a torrent no one seeds, the user's audio language: `setAudioLanguages`, from the
  player's preferences; then resolution, release, ready, seeders, size, provider order, inside an add-on too; an
  aggregator add-on keeps its own) and
  `described` with `MediaInfo` read from the name and the source's metadata, its `tags` the chips in one fixed
  order. Xtream asks `get_vod_info` for the films `find` matched (at most 6, 4 s in all, `memoRecent` per title) before
  ordering them: the only kind whose order needs a request, made only for the title asked (Play or the Sources sheet),
  never while scrolling; episodes take theirs from the `get_series_info` already fetched (cached with `v: 2`).
- **Play walk**: `findAll` gives candidates grouped by source in user order. Play tries sure, supported candidates in
  order (`play/pick.ts` `playOrder`, shared with the Sources sheet: in a source, the last used, its release family, then
  the source's order, a format the device only may play, `support` 'maybe', after the rest), only those within
  Settings › Playback's automatic-pick limits and not hidden by its quality filters (`withinLimits`, `hiderOf`; none
  left: `limits`):
  `not-found` or `unsupported` → next candidate, `network` → next source, `refused`, `unknown` (maybe a refusal),
  `busy`, `in-use`, `offline` → stop and tell the user. From a source with a stream limit (`Source.limited`) a
  `refused` says the account may be in use (`refused-shared`); an `unknown` says both, the format this device may not
  play first (`unknown-shared`); `unsupported` never names the account. Never "not found" for a source that could not search; say which. A candidate is
  sure with the same TMDB id and title or year (titles from every TMDB translation). A list source keeps no film or series
  list in memory: `find` and `stream` use an index of row places by TMDB id, title and key (8 bytes a row; the sync builds it
  while it writes the list and stores it as `<list>Index`, rebuilt from the pages only when missing or of another
  generation; kept in memory until a sync replaces the list) and read only the pages holding the rows they need.
  `has` answers from that index alone (no page, no request): whether the list holds the title's TMDB id or one of its
  names; undefined while nothing is stored. Kinds that can tell only over the network have `lookup` instead: an
  add-on's list of streams (a series by its first episode), a media server's items; one request, metadata only.
- **Card notes** (`ui/Poster.tsx` `TitleNote`): a release still to come is the catalog's day (`Title.released`, from
  the list answers: TMDB's release or first air date, Cinemeta's `released`) after the device's (`upcomingDate`).
  "No source" comes from `state/available.ts`, for the enabled sources that may give the type: every mounted card asks
  `Source.has` (batched in one idle moment once the keys rest); the title the user rests on (a TV card focused at
  rest, a held card's menu, the title page) also asks `Source.lookup` of the others, with the catalog's detail (a list
  title has no IMDb id), cancelled when the focus moves. Unknown (no note) while a source cannot say, with no source
  or before a first sync. Answers are forgotten when the sources, a sync or the adult setting change.
- **Hide unavailable** (Settings › Sources, per profile, off by default; `state/available.ts` `useAvailable`; where it
  applies: docs/design.md › Hide unavailable): catalog lists leave out the titles the device knows none of the sources
  has, as data before they render: a list asks `Source.has` about every title it holds (not only the cards drawn), at
  once in one batch, and shows once they are known (the skeleton meanwhile); `shownTitles` keeps each list's answer by
  the list, so a render costs nothing per card. Unknown stays (an add-on, a server, no source, before a first sync);
  `lookupHas` (the network, the title rested on) never hides, so no card leaves the focus or the finger. A list that
  grew from one already answered (a page joined it: the same titles first) shows what it knew while its new page is
  asked; any other list (another row, a new search) keeps its skeleton until every title is known, even when its first
  ones are, so Search ranks once and a visit's heroes come from the whole page; when the answers are forgotten
  (`availability.gen`) a list shows its old answer until the new one is known. Off, every list is the same object as
  before. Lists of the user's own (Library, Watchlist row, Continue watching) are never filtered. One mechanism,
  applied as data where each screen reads its lists: `useRowPages().get` (Movies, Series, View all, Search's Discover
  rows and grid), Home's rows and heroes (`shownList` over its row data; a row it leaves empty keeps its data, as
  `onlyRows` keeps every row Home holds, drawn or not, so it stays hidden and never comes back as a skeleton), and
  `shown` on Search's results, a person's, a service's and the title page's titles; a visit's heroes picked before the
  setting was on are filtered too.
- **Profiles** (`state/profiles.ts`, kv `app:profiles`, device only, up to 6): everything is per profile (progress,
  Watchlist, lists, searches, settings via `settingsKey`, own sources) except global sources (an entry with no
  `owner`; each profile keeps its order in `app:sources:order`). Profile `main` keeps the single user's keys; others use
  `<key>:<id>`. A new device or profile starts with its first run (`screens/settings/Setup.tsx`): `Profile.setup` is
  the step it is on (`'name' | 'avatar' | 'list'`; a kids profile has no List, `stepsOf`), kept at each change, forward
  and back, and absent once done (`finishSetup`); a stored `true` of before resumes on List once named, else on Name.
  A new device's one profile (`main`, `draftOf([])`) is kept at once. Add profile (`startProfile(from)`, one at a time:
  nothing while a draft loads or is in use) adds a draft (`draftOf`: no name, a free colour, another avatar) and
  switches to it, so the draft is the profile in use and a
  source added on its List is its own; Back on its Name (`cancelProfile`) switches back to the one before and removes
  the draft with its keys; where Add was pressed on "Who's watching?", the picker comes back in the same update as the
  one before (`use(id, picking)`), so its Home never draws, nor skips its PIN (memory only: `adding`).
  At start a profile left unnamed beside others (the app closed on its Name step) is dropped with its keys
  (`load`), and the first profile takes its place if it was in use. The first run is a page of Settings without the
  menu (`page: 'setup'`), shown by the shell while the profile in use has a step, as the root of its section (Home's
  root where Settings is a page of Home's), so Back on its first step is the root's; `nav.restart()` starts Home from
  Home whatever its root was. Its List step is the kind chooser's lines (`KindList`): a form pushed from there comes
  back to List, and one more source than when it was pushed (`Saved.had`) ends the first run before List draws again.
  Its end resets the stack to Home and hands over through the shell's `SetupHandoff` (`setupHandoff` in
  `shell/screen.ts`: the monk's place in the window, measured as each step lays out).
  Earlier builds' accounts elsewhere (kv `app:accounts<scope>`, their tokens in secrets) are deleted at start
  (`dropOldAccounts`).
  - **Avatars** (the drawings our own): a profile shows its photo, else one of the 18 brush
    avatars (`Profile.avatar`, an id of `AVATAR_IDS`; `ui/avatars/`: SVG files and the path data `AvatarArt` draws with
    react-native-svg, both written by `scripts/avatars.ts`), else its initial on its colour. A stored avatar that is not
    one of today's ids is dropped at load (`migrateProfile`). One chooser
    (`AvatarRows`, `shell/Avatar.tsx`): a sideways row per category, then Yours (the initial, the photo: Photo picks one
    each time, `askPhoto`), in the first run's Avatar step (each choice saved at once) and in the edit dialog
    (`ProfileDialog`: preview, rows, Save); no dialog makes a profile. `chooseAvatar` writes a choice. A photo shows over the avatar, which it leaves as it was; any other choice
    removes the photo. `platform.pickPhoto` (docs/platforms.md) gives the centre square at 256 px as a JPEG data
    URL (`squareCrop`; native decodes a camera photo at twice that at most), kept in kv `app:photo:<id>`;
    `Profile.photo` is when it was chosen, and the profiles on screen keep their photo (6 at most).
- **User state** is keyed by title or episode (`tmdb:movie:603`, `tmdb:tv:1399:2:5`) or channel (`live:<source>:<id>`),
  with a small title snapshot so Home renders without catalog requests. A watched episode keeps the one after it
  (`next`), looked up once; Continue watching shows it once its air date has come, and the player offers none before it.
  Continue watching and the title page's Play name the same episode by one rule (`goesOn`; specials are outside the
  series' order). A tab where nothing changed writes nothing, and reads the storage again when it shows: another tab may
  have saved more. A watched film has a tick on its
  cards (Home, Library; Search and the grids also tick a started series).
- **Stremio add-ons**: a manifest is taken by what it offers (streams, subtitles, catalogs). OpenSubtitles v3 is built
  in. Subtitles of every add-on that has them are asked as a title starts; every file is kept, each says the add-on
  that gave it (`Subtitle.from`), and the user's languages come first (`orderSubtitles`; the Subtitles panel groups
  them by language, `screens/player/tracks.ts`; Only my languages, `Settings.subtitleFilter`, keeps the profile's
  `textLanguages` there: `mySubtitles`, all when none matches). The player picks the first of `textLanguages` the stream
  has, so a second one (Settings' Second subtitle language) is the fallback; with Show both at once
  (`Settings.bothSubtitles`, `Preferences.both`) the gate also shows the other one as a second line
  (`Playback.selectText2`, `PlaybackState.text2Id`) among the tracks `secondAllowed` lets beside the first.
  `Controls.secondText`: mpv 'all' (`secondary-sid`); the web 'one-own' (hls.js shows one of its own); Media3,
  Vega, AVPlay and AVPlayer 'one-own' (one own track, any files). What OpenSubtitles says a file was made for
  (`subtitleFileName`, else `movieReleaseName`; `fpsMilli`; SDH in the name) is kept as `Subtitle.release`, `fps`,
  `sdh`; its `m` and `g` are not (undocumented: every answer seen has `m: "i"`, `g` a small number). Once a candidate is
  chosen, `timedFirst` puts each language's versions timed to its release first (`releaseFit` of `core/media.ts`, from
  the candidate's label and details: never a probe) and marks the best `matches`; the player's automatic pick takes a
  language's first. One that needs a
  configuration is added off; its row has Set up (its configure page: opened on touch, a QR code on TV), and the link
  that page gives replaces it in place (`add(…, replaceId)`) and turns it on. Update reads the manifest again
  (`Source.update`). None of these opens a stream. Their lists are Home rows "{list} · {add-on}" (`home/addons.ts`,
  IMDb titles), after the built-in rows until moved; hidden like the built-in rows.
- **Add-on links and headers**: a stream plays its `url`, else an `externalUrl` that names a media file (that field is
  meant for a browser and is mostly a page); links to GitHub, where some add-ons point to explain something, are pages
  and are not listed. Request headers are read from `proxyHeaders.request` (the protocol's place, which wins), and
  from `headers` beside the link or in `behaviorHints`, where some add-ons write them. One that cannot be sent as
  written (not a token, or a value outside printable ASCII, which OkHttp refuses) is left out alone: the stream stays.
- **Which id an add-on is asked by** (`videoId` in sources/stremio): the first its stream resource takes, by its
  `idPrefixes`, of the title's IMDb id (also when it lists none: the protocol's own), TMDB id (`tmdb:<id>[:s:e]`) and
  Kitsu id (`kitsu:<id>[:episode]`), under the title's type or else `anime`. Kitsu ids come from the public anime id
  map (arm.haglund.dev: a series by its TMDB id, each entry with its TMDB season; a film by its IMDb id) and, for a
  season split in parts, Kitsu's episode counts; an entry numbered from the first episode takes the episode's number
  across seasons (`TitleQuery.absolute`, from the details' season sizes). Asked only for such an add-on, kept for the
  session, public ids only.
- **Add-ons' own titles**: an add-on list of any type (channels, live TV, anime…) shows, beside its IMDb titles, the
  ones it gives a page of (`meta` resource); they are `addon:<source>:<type>:<id>` in the app, and
  state/addon-titles.ts answers `title`/`episodes` for them from `Source.meta` (videos numbered: the add-on's seasons,
  else one season oldest first), every other id going to the catalog. Play asks the add-on whose list gave the title,
  and any other whose stream resource takes its type and id prefix, by the title's id or the episode's video id. A
  list that takes a search is asked by Search ("From add-ons": only their own titles, as the IMDb ones are the
  catalog's).
- **Add-ons' live TV**: an add-on's `tv` lists are its channels (`Source.channels`: a list in memory, read once a
  session, a category per list, ids `ch:tv/<id>`); a channel plays the add-on's first stream, marked live.
- **Subtitles by the file's hash**: an add-on stream's `behaviorHints.videoHash` (with `videoSize`) is the candidate's
  `videoHash`. When it plays, the subtitle add-ons are asked again with it (`TitleQuery.video`, the protocol's
  `videoHash=…&videoSize=…` extra) beside the first ask; a file OpenSubtitles found by the hash (`m: 'h'`) is `exact`
  and comes first in its language. The app never computes a hash: that would read the stream (pillar 2).
- **A download service's state** is read from the add-on's own words: `behaviorHints.cached` or a ready mark in the
  name ([RD+], ⚡) is `ready` (first of its quality); [RD download], ⏳ or "uncached" is `waits` (last, never picked by
  Play's walk); 👤 / "Seeders:" on a torrent is `seeders`.
- **Community add-ons** (`communityAddons`): Stremio's public list of them (the Cinemeta host's
  `addon_catalog/all/community.json`), one request a session, adult ones out; a pick opens the add form filled.
- **The same add-on again**: an entry keeps its manifest id as `key` (not a credential). A new link whose key one of
  the profile's entries has comes back from `addSource` as `{ twin }` before anything is saved; Replace adds it again
  with that entry's id (`replaceId`: place, name, rows and settings stay), Keep both without the check.
- **Torrents** (`sources/stremio/torrent.ts`) play through the user's own TorrServer (Settings › Sources, off until
  its address is set; `setTorrServer`): without it torrent rows are not listed. An infoHash (with its trackers and
  file name), a magnet or a `.torrent` link becomes the link TorrServer takes; Play asks `/stream?m3u&link=…` (up to
  60 s, as peers are found) and plays the file at the add-on's `fileIdx`, else the first video that is not a sample.
  When that fails, `/echo` tells `torrserver` (not answering: points to Settings) from `no-peers` (Play tries the next
  candidate). An https page cannot reach an http TorrServer, and says so. TorrServer is the user's program, not ours.
- **YouTube videos** from add-ons (a `ytId`, or a youtube.com / youtu.be link, which is a page, not a stream) are rows
  tagged YouTube where the player has `youtube` (`setYouTube`): the trailers' stream request (`native/youtube.ts`),
  asked only on Play, its HLS or MP4 marked `unlimited` (YouTube counts no connections: AVPlayer plays it on Apple). Elsewhere the rows are not listed (docs/platforms.md ›
  YouTube). No stream from YouTube is `not-found`: Play tries the next candidate.
- **People**: the cast row starts with the director; a person TMDB knows opens `person` (one request:
  `person/{id}` with `combined_credits,translations`): a portrait 2:3 on wide screens (square on phones), what they
  are known for (`known_for_department`, the word by gender), born and age, the biography's first sentence in text
  colour; its titles open their page. Cinemeta knows names only: not
  pressable. Search shows, after the titles, a row per person the query names (3 at most, what each is known for), from
  the same `search/multi` answer (`Catalog.searchPeople`); one TMDB names no titles for is asked for by `person` (2 s at
  most) and added when it answers.
- **Sport** (`screens/sports`, data in `@monktv/catalog`'s `sports.ts`): ESPN's public API
  (`site.api.espn.com/apis/site/v2/sports/…`, no key, CORS open even to `Origin: null`, so every build asks it from the
  device; never cached; `docs/platforms.md` has its traps). `readScoreboard` makes a row of a game (two sides), of each
  session of a race weekend, of a tennis match that matters, of a fight card or of a golf tournament.
  - **Days** (`model.ts` `sportDay`, `dayWindow`, `inDay`): a sport day is a local midnight and goes from 6 to 6; ESPN's
    are New York's, so `espnDays` names the one or two that hold it (one in central Europe, two in the UK and the US).
  - **What is asked** (`data.ts` `round`): all of football in one answer (`soccer/all`) when a day opens and every 30
    minutes while it is today; between two, by its own path, a competition with a game on or starting within 10 minutes
    every 30 s, one with games to finish every 5 minutes, any other every 30. Tennis and golf (MBs a tournament) apart,
    never waited for; a Slam's men's answer holds the women's matches, and both answers hold any other combined
    tournament (`eventsOf` keeps each match once). Football's one answer failing, its competitions are asked one by one
    (the one answer again after 30 minutes); those failing too, the list ends with why and Try again. Another day is
    asked when opened, again after 30 minutes. One loop serves every screen that shows today, while one is on top and
    the app in view; what an interrupted round had received is kept (it will not be asked again soon).
  - **Channels** (`channels.ts` `useChannels`): `channelsFor` searches the guides (`programmeHits`, Search's programme
    search over the day's window, so every search reads the stored guides once) with a side's names (`sideNames`:
    ESPN's, its short one, Italian names) and keeps the titles that also name the other side, around the start, no
    replay (`Guide.search`'s `keep`, applied before its limit, so a crowded name such as "Inter" still finds the game);
    channels of hidden and locked categories take no place in that limit either (`programmeHits` asks for more);
    a race or a tournament by its competition's words. One event after another, what plays first; what was found is kept
    per event until its guide syncs, the categories shown change (hidden, locked, opened with the PIN, another profile;
    what was found is shown meanwhile without the channels now shut) or it ends (then only the channels whose archive
    has it, again every hour for a few hours: a game's programme ends after it). `onIt` says whether a channel shows
    the game already: OK plays only then. The rows show at once and the channels fill in; the order follows only a
    whole search, and the focus follows its event, not its place.
  - **Chips** (`index.tsx`): all, what plays now or one sport, then one competition of it (the only one is taken as
    chosen); what plays filters only while something does, so it never empties the list. A competition with no game that day asks `Sports.nextStart`: its
    calendar of days, or, where ESPN lists rounds or races, month by month (the only range it takes).
  - **A competition's page** (`league.tsx`): `Sports.standings`, asked when it opens (`League.table`: who has one). ESPN
    ranks nobody in American sports: their order is `playoffSeed`.
  - **Teams and competitions**: `settings.leagues` holds the catalog's ids, `settings.teams` team keys (`soccer/110`: football's ids are the same in every competition; else
    `basketball/nba/13`); `useNext` asks a followed football team's calendar once a day.
  - **The game's page** (`match.tsx`, its parts in `Blocks.tsx`) reads `Sports.match` for football only (ESPN's summary,
    ~400 KB, asked on open and every minute while the game plays); the others' numbers are in the day's answer. A part
    is one stop of the remote (`Stop`: focus and no press), in pieces when taller than most of the screen. `spots`
    places a line-up: the keeper at the goal, the others in the formation's lines by how far up their position plays.
  - Home's Sport row (an own row, off until turned on: `rowHidden`) uses the same day and channels, searched once its keys rest. Both start
    the live data (`startLive`) themselves: the guides are not loaded until something needs them.
  - The mock serves these answers around the real clock (`tests/iptv-mock`, `espnEvents`); its guide airs the live game,
    and last evening's cup game on a channel with an archive.
- **Movies and Series** (`screens/browse`): the filter chips, and while none is set
  (`filtersSet`) a featured title of the type (Home's billboard; none in the Cards layout; the hero and the windowed
  rows are Home's hooks, `home/page.ts`), then a finite set of rows, one page each (TMDB: Trending, Popular, New
  releases or Airing, Top rated, six genres as discover rows; Cinemeta: its lists and six genre rows), each ending in
  View all. Any filter or sort set: the same page is one endless grid of `discoverRow` (`GridArea`), and Clear brings
  the rows back. View all opens a row's whole list (`params.grid`, `Grid.tsx`: `row`, or a filtered row's `sort` and
  `genre`; no chips). Each page keeps its filters in its nav entry; Cinemeta has no filters. A phone's Browse (`browse` without `type`) stacks both pages in one place (`ui/WordSwitch`'s
  `WordPage`: each mounted once shown and kept, the hidden one see-through and untouchable, so it keeps its scroll; its
  own focus and test ids `browse-movie-*` / `browse-series-*`) under one `WordSwitch` (`browse-to-movie` /
  `browse-to-series`) on a band of page colour; the rows' billboard runs under the band, a grid starts below it
  (`room`). Only the words switch: a sideways swipe stays the rows' and the billboard pager's. The nav entry
  keeps the side and both places; the side saved is the one that leaves (only the side shown can be touched).
- **Discover filters**: one model (`browse/model.ts` `Filters`: sort, genres AND/OR, score range and vote
  floor, decade or year, age rating, original language, Hide watched) and one chip row with its dialogs
  (`browse/Filters.tsx`), in Search and the Movies / Series pages. The sort is optional: unset, TMDB's popularity and
  the rows; any explicit choice (Popular too) is a filter, though Popular shares the unset list's id. `filterDef` → `RowDef` 'discover' → `discoverQuery`
  (TMDB discover: titles out by today, 50 votes unless chosen; anime is series with TMDB's animation genre and "anime"
  keyword; genres remapped between films and series). Age ratings are films only, by the catalog's country (`CERTS`).
  Hide watched (films watched, series started: `watchedIds`) filters after loading; with it, or Hide unavailable,
  a grid pages until it shows something new (Hide watched) or a view's worth (`posterGrid` `fill`, Hide
  unavailable) and waits for Load more after 5 pages in a row that show nothing (`useGridList`, `scanStep`);
  `useRowPages` gives every list as it shows (`listGone`: nothing left to show). Grids page to TMDB's 500th page; a
  failed page keeps the titles and ends with Retry. A row and its grid share one id, so the kept first page shows at
  once.
- **Search** (`screens/search`): the field empty, recent searches (kept once a query found something, on
  submit or when a result opens: `createRecentRule`), the filter chips and five Discover rows of the chosen type, which
  give way to the filtered grid once a filter or sort is set (as Browse). A query hides the chips and keeps
  them for when the field is empty again. A query (260 ms of rest, one letter on) shows rows: Top results
  (eight tiers, Italian articles too: `rankTitles`), Movies and Series (only when it finds both), people, and the sources' channels,
  programmes on now and later, categories (channels first when one is a sure hit). Add-on catalog search is not
  merged: `sources/stremio` keeps only catalogs that need no extra. It is the app's only search: no page has its own.
- **Search's scope** (`shell/scope.ts`): a phone's pull-down starts Search scoped to the page pulled, as a chip under
  the field (`scope`, `cat`, `catName` params; never `type`, which names a stack); Search's button (the rail's, the
  bar's, the system's search tab: `openSection`) and `openSearch` by default start it on everything; pressed on a
  scoped Search the button drops the scope and keeps the query (`unscopeSearch`, which Search registers with
  `useUnscope`). A page's scope is `entryScope` (Library: Library; TV: Channels; Movies / Series / a phone's
  Browse: the type; anything else everything); a page publishes a finer one with `useSearchScope` (Browse's side, a
  phone's TV category page), read from
  `nav.top()` by `scopeHere` (the pull-down). Every search runs whatever the scope (catalog, people, channels,
  guide, the user's lists), so the scope only orders and filters what shows and "Also in" (`alsoIn`) names the
  others that found something; Movies and Series also ask the catalog for that type (`Catalog.search(q, signal, type)`: fuller than the
  mixed answer), Channels from a category ranks a typed number, then the category's channels, then the rest
  (`scopeChannels`). Recent searches live per scope (`recentSuffix`: everything keeps the old key). The type switch's
  Channels (`FilterChips` `channels`, shown where an enabled source's `offers.channels`) sets the Channels scope; a
  kind picked from it sets everything.
- **Services**: Home's `services` row (after the first three catalog rows) shows the well-known streaming
  services that the region lists (`Catalog.services`; region: the language's country, else the device's, else US); one
  opens `service`, rows of TMDB discover by that provider and region. Built-in Home rows can be hidden
  (`HomePrefs.hidden`).
- **The title page** (`screens/title`): the media box fades into the page (`HeroFades`, as Home's
  hero art); on a phone it runs under the status bar with Back over it, a TV has no Back button. The actions are
  `ui/Action.tsx`: with keys (TVs, computers) one button for each, an icon that fills solid (Seal for what plays) and
  shows its name when focused or hovered; with touch (phones, tablets) Play and Sources side by side, then round tiles. Play's
  label says what it plays ("Resume S2 E5", "Play S1 E3"; a phone draws the code alone beside the glyph), or the day
  the next episode comes out.
- **Opening a title** (drawn from what is in memory, then merged): `state/app.ts` `warmTitle` is
  called for the title the user rests on (`ui/Poster.tsx` `TitleNote`: a card focused at rest, or held by a finger
  80 ms, `HeldCell` in grids; a fling never) and by `openTitle` at the press, which every screen reaches through
  `shell/screen.ts` `showTitle`. It starts the catalog's detail (kept as `knownTitle`) and prefetches the list's
  backdrop, then the detail's backdrop and (by night) logo, at the URLs the title page asks. One title at a time: the next one aborts the last, and so does the focus or the finger leaving
  (`coolTitle`) unless it was opened. The page then takes the known detail in its first frame; `ui/Logo.tsx` decides
  on a logo the device has in memory at once, with no fade; the backdrop is the card's until the detail answers
  (never a poster swapped for a backdrop); a series' season bar and episodes are skeletons until the detail.
  An image that fails (a logo that 404s), prefetched or shown, is not asked again for 10 minutes: one memory in the
  platform (`noteImageFailed` / `imageFailed`), read by `ui/Image.tsx` `Img`, `ui/Logo.tsx` and every
  `prefetchImages`; an opened title's page asks for its logo itself, so a failing logo is asked once. A phone or a mouse
  rests on no card, so the cards in view warm too (`ui/Poster.tsx` `showInView`: each `Row` in its page's rested view
  and each `PosterGrid` with `titleOf` names
  its titles in view, 8 a row at most; never on a TV): once no list scrolled for `motion.viewRestMs` and the keys
  rest, `state` `warmCards` prefetches their card backdrop and, by night, their logo (`catalog.logo`: TMDB's
  `/images` answer, 6-14 KB gzipped where a detail is 43-92 KB, the same pick as the detail's; Cinemeta's metahub
  URL), and gives up whatever the next scroll or an unmount leaves out. The page shows `knownLogo` until its detail.
  `loading.spec.ts` measures tap / OK → the page complete and what moved or came late.
- **Where a title streams**: the title page shows up to 4 service logos of the region (subscriptions, then free, then
  with ads) from TMDB's `watch/providers` in the same details request, with JustWatch's credit (required, also in
  Settings' TMDB credit, `Catalog.attribution`). Not focusable, no links.
- **A film's saga** (TMDB collection): named in the details, its films (release order) asked once the page
  has them, as a row before More like this.
- **Adult content** is hidden unless shown (optional PIN, locked at every start; always hidden on kids profiles).
  Another profile forgets the previous channel, and so does hiding it: adult content, its category hidden or locked
  (`player.forget`).
- **Locked categories**: a live group's menu locks it behind the profile's PIN (`GroupPrefs.locked`). Shut,
  its channels are in no list (All channels, Favourites, Recent, Search, the guide, CH±), like a hidden group; TV lists
  it with a lock, and the PIN opens it until a restart or another profile (`openGroups`). Kids profiles never see it.
- **Hints** shown once per profile (`useHint`, `useHintToast`; settings `hints`). A hint is asked for while its screen
  shows it, and only by the page on top (`TopContext`, set by the stack: a page kept below for an edge swipe, which
  its peek renders, or one fading out never asks), through `wantTip` in `ui/Toast.tsx`, withdrawn by the effect's
  cleanup, and marked seen only when the user closes the tip or its 8 s on screen run out (`TIP_S`, `useTipTime`:
  remounted when it shows again, so held or withdrawn it starts again in full), never when it shows: a tip under an overlay, the launch
  screen, another tip or a screen already left was marked seen before and never came back. The shell's `Toasts` shows
  the first asked for unless the layer is open (`useLayerOpen`) or the launch copy shows (`hold`). Trap:
  react-native-web applies `pointerEvents` only from `StyleSheet.create`; inline, `'box-none'` is no CSS value and the
  view takes every touch (the toasts' box blocked the screen's width above the bar), so its box and the tip's row use
  the kit's created `pe` (`ui/theme.ts`), as the menu, the player and the guide do.
- **A new version** (`state/update.ts`, kv `app:update`): where the shell sets `config.updates`, the app asks GitHub's
  API for the latest release as it opens or comes back, if a day has passed since the last answer and nothing plays. The
  numbers alone are compared ("v0.8.0-alpha" is 0.8.0). `useUpdateTip` (Home) tells it once per version on the device.
- **User lists** (`state/lists.ts`, kv `app:lists` per profile, device only): the Watchlist (`UserEntry.fav`),
  Favourites and the lists the user makes, renames and deletes; title snapshots, newest first. Never Home rows (those
  are Settings' Home rows). "Save to" (`shell/lists.tsx`: `ListPicker`, and
  `useSave`, the button's icon and word) ticks every list holding the title and stays open; from the title page and the
  card actions.
- **Library** (`screens/library`): a page of rows (`index.tsx`), each `ui/Row` with `count` and `onTitle`, at most 30
  cards; the user's lists past the fifth (`lists.all()` gives them by last use) are lines. The heading and View all push `shelf` (`shelf.tsx`, param `id`: `continue`, `downloads`, `watchlist`,
  `favourites` or a list's id; `title`: one series' downloads; `names.ts` has the fixed ones' names), one page for all of them, which leaves by itself
  once it holds nothing (never a list of the user's). No request. Continue watching is
  `user.continueWatching(Infinity)` drawn as Home's row (`shell/continue.tsx`: its cards, `ContinueMenu`; `ui`
  `WideCell` in the grid); a tap plays (`useStartTitle`). Sort and Movies / Series (`model.ts`) live in the shelf's nav
  entry. Its search is Search's Library scope (`libraryMatches` in `search/model.ts`: every word typed, over
  Continue watching, the downloads and every list).
- **Card actions** (`shell/CardMenu.tsx`): a held title card (touch, OK) or the Menu key
  on Home's rows, the Library's and its pages: Save, watched (films), off Continue watching, and Start over
  on a Continue watching card that resumes (the title page's Play resumes; it has no Start over). A Continue
  watching card (its tap plays) also has More info, second: it opens complete with `showTitle(e.title, e.season)`, a
  series' on the episode's season (`params.season`); its lines are `<id>-details`, since `home-info` is the
  billboard's. Leaving from the menu saves the held card, not the menu's line, for Back. Said once
  (`home-hold`). A dialog opened from another (the picker, Rename) stacks over it and they close together, so the
  focus goes back to the card. When the menu takes its own card off the row, `refocus` (`shell/screen.ts`) waits until
  the overlay's focus key is gone, then goes to the card that took its place: asked sooner, the closing overlay takes
  the focus with it. Focus keys are global, so a menu's `id` is never a row's (`home-card`, not `home`).
- **Held presses** (every `onLongPress`: card actions, a phone's episodes, channels and categories, a Play
  order row's lift) go through `ui/press.tsx`'s `Pressable`, as each device's apps do them (docs/platforms.md). iOS: the held view
  sinks to 0.95 over the hold (`heldTo`; none with Animations off or reduced motion), then an impact haptic and the
  menu; released early it comes back. Android: the bounded ripple, the `LONG_PRESS` haptic, the sheet. A browser's
  right click (or menu key) is the long press. TVs: held OK or Menu, unchanged.
  - **Haptics** (`platform.haptic`, phones and tablets only): expo-haptics, the Expo SDK's module. iOS: the system's
    generators ('impact' medium, 'select'); Android only `performAndroidHapticsAsync` (the view's own feedback: no
    VIBRATE permission, which app.config.ts blocks; its Vibrator calls are never used). 'select' only for a switch, a
    segmented choice and a dropped row. TV builds leave it out (app.config.ts, `build-contents`); the DOM has none.
  - **Clipboard** (`platform.copy`, not in TV builds): expo-clipboard, marked sensitive on Android; the browser's own on
    the DOM (Qt WebEngine needs `javascriptCanAccessClipboard`).
  - **The menu is our sheet**, not iOS's own UIContextMenu (measured: `@react-native-menu/menu` 2.4.0 opens
    one on a long press under Fabric; zeego and react-native-ios-context-menu sit on it or on an unmaintained
    utilities package). A native menu declares its actions before the press, so every card would carry a native view
    and subscribe to its title's state (slower rows), the actions that open a dialog (Add to list, Rename, a PIN) would
    leave it, and it can be checked only on a device. Our sheet is the idiom's own (glass on iOS 26), dims what is
    behind and has one code path for touch, remote and mouse. Missing against iOS: the lifted preview and the menu
    beside the item.
- **Memory** (slow TVs have 1-1.5 GB): memory holds what is shown and what Back returns to, never a session's history. A
  cache that grows per title or list is a `lru` (`@monktv/platform`: by count or weight, the newest entry always kept,
  optional expiry). Movies / Series / Search lists: 2000 titles per catalog, newest list first and always whole (the
  grid on screen or under the title page); an older list's first page comes back from the catalog's store. Catalog
  answers: 30 raw ones per provider (list pages, searches; 30 min); TMDB details and seasons are kept only mapped, once
  for every caller (`Catalog.knownTitle`, `knownEpisodes`: 30 each, 30 min), the title page adds its last 10 sagas;
  the title warmed for the page is one at a time (`warmTitle`), its images in the device's image cache. Logos of the
  cards in view: 300 URLs (`knownLogo`, 30 min); the cards warmed are only those in view (`warmCards`).
  Sources keep the answers of their last 10 titles each (`memoRecent`): an add-on's streams and subtitles, a panel's
  or portal's episodes of a series. Cards and lists keep the last 4000 "has a source" answers from the device and 200 asked of
  add-ons or servers (30 min). Also the last 10 people, 300 IMDb scores and 20 trailer streams; Home keeps the rows it
  shows (3 pages each). A sync holds one downloaded list at a time (Data and flows, Sources). Live keeps each source's
  channel header and guide index (typed arrays: no object per channel) with their few pages.

## App

`packages/app/src`: `ui/` (theme, motion and shared components), `nav/` (a stack per section, Back ladder, `useBack`,
`useKey`, `useLatest`), `i18n/` (the app's languages, below), `state/`, `play/`, `live/` (the
live-TV layer TV, the player, Search, Browse and Settings share: channel store and guides, rows, grid, Schedule, shared
cells; not a route), `shell/` (root, menu, routes, screen contract, video box), `screens/<id>/` (one per route). A piece
two screens need lives in `ui/` (components) or a domain folder (`live/`, `play/`, `state/`). Known exceptions, left for
later: some screens still import another screen's module (`home/page`, `browse/model`, `title/SourcesSheet`,
`player/Panels`' SubtitleLook).

**The app's languages** (`packages/app/src/i18n`): English is written beside each screen (`dict('title', { … })` in its
`strings.ts`, `useStrings(strings)` in the screen); every other language is one file, `langs/<language>.ts`, whose shape
`Words` (`words.ts`) takes from those English texts, so a text missing in a language does not compile. A file is read
only when its language is shown (`showLang`: the setting, else the device's), with the player's names of languages;
until then, and where nothing matches, English. `test/i18n.test.ts` checks that every language keeps each text's
`{placeholders}`. Numbers, dates and hours: `index.ts`, `Intl` where the device has it, else written by hand (old TV engines).
English and Italian dates are put in the app's order from `formatToParts`; where it is missing (Chromium 38–56: webOS 3) each part is formatted alone, lowercased in Italian (a month alone is its capitalised standalone form), never the
engine's English `toDateString`.
`pt` is Brazil's and `zh` the simplified one, also in what is asked of TMDB (`tmdb.ts` `dialect`: a bare `pt` answers
Portugal's titles). To add a language: `LANGS` and `FILES` (`dict.ts`), its file, `scripts/languages.ts`, and
`apps/native/locales.ts` (what iPhone and Apple TV ask in their own prompts).

- **Screens** default-export `(props: ScreenProps)` (`shell/screen.ts`): `params`, `saved`, `save(state)` (restore
  state lives in the nav entry) and `top`. Only the top screen is mounted, except with the iOS edge swipe, where the page
  below is kept in `<Activity mode="hidden">`. Routes declare `video: 'full' | 'box'`; one VideoSurface fills the screen
  or the box a route names (`useVideoBox`).
- **Sections** (`shell/sections.ts`): one stack each. Wide screens and TVs: `SECTIONS` (Search, Home, Movies, Series,
  TV, Library, Settings). Phones: `phoneTabs` (Home, `BROWSE`, TV, Library; Settings is a gear on Home: `Chrome.gear`,
  `openSettings`) and `SEARCH` apart at the bar's end. iPhone (iOS 26.1+): the system tab bar (react-native-screens
  `Tabs.Host`) keeps each stack, Search its search tab (`role: 'search'`, UISearchTab: apart at the end, the prominent
  tab on iOS 27); selecting it starts Search on everything, whatever tab was left (`onTab` → `openSection`). Elsewhere the app draws its
  menu: M3 bar (Android), dock (web, older iPhones): the tabs and a round Search apart; rail or the Cards layout's top
  bar (wide screens, TVs). `phoneTab` marks Browse for a Movies or Series stack (a rotation).
- **Pull-down to Search** (`shell/pull.tsx` over `platform.usePullDown`, touch builds): a phone section's root
  (Home, Browse's sides, the Library and its rows' pages, `within`, TV's categories and a category's list or guide) pulled down
  from its top opens Search scoped to it; what has no scroll view (an empty state) gets one of its size (`area`), and
  a list that tracks its own scroll calls the pull's `onScroll` after its own (`RowList.scrollProps`). iOS
  reads the rubber band's negative offset (−72 pt arms it: a selection haptic and a magnifier cue; letting go there
  opens); Android's stretch reports no offset and its scroll view takes the touch from React at its slop, so a drag
  counts that began at the top going down (the moves React saw first), ended at the top and lasted 250 ms (no cue,
  no haptic); the DOM reads each touch's pageY (WebKit's TouchEvent has one of its own, always 0). Told once
  (`pull-search`), one tip at a time with the held card's.
- **Safe area** comes from react-native-safe-area-context (the root `SafeAreaProvider`; one per iOS system tab). Phones
  are locked to portrait except in the player, where iOS reports ~62 pt on both sides for the Dynamic Island. Overlays
  lay out in a `SafeAreaView` (`ui/Sheet` Cover's room, the toasts' box): a phone's sheet keeps its surface on the
  screen's edges and its content inside (`maximum` sides, `additive` bottom). The player owns its controls box
  (`max(gutter, inset)`) and passes it to what it draws over the video. A `SafeAreaView` applies the provider's whole
  inset, not its own overlap: only on views that touch the edge, edges always explicit, never in list cells. On the
  web, `pointerEvents` works only in `StyleSheet.create` styles (`pe.boxNone`), never inline.
- **Focus** is norigin everywhere. Screen keys go through `platform.onKey` (newest first; an overlay's handlers,
  `{ layer: true }`, always before a screen's); the shell's Back ladder is the oldest: pop, menu, then the device's root Back (`platform.rootBack`, docs/platforms.md): Samsung, LG to webOS 22 and Hisense ask in a dialog where only Exit leaves; Android, Android TV, Fire TV, Apple TV and webOS 23+ leave at once; web and desktop stay. Overlays (`ui/Layer`: Sheet, Dialog) are modal. Lists move by position, not
  geometry. Key rest is 120 ms (`ui/keyRest.ts`): images change source and posters open only at rest; code-driven
  scrolling happens only on TV or after a key (`focusScrolls()`), a list's cell taking the focus included (FocusList,
  PosterGrid). Trap: a list mounts only the rows near the view, so a finger's scroll unmounts the focused row, norigin
  gives the focus to another row, and a cell that followed its focus pulled the list back under the finger (the
  player's Subtitles panel, a long list of languages, jumped up again and again on iPhone). A FocusList's `footer`
  (a panel's Delay, Appearance, a switch) is the list's end, one focus container: Down from the last row enters it at
  its first control (norigin's geometry across the list picked Delay while a sheet slid in), a control there reached
  by the remote scrolls the list to its end (`RevealContext`) and stays in view while rows come or go above it.
  A screen's first focus (`useInitialFocus`) is taken once, so a screen passes its real target or nothing until it
  knows it: Play once the hero is known, else the first row in order once the rows before it answered (`firstRow`).
  Trap: a provisional target (the first row that answered, then Play) moved the focus twice, and the row it scrolled
  stayed above the billboard, where norigin finds nothing below Play: the keys pressed meanwhile were lost.
  Trap: only a key (or a TV pointer's hover, `ui/keyRest` `userMoves`) moves the focus away from it. The card that
  opened a page goes with the old page, and norigin gives its focus to the new page's first child (300 ms later): the
  Back button, which kept a slow person or title page's first focus.
- **Themes** (per profile, Ink & seal: `docs/design.md` › Colour): a ground (Warm, Indigo, Moss, Graphite) by day
  (Paper) or night (Night, or Pure black) with a pigment (Vermilion, Ochre, Pine, Cobalt) that recolours only the
  accent role; Warm and Vermilion by default, mode Auto (TVs report no scheme: Night). One shape for every theme; no
  glow, glass or gradient drawn by the app. `ui/theme.ts` `paletteOf()` gives the doc's roles (the old field names
  where the doc keeps them); `theme.test.ts` checks the doc's contrast gates for every combination. Saved families
  and accents become grounds and pigments when settings load (`state/settings.ts`). A change swaps `color` in place
  and the app tree remounts once under a key (so `ScrollPage keep` restores offsets). `useUi` reads one Ui that `App`
  provides from a single window listener, rebuilt on resize and on a theme or accent change; outside the shell (tests)
  it reads the window once. The `media` palette keeps video
  surfaces Night. The kit (`ui/`) is one deterministic component per pattern; screens compose it
  (`packages/app/README.md` › UI kit). The monk is `ui/Mark.tsx`, drawn from `ui/markPaths.ts` (written by
  `scripts/mark.ts` from `docs/design/mark/`): each layer a static Svg in its own animated View.
- **Motion** (`docs/motion.md`): one kit (CSS on the DOM, `Animated` with the native driver on native). Only opacity
  and transform (translate, scale, scaleY, rotate), named curves, 320 ms or less (the stamp; a held press's sink lasts
  its hold, 420 ms), loops aside (`useSpin`, one per lap length; the skeleton wash); off on `lowEnd` and with
  Animations off, and Vega's motion counts as `lowEnd` until measured. Overlays (the layer) and toasts fade out in 150-200 ms, a sheet
  slides off the screen (200 ms, `Portal`'s `exitMs`: it plays its own exit); a leaving overlay takes no key, touch or
  focus (`LeavingContext`) and the focus goes back at once: nothing waits for an exit. Trap: on the DOM, `useFrom`
  whose values change is a new keyframes animation and plays again from the start, so a start that depends on the
  screen's size (a sheet's) is taken once at mount; the web's keyboard changes `useUi`'s height (the visual viewport).
  Pages crossfade (shell/Stack.tsx: the old one stays 140 ms, not on top, fading out, and keeps its DOM place, below by
  zIndex: a moved node loses every scroll inside it, so a quick Back would find the page at its top), except video routes,
  edge-swipe devices and two pages of one screen (they share focus keys; norigin keeps one component per key). On native a value already at its target is never set
  again (Fabric re-renders an animated view each time a native animation ends). Focus-driven scrolls glide (the
  scroll view's own animation, `ui/reveal.ts` `glides()`): rows by 3 cards or fewer, Home by 4 rows or fewer; they snap
  while a key is held (`keyRest.held`), on `lowEnd` and with Animations off. Focus moves never wait for a glide: lists
  move focus by position, and pages scroll as a whole. Trap: Android leaves out a View that draws nothing (no colour,
  border, clip or `testID`) and makes it when it first gets a colour, with only the props of that update: a rounded
  shape whose background goes from transparent to a colour (a tab's pill, a focused row) comes out square without
  `collapsable={false}`.
- **Images** draw through `platform`'s `Picture` (expo-image on native, `<img>` on the DOM). iOS draws images as they
  are: expo-image's downscaling runs on the main thread at every load.
- **Ordered lists** (Play order, Home rows) are a `ReorderList`, numbered and moved in place: OK held carries a row,
  OK or Back drops it; on touch the number drags at once and a held row follows the finger (`Platform.useDragY`). One
  write per drop. The item's page has "Order · n of N" for remotes without a held OK. While a row is carried the page
  scrolls only at the window's edges (`PageScroll.by`). Trap: the drag's responder does not stop a native scroll
  view's own pan, so the page moved with the row on iOS: `ScrollPage` turns `scrollEnabled` off while a row is carried
  (`PageScroll.lock`). On the DOM a drag cancels its touch's moves only while it drags; one that cancelled every move
  while its grip was armed (always) kept the finger from scrolling the page.
- **Forms** are full-screen pages; `KeyboardRoom` (ui) wraps the form and the layer. Phone touch targets: 44 pt.
- Shells call `configure({ tmdbKey, version, updates, … })` before mounting `App`. Keys come from the
  repo-root `.env.local` (Vite `define`; Metro `EXPO_PUBLIC_*`), never printed. The web target also takes
  `MONKTV_APP_URL_DESKTOP` / `_IOS` / `_ANDROID`: the "Use the MonkTV app" button when the browser cannot play
  (`PlayFailure.browser`, set by the web player only). A browser cannot tell a server without CORS from one that does
  not answer: the 'cors' text says both.

## Devices

- **Android TV** (TV bundle only): the launcher's Watch Next row mirrors Continue watching (`WatchNextModule.kt`, a card
  opens the title page, never plays, and waits for "Who's watching?": `openOncePicked`); "Type on your phone"
  (`platform.phoneInput`): a one-time HTTP server on the TV's LAN address with a 128-bit token, private peers only, one
  POST, closed on Back, answer, 10 min or hide. The phone page never shows a value. The dialog: the QR code beside three
  numbered steps (scan, fill in, Send), why a phone on a guest network or a VPN cannot reach the TV, and the TV's
  address as a chip to match the page's.
- **Apple TV**: the TV bundle on iOS (`apps/native/scripts/tvos.sh`), AVPlayer with mpv for the rest (as iPhone), Siri
  Remote through react-native-tvos; Menu is Back. On ready AVPlayer's view hands the TV the video's display criteria
  (`avDisplayManager`: frame rate and dynamic range, when the user's Match Content allows), and clears them on close.
- **Web targets**: serve the web build over `http://` for IPTV (https pages block http streams). Chromium 68 (TVs,
  http://) lacks Web Locks, Wake Lock, `crypto.subtle`, `randomUUID`, `AbortSignal.any/timeout`: feature-detect.
  webOS 3 and 4 (Chromium 38, 53) also lack `Element.scrollTo`/`scrollBy` with options, `Node.isConnected` and
  `getRootNode`, without which react-native-web never measures (no page follows the focus) and Legend List neither
  scrolls nor finds its focus: `platform/src/webos.ts` adds them. All text is Allo: the release's static 400–700 once
  in `packages/app/fonts/` (WOFF2, OTF, `OFL.txt`, `allo.css`); every web build loads the same WOFF2 (Chromium 38 reads
  them: no woff, no per-build font) and emits `licenses/OFL.txt`, native embeds the OTFs through `expo-font` (each face
  by its PostScript name), Vega's build copies them to `assets/fonts` but configures none until seen on a device, and
  `configure`'s `font(weight)` gives `ui/theme.ts` the face; `font()` is the only way a weight is set
  (`docs/design.md` › Type).
  Tizen and webOS run from `file://` (classic scripts, no `crossorigin`); Tizen loads `$WEBAPIS/webapis/webapis.js`.
  Samsung plays through AVPlay: its picture is on the TV's video plane under the page, so the page is see-through
  (`clearPage`, as desktop) and the VideoSurface (`src/under.ts`, shared with desktop) paints the ink around the box,
  with AVPlay's `<object type="application/avplayer">` in it. The plane follows `setDisplayRect` on a 1920×1080 basis
  (the box scaled by 1920 / the page's width), ignores CSS (a hidden surface is a 1×1 rect), and `cover` is a rect of
  the picture's shape around the box that the ink crops, letterboxed where it would pass the screen's edges. Subtitles
  are drawn by us over the box: the stream's own text from `onsubtitlechange`, files from their cues. No speed (its
  `setSpeed` is trick play) and no volume slide (TVs have none). Stalker stays app-only: AVPlay could send its
  headers, but the portal's own calls come from the page.
  VIDAA has no packaged apps: `dist/vidaa` is served over http:// on the user's network, never by us. That server
  (`serve:vidaa`, a `vite preview` plugin in `apps/web/vite.config.ts`) is also VIDAA's "Type on your phone": the TV
  posts the form's page to `/phone`, the phone opens it at a random path and posts one answer, the TV takes it with a
  held request; one form at a time, in memory, closed on answer, Back or 10 min. Packages:
  `pnpm --filter @monktv/web package:tizen <out.wgt>` and `package:webos <out.ipk>`.
- **Vega**: storage is Amazon's AsyncStorage (declared in `manifest.toml`), the player is the native engine over
  `react-native-w3cmedia` in URL mode (`deinitialize()` releases it); no request headers (Stalker fails as unsupported);
  `manifest.toml` must allow cleartext; no network state API (`online` stays true).
- **Desktop**: the `desktop` web build in a see-through `WebEngineView` over libmpv's OpenGL render; Qt was chosen over
  Electron and Tauri because only its scene graph composes mpv under the page on every OS. The page reaches the player
  over Qt WebChannel (`apps/desktop/src/Player.h`), mirroring the iOS mpv module. Nothing over the picture's box may
  have a background: the VideoSurface gives the picture's views (mpv.ts wraps them with the captions) its style without
  the ink, which only the ink layer around the box paints.
  One instance; a minimized window closes the stream. The window is `Frame` (`apps/desktop/src/Frame.h`, `frame` on the
  channel): full screen is the window's (no user gesture needed; `platform.window`, the user's to turn on, never the
  player's), and the small window gives it back when it turns big again; picture in picture turns the same window small,
  frameless and on top, on every Space: the same render context and stream (libmpv has one render context per core,
  and macOS's own PiP needs AVKit layers mpv cannot feed). It leaves full screen first and waits for AppKit's end of
  the animation (Qt reports the new state at once); never `Qt::Tool` (macOS hides it when another app is active); a
  minimized small window floats nothing. macOS: `apps/desktop/scripts/app.sh`; Windows and Linux:
  `.github/workflows/desktop.yml`.

## Tooling and tests

Node 26, pnpm, Vite 8, Vitest, TypeScript, oxlint, oxfmt (Bun and Vite+ measured and rejected). oxlint
enforces the packages' order (`platform` imports no package; `player` and `catalog` only `platform`; `sources` only
`platform` and the player's `/types`, the caller saying what the device plays; `app` only package roots and `/types`),
that only `src/play/` and `state/app.ts` take the player's `playback` (screens get `src/play/`'s, without `open`), and
no flex `gap` (Chromium 68); its own rules are in `scripts/oxlint-monktv.ts`. Static imports only: a dynamic `import()`
is not checked. es-check gates the TV builds' syntax.

TypeScript only, configs and scripts included. Node runs `.ts` itself (type stripping: erasable syntax only, imports
name the `.ts` file); the root `tsconfig.json` typechecks what Node runs or loads as a tool's config (`scripts/`, the
mpv module's `cacert.ts`, `fixtures/iptv`, `tests/`, the root `vitest.config.ts`, the Expo, Metro, React Native and
Babel configs of `apps/native` and `apps/vega`, which are ESM: `"type": "module"`). Expo evaluates `app.config.ts` as
CommonJS through its own transform: no `import.meta` there. `scripts/ts-only.ts` (first in `pnpm check`) fails on any
`.js`/`.mjs`/`.cjs`/`.jsx` outside its allowlist; the only file a tool requires as JavaScript is `apps/vega/index.js`
(the Vega CLI bundles only `index.js`).

- `pnpm check` (`scripts/check.ts`): `scripts/ts-only.ts`, every typecheck, oxlint, `oxfmt --check`, Vitest and the five builds at once, each build's es-check as
  soon as it is built, build-contents once all are; a step's output prints whole when it ends, any failure fails it
  (about 25 s). Unit tests live in each package's `test/`; `packages/app` also keeps a pure module's test beside it
  in `src/` (its README › Tests). Unit tests never wait on real timers meant for servers: the sources' host spacing
  (`http.ts` `spacing`) is shortened in tests.
- `tests/` (the mocks, `build-contents.ts`, `test-streams.ts`) is TypeScript that Node runs as it is (type stripping:
  erasable syntax only, imports name their `.ts` files), typechecked by the root `tsconfig.json` (`pnpm check`'s
  "typecheck node"); the mocks export the types of what they answer, and tests import them by their `.ts` names.

- `pnpm e2e`: logic only (one stream, playing from every source kind, adding and ordering sources, setup, profiles
  and PINs, the guide and channels, search, Library, keys and taps through the sections), about 120 tests on 8
  workers (about 2 min), each worker with its own mocks (`fixtures.ts`). No tests for looks or for bugs already fixed:
  screenshots are looked at instead. Playwright on a production build of the web target (`vite preview`;
  `MONKTV_E2E_BUILD=1` keeps `?phone=1` and `?look=`) in Chromium (keys at 1920×1080, taps at 390×844), offline against
  `tests/iptv-mock`, `stremio-mock`, `jellyfin-mock` (Emby too), `plex-mock` (its syncs run in the sync worker, as in every build); `pnpm
  e2e:iphone` runs `@phone` tests in WebKit. No fixed sleeps: after a key `press` waits for the app to answer
  (`quiet`: two frames, animations ended, the page unchanged for 100 ms), keys of a run 130 ms apart (less is a held
  key for the app); a test waits for what it checks (`expect.poll`, the mock's counters), and sleeps only to prove that
  nothing happens. A new feature adds at most one test, for its logic.
  `MONKTV_E2E_THEME=<family>[-light][-oled]` runs a spec in a theme. Helpers seed a set-up profile with hints seen.
- `pnpm e2e:player` (one-stream tests of the web engines), `pnpm e2e:vidaa`, `pnpm perf` (webOS build at CPU throttle
  1×/6×/20×: key → frame budgets, frame lengths, the JS heap, sync longest task, cold and warm start), one test at a
  time: timings under other tests are not the app's. Its routes turn the HTTP cache off, so a held key's check counts
  only art the page never showed (art seen before shows at once on purpose). Not part of `pnpm check`.
- `node scripts/old-engines.ts <38|53|68>`: the webOS build in those Chromium snapshots (Docker, linux/amd64, Xvfb),
  offline on the mock, driven by the remote's keys and the pointer over the DevTools protocol; it prints where the focus
  is (`OFF SCREEN` when outside the window) and saves a screenshot per key to look at. The `sync` tour (only when
  named) updates the mock panel in the sync worker beside a WebM film (the snapshots have no H.264) and prints the
  film's time beside it; `MONKTV_OLD_DIST` runs another TV build, e.g. VIDAA's on 68.

- **Blood measured and not adopted** (27 Dec 2026, blood-lang.org 0.0.25). The XMLTV ingest was ported with the same
  output, byte for byte, on the mock's `user` guide (9.8 MB, 36k programmes), Mac M2 Pro, median ms:

  | Engine                                    | Today | Tuned TypeScript | Blood |
  | ----------------------------------------- | ----- | ---------------- | ----- |
  | Hermes (the app's version, on the Mac)    | 1745  | 611              | 17    |
  | Chromium 159, CPU 6× slower (WebAssembly) | 1163  | 378              | 195   |
  | The same, WebAssembly lowered for old TVs | 1163  | 378              | 277   |

  Tuned TypeScript is a scanner for XMLTV's few tags in place of htmlparser2. Hermes ran without text decoding, Blood
  without the bridge; no phone or TV was measured. Why not a rewrite: no 32-bit Android target (we ship `armeabi-v7a`,
  and `armv7` on Vega), WebAssembly does not exist on webOS 3 and 4 (Chromium 38, 53) and Blood's needs lowering
  (`wasm-opt`) below Chromium 75, its UI has no tvOS host, and it is a pre-alpha (seven releases in its first five
  days, no compatibility before 1.0, an ownership checker with known gaps). Look again when it has armv7 and a stable
  release, and then for the parsers on Hermes only.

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
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code (`MpvPlayerView`, at
  `didEnterBackground`). JavaScript hears 'background' then 'active' once it runs again, and only then the gate opens
  the stream again (a new view, after the old one confirmed it closed). 'inactive' alone (Control Centre, the app switcher left at once)
  closes nothing.
- Recheck all of this after every player update. Count requests on the server, including blocked ones.

**Playback**

- Samsung Tizen 6: its MSE keeps nothing of an H.264 stream with no IDR picture. Broadcast
  rebroadcasts (a real panel's Rai channels: 1080i, open GOP, I slices with recovery points, NAL types 1/6/7/8/9 only)
  append without an error and buffer nothing; audio buffers alone, and after 20 s the player says the provider did not
  answer. Proved on the set with the same x264 clip with and without its IDR (6 s buffered vs none) and with ffmpeg's own
  remux of the captured frames (none). `webapis.avplay` plays the same channel (one connection on a live stream, 245
  ms to close); `<video>` and AVPlay open a finite file 3 times. LG and VIDAA not checked. So the Samsung build plays
  through AVPlay, with no MSE engine.
- AVPlay (Samsung's API reference): `setStreamingProperty` only in IDLE, before `prepareAsync`; no other call while a
  `seekTo` runs, `stop` and `close` included (a close waits for the seek's answer); the sound switches only while it plays; `setDisplayRect` is on a 1920×1080 screen whatever the page's
  size, and the plane ignores CSS (opacity, overflow); `onerrormsg` (Tizen 6.0+) carries the URL and the HTTP headers:
  never log or show it. Its `CONNECTION_FAILED` is "failed multiple attempts to connect": AVPlay may retry by itself,
  and cannot be told not to.
- Native players report the old position until a seek lands: add repeated presses to the target.
- An engine's length can be a guess that moves as it plays: mpv gives how far it has read a file with no length (and
  where it starts, on a resume), or FFmpeg's estimate for a TS; a playlist still growing gives its edge. Taken as the
  length, it put Next episode (the last 15 s), watched and the seek bar's end mid-episode. The gate keeps the length an
  engine gave before the first picture (or its first after) and reports 0 for the rest of the stream once it moves by
  more than 2 s (a title then has no bar and no seeking, but pauses); the made-up end (`withEnd`) also needs the catalog's runtime to agree within a quarter.
- MPVKit reads the Metal layer size only once: a 1×1 layer gives sound on a black screen. mpv `sub-add` needs a loaded file.
- Media3 logs nothing in release builds; never pass react-native-video's `debug` prop. mpv logs contain URLs: never expose them.
- react-native-video capped the position at the length, and a stream of unknown length (a live TS) has
  `C.TIME_UNSET`, below any position: every live TS reported −9.2·10¹⁵ s, so "behind live" read millions of hours.
  The patch reports a length of 0 there and caps nothing.
- Media3's FFmpeg extension uses Media3's unstable API: copy `native/ffmpeg-audio`'s Java and JNI files again from
  androidx/media's tag whenever react-native-video's Media3 changes. An FFmpeg release tarball's `VERSION` file is
  libc++'s `<version>` on a case-insensitive disk once FFmpeg's root is on the include path: `ffmpeg.sh` removes it.
- YouTube refuses an embed without a Referer (error 152/153): WebViews load with `baseUrl https://<app id>`. Nothing may
  be drawn over a YouTube player; its chrome is hidden only by geometry (`embedFrame`).
- InnerTube answers change: a client that worked stops returning a stream. Test with `curl` before blaming the player.

**Web and TV**

- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS (`platform.cors`), except in the
  desktop, Samsung and LG apps, whose engines let their own page read any server. Browsers cannot set `User-Agent` or
  `Cookie`, so no Stalker.
- TV builds target Chromium 68 (webOS: 38, ES5, with `src/webos3-polyfills.ts`) from `file://`: classic scripts, no
  `crossorigin`. The sync worker is one too, lowered and polyfilled on its own (plugin-legacy handles no worker:
  `vite.config.ts` `lowerWorker`); where it was tried, docs/platforms.md. es-check covers syntax only: feature-detect
  missing APIs by hand, and run `scripts/old-engines.ts` (a missing DOM method fails silently: react-native-web skips
  the measure, Legend List the scroll). core-js replaces JSON.parse with a JavaScript parser below Chromium 114 and
  Array methods below 51 for what the app never uses: `src/legacy-natives.ts` keeps the engine's (a webOS 3 set: 23 of
  57 s of script in 90 s of use, keys answered in up to 3.9 s; JSON.parse of 1 MB ×5 in the 38 snapshot 15.5 s →
  0.14 s). react-native-web's `overflow: clip` (Chromium 90) is patched to `hidden`: older engines drew a Text's lines
  past `numberOfLines` over what follows.
- Chromium reads a variable font (`woff2-variations`) from 62, and the 38 snapshot refused fontsource's woff2. Allo
  1.2.4's release WOFF2 and OTF draw in the 38, 53 and 68 snapshots (a test page: the four weights, Italian accents and
  Cyrillic seen drawn), so every web build ships the release's WOFF2 only, unchanged. A subset or
  re-encoded file must pass the three snapshots again. Never seen on a TV; the OTFs never seen on iOS, Android, Apple
  TV or Vega (Vega configures no font until then).
- A TV's pointer: the browser reports what is under the pointer (`onHoverIn`) before the move that brought it, and webOS
  its `cursorStateChange` later still, so a hover only notes the control and the move gives it the focus
  (`ui/keyRest.ts`). It also reports it when the page changes under a still pointer: no move, no focus (after Add was
  pressed the form closed, and the Settings tab that came under the pointer opened its section). Chromium also sends a `mousemove` when the page scrolls under a still pointer
  (a key's scroll): `watchPointer` counts a move only when the position changed, else a key's scroll would bring the
  pointer mode back. Tested in a browser (`pnpm e2e:vidaa` V10); never with a Magic Remote.
- Fire TV ignores the Android TV launcher banner; its store listing sets one.

**Sources and catalogs**

- Catalogs can be huge (9k channels, 30k movie rows, 75 MB M3U): stream them, never block the UI. Row indexes change on refresh.
- An M3U link with an Xtream login: use the Xtream API, M3U as fallback. Keep the scheme and port the user typed.
- Almost every M3U row can contain credentials. A Stremio add-on's whole URL is secret.
- Match titles by TMDB id, then by title and year. Never autoplay an uncertain match.
- Stalker: only the identity the user entered; create a link only on Play.
- Jellyfin: DVD and Blu-ray folders start ffmpeg even with `static=true`; exclude them.
- Emby (4.10, a real server) is one module with Jellyfin: the same sign-in, whatever kind the user chose, and the server
  says which it is (only Jellyfin gives a `ProductName`). It keeps the older paths (`/Users/{id}/Views`), takes the token
  in a link as `api_key` only (Jellyfin: `ApiKey`), and gives a film's year only when `ProductionYear` is asked for:
  without it no match by name is sure.
- Plex (1.43, a real server without an account; plex.tv's codes too) is found through the account
  (`plex/account.ts`), which knows its addresses: all are asked `/identity` at once and the best that answers is kept,
  then looked for again when it stops answering. A plain http address may be anyone's on another network, so it gets the
  token only after it has said the server's id. A server answers another site's page only with its token in the
  link, so in a browser only its secure address (`*.plex.direct`) works. `title=` finds names that contain the text, a
  list leaves out the tracks (asked by id, up to all at once), and a film split in several files is left out. Away from home Plex itself
  asks the server's owner for a Plex Pass, or the user for a Remote Watch Pass
  ([Plex](https://support.plex.tv/articles/requirements-for-remote-playback-of-personal-media/)). **Not yet
  tried with a real account**: the list of servers follows what known clients read.
- MDBList's public list JSON sends no CORS headers, and IntroDB's allow only its own site: only where `platform.cors`
  is false (native, desktop, Samsung, LG).
