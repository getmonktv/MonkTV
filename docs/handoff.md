# Handoff

The rewrite is the only code: `apps/web`, `apps/native`, `packages/{app,player,platform,sources,catalog}`
(see [architecture.md](architecture.md)). The old app, its packages and its tooling were deleted.

## State per platform

| Platform                        | Verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Not verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web (Chromium, WebKit)          | `pnpm e2e`: user-like tests in Chromium (keys at 1920×1080, taps at 390×844): every source kind but Stalker added by hand (through the kind chooser) and played, Settings, Home rows (pasted TMDB links: list, person, collection, studio) and the hero, the first run's Get started card (keys and taps: the kind chooser, a source added, Not now; other specs start with it done), removing from Continue watching (a held finger, a held OK), the next episode on Continue watching after one ends or is marked watched (keys and taps, card and hero, from the start), Live with its preview and search, the full-screen channel list and guide (keys, phone and tablet taps: browsing opens nothing, OK or a tap switches with one open, OK on an ended kept programme plays its catch-up), the Guide, scoped and global search, the title page, profiles (the single user's data kept in the first profile, a kids profile with its own empty Continue watching and Settings reduced to Switch profile, "Who's watching?" by keys at start, a profile's PIN by taps), the Up Next card at an episode's end (countdown, OK, Back, taps, autoplay off), Trakt and SIMKL accounts against `tests/trackers-mock` (the code and QR dialog by keys and taps, the watchlist on My list, paused playback on Continue watching, a scrobble of a film played, disconnect), the player's Episodes and Sources panels (keys and taps, phone upright and sideways: a season list and Back from it, a failed season's Retry, another episode, another source after the first closed, Sources opened while another episode opens, nothing opened while browsing), the player's touch gestures at 844×390 (double taps ±10 s on the same `<video>` src with the ripple, in the middle pause, a held finger at 2× and kept at 2× by a slide up until its pill is tapped, a horizontal drag showing where it goes and seeking once on the same src, a slide for the volume and none for brightness, the lock; on a channel a double tap only toggles the HUD, a swipe zaps with one open, no slide without video volume, locked keys only show "Tap to unlock"; a mouse at 1920×1080 gets no lock), the remote over a hidden HUD (Left/Right show only the bar, Back drops a seek on its way, OK pauses and shows the HUD, Next plays the next episode with one stream), Skip intro (alone with the focus over a hidden HUD, then in the HUD's row; OK and a tap skip; Back hides it, and Back over the HUD keeps it hidden; auto-skip in Settings), credits opening Up Next early and Skip credits on a last episode, against mocked AniSkip and ARM answers, trailers (YouTube stub), a paused film and episode (synopsis, the exact end time under a frozen clock and as the clock turns, following a seek on its way; none on live; keys, taps, a phone on its side), the account dialog, loading, a stalled channel, Jellyfin subtitles, the Playback sheet (speed, Fit/Stretch/Zoom, the subtitles' size, place, colour, background and delay, by keys and taps; the look kept after a restart; no speed on a channel; the preview stays Fit), Android TV's "Type on your phone" through the dev server's stand-in (`?phone=1`: the real phone page at 390×844 by taps, an Xtream panel and a search filled from it, Back closing the code); video visible in the screenshots. `pnpm e2e:iphone`: the `@phone` tests in WebKit as an iPhone 14 (touch, a simulated keyboard). Both also run in Blue, OLED and Light (`MONKTV_E2E_THEME`). `pnpm e2e:player`: max one stream in Chromium and WebKit, a trailer included; a film behind an XC_VM-style redirect costs one panel connection, and an expired target ends it without asking the panel again. | Firefox (not installed here), Safari proper, real IPTV panels.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Tizen, webOS                    | Builds contain only their own target's code (no YouTube driver, no WebView, no `Animated`) and pass ES2017 (`pnpm check`). `pnpm perf` (webOS build, Chrome/68 user agent, 9k channels; 3 Dec 2026 at 1× and 6×, host load 4.3–5.7 on 8 cores; 20× last measured 2 Dec: ≤ 164 ms, no budget): key → second frame p90 ≤ 34 ms; the Guide with a playing band 30 / 34 ms; Search typing: longest task ≤ 65 ms at 6× (Live's search included); no image request within 120 ms of a held key, no animation during a held key; a focused TV poster opens into its wide card only at rest (4 Dec, Home's worst p90 at 1× / 6×: 31 / 32 ms before, 33 / 38 ms after, host load 3.2 then 4.1–9.9, 32 / 33 ms in the final run at load 3.8 / 2.0; modern user agent 31 / 44 ms; no poster opened within 120 ms of a held key); a theme change 8 ms at 1×, 51 ms at 6×; the full-screen channel list over 8,925 channels (4 Dec, load 16–22 on 8 cores): opens in 37 / 218 / 819 ms at 1× / 6× / 20× (budgets 250 / 1000 ms), key → second frame p90 32 / 34 / 127 ms, longest task 0 / 0 / 266 ms, no stream opened by browsing (at 20× the throttled stream can stall, already in the Guide band, and its end closes the list: such a run is reported, not counted); a warm start shows its first card in 378 ms at 1× and 710 ms at 6×, with no list request before it; a phone cold start paints in 713 ms. A first sync of the 9k-channel source (4 Dec): longest task 0 / 71 / 422 ms at 1× / 6× / 20× (before 16 KB chunks: 1.5 s tasks back to back for 20 s at 20×, the freeze an old TV showed). The modern user agent (`MONKTV_PERF_UA=modern`: animations on) stays within the same budgets. Timings vary with the host's load (`results.json` records it).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Never run on a TV, an emulator or Chromium 68 (the perf suite runs in current Chromium). `apps/web/scripts/wgt.sh` and `ipk.sh` were never run: no Tizen or webOS CLI here, no Samsung certificate.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Android phone/TV, iPhone/iPad   | `expo export` bundles both, and the Android TV bundle: expo-image and the splash screen in all; the WebView and the trailer extraction in phones' only; Liquid Glass, the system tab bar and expo-video in iOS only; no web engines or DOM storage; with `MONKTV_TRAILER_EMBED=1` neither the trailer extraction nor expo-video. Types of the native entries pass; `HttpSource.swift` parses with `swiftc -parse`. Only the TV bundle carries the Watch Next code (`tests/build-contents.mjs`). The owner builds and runs the native app on his iPhone (Dec 2026).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Not verified until he runs the checklist below: everything of phase 6 on a device (see the list under the table), the Swift changes of Dec 2026 (subtitle files, call/Siri interruption, single HLS variant), expo-image (needs `prebuild`), the phone preview box under mpv, the keyboard avoidance. Never run on an Android device. Gradle, 4 Dec 2026 (`TV=1 NO_TMDB=1 ABIS=arm64-v8a apk.sh`, host load ~11): `:app:assembleRelease` succeeds, so `StreamConnections.kt`, the Media3 logs change, the TV banner, the phone input and `WatchNextModule.kt` compile into the TV APK (the module's strings and androidx.tvprovider are in its dex); the script's last check then stops on `react-native-web`, a false match inside the bundle's `react-native-webview` string (`packages/player/src/native/trailer.ts`), so it copies no APK (the check needs fixing). No phone APK built. The phone input's server (`packages/platform/android`, Dec 2026) compiles (`:monktv-platform:compileReleaseKotlin` after `prebuild:tv`) and its HTTP handling ran on the Mac's JVM under curl (wrong path 404, page, one POST then closed), an idle or trickling peer cut at 5 s, a POST in flight when the code closes refused with 404 and not delivered; its LAN address lookup, token, Expo events and a real phone are not verified. |
| VIDAA                           | The `vidaa` build (Tizen/webOS pipeline: ES2017 classic scripts, `pnpm check`'s es-check and build-contents). `pnpm e2e:vidaa` (Dec 2026, Playwright's Chromium with a VIDAA U6 user agent, built and served over http://): Get started, a source added by keys, a channel played (video in the screenshot), CH+ ×4 and CH− (427/428) one open, Back (8) to the exit prompt and out through `Hisense_Exit` (a stand-in), one stream. Chromium 88.0.4324 (VIDAA U6's engine, a snapshot under Rosetta, a scratch script: Playwright's locators need 105+): boots, Home, a source added and synced by keys, Live, Movies, the player opens, no page errors.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Never on a TV. No video on Chromium 88: the open-source snapshot has no H.264/AAC (a VIDAA TV has them), and there an MP4 it cannot open reads "Your provider refused the stream". Key codes, `Hisense_Exit` and the codecs come from community ports (Stremio for VIDAA), not from Hisense (its guide's link is dead). How to install: below.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Apple TV (tvOS)                 | `scripts/tvos.sh` builds the unsigned `.ipa` (26 MB, arm64) and the Simulator `.app` (4 Dec 2026, Xcode 27.2; run on tvOS 27.2, Apple TV 4K 1080p); the bundle has only TV code (`pnpm check`: `native tvos`). Driven with the Siri Remote through XCUIRemote (a UI-test runner outside the repo), screenshots looked at: Home, focus moves, a held Down scrolls the channel list, the system keyboard (the mocks' M3U and Stremio add-on links saved, so the keychain works), mock live channels play in Live's preview and full screen under mpv (MoltenVK), a zap closes before it opens (the mock never saw 2 streams), a film from the Stremio mock plays, Play/Pause pauses and resumes it, Left seeks, Menu is Back (full screen, preview, list; at Home the rail, then the exit prompt, then tvOS Home), the remote's Home closes the stream.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Not verified: a real Apple TV (signing, 4K/HDR output, speed, audio formats), the remote's touch surface, Top Shelf (a static image only), subtitles and the Playback sheet on tvOS. Play/Pause does nothing on a live channel (the player pauses only what it can seek). Android TV builds now leave expo-screen-orientation out too (`settings.gradle` checked after `prebuild:tv`; no Gradle build).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Desktop (macOS, Windows, Linux) | `apps/desktop/scripts/app.sh` builds a self-contained, ad-hoc signed `MonkTV.app` (4 Dec 2026, arm64, Qt 6.12 and mpv 0.42 from Homebrew, 393 MB) that starts and plays here (no Homebrew link left: the script checks). Driven like a user over QtWebEngine's DevTools port (keys, mouse clicks), offline but for the mocks, screenshots of the window looked at: Home, Add a source by keys, the mock M3U added, Live by a mouse click, a TS channel in Live's preview and full screen with the HUD over mpv's picture, zaps (the mock never saw 2 streams), Back out of the player, Home closes the stream, a minimized window closes it, a second copy of the app does not start. Through the shell's player: an XC_VM-style film redirect asked once, later requests (four seeks of a 189 MB MKV) only to its target, one connection at a time, stop confirmed with nothing open; HLS live; HEVC + AC3 in MKV decodes and shows. `pnpm check` covers the `desktop` build (build-contents, ES2020). Measured on this Mac: first screen 1.8 s warm (3.2 s first run), ~340 MB RSS at Home, ~410 MB playing.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Windows and Linux: `.github/workflows/desktop.yml` (manual) was never run. Another Mac (needs a Developer ID signature and notarization), Intel Macs, gamepads (no pad here), media keys, a film or series played through the app's title page (the catalogue was offline in the test), subtitles, HDR, audio passthrough, https streams (FFmpeg's TLS with the system's certificates), Stalker (not offered: browser rules, as on the web), a real account.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| Vega OS (Fire TV)               | Vega Virtual Device only (SDK 2.0.15159, macOS arm64, 4 Dec 2026), Release build, remote keys from `inputd-cli`, against `tests/iptv-mock`: the app starts on Home (Cinemeta), the remote moves the focus and a held arrow scrolls a channel list; an M3U playlist is added with the system keyboard; live MPEG-TS plays in Live's box and full screen, live HLS (TS segments) and an MP4 film play; zapping twice and leaving the player keep **1** connection, each closed before the next opens; Home closes the stream at once and nothing reopens on return. `pnpm check` builds-contents the Vega bundle when `pnpm vega:bundle` ran.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | Any real Fire TV device; MKV, seeking within a long file, audio and subtitle tracks, the picture's fit, resume position, Xtream/Stalker/Jellyfin/Stremio sources, a dropped live stream (no network state API: never reopens), redirect reuse of films (the system's player follows redirects itself), performance (`lowEnd` is false, unmeasured), the TMDB build, sideloading.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

**Voice search (Dec 2026):** verified only on the web against a scripted recognizer (`voice.spec.ts`, Chromium keys
and taps, WebKit iPhone taps): the microphone, the words filling the field, the search, a second press, Back, the
errors, no microphone without the Web Speech API; unit tests for the native session rules with the module mocked
(one native run at a time; a stop or cancel before the recognizer started waits for its start, as iOS starts and
aborts in separate tasks; the iOS audio is put back at the run's end; it listens in en-US or it-IT, as iOS lacks
many language-region pairs such as en-IT);
`expo export` bundles expo-speech-recognition in Android, iOS and Android TV; `expo config` shows RECORD_AUDIO,
microphone `required="false"`, the recognizer `<queries>` and the iOS usage strings. **Not verified:** any real
recognition (no microphone or recognizer in tests: Chrome's and Safari's services, iOS, Android, Android TV's remote
microphone through the in-app button), the iOS audio session put back after listening (a film's sound afterwards),
the permission dialogs. **Android TV's remote microphone key** opens Google's assistant, not the app: react-native-tvos
does not deliver a search key, and landing in the app needs a searchable activity plus a native module to pass the
query to JS; not done.

**Profiles (Dec 2026):** verified on the web only (`profiles.spec.ts`: Chromium keys at 1920×1080 and taps at
390×844, P2 also in WebKit as an iPhone; unit tests for migration, quick switches and per-profile recent searches). Not
run on a device (native picker, the system tab bar hidden behind it, PIN entry on a TV IME or an iPhone keyboard). A
kids profile can still reach Settings from a title page's "Add a source" (it then shows only Profiles), and TV's
empty state still says to add a source (without the button); TV's Open sources button hidden for kids has no
e2e (it needs a source without any guide). The warm start reads `app:profiles` before the user state (one more kv
read, not measured with `pnpm perf`). The theme is per device, not per profile. Android TV's Watch Next row shows the
profile in use's Continue watching (the last one used while the start picker shows; a card opened then still waits
for a profile and its PIN); not run on a device.

Also not done or not verified: MDBList rows on a device (native only; the loader runs against the mock's
`/mdblist/`, the web refusal in e2e), Stalker and Jellyfin only against mocks, no real TMDB, Cinemeta, MDBList or
YouTube request in tests (the IPTV mock answers them).

**Playback sheet (Dec 2026), not verified on a device:** iOS: mpv's options set while playing (`speed`, `sub-delay`,
`audio-delay`, `sub-scale`, `sub-pos`, `sub-color`, `sub-border-style` (mpv 0.38+; MPVKit 1.0.0's mpv not checked),
`sub-back-color`), the `fit` prop and the canvas scaling (Zoom, Stretch), subtitles raised by what Zoom cuts; an ASS
file keeps its own look but for the size. Android: `rate`, `subtitleStyle` (size in sp, always given, 5.33 % of the
player's height at 100 %; place and what Zoom cuts as paddings, worked out from the picture's size in `onLoad`: if
Media3's subtitle view is not in the picture's frame as read in media3-ui 1.8.0, Zoom puts the cues too high),
`resizeMode` stretch. Web: the subtitle look (`::cue`, the track box moved up) is checked in Chromium only, not WebKit
or Safari (whose own caption settings may win over `::cue`); Tizen and webOS: Chromium-based, same rules, not run.
Swift parses with `swiftc -parse`; no Kotlin changed.

**TV (Dec 2026):** Live and the Guide are one section, TV (`screens/tv`), reproducing ARVIO's TV screen
(`ui/screens/tv/live/LiveTvScreen.kt` with `CategorySidebar.kt`, `LiveDrawerWorkspace.kt`, `MiniPlayer.kt`,
`EpgGrid.kt`, `ChannelRow.kt`, `ChannelProgrammeCanvas.kt`, `ChannelContextMenu.kt`, `SearchOverlay.kt`,
`LiveTvGroupHome.kt`, `MobileChannelList.kt`, `EpgProgramActions.kt`, `LiveTvStartup.kt`). Verified on the web only
(`tv.spec.ts`: Chromium keys at 1920×1080, taps at 390×844, a 1180×820 tablet; `pnpm perf`'s TV run). Not reproduced:
ARVIO's Sports guide, multiview, recordings and reminders, quality variants, locked categories (PIN), moving
favourites up and down (the user state keeps them in the order they were added), the guide-fix dialog, the fullscreen
HUD's own key plan (Up/Down zap, Right the previous channel: MonkTV's player keeps its own), the in-player guide
overlay's layout (`FullscreenGuideOverlay.kt`, `QuickZapOverlay.kt`: MonkTV's `player/Channels.tsx` is unchanged while
the player is restyled), a catch-up played in the preview first (ARVIO's TV does; here it opens full screen, as on
ARVIO's phones), the drawer's slide (it opens at once), and the phones' Sports tile. "Watch from the start" asks the
provider for the on-air programme's catch-up: tested only against the mock. Phones keep "Go to…" on the guide's day
(ARVIO's compact header has arrows, which design.md forbids). Not run on any device.

Skip segments were not run on any device, and IntroDB in no build: it is native only (its CORS allows only
introdb.app), so its answer is read only in unit tests, while the e2e use AniSkip and ARM, as the web and TVs do. The
three APIs were checked by hand on 4 Dec 2026 (keyless GETs; their shapes are in
`packages/catalog/test/segments.test.ts`).

**Not verified on any device (phase 6, Dec 2026):** the full-screen channel list and guide (Left, Guide or the Channels button over a live channel; Android TV's remote, iPhone and Android touch, an iPad in both orientations, a TV's own Guide key), the player's Episodes and Sources panels (remote, touch, a switch in mpv or Media3; a season of hundreds of episodes on a slow TV: the list is windowed like the Schedule's, not in the perf suite), the opened TV poster on Home (seen only in the webOS build in
headless Chromium and tested only by `pnpm perf`, as e2e never runs as a TV; with a real title logo in it never, as
the mocks' logos 404), the Android TV launcher's Watch Next row (publishing,
updates, removal, the card opening the title page and stopping the player; `WatchNextModule.kt` compiles in the TV
APK, never run), Skip intro / recap / credits (the seek to a segment's end in mpv and
Media3, the button's focus with Android TV's remote, a tap on phones, IntroDB's times against real files), Home's Get
started card (first focus on Android TV, under the hero on phones), the Up Next card (Android TV's remote, iPhone and
Android touch, the countdown stopping in the background, an episode ending in mpv or Media3), Liquid Glass (the system
tab bar of react-native-screens on iOS 26.1+, the app's dock before it, Back, sheets), each tab kept in a hidden
`Activity`, the iOS edge swipe and the page kept below it (React `Activity` on Fabric), the sheet drag and grabber, the
Android ripple, the M3 bar, the iOS and Material switches, Android predictive back, native animations, the paused
player's synopsis and end time (a phone on its side keeps them to 2 caption lines above the transport; Android TV; a
seek while paused stays 'paused' in mpv and Media3, and Media3 leaves 'buffering' when ready again), `setAppearance`
(status and navigation bars, keyboard, glass per theme), the iOS, Android and webOS launch screens, the phone hero
swipe, the long press on Continue watching (touch and Android TV's OK), the next episode on Continue watching after an
episode ends in mpv or Media3, a Release build in Xcode stopping without the TMDB key, MDBList rows, pasting a link on
an iPhone keyboard or a TV IME, trailers (an extracted stream in expo-video on iOS and in react-native-video on Android,
the WebView fallback: autoplay, Referer), and the redirect reuse of films in `HttpSource.swift` and
`StreamConnections.kt` (the Swift parses with `swiftc -parse` and its helpers ran under swiftc; the Kotlin compiles in
a TV APK, never run).

**Player HUD in ARVIO's manner (Dec 2026), not verified on a device:** the icon row with the focused icon's name above
it (no Play button on TVs: OK pauses), the bar alone while Left/Right seek over a hidden HUD (Back drops the seek, OK
seeks at once), OK over a hidden HUD pausing, the remotes' Next/Previous keys (Android `KEYCODE_MEDIA_NEXT/PREVIOUS`,
Tizen `MediaTrackNext/Previous` registered, codes 10233/10232; webOS and VIDAA only through the DOM key names), the
title's logo over a slow TV's HUD and pulsing while a title opens, the HUD's fade, Up Next 15 s before the end of an
episode of 5 min or more with no credits segment, and on touch: the middle double tap, 2× kept by a slide up, the
horizontal scrub, a swipe that zaps a channel, the time left (a tap shows the length), the audio · subtitles · speed
line under the bar. Phones lost ±10 s and ⌃ ⌄ (the gestures do them; builds without gestures keep them).

**Player gestures (Dec 2026), not verified on a device:** brightness (expo-brightness: Android's window, iOS's screen
until restored or locked), the volume in mpv (`volume`) and Media3 (`volume` prop), 2× in mpv (`speed`) and Media3
(`rate`), PanResponder under real fingers on iOS and Android, a slide near the screen's edges against the system's own
gestures, Android's Back while locked, iOS handing the system's brightness back when the app goes to the background
(and taking the player's again on return), VoiceOver/TalkBack activating the picture. The Swift parses (`swiftc -parse`); `expo export` drops expo-brightness and the
recognizer from the TV bundle (`tests/build-contents.mjs`). The volume is the video's, not the system's (no module
for that), and lasts for the session. New native module: expo-brightness (needs `prebuild`; `WRITE_SETTINGS` blocked,
not linked in TV builds).

**Three connections when opening a film** (reported 2 Dec on his Xtream panel: 3 for ~12 s, then 2, then 1): XC_VM /
Xtream Codes panels count a connection for every redirect they hand out, and every request of a film (start, index,
seeks) went through the panel URL. Now only a film's first request goes to the panel; the rest go to the redirect
target, with one fresh redirect if the target fails (iOS, Android; Chromium already did this, measured with the mock's
`edge=1` panel mode in headless Chromium; **Tizen and webOS were not measured**: their `<video>` uses the TV's own
media pipeline). On the web an expired target ends the film as 'network' (Play again). iOS limits: FFmpeg follows the
first request's redirect itself and sends it every header (Authorization too, for Stalker and Jellyfin), and it
reports a 410 like any unnamed 4xx, so a 410 from the target ends the film instead of asking the panel again. `mpv-measure.md`'s option
changes (`interleaved_read=0`, subtitles by `sid`) were not applied: not proven safe, and after the fix their extra
requests go to the edge, which the panel does not count. Not verified until the checklist below.

**Trakt and SIMKL (Dec 2026):** optional accounts in Settings › Accounts (see architecture.md). To ship them, register
an app at trakt.tv/oauth/applications (redirect URI `urn:ietf:wg:oauth:2.0:oob`) and at simkl.com/settings/developer,
and put `MONKTV_TRAKT_CLIENT_ID`, `MONKTV_TRAKT_CLIENT_SECRET` and `MONKTV_SIMKL_CLIENT_ID` in the repo-root
`.env.local` (never committed); a build without them hides Accounts. Like the TMDB key, the keys ship inside the
bundle. Tested only against `tests/trackers-mock` (unit tests and `accounts.spec.ts`, Chromium); **never against the
real services**: their answers are written from their docs (context7, Dec 2026) and ARVIO. Real CORS preflights of
both APIs allow any origin (checked with curl); SIMKL allows other headers with `*`, which Chromium 68 may not accept
(only Authorization and Content-Type are sent). Not verified: a real login, a QR code scanned by a phone, Trakt's
pagination and token refresh on the live API, SIMKL anime ids, TV builds, iOS and Android (`pnpm native:export`
bundles it for iOS, Android and Android TV; nothing ran on a device or simulator). Accounts belong to a profile (a
kids profile has none: Settings shows it only Profiles); a switch is tested in unit tests only. Favourite titles,
which the title page already kept, now show on Home as My list (also with no account).

**TMDB key in native builds:** the key reaches a native bundle only from the repo-root `.env.local` of the Mac that
bundles. Without it Metro stops with `MonkTV: no TMDB key. Put MONKTV_TMDB_KEY=<key> in <repo>/.env.local …`:
`expo start`, `ipa.sh`, `apk.sh`, and the "Bundle React Native code and images" step of a **Release** build in Xcode
(Archive). A Debug run in Xcode (the Run button) bundles nothing (the template skips Debug): the app loads from
`expo start`, which is where it stops; a Metro already running from before, started with the key, would serve that
bundle, so quit it first. **When it stops:** copy `.env.local` (one line, `MONKTV_TMDB_KEY=<key>`) to the repo root on
that Mac and start again; a key from the shell does not reach an Xcode started from the Dock. To build on Cinemeta on
purpose (English only, no cast photos, no similar titles), set `NO_TMDB=1`: in the shell for `expo` and the scripts,
and for a Release build in Xcode as `export NO_TMDB=1` in `apps/native/ios/.xcode.env.local` (a `prebuild --clean`
removes it). `NO_TMDB=1` bundles no
key even when there is one; `pnpm native:export` (a contents check) always uses it. After a build the scripts print
only `TMDB key: bundled | missing`, never the key.

**Before the next Xcode or Gradle build:** copy `.env.local`, then `pnpm install` and
`pnpm --filter @monktv/native prebuild:ios` (or `prebuild:android`, `prebuild:tv`): new native modules
expo-glass-effect, react-native-webview, expo-application (and expo-image since Dec 2026; expo-video and
react-native-screens, both on iOS only, since 3 Dec 2026; expo-speech-recognition and the TV build's androidx.tvprovider
(`WatchNextModule.kt`), since 4 Dec 2026).

**Trailers without YouTube's marks (Dec 2026, owner's decision):** phones and tablets take the trailer's stream from
InnerTube's player API (`packages/player/src/native/youtube.ts`, as ARVIO's and Nuvio's previews do: the iOS app,
then the Quest app, one request at a time, cancelled when the trailer stops) and play it in the device's player
(expo-video's AVPlayer on iOS; on Android react-native-video, the streams' own Media3, through StreamConnections); if
no app gives a stream or it fails before playing, YouTube's embedded player (WebView) takes the same id. **This breaks YouTube's
terms of service, and stores may reject it.** Store builds must set `MONKTV_TRAILER_EMBED=1` (in the environment of `ipa.sh`,
`apk.sh` or `expo start`; for Xcode, `export MONKTV_TRAILER_EMBED=1` in `apps/native/ios/.xcode.env.local`): the bundle then has neither the extraction nor expo-video
(`ipa.sh` and `apk.sh` print `trailers: extracted | YouTube player only` and fail on a mismatch); expo-video stays
linked on iOS, unused. The client versions in `youtube.ts` go stale: when trailers fall back to the embed everywhere,
update them from ARVIO or yt-dlp. Android links no expo-video (app.config.js), so Media3 stays at react-native-video's
1.8.0. TV builds (`EXPO_TV=1`, also the TV APK installed on a phone) carry the extraction but no WebView (`apk.sh`
prints `trailers: extracted`, or `none` with `MONKTV_TRAILER_EMBED=1`, and fails otherwise); Apple TV links expo-video
for them (Dec 2026). Every player crops the picture to its box (cover); YouTube's player, where it is the only way
(web, VIDAA, a phone's fallback), is framed so its chrome lies outside the box (`embedFrame`) and stops 20 s before
the end. Not verified on any device: the cropped embed on a real YouTube page (only the mock's stand-in, whose title bar
and logo sit at its frame's edges), trailers on Android TV, Apple TV and VIDAA.

Open gaps (not fixed yet):

- iOS native navigation: the system tab bar is native, the page stack is still ours (`Stack.tsx`, `Header.tsx`). The
  next step is react-native-screens' native stack inside each tab (glass navigation bar and Back, large titles, the
  system back swipe, `formSheet` sheets), and
  the iPad's own tab bar or sidebar in place of the rail.
- Subtitle files of add-ons and Jellyfin: shown on the web; on iOS given to mpv (not verified on a device); not on
  Android yet (needs a device).
- Channel groups can be hidden and ordered, not renamed or locked.
- iOS refuses an HLS master whose audio is a separate playlist (EXT-X-MEDIA) as unsupported; mpv `audio-files` was
  not tried.
- Native low-end detection (Fire TV Stick: needs a device to set the threshold); no diagnostics log.
- Android: video froze while audio went on (old app, needs a device).

Seen with the old app and not rechecked: the iPhone app crashed once in `AURemoteIO::Start` after the Mac woke.

**Installing on an iPhone with a free Apple account:** in Xcode › Signing & Capabilities pick the Personal Team (change
the bundle id locally if `tv.monk.app` is taken); turn on Developer Mode on the phone and, after the first install,
trust the developer (Settings › General › VPN & Device Management); the profile expires after 7 days, so build again.
MPVKit is linked statically, so an embedded framework signed by another identity is not a cause. Use the paid team
for TestFlight and releases. If `0xe8008018` or `0xe8008024` comes back, note which one and at which step.

**Simulator builds:** leave signing on (no `CODE_SIGNING_ALLOWED=NO`), so Xcode embeds the simulated entitlements.
Without them the keychain refuses the app and saving any source fails ("Something went wrong") after the server answered.

## Owner's device checklist (phase 6)

Nothing here counts as verified until he runs it. Live and film checks need his permission and 0 active connections.

**Before building (every Mac that builds):** pull `main`, copy `.env.local` to the repo root, `pnpm install`, then
`pnpm --filter @monktv/native prebuild:ios` (`prebuild:android`, `prebuild:tv`): it adds the new native modules
(expo-video; react-native-screens, pod RNScreens, on iOS only). Without the prebuild the app crashes on the title page
or at launch. The prebuilt Podfile sets `REACT_NATIVE_NODE_MODULES_DIR` (app.config.js): without it react-native-svg's
podspec cannot find React Native under pnpm and `pod install` stops with "Invalid RNSVG.podspec".

**iPhone (iOS 26):**

0. **No build without the TMDB key:** quit any Metro that is running, move `.env.local` away. Debug (Xcode's Run):
   the build passes, since it bundles nothing, and `pnpm --filter @monktv/native start` stops with `MonkTV: no TMDB
   key. Put MONKTV_TMDB_KEY=<key> in …/.env.local …`. Release (Product › Archive, or `ipa.sh`): the "Bundle React
   Native code and images" step fails with the same message. Put it back: both pass. (`export NO_TMDB=1` in
   `apps/native/ios/.xcode.env.local` builds a Release on Cinemeta on purpose; remove it afterwards.)
1. Opzioni › Informazioni: the TMDB key reads "Inclusa" (not "Nessuna (Cinemeta)"); a title page shows the Italian
   overview, cast photos and "Altri titoli simili", and scrolls to the end.
2. Launch: the whole logo, big, on navy, no square tile; it fades into Home with no black frame.
3. **iOS 26.1 or later:** the tab bar is the system's: Liquid Glass, 4 tabs (Home, Film, Serie, Diretta) and the search
   button apart at its end, **no "More" tab**. Settings is the gear at the top right of Home: it opens Opzioni as a
   page of Home with ‹, and ‹ returns to Home; the gear reads well on Blu, OLED and Chiaro. Open Opzioni from the gear,
   scroll it a little, tap Film, tap Home: Opzioni is still there with ‹, scrolled where it was. The bar shrinks while
   Home, Film or Serie scroll down and comes back on scrolling up; posters show through it. Each tab keeps its pages:
   open a film from Home, tap Film, tap Home: the film is still there; tap Home again: Home. In Xcode's console (Debug), no
   `[RNScreens] … is supported for iOS >=` warning. **Before iOS 26.1** (26.0, or an older iPhone) the app draws its
   own bar instead (the web's dock: a pill of the same 4 tabs, the search circle, the gear on Home), and a tab opens its section at its root. TV: the preview's video shows inside the tab. The bar hides in the
   full-screen player (also in landscape) and in the add-source form. Light and OLED: the bar follows the theme. A
   toast sits above the bar. The edge swipe still goes back inside a tab. A film no source has: Apri le opzioni shows
   Opzioni in that tab, ‹ returns to the title.
4. Home on a fresh install: the card "Inizia" under the hero, its buttons above the tab bar; Aggiungi una fonte opens
   the kind chooser, ‹ returns; once a source is added the card is gone, also after removing it (Non ora, tried on
   another fresh install, hides it for good). Swipe the hero; the dots follow; Play/Resume. A cold start shows pulsing
   rows. Hold a Continua a guardare card for half a second: a sheet offers "Rimuovi da Continua a guardare"; the card
   leaves the row (for a series, no older episode takes its place) and stays gone after a restart; its title page still
   offers Riprendi; playing it again brings it back. A short tap still opens the title; a scroll that starts on a card
   does not open the sheet.
5. Open a film, drag slowly from the left edge: the page follows the finger and Home shows underneath; released past
   40 % it goes back at the same scroll position, earlier it snaps back, a short flick goes back; afterwards the page
   still takes taps. The glass ‹ does the same slide. A tap or a vertical scroll that starts at the very left edge
   (the ‹, the first poster of a row) works as anywhere else.
6. Sheets (audio, sources): float with rounded glass corners; dragging the top down closes them; ✕ still works.
7. Settings: iOS switches. Aspetto › Chiaro: white app, dark status bar, light keyboard in Search; OLED: black.
   iOS Settings › Accessibility › Display & Text Size › Reduce Transparency: frosted, still legible. Accessibility ›
   Motion › Reduce Motion: no slides, no autoplaying trailer, fades stay.
8. Settings › Home: move a row; add a Filters row; Incolla un link: paste a TMDB collection, person or studio link
   (e.g. `https://www.themoviedb.org/collection/10-star-wars-collection`) and an MDBList link (e.g.
   `https://mdblist.com/lists/linaspurinis/top-watched-movies-of-the-week`): each shows its posters and TMDB's name
   with no key asked, and shows on Home after a restart.
9. Movies 🔍 finds only movies. Add a source › Xtream panel: server, user and password on one page. Search › 🎤:
   iOS asks for the microphone and speech recognition once; the words fill the field while spoken and the results
   follow; then play a film: its sound is normal (speaker or AirPods, full volume).
10. A film with a trailer: after 2 s it plays muted in the box under the bar, **with no YouTube logo, title or
    controls** (the extracted stream in expo-video); Sound on works; Play → the trailer is gone before the film
    starts; backgrounding the app leaves no sound; music from another app keeps playing while the trailer is muted.
    In flight mode, then online again, a trailer still comes (the YouTube player when the stream cannot be had).
    Leave a title page right after it opens and open another within 5 s: one trailer, no sound from the first.
11. **Connections:** open The Mosquito Bowl, seek twice, watch the panel: it must show **1**. TV: a channel in the
    preview, then Search and back by swipe; TV's 🔍 a programme airing now plays in the preview: always 1.
12. **Up Next:** an episode with a next one, seeked to its last seconds: at its end the card "Prossimo episodio" shows
    the next episode's still and name and counts down "Inizia tra 10 s"; at 0 the next episode plays (the panel never
    shows 2); Riproduci ora plays at once; Annulla returns to the series page and nothing plays later. Send the app to
    the background during the countdown: nothing plays; back in the app the countdown starts again from 10.
    Then Home: Continua a guardare shows the series as "S… E… · Prossimo episodio" with no progress line, and Play on
    the hero reads "Riproduci · S… E…"; a tap plays that episode from its start (panel: 1); held, it can be removed.
13. **Player gestures** (a film, panel: always 1): a double tap on the right half jumps 10 s with "+10 s", each quick
    tap after it 10 s more; the left half goes back; a held finger plays at 2× until it lifts (not on a channel); a
    slide on the right half sets the volume, on the left the brightness. Dim the screen, press Home: the home screen
    and other apps are at the old brightness; back in the player it is dim again; leaving the player restores it. The
    lock: no HUD, no gestures, a tap shows "Tocca per sbloccare". VoiceOver: the picture reads "Mostra o nascondi i controlli", a double
    tap shows the HUD. A double tap in the middle pauses; held and slid up, 2× stays until its pill is tapped; a finger
    dragged sideways shows "+1:30" and seeks once when it lifts (panel: 1); on a channel a swipe to the left zaps to the
    next one (panel: 1). With the remote: Left/Right with the HUD hidden show only the bar, OK pauses and shows the HUD,
    the remote's ⏭ plays the next episode (panel: 1).
14. **Skip:** a series episode IntroDB knows (e.g. Breaking Bad S1 E2): "Salta la sigla" shows at the intro, bottom
    right; a tap skips to its end (panel: 1). Near the credits the Up Next card opens before the end. Opzioni ›
    Riproduzione › Salta sigle e riassunti on: the next intro goes by alone. On Android TV with the remote: the button
    has the focus while the HUD is hidden, OK skips, Back hides it, Left/Right still seek.
15. **Panels:** in an episode, tap the picture, Episodi: the season's episodes, the one playing checked; Stagione 1 ›
    lists the seasons; another episode plays (panel: 1). Fonti: the source playing pinned "In riproduzione", the other
    sources found listed; another one plays the same episode from the same point (panel: never 2).
16. **Channel list:** a live channel full screen, tap Canali: the categories pill, the channels, ⓘ shows a channel's
    days and programmes; scrolling and ⓘ open nothing (panel: 1); a tap on another channel switches (panel: 1).
    On an iPad: in landscape the guide column, in portrait ⓘ on each row; ✕ closes it.
17. **Playback sheet:** a film with subtitles (Jellyfin or an add-on), the player's Riproduzione button: Velocità
    1.5× plays faster; Immagine Zoom fills the screen with no bars and the subtitles stay readable, Allunga stretches,
    Adatta comes back; Sottotitoli: Dimensione, Posizione, Colore, Sfondo change the text at once; Ritardo +1 s shows
    each line a second later; Ritardo audio −0.2 s; quit and restart the app: the subtitles keep their look, the speed
    is 1× again. A channel: no Velocità. On a phone, a held finger plays at 2× and goes back to the chosen speed when it
    lifts. The panel never shows 2.

**Android phone (if built):** the Gradle build passes and links no expo-video (`settings.gradle` has
`expoAutolinking.exclude = ['expo-video']`); a trailer plays with no YouTube marks in react-native-video (fades in its
box, muted, no sound after backgrounding), and Play → a film then opens with **1** panel connection; the M3 bar with its pill and ripple, ← in headers, sheets with a handle and 28 dp
corners, the back gesture (predictive) goes back, the launch logo fits the circle, light bar icons on Blue/OLED.
The player gestures as on the iPhone (item 13); Back while locked only shows the unlock button; no `WRITE_SETTINGS`
permission in the manifest.

**Android (phone and TV):** the Playback sheet as item 17, without delays, colour or background (the system's caption
settings decide those); the subtitle size and place follow the steppers, each step a bit bigger; with Zoom on a 16:9
film (phone) and a 2.39:1 film (TV), the subtitles stay whole on screen.

**Android TV:** on a first install the focus starts on the Get started card's Aggiungi una fonte; Down reaches the rows,
Up comes back to the card. Search: Right from the field reaches 🎤, OK asks for the microphone once, then speak into
the remote: the words fill the field (a TV without a microphone or recognizer: no 🎤, or a "not available" note).
Focus lifts smoothly when holding Right; if it stutters, Aspetto › Animazioni off. Home: resting on a poster opens it
into a wide card (backdrop, logo or name, synopsis) within a fraction of a second; holding Right opens nothing until
released. No trailers. The TV APK installed
on a phone: a title page opens with no trailer and no crash. Hold OK on a
Continua a guardare card: the remove sheet opens, not the title page; a short OK opens the title; after removing, the
focus is on the card that took its place. Up Next as on the iPhone (item 12) with the remote: the card has the focus
on Riproduci ora at once, OK plays, Back returns to the series page. Panels as item 15 with the remote: OK on
Episodi starts on the episode playing, Back closes the panel and the player goes on.
A live channel full screen: Left opens Canali (categories, channels, the focused channel's days and programmes);
holding Down through All channels stays smooth and the panel keeps 1 connection until OK on another channel, which
then shows 1 again; Back closes it.
**Type on your phone** (never run on a TV; see the table): Aggiungi
una fonte › Pannello Xtream › "Scrivi dal telefono": a QR code and the TV's address; scan it with a phone on the same
Wi-Fi: a page with Server, Utente, Password (empty); fill them, Invia alla TV: the dialog closes, the fields are
filled, the focus is on Aggiungi, OK adds the panel. Open the code again and press Back: the phone's Invia now says
the code is closed, and the address no longer answers (`curl` from the Mac: connection refused). Cerca › "Scrivi dal
telefono": a title sent from the phone is searched. The TV on Ethernet and on Wi-Fi; a phone on mobile data cannot
reach it. The TV APK installed on a phone shows no button.
**Watch Next (Android TV launcher):** play a film for 2 minutes and press Home: the launcher's "Play Next" / Watch
Next row shows it with its backdrop and a progress bar; finish an episode (Up Next shows): the next episode's card
("S… E…", no progress). Select a card: MonkTV opens on that title's page (cold start and from the background, also
while the player was shown), **nothing plays** until Riproduci / Riprendi (panel: 1). Remove it from Continua a guardare
in the app, press Home: the card is gone; finish a film: gone. Remove a card in the launcher: it does not come back
until the title is played again. The TV APK on a phone: no crash, nothing published. Google TV shows another app's
Watch Next only once the app is certified (below): test on an Android TV launcher first.

**Store builds (TestFlight, Play):** `MONKTV_TRAILER_EMBED=1 ./ipa.sh` (or `apk.sh`) prints `trailers: YouTube player
only`; in Xcode, `export MONKTV_TRAILER_EMBED=1` in `apps/native/ios/.xcode.env.local`. Trailers then show YouTube's
player.

**Vega OS (Dec 2026):** `apps/vega` (React Native for Vega 0.83, Amazon's `@amazon-devices/*` packages) bundles the
shared packages through their `vega` entries. The SDK installs without an Amazon login
(`curl -fsSL https://sdk-installer.vega.labcollab.net/get_vvm.sh | bash`, then `vega virtual-device start`); a build
is `pnpm --filter @monktv/vega build` (`apps/vega/scripts/vpkg.sh`), `vega run-app <vpkg>` installs it (it wipes the
app's data; `vega device install-app -p` keeps it). Screenshots: `screencapture -l <window>` of the Vega Virtual Device
window (its `screenshooter` cannot write). The VVD reaches the Mac at `10.0.2.2`. Owner blockers: a Fire TV on Vega OS
in developer mode for a real test (the VVD is not a device), and an Amazon developer account only to publish.
Amazon's packages are under the Program Materials License (not open source); `@sinonjs/text-encoding` is Apache-2.0 or
Unlicense. A stream that needs request headers (Stalker's User-Agent, an M3U `#EXTVLCOPT`) fails as unsupported: URL
mode sends the system's own request. Text fields open Vega's full-screen
keyboard (`platform.keyboardOverlay`: no keyboard padding). Secrets are kept with the rest of the app's data
(AsyncStorage, app-private): Vega has no secure store for apps.

**Cards layout (Dec 2026):** checked only in Chromium at 1920×1080 by keys (`layout.spec.ts`, `setup.spec.ts` G1)
and at 390×844, and its slow-TV keys with `MONKTV_PERF_LAYOUT=cards pnpm perf`. Not verified on any device: the top
bar and the posters on a real TV (Android TV, Apple TV, Tizen, webOS, VIDAA, Vega), the trailer inside a card from
the extracted stream (Android TV, Apple TV), on a slow set (no trailer: `lowEnd`).

**TVs and web:** webOS shows the navy logo splash; Tizen and webOS have no trailers (the art); the web and VIDAA play
them in YouTube's player, bare: check on a real page that no title, logo or button shows at the start, on a pause or
near the end.
**Connections (each TV, and the web):** open The Mosquito Bowl, seek twice, watch the panel: it must show **1**. Redirect
reuse was never measured on Tizen or webOS.

## Open decisions for the owner

- **Look**: the app is restyled "dark premium" (Navy + Gold by default; Settings › Appearance has the theme and the
  accent). Checked on screenshots in Chromium at 1920×1080 (keys), 1440×900 and 390×844 in Navy, OLED and Light with
  several accents; not yet on a real TV, iPhone or Android device. On a TV check that the thin ring reads from the sofa
  and that the glows show no banding on 8-bit panels.

- **App id** `tv.monk.app` (Android, iOS, webOS; Tizen `tvmonkapp0.MonkTV`) is a placeholder. Settle it before the
  first release: changing it later loses user data.
- **TMDB terms** (the bundled key stays, with the user's own as an option, as in ARVIO and Nuvio): the free API is non-commercial and needs attribution (Settings shows a text line; the logo rules
  are not checked).
- **MPVKit is LGPL** (iOS and Apple TV engine): check linking and notice duties. Third-party license notices are missing.
- **Desktop licences**: Qt is LGPLv3 (linked dynamically, as the bundle does). Homebrew's mpv and FFmpeg are GPL builds
  (x264, x265), so the macOS app as `scripts/app.sh` makes it is GPL; the Windows workflow uses an LGPL FFmpeg but
  shinchiro's mpv (GPL). An LGPL app needs mpv built with `-Dgpl=false` and an LGPL FFmpeg. Decide before a release.
- **Desktop distribution**: a Mac other than this one needs a Developer ID certificate and notarization (Apple account);
  Windows wants a code-signing certificate (SmartScreen); run `.github/workflows/desktop.yml` by hand to get the
  Windows zip and the Linux AppImage, then try them on real machines.
- **Apple TV signing**: `tvos.sh <out.ipa>` builds unsigned. An Apple TV install needs Xcode with the device paired
  (Personal Team for tests) or the paid team for TestFlight; not tried.
- **Google TV Watch Next**: Google TV shows an app's Watch Next programs only once the app is certified with Google
  (Android TV launchers show them at once). Apply before the Play release if the row is wanted there.
- **VIDAA install**: VIDAA has no packaged apps: the TV opens an app by its URL. Its store takes only partners'
  hosted HTTPS apps (VIDAA Partner Portal, review), and an https page cannot open the http:// panels most users have.
  What works without Hisense: `pnpm --filter @monktv/web build:vidaa`, then serve `apps/web/dist/vidaa` over http://
  on the home network (`serve:vidaa`, a NAS, any static server: the TV loads it at every start, nothing passes through
  it), and open that URL in the TV's browser, or add it as an app tile with a community installer (vidaa-appstore,
  vidaa-edge: a local DNS entry for vidaahub.com, then `Hisense_installApp` or `websdk/Appinfo.json`, depending on the
  firmware). The app's data belongs to that URL: a new host or port starts empty. Needed from the owner: a VIDAA TV
  (model, VIDAA version and firmware), a machine on his network to serve the files, and his choice between the browser,
  a community installer, or Hisense partnership.
- **Android signing**: `apps/native/scripts/apk.sh` signs with the debug key. A release key and its storage are needed.

## Traps

**Connections**

- Servers can count a closed stream for several seconds (up to 17 s measured). A cancelled Xtream `/live` request can count too.
- Opening one MP4 or MKV can take 2–3 requests (index at the end: start, index, start again; a resume or a seek adds
  one). They must never overlap.
- XC_VM / Xtream Codes panels count a connection for **every redirect** they hand out (a film's URL answers 302 to a
  streaming server with a token) and keep it counted ~10 s: a film whose requests all go through the panel URL shows 3
  connections. Every later request of a film goes to the redirect target (`HttpSource`, `StreamConnections`; Chromium's
  `<video>` does it by itself, unmeasured on Tizen and webOS), with one fresh redirect if the target fails. Never for
  live streams.
- A full account may return 403, 429 or 458, or kick another viewer. Do not retry it through another version or source on the same account.
- mpegts.js 1.8.2 does not always abort its fetch; `packages/player` uses its own loader.
- The browser's `<video>` re-requests a progressive file (MP4, MKV) by itself after a drop, sequentially, and hides
  the HTTP status: a refused reconnect reads as 'network'. Accepted; an MSE loader of our own was rejected (a small
  player, and MKV cannot go through MSE).
- hls.js: `strictErrors` overrides a private method. Recheck it after every hls.js update (a unit test fails if it
  disappears).
- Media3 retries by itself, and react-native-video may open a source that was already replaced. See
  `packages/player/native/stream-connections`.
- FFmpeg (so mpv too) opens the new request **before** closing the old one when seeking. `packages/player/native/mpv-player`
  avoids this for direct files, but mpv handles HLS itself. VLCKit and URLSession were tried and failed.
- iOS suspends JavaScript before it can react to backgrounding: close streams in native code.
- A trailer is one more video: it plays only while `playback.lend` holds, and `open` stops it first. expo-video confirms
  no release: the trailer is paused, released and its view removed before the video is given back. YouTube refuses an
  embed without a Referer (error 152/153): native WebViews load the page with `baseUrl https://<app id>`; `file://` TV
  apps send none, so Tizen and webOS have no trailers. Nothing may be drawn over a YouTube player: not the Back button,
  not a scrim. Its chrome is hidden only by geometry (`embedFrame`): if YouTube moves it inward, trailers show it.
- Recheck all of this after every player update. Count requests on the server, including blocked ones: if a proxy blocks
  overlaps, "max 1" proves nothing.

**Playback**

- Native players report the old position until a seek lands. Add repeated presses to the target, not to the current position.
- MPVKit reads the Metal layer size only once. A 1×1 layer gives sound on a black screen.
- mpv `sub-add` needs a loaded file.
- Media3 logs nothing in release builds (`StreamConnectionsModule`); never pass react-native-video's `debug` prop.
- mpv logs contain URLs: never expose them. FFmpeg does not verify TLS certificates by default.
- Media3's FFmpeg extension cannot be added through react-native-video: AC-3, DTS and TrueHD depend on the device.

**Web and TV**

- HTTPS pages cannot play HTTP streams. hls.js, mpegts.js and API calls need CORS. Browsers cannot set `User-Agent` or `Cookie`, so no Stalker.
- TV builds target Chromium 68 and run from `file://`: classic scripts, no `crossorigin`, and workers may not start.
- iOS Safari (web build): the add form's footer can sit under the keyboard, and Return submits.
- Icons (`apps/native/assets`, `apps/web/targets/*`) are cut from the owner's 1408×768 logo picture (Dec 2026): the mark is
  about 340 px wide there, so a vector or larger master would give sharper 1024 px icons.
- Fire TV ignores the Android TV launcher banner (`assets/tv_banner.png`); its store listing sets one.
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

- Run `pnpm fixtures` before the browser tests: without `test-streams/` the IPTV mock answers 503 for media. Every
  mock and test finds it through `tests/test-streams.mjs` (a worktree uses the main checkout's).
- If the Mac sleeps during a test, the result is invalid.
- A run killed abruptly can leave its Vite server holding the port (`… is already used`): kill it, or move the perf
  ports (`MONKTV_PERF_PORT`, `MONKTV_PERF_WEB_PORT`, `MONKTV_PERF_FRONT_PORT`; e2e: `MONKTV_E2E_PORT`).
