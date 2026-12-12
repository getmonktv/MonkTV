# Handoff

What is verified where, how to build, what the owners must decide, and the traps. Layout and mechanisms:
[architecture.md](architecture.md).

## State per platform

- **Web.** `pnpm e2e` (Chromium keys and taps) and `pnpm e2e:iphone` (WebKit) cover every screen and source kind but Stalker; `pnpm e2e:player`: one stream in Chromium and WebKit. Back from hidden: `pnpm e2e` 12a (the channel opens again, one stream, after the old one closed). Picture in picture: `pnpm e2e` 12b floats the video in Chromium, keeps the one stream while hidden and closes it with the window. One-time tips (8 Dec): `pnpm e2e` nav N3 (a tap closes it, nothing under it opens) and tv T9 (a key closes it and moves the focus) pass, and `pnpm e2e:vidaa` V7 (the live keys' tip stays through a stall and a pause, the same card), with the whole `pnpm e2e` and `pnpm e2e:iphone`; headless in WebKit at 390×844 and Chromium at 1920×1080 the card sits above the dock or the bottom edge, leaves sliding down, and beside it the touch reaches the page; the webOS build's closed at a Down; never seen on a device (native touch on the card, iOS 26's system tab bar under it, a TV's remote, the iOS edge swipe's page below asking for none: vitest only, the web has no edge swipe). Never run: Firefox, Safari proper (its PiP and Media Session buttons), real IPTV panels.
- **Tizen, webOS.** Builds contain only their code and pass es-check. `pnpm perf` (webOS build, Chrome/68 user agent, 9k channels): the scrolling and theme budgets hold at 1× and 6×; slow-TV's warm start misses its soft first-card budget on an M-series Mac (8 Dec, before the tips): 825-893 ms at 6× (budget 750), 467 ms at 1× (budget 450). Flaky (8 Dec, also after the spec's Sort dialog fix): `perf.spec` sometimes waits 120 s for the ring on TV's channel column and fails; a rerun passes. `scripts/old-engines.ts` (Dec 2026): in Chromium 38, 53 and 68 the remote's focus stays on screen through Home, the title page, Movies' rows and the grid a chip turns it into (Sort, Popular, Back, Down; Chromium 38 again on 8 Dec), Search, Library, TV's channels and guide, Settings, and the pointer then the arrows. MKV: webOS and VIDAA answer nothing to `canPlayType('video/x-matroska')` (an LG said "cannot play MKV"), so those builds try it after a source's other files, and a failure before any data counts as `unsupported` (the next candidate). LG webOS 3 set (8 Dec): a big Xtream source's sync failed with `QuotaExceededError` (21.9 of 19.9 MB, lists stored plain: Chromium 38 has no CompressionStream) and titles said they could not search the sources; lists are now gzipped with fflate there: on the set the whole sync (channels, films, series, guide) then ended, storage 21.9 → 11.8 MB, and an episode played. Samsung UE50AU7170 (2021, Tizen 6.0, Chromium 76; 10 Dec): `wgt.sh` signs and `tizen install` installs; the app opens on Name (read from the DOM through the web inspector: the set answers no `Page.captureScreenshot`). A real panel's M3U link, added in the Sources form, synced whole: 10,594 channels, 29,609 films, 7,493 series, a 15,898-programme guide, 2.8 MB stored; Home's rows filled. Not yet: the remote on the set, video. Since 11 Dec Samsung plays through AVPlay (`packages/player/src/tizen/index.ts`), not MSE: vitest against a fake that keeps Samsung's state table (`test/avplay.test.ts`: close, abort during prepare, the first error, seeks, the error table with no URL in any detail, tracks, display rects, subtitles, the gate before it), and the tizen build carries no hls.js or mpegts.js (build-contents) and passes es-check. Never run on a set: none of it was seen playing (first run: Building › AVPlay, first time on the set). Never run: LG's own fonts on a set, MKV on a real LG, Samsung or Hisense, video in those Chromium builds (no H.264), `ipk.sh` (its CLI not set up yet).
- **iPhone, iPad.** The owners build and use it (Dec 2026). AVPlayer as the main engine (11 Dec, iPhone 18 Pro Simulator, iOS 27.2,
  Release signed for the Simulator, the IPTV mock): the M3U's live HLS plays under AVPlayer (AvLoader serves the
  playlists, CoreMedia's own requests fetch the segments), Xtream live TS under mpv, a film's MP4 under AVPlayer in
  three byte-range requests one after the other; zapping HLS ⇄ TS seven times, each request ended before the next
  stream's first (the mock's HLS session stays counted 6 s after its last request, its panel model, so its `maxStreams`
  reads 2: no request overlapped); a WebM served under a film's `.mp4` name (mock `body=webm`): AVPlayer failed with
  -11829, its two requests ended, then mpv's one request played it, one stream throughout; Home closed the HLS stream
  (no request after) and it opened again on return; a film from a panel that redirects (`edge=1`): one counted
  redirect, then AvLoader's three ranges went to the edge. Not run: PiP over AVPlayer (iPad Simulator), AVPlayer's
  seeks on a long film, a stale edge token (`edge401`), paused live HLS (does it stop at 30 s?), `status=Banned`, the
  stream's own audio and subtitle tracks and their look, a subtitle file over AVPlayer; on a device: everything above,
  HEVC/Dolby Vision/HDR, Atmos, AV1 hardware decoding. Since (11 Dec, after review) HLS plays under mpv again (its
  close under AVPlayer cannot be confirmed), so the live HLS runs above are history. Same Simulator, the mock's Xtream
  film: a 200 HTML page under the `.mp4` type (mock `body=page`): one request, `bytes=0-7`, "Your provider refused the
  stream", mpv never asked; WebM under `.mp4` (`body=webm`): AVPlayer's two requests (`0-7`, `0-`), -11829, then mpv's
  one request, never two at once, the picture seen; the plain MP4 played under AVPlayer (`0-7`, `0-`, `131072-`, one
  at a time). Not run since: a stream closed by Home, PiP, subtitle files and their delay over AVPlayer. The player's Audio, Subtitles and Speed panels (8 Dec, iPhone 17 Pro
  Simulator sideways, iOS 27.2, Release signed for the Simulator, the Stremio mock's film under mpv, real
  OpenSubtitles): the three chips under the bar, Audio with its one track checked and its line, Subtitles with English
  once ("10 ›") and its page and Back, a pick closing the panel and the chip saying it, Speed alone, the gear with
  Picture, Next episode and Skip only. The Subtitles panel's long list stays where the finger leaves it (9 Dec, iPhone
  17 Simulator upright, iOS 27.2, Release signed for the Simulator, real OpenSubtitles' 40-odd languages): slow drags
  before the fix were pulled back (two of six ended where they began), after it eight in a row moved it on, the video
  playing; `pnpm e2e` S22 in Chromium. Never on an iPhone. Only my languages and Second subtitle language (9 Dec):
  `pnpm e2e` S23 (phone and TV by keys, Day and Night) and S24 in Chromium only; never on a device. Not seen there: the look's page, the "new" pill, Settings › Audio and subtitles
  (only in Chromium); never on an iPhone. Language names from CLDR (8 Dec, iPhone 16 Simulator, iOS 27.2, Release
  signed for the Simulator, the Stremio mock's subtitles): Hermes named sin, urd, fas, spl and pob in English and
  Italian ("Singalese", "Urdu", "Persiano", "Spagnolo (America Latina)", "Portoghese (Brasile)"), Spanish's two files
  on one row; Chromium 38 (`scripts/old-engines.ts`) named a profile's `urd` and `sin` in Settings › Audio e
  sottotitoli. Not seen on an iPhone. The title page opening complete (Dec 2026: `warmTitle`,
  the Logo decided from memory, the cards in view warmed at rest) is measured in Chromium (`pnpm perf` loading:
  phone, CPU 4×, a card in view at rest tapped: logo and backdrop in the first frame in 3 of 3 runs, complete in
  364 ms median, was 645 ms with both late in 2 of 3) and seen on the Simulator (8 Dec, iPhone 18 Pro, iOS 27.2,
  Release, real TMDB, by night: a card of the first row and one reached by a fling, tapped at rest, open with their
  backdrop and logo in the page's first frame, the facts a frame later). Not run on an iPhone. Never run: most features below on a device; see the list; a film back from the background (it opened again where it was since Dec 2026: vitest and `pnpm e2e` 12a only, the IPA builds; not yet seen on the iPhone or the Simulator). Picture in picture (Dec 2026, `Pip.swift`: mpv's software renderer into AVKit's window): on an iPhone the button first always said "not available" (AVKit's layer had no frame), then, once it floated, it showed an older scene entering and coming back; with the CPU screenshot alone (8 Dec) the button said "PGPegasusErrorDomain -1003" (the CPU screenshot cannot read VideoToolbox frames, so the layer never displayed a picture, and the system refuses a start without one; reproduced on the Simulator with an HEVC Main 10 film, which VideoToolbox decodes there too). Seen on the iPad Simulator (8 Dec, iPad Pro 11-inch M5, iOS 27.2, Release, the mock's live TS with a burned-in clock; iPhone Simulators answer `isPictureInPictureSupported` NO): before, back from the window the player showed the Metal layer's picture from before the window (12 s old) for ~0.3 s, the app opened again from its icon showed it frozen, and the button opened the window on the once-a-second picture (a step back). Now (frame by frame, two runs each): Home and the button open the window on the frame of that moment, the window's ⧉ and the icon go forward only, no black frame, one stream (the mock: one request across the switches). Since (8 Dec): the button waits for the layer's `readyForDisplay`; on the iPad Simulator the button opened the window at the first press on a live channel and an H.264 film (8 presses from fresh starts and after returns), Home floated both, one stream throughout; an HEVC Main 10 film (CPU picture impossible on the Simulator) said "the video had no picture to show yet" instead of -1003. Not run on an iPhone: the in-app pictures from mpv's renderer (`screenshot-sw=no`, the Simulator crashes on its read back; the iPhone used this path before the CPU-only change of 8 Dec) and their cost once a second (a full-size render and read back, then 960 wide), the drawable's presented handler (the Simulator's SDK has none), mpv's switch on an A-series chip, the CPU at 1080p60 on an A15 (the target: no dropped frames; frames are at most 1280 wide), the ✕ in the background closing the one stream. Known limits: AVKit's window has no next-episode button; leaving the app with a VideoToolbox-decoded video opens the window on the last in-app picture (up to 1 s old: the GPU is refused once the app is not active); a new stream opened while it floats (another view) ends the window.
- **Android phone, Android TV.** First emulator run (11 Dec 2026, Android 15, phone APK on the mock): a film plays through the delay renderers (`Delays.kt`); a film's own subtitle track shows yellow on the dark box as picked; the Subtitles panel shows Delay and Appearance. Not seen yet: the delays' effect on screen, the audio delay, a subtitle file drawn over the picture. After a film ended, playing it again showed "Your provider did not answer": OkHttp reused a pooled connection the mock had closed and nothing retries (fixed 12 Dec 2026: each source has its own connections; seen on the emulator, a 20 s film played to its end three times in a row). `apk.sh` builds the TV APK (Gradle passes; its last check no longer takes `react-native-webview` for `react-native-web`, not rerun since). `TV=0 apk.sh` builds the phone APK (Dec 2026, with picture in picture: the manifest has `supportsPictureInPicture` and `smallestScreenSize`, the module and the patched react-native-video compile). Never run: any Android device or emulator, so picture in picture (auto-enter on Home, the RemoteActions, the ✕ and restore with the one stream, the video's shape) was never seen.
- **Apple TV.** AVPlayer's view and loader compile for tvOS (11 Dec, `tvos.sh` to a Simulator `.app`; the script's foreign-code list no longer flags expo-video and the trailer extraction, which TV builds carry; not rebuilt since); never run on the tvOS Simulator or an Apple TV. `tvos.sh` builds the unsigned IPA; Simulator driven with the Siri Remote: Home, focus, live and films play under mpv, one stream. Never run: a real Apple TV (signing, 4K/HDR, audio), subtitles, the Audio, Subtitles, Speed and Playback panels.
- **webOS player** (11 Dec): every stream goes to LG's pipeline by `<video src>`; the build carries no hls.js or
  mpegts.js (build-contents) and hides speed. Checked only in Node (vitest: the choice, the close) and in Chromium and
  through `e2e:player`'s `?native=1` harness, in Chromium's own HLS (8 live zaps on a max-1 panel: one stream, no
  overlap, a picture). In WebKit's own HLS the same zaps overlapped one segment request with the next playlist, and a
  refused segment was asked again on every variant: LG's pipeline may do either. **Never run on a set**: live HLS and raw live TS showing a
  picture (LG does not list MPEG-TS over HTTP as a protocol; if it does not play, `support('ts')` must answer
  'maybe' on webOS so Xtream asks for HLS and M3U `.ts` links are still tried: `Extra` cannot say that yet, and taking
  `ts` out of `src/web/webos.ts` would refuse every TS link), requests per file open and whether they overlap, the close seen by the
  mock (`maxconn=1`, `/__stats`: each stream's end before the next one's start) when zapping, seeking, changing source
  and hiding, `startAt` (one read or two), `seekable` on live HLS, `audioTracks`, which error code a 403/458 gives
  before data, fMP4 HLS on webOS 3 to 4.5 (HLS v3/v5 only), the no-IDR broadcast channel. If the mock shows an overlap
  the page cannot confirm, that format stops being claimed on webOS.
- **VIDAA.** `pnpm e2e:vidaa` (VIDAA user agent, remote key codes); boots in Chromium 88. Key codes come from community ports. "Type on your phone" through `serve:vidaa` (Dec 2026): a phone context fills Xtream through the real relay. On a real U06.12 TV (55A56FEVS, Dec 2026), installed as a tile by the DNS installer: the app starts and the remote moves; arrows, OK and Back send 37–40, 13 and 8; its keyboard window (docs/platforms.md) left the remote stuck in a field, now `keyboardOverlay` (V5 replays it; seen working on the TV: after the keyboard the arrows move on). Its engine reported its pixel ratio (1.5) as the visual viewport's pinch-zoom scale, which react-native-web multiplied into the window's size: the layout was drawn for 1920×1080 inside the 1280×720 page (seen with a ruler overlay: the page itself fills the screen; the viewport meta changes nothing). vidaa.ts sets that scale to 1 (V6; seen right on the TV). Its storage (~9 MB) filled with a source's lists (two copies during a sync): every write failed and Play said "The provider did not answer" (the account row written before a Play's count of streams). Now big values are gzipped, a list is stored once when room runs out, and that row is a copy (vitest). Seen on the TV since: MP4 films play over https, its engine has CompressionStream, an MKV fails at once (`PIPELINE_ERROR_NETWORK`, code 4) and the next file plays; the full storage's lists not yet seen rewritten by a sync. Live channels do not play there yet (open): an Xtream .ts channel (H.264 High 1080p + MP3) answers 200 and mpegts.js appends ~27 MB of video and the MP3 to MSE without an error, the audio buffer grows, the video buffer stays empty, readyState stays 1, and after 20 s the stall ends it as "The provider did not answer" (the engine says yes to avc1, HEVC, AAC, AC-3 and audio/mpeg, no to MP3 in MP4). Since 11 Dec the VIDAA build sends MPEG-TS to the TV's own `<video src>` where it answers `canPlayType('video/mp2t')`,
  else to mpegts.js as before; HLS stays with hls.js. **Never run on a set** (e2e:vidaa's Chromium answers '' for
  `video/mp2t`, so it still plays TS through mpegts.js): what the U06.12 answers for `video/mp2t` (if '' but its player
  plays TS, drop the `canPlayType` half for VIDAA in `src/web/engine.ts`'s `playerOf`), a live and a no-IDR TS showing
  a picture, `readyState`/`networkState` right after a close (where `load()` leaves it loading, `src = ""` is tried; still loading,
  every next open is refused until it lets go)
  and the mock's per-stream timeline on 10 quick zaps with `maxconn=1` (mock `--host`/`--host2`: the computer's LAN
  address), a paused live socket, a reconnect after `/__drop`, `edge=1`, `audioTracks`, a sidecar `<track>` from a
  blob, `volume`, and whether its own HLS asks again after a 403/458 (only then can HLS go to it too).
- **Desktop.** `app.sh` builds `MonkTV.app` (macOS arm64), driven like a user: live, zaps, films behind redirects, HEVC + AC3 MKV, one stream. Picture in picture (Dec 2026):
  built, never looked at on screen (the small window on top, moving and sizing it, other apps' full-screen Spaces, the
  window's visibility while its flags change). Never run: Windows and Linux (`desktop.yml` never run), other Macs (needs Developer ID), gamepads, subtitles, HDR.
- **Vega OS.** Vega Virtual Device: Home, remote, M3U added, live TS/HLS and MP4 play, one stream. Never run: a real Fire TV, every source kind but M3U, MKV, tracks, performance, a text field since `keyboardOverlay` also hands a field back to the remote when the keyboard closes (Dec 2026).

**First run** (8 Dec 2026, three questions, then in): looked at headless in Chromium at 390×844 (Paper) and
1920×1080 (Paper and Night) and in the webOS build at 1920×1080 by keys (Name, Avatar, List, a form and back, Back a
step, Add from the picker and from Settings, ✕ back to Add profile, the hand-off's frames over Home); vitest
(profiles, first-run, nav, the sweep's timings). On main (8 Dec): `pnpm e2e` 101 passed and tv.spec 7 (Search,
a channel) failed once under load, then passed alone three times, and `pnpm e2e:iphone` 23 passed, 1
skipped (setup.spec G2 at 375×667, 390×844, 430×932, Day and Night); looked at again headless as a user: WebKit as an
iPhone through every step on a new device in Day and Night, an added profile, the picker, a kids profile at Avatar;
Chromium at 1920×1080 by keys and 1440×900 / 1024×700 by mouse; the thirds, the avatar stamp and the hand-off frame by
frame (slowed 10×); reduced motion. The thirds were looked at on phones only: wide screens and TVs mounted the monk
anew at each step and cut to the next third, until the guide's column was kept (setup.spec G1 now checks the same monk
draws it; looked at frame by frame at 1920×1080, 1440×900 and 1280×720). Never run on a device: the iOS keyboard bar and glass ‹, Android's back (leaving from Name) and IME, the
tvOS keyboard, the Tizen, webOS and VIDAA IME on the big field (webOS's lower third), Vega's clips, the hand-off and the
sweep on the native driver, the avatar stamp and haptic on native, the exit dialog over Name on a Samsung, LG or VIDAA set.

**Not verified on any device** (built and tested only in browsers or simulators): trailers from the extracted stream
(expo-video on iOS, react-native-video on Android), player gestures (brightness, volume, 2×, PanResponder under real
fingers), the device volume (`system-volume`: iOS's hidden MPVolumeView slider and its indicator kept away, the
buttons' level in the pill, Android's STREAM_MUSIC and its broadcast; the iOS module builds, Dec 2026), the subtitle look's and delays' native options (mpv `sub-*`, Media3 `subtitleStyle`), skip segments (IntroDB is native
only), Up Next and the next episode in mpv and Media3, the Episodes / Sources / channel panels with a remote, Android
TV's Watch Next row and "Type on your phone", haptics (expo-haptics: iOS generators, Android view feedback) and the
held press's sink on iOS (seen only in a browser with `?look=apple`), reordering by drag on a real phone (on the iOS Simulator, 8 Dec 2026, a held row and the number move alone and the page scrolls only at its bottom edge; Android not run), an add-on's Set up QR code scanned from a real TV, Liquid Glass and the system tab bar (its four tabs and its search tab: `role: 'search'` set apart, iOS 27's prominent tab, and Search started from the tab left), the phones' pull-down to Search (iOS's rubber band offset and haptic, Android's drag heuristic under its stretch, on a short or empty page and on a TV category's list and guide: only the DOM's touches in Chromium and WebKit), Browse's word switch under a real finger (the words alone switch sides, a swipe only scrolls a row or turns the billboard: only the DOM's touches in Chromium; the stroke and the page fade seen only in Chromium and WebKit, not yet run on the iOS Simulator), Browse's Movies | Series switch over real art (its scrim track: contrast measured only in Chromium), the edge swipe, sheet drag, sheets edge to edge in iOS 26's glass and their slide up and off the screen on the native driver (seen only headless in Chromium and WebKit, 8 Dec 2026), Android
predictive back and ripple, `setAppearance`, voice search (no real recognizer in tests), profiles' PIN entry on a TV
or iPhone keyboard, the Cards layout on a real TV, the start-up deletion of earlier builds' linked accounts
(dropOldAccounts) on a device that had one, MDBList rows, add-on and Jellyfin subtitle files on iOS, Android and Vega (drawn by the app on the last two), Media3's subtitle and audio delays (Delays.kt) and caption colour and box, the Audio and Subtitles panels' notes from
real files (mpv's `forced`, `hearing-impaired`, `codec` and `demux-channel-count`, Media3's MIME type, HLS renditions'
CHARACTERISTICS and CHANNELS; `pnpm e2e` S19 covers add-on files only), a profile's photo from the system
picker (expo-image-picker and expo-image-manipulator on iPhone, Android and Android TV; Qt WebEngine's file dialog),
the avatars' WebP on Vega (Amazon does not list its Image's formats), the film redirect reuse in
`HttpSource.swift` and `StreamConnections.kt`, and its behaviour on Tizen and webOS, and Live's channels and guide read
page by page from storage (measured only in Chromium, up to the mock's 300k channels; never on a TV's IndexedDB, the
native SQLite store or Vega's AsyncStorage), and the cards' release dates and "No source" (seen only in Chromium, phone
and TV sizes; Hermes' and Vega's `Intl` short months never checked), and Hide unavailable (Dec 2026: vitest, e2e SET20 and SET22 in
Chromium and WebKit as an iPhone, S20 and SET21 by keys in Chromium at 1920×1080, and a headless look at phone and TV sizes; never
on a device, never a big panel's index on a slow TV), and the guide status (only the mock's guides
in Chromium; never a real panel's or playlist's XMLTV, a real timeout or a browser's CORS refusal of a guide), and the live controls (pause, ±10 s, Back to live, the media keys: only
in Chromium against the mock; never on a TV's Chromium 68 MSE, a real panel holding a paused stream, mpv, Media3 or
Vega, which pause but report nothing held, so they show no ±10 s and Back to live opens the channel again).

**Design (Ink & seal, `docs/design.md`, `docs/motion.md`)** (Dec 2026). Phase 1: the
tokens (grounds, pigments, roles, one shape), Allo in every build, the Mark and the lockup, the motion kit, the kit's
components, every build's icons, banners and splash images (`scripts/icons.ts`), the web and TV launch splash and the
native splash's in-app copy. Phase 2: the screens compose the kit and write no colour or alpha (`scrim()`, `fade()`,
`veil()` stay in `ui/`); the moods of the state map (the player's opening after 400 ms, trying the next candidate
from the play store's `retry`, the first frame's wake, buffering on its disc, the failure card, Up Next's Play now,
the account-in-use dialog, Crash, the exit dialog, Home's and Browse's failed catalogue, the Sources sheet's Nothing
found and its searching ring, the profile picker's lockup, toasts by what happened); the brush rule under page titles
(a line on TVs); the grain on the Paper ground; the guide's cells, NOW stamp and playing bars; the Seal number
(reorder rows, the channel on air, the episode that plays or Play resumes, a pressed Top 10 card; Chromium and WebKit
iPhone); the episode still's Play glyph; the mouse's hover wash; the ring hidden while a TV's pointer shows; tvOS's
23 pt floor and card shadow; at most 3 turning rings on TVs; Apple TV's layered icon; the web manifest; iOS's Night
icon for Any appearance. Seen only in Chromium: the web build (`pnpm e2e`, phone and 1080p, Day and Night) and the
webOS build as a current TV (a Chrome/120 user agent, Day and Night); nothing of it has run on a device, a simulator
or an emulator. Not built: the poster mount, which ships only after its fling test on a ≤ 2 GB Android phone
(`docs/design.md` › Texture; not yet tried on such a phone). Kept on purpose: the seek bar keeps the ring around it
with its knob (every TV control shows the ring; the tests read the focus from it). Built but unchecked: the Tizen
`config.xml` declares no CSP, so the splash's inline script should run (check on a set); Apple TV's icon layers and
iOS's icon variants never prebuilt or seen on a device; the web manifest never installed; the grain's tile seams at 2×
and 3×, and on native `Image` with `resizeMode="repeat"`; tvOS's shadow under a focused card (`CardFocus`). To check on
devices: One eye open at 29 px and the Play glyph at 16 pt / 24 px from 3 m, with the trying-next pose (the one drawing, only scaled); the
wipe and Draw on a Fire TV (Vega's nested `overflow: hidden` + rotate: a wipe screenshot at 50 % decides
`animation.clips`) and an Android TV (clipping of rotated children); the launch's off frame and cut to Awake on webOS 3 and its font load inside
`fontsReady`'s second; Allo's OTFs from `apps/vega/assets/fonts` (CFF accepted?), Allo's WOFF2 on a webOS 3 set and
the four faces on an Android 9 or Fire OS 7 device; the poster mount's fling test and grain on a low-end Android; the
TV guide with 22/20 px text in its 64 px rows on a 720p webOS panel; the first run's thirds on Vega (`animation.clips`
false shows the whole ring at every step: only its accessibility label counts the steps there); surface, raised and the line edge told apart
from 3 m on an LG and a Samsung panel in Standard and Eco picture modes; the Chromium 68 probe rerun.
`pnpm perf` against the last version before Ink (7 Dec), on the same machine, one test at a time (Dec 2026, host load
3–11): slow-TV key → second frame p90 29–34 ms at 1× and 32–37 ms at 6× on Home, the grid and the channels (before:
31–33 / 33–35), frames p90 16.7 ms, no animation while a key is held, the JS heap 11–14 MB after each run (before:
11–14); the guide, its overlay and Search within budget; the phone's flings (6×) 0–2 frames over 33 ms and no blank
channel row (as before); the web player with its HUD hidden 1.3 % CPU, nothing per frame (no rAF, style, layout or DOM
change). It passes except the soft warm start (first card 486 ms at 1×, 849 at 6×, budgets 450 and 750; the old build
403 and 1114). The earlier failures were the harness: 8 parallel workers, Playwright's routes refetching art already
shown (perf.spec counts only art the page never showed), and specs older than the HUD, the Day logo rule and the Mode
row's order. Costs Ink added: the main chunk +228 KB (avatars' paths 152 KB, the mark's 68 KB; web 650 → 878 KB, webOS
legacy 1979 → 2246 KB, Android's Hermes bundle 4.77 → 5.03 MB), Allo's four faces (321 KB, the first screen waits for
them up to 1 s; before one Onest face, 15–34 KB) and the splash's sequence (the first screen fully shown 620 ms after
ready, 200 ms on lowEnd TVs where it went at once).

**Sources sheet details and order** (Dec 2026): candidates carry what each source says without
opening a stream and are ordered best first (`docs/architecture.md`); Settings › Playback has the automatic pick's
limits and quality filters. Checked: unit tests (the parser on Jellyfin, ffprobe and add-on fixtures; the Xtream mock:
4K copy first, get_vod_info asked once per title, no stream), e2e S18 (phone taps and 1920×1080 keys, Day and Night, a
filter hiding a copy) and the player's source switch. Not checked: a film with several copies in the e2e mock's search
(its search finds a same-named title), a real Xtream panel's get_vod_info, a real Jellyfin server, a TV build (webOS,
Tizen, Android TV) and the Settings › Playback rows by eye; there is no "auto-play with a single source" switch.

**Open gaps**: Stalker portals' own guide is not read (no guide, no link offered); one guide link per source; iOS still
uses our own page stack (next: react-native-screens' native stack per tab; iPad's own tab bar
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
- **Samsung TV**: Tizen Studio's `web-cli` installer, then `package-manager-cli.bin install Certificate-Manager
  cert-add-on TV-SAMSUNG-Extension-Tools`; on Apple silicon Rosetta first (`softwareupdate --install-rosetta`: `sdb`
  and the bundled JDK are x86_64). On the set: Apps, 12345, Developer mode On with the Mac's IP (the set's
  `http://<tv>:8001/api/v2/` shows `developerIP`), restart. `sdb connect <tv>`; Certificate Manager: Samsung, TV, a
  Samsung account login, the set's DUID read over sdb; `PROFILE=<name> scripts/wgt.sh <out.wgt>`, `tizen install -n
  <out.wgt> -t <model>`. `sdb shell 0 debug tvmonkapp0.MonkTV` prints the inspector's port (forward it with `sdb
  forward`).
- **AVPlay, first time on the set** (nothing of it has run on a Samsung yet; one test set, UE50AU7170, Tizen 6.0).
  The mock on the Mac over the LAN (`node tests/iptv-mock/server.ts`, toggles in `/x/<k=v;…>/` paths, counters at
  `/__stats`, `/__reset` between runs); a real account only with its owner's permission and 0 active connections. Look
  at the TV or photograph it: the set answers no screenshots. In order:
  1. A scratch wgt (one page, webapis.js, an `<object type="application/avplayer">`, AVPlay's calls from the inspector)
     plays `/x/edge=1;tslag=10000;maxconn=1/movie/…` as mp4 and as mkv and seeks twice: count the redirects issued and
     the requests to the given URL. If AVPlay goes back to the given URL, mp4 files need the `<video>` exception (Open
     decisions); if not, the contract holds.
  2. The app's wgt: live TS and HLS, catch-up, MP4, MKV (H.264/AAC, HEVC, AC-3; DTS should fail as `unsupported`), and
     the real panel's Rai channels that showed no picture through MSE.
  3. Connections with `maxconn=1;tslag=…`: 50 zaps, 0 refusals, each stream's end before the next one's start; close
     during prepare with `ttfb=60000`; a paused live TS (socket held or dropped); Home and back; what AVPlay requests
     again after a 403, a 458 and a 404.
  4. `onerrormsg`'s JSON for 403, 404, 458, an HTML 200 and a placeholder MP4 on a live URL; `getDuration()` of a real
     live TS and HLS (the placeholder video, Open decisions); `PLAYER_MSG_HTTP_ERROR_CODE`'s data; whether `onerror`
     comes before `onerrormsg`; whether `http_response_header` holds every answer of a panel's 302 chain (only the
     last is read); back or a zap during a seek (the close waits for the seek's answer).
  5. The picture through the see-through page in a preview box and full screen, a hidden (1×1) surface, contain, fill
     and cover; the ink layer's frame times on Chromium 76.
  6. Audio and text tracks in HLS and MKV; which embedded subtitles reach `onsubtitlechange`, and that AVPlay draws
     none itself (nothing twice); add-on SRT files; the sign of `setSubtitlePosition`; seeks in a film and in the HLS
     DVR window; whether `pagehide` fires on exit.
- **Vega**: SDK via `curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash`, `pnpm --filter
  @monktv/vega build`, `vega run-app <vpkg>` (wipes data; `vega device install-app -p` keeps it). The VVD reaches the
  Mac at `10.0.2.2`.

- **Two subtitle lines** (11 Dec 2026): seen in Chromium (e2e S4b: two add-on files shown at once, stacked at the
  bottom, both off with the first). mpv's placement measured with the mpv command line on the Mac (`secondary-sub-pos`
  two lines above a two-line first line, colour and box shared, size set apart). Never run: the iOS, Apple TV and
  desktop apps, Android, Samsung, Vega, LG and VIDAA. Not built: AVPlayer (MP4 on Apple devices; its view draws one
  subtitle file, so it needs a second drawn line).
- **Lines drawn by MonkTV** (12 Dec 2026): Chromium (e2e S4, S4b: the browser draws nothing, the second line smaller
  above the first) and the Android 15 emulator (the film's own line from Media3 and a file in one block). Same build:
  Media3 picked only a film's first subtitle (react-native-video matched the number inside its group: fixed in the
  patch). Built, never run: the iOS simulator app (mpv's and AVPlayer's text handed over, the floating picture's line,
  AVPlayer's second line), the desktop app; Tizen, Vega, webOS, VIDAA on a set. Open: Vega's own captions stay the
  system's (its docs say nothing of reading their text in URL mode; to try on a Fire TV).
- **Not possible, so not shown** (12 Dec 2026): the web's audio delay (a page delays sound only through Web Audio,
  and a `<video>` routed through it plays silence for any stream from another server without CORS, which IPTV servers
  rarely send: one element plays every stream); Vega's speed and request headers (Amazon's w3cmedia lists
  `playbackRate` as unsupported, and URL mode sends the system's own requests); image subtitles on Samsung (AVPlay
  hands over their data, not text, and draws nothing: the line stays empty instead of showing it as letters).
- **Android's media controls** (12 Dec 2026, `NowPlaying.kt`): seen on the Android 15 emulator, the shade showed the
  film's title, poster, bar and pause, and its pause paused the app (the button turned to Play).
- **Desktop CI** (12 Dec 2026): `desktop.yml` builds Windows (x64 zip) and Linux (AppImage) on GitHub; its first runs
  fixed mpv's Windows import library, FFmpeg's package choice, Qt's serialport module, the QML scan and the icon.
  Never run: those builds on a PC. `release.yml` builds every file for a tag (`v*`) and attaches them to its release;
  run once by hand (12 Dec 2026): every job passed (Android TV and phone APKs, unsigned iPhone and Apple TV IPAs on
  macOS 26's newest Xcode, macOS, Windows, Linux, webOS, web, Tizen and VIDAA files). The repo is private: its Actions
  minutes are counted, macOS's ten times.
- **Built, never run** (12 Dec 2026): Now Playing and its buttons on iPhone, iPad and Apple TV (`NowPlaying`) and on
  macOS (`FrameMac.mm`, the media keys; Windows and Linux have none yet); going back in a live channel under mpv (the
  option and the reported window: unit test, and mpv on the Mac kept 70 s of the mock's live TS and sought inside it
  with no new request) and in a live HLS playlist under Media3 (never seen: the window's numbers come from
  react-native-video's progress event).

## Open decisions for the owners

- **One loop on old TVs**: allow exactly one hand-written `-webkit-animation` rotation for the HTML splash's ring on
  `lowEnd` TVs, so a slow webOS 3 start does not look hung (it would need its own rule outside `.go`). Only after it is
  measured on a webOS 3 set at 1× CPU. Recommended: yes, if the measurement holds; the app itself stays still there.
- **Ink parts the first board never drew**, to confirm or redraw (the open eyes of Awake and One eye open, the
  Drawing arc and its ⅞ still pose are confirmed): the favicon tile (the mark on Seal, its Play in Ink); the stacked splash lockup (the board
  only lays the mark beside the word; the brand kit's `lockup-stacked-*.svg` draws it); the Play glyph on buttons (the mark's Play at 24 grid).
  `docs/design/mark/options/v2-n1/` keeps the later N1 eyes (compared and not chosen: the first board's closed eyes
  stay).
- **Sheets on tablets**: an iPad, like most Android tablets, is a wide screen, so a sheet there is the side panel, 24 pt
  inside the top, right and bottom edges and rounded all round, not the phone's bottom sheet attached to the edges.
  Should tablets get the attached bottom sheet too? It would be Sheet.tsx's frame and box choice, not `u.stacked`,
  which lays out the whole phone UI.
- **Samsung's AVPlay, open items** (each waits for the set, Building › AVPlay, first time on the set):
  - XC_VM film redirects: AVPlay opened a finite file 3 times on the set. If each request goes back to the given URL,
    an `edge=1` panel counts each as a connection. Then non-live mp4 would play through `<video>` (the web engine,
    imported only for it), which keeps its redirect; MKV has no such way and would stay a documented Samsung limit.
    Not in the code until measured.
  - `cover` full screen of a picture that is not 16:9 cannot be cropped (the rect cannot pass the screen's edges;
    Samsung's crop is for signage sets): it is letterboxed. Keep that, or hide `cover` on Samsung?
  - An "already connected" video served for a live channel plays as if it were the channel: AVPlay shows neither its
    bytes nor its Content-Type. Once `getDuration()` of real live TS and HLS streams is measured (0 or none), a live
    stream that reports a length could be refused as such a file.
- **Trademark**: a look-alike check for ensō marks and red Play triangles before release.
- **App id** `tv.monk.app` (Tizen `tvmonkapp0.MonkTV`) is a placeholder: settle it before the first release.
- **Licences**: MPVKit is LGPL (iOS, Apple TV); the desktop app built with Homebrew's mpv and FFmpeg is GPL (an LGPL app
  needs mpv `-Dgpl=false` and an LGPL FFmpeg). Third-party notices are missing. Allo is OFL-1.1: its `OFL.txt` ships beside the font files
  (`licenses/` in the web builds, `packages/app/fonts/` for native, `assets/fonts` for Vega) and Settings › About ›
  Licences lists it (the avatars are the app's own drawings). TMDB's free API is non-commercial
  and needs attribution.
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
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code (`MpvPlayerView`, at
  `didEnterBackground`). JavaScript hears 'background' then 'active' once it runs again, and only then the gate opens
  the stream again (a new view, after the old one confirmed it closed). Until Dec 2026 nothing opened it again: back
  from the background a film stayed black for good. 'inactive' alone (Control Centre, the app switcher left at once)
  closes nothing.
- Recheck all of this after every player update. Count requests on the server, including blocked ones.

**Playback**

- Samsung Tizen 6 (UE50AU7170, 10 Dec): its MSE keeps nothing of an H.264 stream with no IDR picture. Broadcast
  rebroadcasts (a real panel's Rai channels: 1080i, open GOP, I slices with recovery points, NAL types 1/6/7/8/9 only)
  append without an error and buffer nothing; audio buffers alone, and after 20 s the player says the provider did not
  answer. Proved on the set with the same x264 clip with and without its IDR (6 s buffered vs none) and with ffmpeg's own
  remux of the captured frames (none). `webapis.avplay` plays the same channel (one connection on a live stream, 245
  ms to close); `<video>` and AVPlay open a finite file 3 times. LG and VIDAA not checked. So the Samsung build plays
  through AVPlay since 11 Dec, with no MSE engine.
- AVPlay (Samsung's API reference): `setStreamingProperty` only in IDLE, before `prepareAsync`; no other call while a
  `seekTo` runs, `stop` and `close` included (a close waits for the seek's answer); the sound switches only while it plays; `setDisplayRect` is on a 1920×1080 screen whatever the page's
  size, and the plane ignores CSS (opacity, overflow); `onerrormsg` (Tizen 6.0+) carries the URL and the HTTP headers:
  never log or show it. Its `CONNECTION_FAILED` is "failed multiple attempts to connect": AVPlay may retry by itself,
  and cannot be told not to.
- Native players report the old position until a seek lands: add repeated presses to the target.
- MPVKit reads the Metal layer size only once: a 1×1 layer gives sound on a black screen. mpv `sub-add` needs a loaded file.
- Media3 logs nothing in release builds; never pass react-native-video's `debug` prop. mpv logs contain URLs: never expose them.
- Media3's FFmpeg extension cannot be added through react-native-video: AC-3, DTS and TrueHD depend on the device.
- YouTube refuses an embed without a Referer (error 152/153): WebViews load with `baseUrl https://<app id>`. Nothing may
  be drawn over a YouTube player; its chrome is hidden only by geometry (`embedFrame`).
- InnerTube answers change: a client that worked stops returning a stream. Test with `curl` before blaming the player.

**Web and TV**

- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS. Browsers cannot set `User-Agent` or
  `Cookie`, so no Stalker.
- TV builds target Chromium 68 (webOS: 38, ES5, with `src/webos3-polyfills.ts`) from `file://`: classic scripts, no `crossorigin`, workers may not start. es-check covers
  syntax only: feature-detect missing APIs by hand, and run `scripts/old-engines.ts` (a missing DOM method fails
  silently: react-native-web skips the measure, Legend List the scroll). core-js replaces JSON.parse with a JavaScript
  parser below Chromium 114 and Array methods below 51 for what the app never uses: `src/legacy-natives.ts` keeps the
  engine's (a webOS 3 set: 23 of 57 s of script in 90 s of use, keys answered in up to 3.9 s; JSON.parse of 1 MB ×5 in
  the 38 snapshot 15.5 s → 0.14 s). react-native-web's `overflow: clip` (Chromium 90) is patched to `hidden`: older
  engines drew a Text's lines past `numberOfLines` over what follows.
- Chromium reads a variable font (`woff2-variations`) from 62, and the 38 snapshot refused fontsource's woff2. Allo
  1.2.4's release WOFF2 and OTF draw in the 38, 53 and 68 snapshots (Dec 2026, a test page: the four weights, Italian
  accents and Cyrillic seen drawn), so every web build ships the release's WOFF2 only, unchanged. A subset or
  re-encoded file must pass the three snapshots again. Never seen on a TV; the OTFs never seen on iOS, Android, Apple
  TV or Vega (Vega configures no font until then).
- Fire TV ignores the Android TV launcher banner; its store listing sets one.

**Sources and catalogs**

- Catalogs can be huge (9k channels, 30k movie rows, 75 MB M3U): stream them, never block the UI. Row indexes change on refresh.
- An M3U link with an Xtream login: use the Xtream API, M3U as fallback. Keep the scheme and port the user typed.
- Almost every M3U row can contain credentials. A Stremio add-on's whole URL is secret.
- Match titles by TMDB id, then by title and year. Never autoplay an uncertain match.
- Stalker: only the identity the user entered; create a link only on Play.
- Jellyfin: DVD and Blu-ray folders start ffmpeg even with `static=true`; exclude them.
- MDBList's public list JSON sends no CORS headers (native only).

**Testing**

- Run `pnpm fixtures` before browser tests: without `test-streams/` the IPTV mock answers 503 for media. A worktree uses
  the main checkout's through `tests/test-streams.ts`.
- A Mac that sleeps during a test invalidates it. A killed run can keep its Vite port: kill it or move the ports
  (`MONKTV_E2E_PORT`, `MONKTV_PERF_PORT`, `MONKTV_PERF_WEB_PORT`, `MONKTV_PERF_FRONT_PORT`).
