# Platforms: how each ecosystem expects an app to behave

Read before any UI or interaction change. `docs/design.md` says what MonkTV looks like everywhere. This page says how
each device's own conventions bend it, so the app feels native on each one: every device fits its own ecosystem. It was
researched once from the official guidelines (sources inline); add to it instead of researching again. Platforms are
picked by `platform.look` and the chrome idioms (docs/architecture.md), never by `if (ios)` in screens.

## Decisions that differ by ecosystem

|                    | iPhone / iPad                                                                                                  | Android phone / tablet                                                           | Apple TV                                                        | Android TV / Google TV                                                       | Fire TV / Vega                                 | Tizen / webOS / VIDAA                                                                | Desktop / web                                                                |
| ------------------ | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Back               | Edge swipe (iOS 26: content swipe); ‹ in the bar                                                               | System back with predictive back                                                 | Menu: the **parent** screen; top level → Home Screen            | Previous page; from a row → the menu first                                   | Previous page                                  | Return/Back: previous page                                                           | History: browser Back, Alt+←, ⌘[, mouse back; Esc closes the top layer first |
| Exit from Home     | System                                                                                                         | System                                                                           | Menu leaves                                                     | **No exit confirmation** (Google)                                            | Confirmation allowed                           | **Confirmation required** (Samsung, LG to webOS 22): only Yes exits; webOS 23+: Home | Window close                                                                 |
| Options on an item | Long press: item shrinks then lifts into a preview, background dims, **impact haptic**, context menu beside it | Long press: ripple, `LONG_PRESS` haptic, bottom sheet (anchored menu on tablets) | Press and hold → context menu                                   | Held Select / OK → options                                                   | Menu key → options                             | Held OK, colour keys optional                                                        | Right-click, Ctrl-click, menu key                                            |
| Haptics            | selection / impact / notification, by meaning only                                                             | `performHapticFeedback` constants                                                | —                                                               | —                                                                            | —                                              | —                                                                                    | —                                                                            |
| Focus              | Touch, no focus                                                                                                | Touch, no focus                                                                  | System focus: grows, shadow, parallax; never moved for the user | Scale 1.1 + outline/glow, never colour alone                                 | Draw it yourself (border/scale); High Contrast | One clear style; webOS pointer: hover moves focus, which keeps its look              | `:focus-visible` only; hover tints, never moves focus                        |
| Safe area          | Insets                                                                                                         | Edge-to-edge + insets                                                            | 60 pt top/bottom, 80 pt sides                                   | 48 × 27 dp (5 %)                                                             | Central 90 %                                   | ≥ 20 px inside each edge                                                             | Window width breakpoints 640 / 1008                                          |
| Text min           | Body 17 pt (min 11)                                                                                            | 48 dp targets                                                                    | Body 29 pt (min 23)                                             | M3 TV scale                                                                  | Body ≥ 14 sp                                   | ≥ 20 px at 1080p, body 24–28                                                         | —                                                                            |
| Typing             | System keyboard                                                                                                | System keyboard                                                                  | System keyboard (Continuity)                                    | System IME + voice                                                           | System keyboard                                | IME; keep ⅓ of the screen free below the field                                       | —                                                                            |
| Profile photo      | Photos picker, then the system's square crop                                                                   | System photo picker, then a square crop                                          | None: no photo library (says so; avatars)                       | System picker where the TV has one, centre square, no editor; none → says so | None (says so)                                 | None: no file dialog (says so)                                                       | File dialog, centre square                                                   |

**The keyboard's Return key in forms** (docs/design.md › Forms; `TextField`'s `returnKeyType`, `enterKeyHint` on the
web). The key reads what it does and never submits a form; the main button does:

- **iOS**: Next / Done (system labels, localised); Done closes the keyboard. A link field is a multiline view whose
  Return acts as that key (`submitBehavior`), never a new line. The bar with the main button sits on the keyboard.
- **Android**: the IME's action key shows Next (→) or Done (✓) (`imeOptions`); on a multiline link field too, through
  `submitBehavior`. Same bar on the keyboard.
- **Web, desktop**: `enterkeyhint` next / done for on-screen keyboards; with a hardware keyboard Enter on the last
  field moves the focus to the main button (its ring shows), and Enter again presses it.
- **webOS, Tizen, VIDAA**: OK opens the IME; its Enter (key 13) is Done: the IME closes and the focus moves to the main
  button. A link field is a `textarea` there; its Enter never adds a line (the app handles it first) and old engines
  may label the key Enter instead of Done (never checked on a TV).
- **tvOS, Vega**: the system's full-screen keyboard shows the whole text; fields stay one line (`fieldsOneLine`).
- **Android TV**: the IME's action key, as on Android phones; the phone form (`PhoneInput`) fills the fields and
  leaves Add to the user.

**The player's volume** (the right half's vertical slide, `playback.volume`). It is the device's own media volume
wherever an app can set it, so the slide and the hardware buttons move one level:

- **iPhone, iPad**: the system volume, through a hidden `MPVolumeView`'s slider (Apple's only way). While the player
  shows, that view is in the window, so iOS draws no volume indicator of its own, for the slide or the buttons: the app
  draws its level pill for both. The video stays at its full level.
- **Android phones, tablets**: `AudioManager` `STREAM_MUSIC`, set without the system's panel (flag 0); the buttons'
  changes (`VOLUME_CHANGED_ACTION`) show the same pill, and Android still shows its own panel for them.
- **Browsers** on touch screens: a page cannot set the system volume, so the slide sets the video's own, under the
  system's. iOS browsers have none (WebKit's video volume is read-only): no volume side there.
- **TVs (all), desktop**: no slide (no touch gestures); the remote's or the system's volume keys set the device's.
  The desktop page's player keeps mpv's own volume.

**First run** (docs/design.md › First run): the iOS edge swipe does nothing (one page without the menu, as forms);
Back steps back (Android back, a TV's Back, Apple TV's Menu, Esc on the web and desktop, which closes the field's
typing first); the first step's Back is the root's on a new device (Android leaves, Samsung, LG and VIDAA ask, Apple
TV goes to the Home Screen, the web and desktop do nothing), and cancels an added profile.

**One-time tips** (docs/design.md › Told once; `ui/Toast.tsx`) close the way each device is used, and only a closed
tip counts as seen:

- **Phones, tablets**: a tap or a swipe down on the card; it takes the touch. Android's Back is not one: it leaves the
  page, and the tip comes back the next time.
- **TVs (all), and browsers and the desktop with a mouse** (`platform.mouse`): the first key press once the tip has shown 1 s (`TIP_KEY_MS`; a press already on its way
  as the screen opened, or a held key's repeats, leave it). It is watched (`platform.watchKeys`), never taken: the key
  does its own job too. Back closes it and goes back, so a tip never costs a press. The card itself is never focused.
  A pointer (LG's Magic Remote, a mouse) also closes it with a click.

**Torrents** (docs/architecture.md › Torrents) need the user's TorrServer. Its releases (checked Dec 2026, MatriX.152)
are programs for Android, macOS, Windows, Linux and FreeBSD, plus an iOS framework (TorrServerKit) an app could embed;
MonkTV embeds none yet. So a phone, an Android TV box or a computer can run it itself, and every other device (iPhone,
iPad, Apple TV, Samsung, LG, VIDAA, Fire TV on Vega) uses one on a computer or NAS at home. The web app on an https
page cannot reach an http TorrServer (mixed content) and says so; on http, or in an app, it can.

**YouTube** (add-ons' YouTube rows and trailers): a video's stream comes from YouTube's player API, which only an
app's own requests can call: a web engine's are refused (CORS, and it cannot set the clients' User-Agent). So iPhone,
iPad, Apple TV, Android and Android TV play them in their own player; store builds (`MONKTV_TRAILER_EMBED=1`) ask for
no stream and have trailers only in YouTube's embedded player. The web and VIDAA have that embedded player for
trailers; Samsung, LG and the desktop page run from `file://`, which the embedded player refuses, so they have
neither. A full video in the embedded player, and the desktop's native side asking for the stream, are not written.
Where a device has no stream request, add-ons' YouTube rows are not listed.

**Add-on install links** (`stremio://…/manifest.json`, behind an add-on site's Install button): Android, Android TV,
iPhone and iPad register the scheme (`scheme` in apps/native/app.config.ts), so the link opens MonkTV on the add form,
filled; Add stays the user's. While "Who's watching?" shows, the link waits for the profile. If another app takes the same scheme, the system picks one (Android asks, iOS chooses on
its own). A browser page cannot take it: `registerProtocolHandler` allows only `web+` schemes, so on the web the link
is pasted, as it can be everywhere. Samsung, LG and VIDAA hand no browser link to an app. The desktop app takes it
too (apps/desktop/src/Links.h): macOS from its Info.plist, handing the link to the running app; Windows (a key under
`HKCU\Software\Classes\stremio`) and Linux (a `.desktop` handler beside the AppImage, set with `xdg-mime`) start the
app with the link, and a second copy passes it to the first and quits (one app, one player). Those two claim the
scheme at start only while no other app has it: a choice the user made stays.

**Sport's results** are the same on every build: ESPN's public scoreboards answer with `Access-Control-Allow-Origin: *`
to any origin, `null` too (the TV builds' `file://` pages), with no key (checked 18 Dec 2026). Their terms do not
allow automated use, and the API is undocumented: it may change or stop. Its traps (read on real answers, 22 Dec 2026): a day (`dates=20261222`) is
New York's, and a range is refused (400); `soccer/all` holds every football game of a day, naming the competition only
by its number in `uid` (`~l:730~`), and stops at 100 without `limit=500`; a postponed game says it ended 0–0; a second
leg's `winner` is who goes through, not who won; rugby gives the points of each half or the running score, by game;
tennis and golf answer with the whole tournament on any of its days. Crests come from its image resizer
(`a.espncdn.com/combiner/i`), with a version for dark grounds (`500-dark`) that some teams
lack; competitions' logos are there too (`leaguelogos/soccer`, by a number of their own; ATP, WTA and rugby have only a
generic one). A whole month (`dates=202701`) is the one range that answers. Tables are at `apis/v2/sports/…/standings`
(`apis/site/v2` has none), in no order; outside a season they are the last one's (read 27 Dec 2026). Not shown anywhere: MotoGP, whose only
source (pulselive) has no CORS, so only a native build could ask it; other free APIs were refused (football-data.org's
CORS names localhost only, TheSportsDB's free key stops after a few calls, Sofascore and FotMob answer 403).

**Skip times** (intro, recap, credits) come from IntroDB, whose CORS allows only `https://introdb.app` (checked 21 Dec
2026), and from AniSkip through ARM, open to any origin. A build whose requests are its own (`platform.cors` false:
iPhone, iPad, Apple TV, Android, Fire TV, Samsung, LG and the desktop app) asks both. The web and VIDAA, pages under
browser rules, can ask only AniSkip, which covers the first season of anime: elsewhere they have no Skip, and Next
episode shows only over an episode's last 15 s. Samsung and LG run from `file://`, which their runtimes let read any
server: LG's web app manager calls `SetAllowUniversalAccessFromFileUrls(true)` for every page
([wam](https://github.com/webosose/wam), since its first public version, 2018), Tizen's starts Chromium with
`--allow-universal-access-from-files` ([crosswalk-tizen](https://github.com/crosswalk-project/crosswalk-tizen),
`runtime_process.cc`), a switch of Samsung's engine (today's desktop Chromium refuses such a page with it). Read in
their public code on 27 Dec 2026, not tried on a set: one that refuses anyway shows what the web does. MDBList's lists
(no CORS headers) follow the same split.

The sections below give each ecosystem's rules and what MonkTV must do there.

## Apple: iOS / iPadOS and tvOS

These rules come from Apple's Human Interface Guidelines, read on 2026-12-05. `…/` stands for `https://developer.apple.com/design/human-interface-guidelines/`. Where Apple gives no number, none is written here.

### iOS / iPadOS

**Navigation and bars**

- **Tab bar.** It holds sections, never actions, and stays visible; only a modal covers it. Search can be its own tab at the trailing end. On iPad the tab bar sits near the top and can turn into a sidebar. (…/tab-bars, …/searching)
- **Liquid Glass (iOS 26).** The tab bar floats on glass and can shrink while the user scrolls. Glass is only for controls and navigation, never for cards or content. Over bright video or art, use the clear variant with a 35% dimming layer. (…/materials)
- **Toolbars.** No background or tint of their own: use the scroll edge effect instead. Use the standard Back and Close icons, never the words. Large titles shrink as the page scrolls; titles stay under 15 characters. (…/toolbars)
- **Back.** A swipe from the left edge, and since iOS 26 a horizontal swipe anywhere in the content. Never use horizontal swipes for anything else on a pushed screen. ([interactiveContentPopGestureRecognizer](https://developer.apple.com/documentation/uikit/uinavigationcontroller/interactivecontentpopgesturerecognizer))

**Long press, context menus and haptics**

- **Long press opens the context menu.** (…/context-menus)
  - The item lifts into a preview, the background dims, and the menu sits beside it. The preview keeps its corner shape.
  - At most about three groups and one level of submenus.
  - The most used item goes nearest the finger; destructive items go last, in red.
  - Actions that do not apply are hidden, not greyed out.
  - Every action is also reachable without the menu.
  - Either every card everywhere has a context menu, or none does.
- **Haptics.** Standard controls play their own. Otherwise there are three kinds, each always meaning the same thing. Never use one kind for opposite outcomes, and never add haptics for decoration. (…/playing-haptics)
  - **Selection:** a value changing (picker ticks, segments).
  - **Impact** (light, medium, heavy): something snaps into place.
  - **Notification** (success, warning, error): a task's result.

**Sheets, alerts and controls**

- **Sheets.** (…/sheets)
  - Detents: medium (about half) and large. A resizable sheet has a grabber.
  - Swiping down closes it; if it has unsaved changes, ask first.
  - Cancel goes top leading and Done top trailing.
  - One sheet at a time. On iPad, use a centred form sheet.
  - Video and long multi-step flows use a full-screen modal.
- **Alerts.** Rare, and never at launch. Buttons have one or two words. A destructive action comes with Cancel, and Cancel is never the default. (…/alerts)
- **Controls.** Switches only inside list rows. Segmented controls have at most about five segments on iPhone. (…/toggles, …/segmented-controls)
- **Lists.** A swipe on a row shows its actions; a long press shows more. (…/lists-and-tables)
- **Reordering.** A carried row moves alone: the list does not scroll under the finger, only by itself while the row
  is held near its top or bottom (UITableView's reorder control). In React Native a UIScrollView's pan is UIKit's
  gesture, not JavaScript's responder: a PanResponder that holds the touch does not stop it, and the page moves with
  the row. The page turns `scrollEnabled` off while a row is carried (`ScrollPage`'s `PageScroll.lock`); its
  `scrollTo` still works.
- **Search.** Recent searches before typing, suggestions while typing. (…/searching)
- **Pull down to search.** iOS's own pattern (Mail, Notes, Settings: a pull at the top reveals search). The rubber
  band is the system's; the threshold gets a selection haptic, as UIRefreshControl ticks. React Native reports the
  rubber band as a negative `contentOffset.y` while dragging (`scrollViewDidScroll`).

**Sizes, text and motion**

- **Touch targets.** 44×44 pt, never below 28. (…/accessibility)
- **Text.** Body is 17 pt, never below 11. The sizes:

  | Large Title | Title 1 | Title 2 | Title 3 | Body / Headline | Callout | Subhead | Footnote | Caption 1 / 2 |
  | ----------- | ------- | ------- | ------- | --------------- | ------- | ------- | -------- | ------------- |
  | 34          | 28      | 22      | 20      | 17              | 16      | 15      | 13       | 12 / 11       |

  Support Dynamic Type up to at least 200%. (…/typography)

- **Motion.** Motion has a purpose, stays short and can be interrupted. Nothing animates on frequent actions. Reduce Motion cuts zoom, scale and looping. The default spring is 0.5 s with no bounce. (…/motion)

**Video**

- Keep the original aspect ratio.
- Resume without asking.
- Leaving the player lands on the title page with Resume.
- **Picture in picture** (iOS 15+ for a custom layer): AVKit's window, from the player's button and by itself when
  the user goes Home while a video plays (`canStartPictureInPictureAutomaticallyFromInline`). The window draws play/pause
  and skip buttons (shown only for content of known length) and a ✕ and a restore button; no next-item button. It
  needs the `.playback` audio session and `UIBackgroundModes` audio. Restore calls
  `restoreUserInterfaceForPictureInPictureStop` before the stop. A background app may not use the GPU, PiP or not.
  ([adopting PiP in a custom player](https://developer.apple.com/documentation/avkit/adopting-picture-in-picture-in-a-custom-player))

(…/playing-video)

### tvOS

**Focus and layout**

- **Focus.** (…/focus-and-selection)
  - The remote moves focus; selecting is a separate press.
  - Never move focus on the user's behalf, except when the focused item goes away. There is no pointer.
  - The focused item rises, grows, shows parallax, shines and casts a shadow. Apple gives no scale figure; about 1.1 is the common convention.
  - Every item has five states: unfocused, focused, pressed, selected and unavailable.
  - Leave room around items so a focused one covers nothing.
- **Layout.** (…/layout)
  - The safe area is 60 pt at the top and bottom and **80 pt** at the sides.
  - Grids have 40 pt between columns and at least 100 pt between rows.
  - Item widths for 2–7 columns: 860, 560, 410, 320, 260, 217 pt.
  - No scroll bars: the page scrolls to keep focus visible, and the next item peeks in.
  - Artwork runs edge to edge.

**Remote and player**

- **Siri Remote.** (…/remotes)
  - Swipe moves, press selects.
  - Back goes to the **parent** screen; from the top level it goes to the Home Screen.
  - Play/Pause plays and pauses.
  - A press and hold opens a context menu.
  - Never redefine the standard gestures.
- **Live TV.** The Guide button opens the guide. Page Up/Down pages through it, and changes channel while one plays.
- **Player.** ([control playback](https://support.apple.com/guide/tv/control-playback-atvb120650e1/tvos))
  - Resting a finger or pressing Up shows the controls.
  - Left/Right skips 10 s, and again 10 s more.
  - Press then swipe scrubs, with 160 px thumbnails.
  - Subtitles and audio are in the controls; tabs underneath (Info, Episodes) give more.

**Chrome, text and other screens**

- **Tab bar.** See-through, 68 pt high, 46 pt from the top. It scrolls away on single-view screens. (…/tab-bars)
- **Glass.** tvOS 26 puts Liquid Glass on navigation, and on buttons and images when they are focused.
- **Text.** Body is 29 pt, never below 23. The sizes:

  | Title 1 | Title 2 | Title 3 | Headline | Callout | Body | Caption 1 / 2 |
  | ------- | ------- | ------- | -------- | ------- | ---- | ------------- |
  | 76      | 57      | 48      | 38       | 31      | 29   | 25 / 23       |

  (…/typography)

- **Typing.** Use the system keyboard; a nearby iPhone or iPad can type through Continuity Keyboard, so use real text fields with the right content type. (…/virtual-keyboards)
- **Alerts.** The remote's Back cancels them.
- **Top Shelf.** A carousel or a row of content, with Play and More Info: what to resume and personal picks, no ads. (…/top-shelf)
- **Apple's TV app** (the system's own).
  - A sidebar opened with Back or a swipe holds Search, Home, Library and profiles.
  - Home has a full-screen hero, then rows.
  - Leaving playback shows the title page with Resume.
- **Store.** The Apple Developer Program costs USD 99 a year for an individual too (waivers only for non-profits,
  schools and governments), and the seller shown is the legal name. A free app needs no Paid Apps agreement, tax or
  bank details. Every account declares EU trader status; a hobbyist with no revenue may be a non-trader (no contact
  details shown), and apps without a status leave the EU store. Review is 1–2 days, but guideline 5.2.3 ("unauthorized
  access to third-party … streaming, catalogs, and discovery services") has rejected player apps in 2026, and the
  Stremio app was removed in January 2026. Rights holders have had IPTV players pulled (36 in March 2026).
  [membership](https://developer.apple.com/programs/enroll/), [DSA](https://developer.apple.com/help/app-store-connect/manage-compliance-information/manage-european-union-digital-services-act-compliance-information),
  [5.2.3](https://developer.apple.com/app-store/review/guidelines/#intellectual-property)

### MonkTV must

**iOS / iPadOS**

1. Native stack and tabs: the edge swipe and the iOS 26 content swipe go back, and the tab bar floats.
2. The same long-press context menu on every card: a lifting preview, a dimmed background, short, destructive items last.
   Done: the held item sinks over the hold, an impact haptic, then our sheet over the dimmed page. Not done:
   the lifted preview and the menu beside the item (iOS's own UIContextMenu was measured and not taken: see
   architecture.md, Held presses).
3. Haptics only by meaning: selection for pickers and segments, an impact as a menu or preview opens, success or error for results.
   Done (`platform.haptic`, expo-haptics): medium impact as a held press opens options or lifts a row; selection for a
   switch, a segmented choice and a dropped row. No notification kind yet.
4. Sheets with medium and large detents, a grabber and swipe down to close; form sheets on iPad.
   Picture in picture as other players: the player's button, and Home while a video plays floats it; ±10 s over a
   title. Done (`Pip.swift`; never run on a device).
5. Touch targets of 44 pt or more, text of 17 pt or more with Dynamic Type, Reduce Motion respected, and short springs (about 0.5 s, no bounce).
   Exception (Ink & seal): body stays 15 pt, today's size, for density; Reduce Motion cuts every scale
   (`docs/motion.md`).
6. Glass only on bars and controls over video, dimmed; never on cards.

**tvOS**

1. Focus grows with a shadow and parallax. No pointer. Focus never moves without the user, and there is room around every item.
2. Margins of 60 pt top and bottom and 80 pt at the sides; the grid widths and the 40/100 pt gaps; text of 29 pt or more (never below 23).
3. Back goes to the parent and, from the top, leaves the app. Play/Pause, the 10 s skips, Guide and Page Up/Down work as listed above.
4. The system keyboard (Continuity Keyboard). Resume without asking, and leave the player to the title page.
5. Context menu actions that do not apply are hidden, and each one is also reachable without a long press.
6. Ink & seal (`docs/design.md`): text is never under 23 pt (label and caption 23, body 26: under the 29 pt body
   advice, for density); focused cards and posters grow ×1.05 with one soft shadow and no ring, buttons
   keep the fill flip, instead of parallax and glass. Done: the platform's `look.minText` and `look.cardFocus`, which
   the type table (`ui/theme.ts`; the guide's programme cells keep their 20 / 18 px in their 64 px rows) and
   `CardFocus` (`ui/press.tsx`) read; never seen on an Apple TV.

## Android phones and tablets, Android TV / Google TV, Fire TV / Vega OS

M3 component rules come from Material 3, whose pages could not be read during the research: check them before relying
on a detail.

### Android phones and tablets

- **Navigation.**
  - Bottom navigation bar with 3–5 destinations under 600 dp ([nav bar](https://m3.material.io/components/navigation-bar/guidelines)).
  - Navigation rail from 600 dp ([rail](https://m3.material.io/components/navigation-rail/guidelines)).
  - Top app bar for the title and actions ([top app bar](https://m3.material.io/components/top-app-bar/guidelines)).
- **Back.** Support the system gesture and predictive back. In a full-screen custom transition:
  - the leaving page scales from 100% to 90% and the arriving page from 110% to 100%;
  - both fade at 35% of the gesture, on the curve (0.1, 0.1, 0, 1);
  - letting go before the commit restores the page;
  - bottom sheets and search have this built in;
  - keep touch targets out of the gesture areas.

  MonkTV keeps `enableOnBackInvokedCallback` off: React Native registers its back callback only from Android 16, so on
  Android 13–15 an opted-in app leaves on Back. Off, Back arrives as before; since the app takes every Back, the
  system's back-to-home preview would never show anyway.

  [predictive back](https://developer.android.com/design/ui/mobile/guides/patterns/predictive-back)

- **Edge-to-edge.** Draw behind the system bars and pad with the insets. Android 15 enforces it at target SDK 35. [edge-to-edge](https://developer.android.com/develop/ui/views/layout/edge-to-edge)
- **Touch.** Targets are at least 48×48 dp ([large controls](https://developer.android.com/guide/topics/ui/accessibility/apps#large-controls)), and every pressable thing gets a bounded ripple (`android_ripple`).
- **Overscroll.** Android 12+ stretches the content at an edge (EdgeEffect); no haptic. React Native's ScrollView
  reports no offset while it stretches, and it takes the touch from React at its slop (`onInterceptTouchEvent` →
  touch cancel): only the first moves, `onScrollBeginDrag` / `onScrollEndDrag` reach JavaScript. Material's own pull
  gesture is swipe-to-refresh (SwipeRefreshLayout, RN's `RefreshControl`): a spinner, so not used for search.
- **Reordering.** As on iOS, a carried row moves alone. A JavaScript responder blocks the ScrollView's intercept
  (`requestDisallowInterceptTouchEvent`), but only once it holds the touch; the page's `scrollEnabled` off while a row
  is carried covers the moves before.
- **Haptics.** `View.performHapticFeedback(HapticFeedbackConstants.X)`: it needs no permission and follows the user's setting. [haptic feedback](https://developer.android.com/develop/ui/views/haptics/haptic-feedback)
  - `LONG_PRESS` on a long press.
  - `CONFIRM` / `REJECT` for a result.
  - `VIRTUAL_KEY` for keys.
- **Long press on a card.** The `LONG_PRESS` haptic, then a modal bottom sheet of actions on phones, or an anchored menu on tablets. [bottom sheets](https://m3.material.io/components/bottom-sheets/guidelines), [menus](https://m3.material.io/components/menus/guidelines)
- **Dialogs.** Only for decisions. Text buttons sit bottom right, with the confirming one last. [dialogs](https://m3.material.io/components/dialogs/guidelines)
- **Controls.**
  - Segmented buttons for 2–5 options that stay visible ([segmented buttons](https://m3.material.io/components/segmented-buttons/guidelines)).
  - Filter chips for filters ([chips](https://m3.material.io/components/chips/guidelines)).
  - A switch for on/off.
  - Search: a search bar that expands into a full-screen search view ([search](https://m3.material.io/components/search/guidelines)).
- **Motion.** Values from [Motion.md](https://github.com/material-components/material-components-android/blob/master/docs/theming/Motion.md).

  | Easing                        | cubic-bezier        |
  | ----------------------------- | ------------------- |
  | standard                      | (0.2, 0, 0, 1)      |
  | standard decelerate           | (0, 0, 0, 1)        |
  | standard accelerate           | (0.3, 0, 1, 1)      |
  | emphasized decelerate (enter) | (0.05, 0.7, 0.1, 1) |
  | emphasized accelerate (exit)  | (0.3, 0, 0.8, 0.15) |

  | M3 Expressive spring | damping / stiffness | used for           |
  | -------------------- | ------------------- | ------------------ |
  | fast spatial         | 0.9 / 1400          | buttons, switches  |
  | default spatial      | 0.9 / 700           | sheets             |
  | slow spatial         | 0.9 / 300           | full screen        |
  | effects              | 1 / 3800, 1600, 800 | opacity and colour |

  Durations run from 50 ms to 1000 ms; larger or longer moves get longer durations.

### Android TV / Google TV

- **Canvas.** 960×540 dp with 1080p assets. The safe margin is 5%: 48 dp left and right, 27 dp top and bottom. Backgrounds and partly visible rows stay full bleed. [layouts](https://developer.android.com/design/ui/tv/guides/styles/layouts)
- **D-pad.** [navigation on TV](https://developer.android.com/design/ui/tv/guides/foundations/navigation-on-tv)
  - Everything is reached in straight lines: rows are vertical, items move horizontally.
  - Move any control that is hard to reach.
  - Holding Select may show more options.
- **Back.** Same page as above.
  - Back goes to the previous page, finally to the launcher.
  - With a top or left menu, Back first scrolls to the top or moves focus to the menu.
  - Never an on-screen Back button.
  - **No exit confirmation, no loops.**
  - A deep link behaves as if the user had navigated there, so Back leads to the app's home.
  - Show Cancel when the only actions are confirm, destructive or purchase.
- **Focus.**
  - One focused element at a time.
  - Scale of 1.025, 1.05 or 1.1, plus an outline or glow (2–32 dp) and colour.
  - Cards and buttons scale by 1.1 (Compose `focusedScale = 1.1f`), and the grid leaves room for it.

  [focus system](https://developer.android.com/design/ui/tv/guides/styles/focus-system), [CardDefaults](https://developer.android.com/reference/kotlin/androidx/tv/material3/CardDefaults)

- **Hero.** An immersive list: a 16:9 backdrop of the focused card, a scrim, the subject top right, and details revealed as focus moves ([immersive list](https://developer.android.com/design/ui/tv/guides/components/immersive-list)). Promoted items go in a featured carousel ([featured carousel](https://developer.android.com/design/ui/tv/guides/components/featured-carousel)).
- **Type.** The M3 type scale. Display only for the main heading; headline for row headings, title for cards. [typography](https://developer.android.com/design/ui/tv/guides/styles/typography)
- **Text.** The system keyboard, which has a voice key; the remote's microphone opens Assistant or voice input.
- **Watch Next.** Continue watching goes to the system row with the title id and a deep link only. [Watch Next](https://developer.android.com/training/tv/discovery/watch-next-add-programs)
- **Store.** A personal Play Console account costs USD 25 once, with ID verification; a personal account made after
  13 Nov 2023 must run a closed test with 12 testers for 14 days before production. A free app stays free forever (a
  paid one needs a new package) and needs no payments profile. Every account declares EU trader status (by 1 Feb
  2027 for older ones). The TV build goes through its own quality review (Back on the home screen leaves to the
  launcher, among others). No rule names IPTV players; the intellectual property policy bans inducing infringement,
  and rights holders have had players pulled (TiviMate, IPTV Smarters, 36 apps in March 2026).
  [testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465),
  [TV quality](https://developer.android.com/docs/quality-guidelines/tv-app-quality),
  [IP policy](https://support.google.com/googleplay/android-developer/answer/9888072)

### Fire TV / Vega OS

- **Layout.**
  - 1080p (960×540 dp).
  - Focus and text stay inside the central 90%.
  - Less saturated, cooler colours.
  - Body text at least 14 sp (about 28 px at 1080p).

  [design guidelines](https://developer.amazon.com/docs/fire-tv/design-and-user-experience-guidelines.html)

- **Focus.**
  - Always obvious; Select shows a short selected state.
  - Vega draws no focus style of its own, so draw it in `onFocus` / `onBlur` with a border or scale, never colour alone (High Contrast).
  - Navigation goes to the nearest item. Override it with `nextFocus*`, `TVFocusGuideView` and `hasTVPreferredFocus`.

  [Vega focus](https://developer.amazon.com/docs/vega/latest/focus-management.html)

- **Keys.** [controller behaviour](https://developer.amazon.com/docs/fire-tv/controller-behavior-guidelines.html)
  - Home and the microphone are the system's: save state on pause, and pause or mute video while voice search runs.
  - Menu opens the options; in the player it shows or hides the controls.
  - Rewind / Fast-forward, and Left / Right while playing, seek.
- **Back.** Back goes to the previous page or cancels. Amazon allows an exit confirmation on the main screen, which Google forbids. Vega's `BackHandler` exits when no handler returns true. [BackHandler](https://developer.amazon.com/docs/react-native-vega/0.72/backhandler.html)
- **Text.** The system keyboard opens when a field gets focus.
- **Fonts.** Font files in `<app package root>/assets/fonts` are bundled with the app, and `fontFamily` then names
  them: that is how Vega's `react-native-vector-icons` port finds its fonts
  ([vega-video-sample](https://github.com/amazonappdev/vega-video-sample) README). Not tried with a text face yet
  (Allo's OTFs, `docs/design.md` › Type). They are CFF outlines: if Vega refuses CFF, static TTFs made from them
  are needed (the OFL allows it, as Allo reserves no font name).
- **Reference patterns.** A left global menu with horizontal rows; wide lists wrap from the end back to the first item; on the details page the actions sit under the description, with related content beside them.
- **Store.** The Amazon developer account is free, for an individual too ("Sole Proprietorship"), with an ID check;
  apps are free by default, and tax and bank details are asked only to earn money. The Appstore still runs on Fire TV
  (it closed on other Android devices in August 2025) and Vega apps are submitted the same way. Fire TV sticks sold in
  Italy in 2026 mostly run Vega, where nothing can be sideloaded. Amazon wants testing on a real device and a test
  login or source. The content policy bans torrents and links to pirated streams; the Stremio app was listed in
  December 2025 and removed weeks later. Since October 2025 Fire TV disables apps an anti-piracy coalition lists,
  Appstore installs included.
  [registration](https://developer.amazon.com/docs/app-submission/manage-account-and-permissions.html),
  [content policy](https://developer.amazon.com/docs/policy-center/understanding-content-policy.html)

### MonkTV must

1. **Phones.**
   - A bottom bar with 3–5 destinations; a rail from 600 dp.
   - Edge-to-edge with insets.
   - 48 dp targets and a ripple on every pressable thing.
2. **Long press.** `LONG_PRESS` haptic, then a bottom sheet on phones. On TV, a held OK or Menu opens a centred dialog.
   Done: the bounded ripple, `LONG_PRESS` through `View.performHapticFeedback` (no VIBRATE permission), the sheet;
   'select' is `CLOCK_TICK`. Tablets get the centred dialog, not an anchored menu.
3. **Predictive back.** 90% / 110% scale on the curve (0.1, 0.1, 0, 1); a gesture dismisses sheets.
   **Picture in picture** (phones and tablets, not TVs): the activity's own window, `supportsPictureInPicture`, the
   video's aspect ratio (2.39:1 to 1:2.39), `setAutoEnterEnabled(true)` on Android 12+ while a video plays (before 12:
   enter in `onUserLeaveHint`), RemoteActions for its buttons (`getMaxNumPictureInPictureActions`, 3 on most phones),
   and `onPause` must not pause it. The ✕ stops the activity before the mode ends; tapping the window to expand resumes
   it. ([PiP](https://developer.android.com/develop/ui/views/picture-in-picture)) Done (`native/picture-in-picture`; never run on a device).
4. **Motion.** M3 tokens only: emphasized decelerate to enter, emphasized accelerate to leave, 200–500 ms, and the 0.9 / 700 spring for sheets.
5. **TV focus.** A 1.1 scale plus an outline or glow, never colour alone. Grids leave room for the growth.
6. **TV safe area.** 48 × 27 dp margins with full-bleed backgrounds; body text at least 14 sp.
7. **TV Back.**
   - Always the previous page; from a row, focus goes to the menu first.
   - No on-screen Back button.
   - **No exit confirmation on Android TV** (Google). Tizen and webOS 22 and older store rules require one, webOS 23+ wants Home (see the Tizen/webOS section): the exit prompt is per platform (`platform.rootBack`).
8. **Player keys.** Menu shows or hides the controls; Rewind, Fast-forward and Left / Right seek; pause or mute during voice search.
9. **TV text.** The system keyboard and system voice only.
10. **Hero / title page.** A 16:9 backdrop with a scrim and the subject top right; details revealed as focus moves; actions under the description.
11. **Watch Next.** Carries the title id and a deep link only, never a stream URL.

## Smart TVs on the web engine (Tizen, webOS, VIDAA)

### Samsung Tizen

- **Navigation.** The four directions plus Select reach every feature on the basic remote. Focusable items sit in a grid with no diagonal moves. Focus stops at the first and last item and never wraps. Holding a direction speeds it up. [input methods](https://developer.samsung.com/smarttv/design/input-methods.html)
- **Focus.** Only one item is focused at a time, with one clear look across the app. Feedback is instant, and a loader shows whenever a load is noticeable. [UX checklist](https://developer.samsung.com/smarttv/design/ux-checklist.html), [design principles](https://developer.samsung.com/smarttv/design/design-principles.html)
- **Scrolling.** Show a scroll indicator when content overflows. Never put selectable areas at the ends of scrolling lists. [UX checklist](https://developer.samsung.com/smarttv/design/ux-checklist.html)
- **Disabled controls** look translucent but still take focus. [input methods](https://developer.samsung.com/smarttv/design/input-methods.html)
- **Keys.** Return 10009, Exit 10182, Red/Green/Yellow/Blue 403–406, arrows 37–40, Enter 13. Arrows, Enter and Return need no registration; register the others with `registerKeyBatch`. Colour keys have no required role. [remote control](https://developer.samsung.com/smarttv/develop/guides/user-interaction/remote-control.html)
- **Long press.** Holding Return on the Smart Remote is Exit. Holding Rewind or Fast-forward on the basic remote is Previous or Next. Never register a long press of Return or Exit: it force-closes the app. [terminating applications](https://developer.samsung.com/smarttv/develop/guides/fundamentals/terminating-applications.html)
- **Return and exit (store policy).** On an inner page, Return goes back one page. On the home page, Return opens an exit confirmation drawn in HTML, and only "Yes" calls `tizen.application.getCurrentApplication().exit()`.
- **Background.** `hide()` keeps the app in memory. On `visibilitychange`, pause playback; on resume, check that logins and links still work. [multitasking](https://developer.samsung.com/smarttv/develop/guides/fundamentals/multitasking.html)
- **Resolution.** Design at 1920×1080; 1280×720 works through the viewport meta tag. Published apps are 16:9. [screen resolution](https://developer.samsung.com/smarttv/develop/guides/fundamentals/managing-screen-resolution.html)
- **Text input.** Focusing an input opens the IME, and Enter opens it too. Back closes it, and from 2020 models so does Up at the top row. Its action key reads Done, or Go inside a form, or a search icon for `type=search`. [keyboard / IME](https://developer.samsung.com/smarttv/develop/guides/user-interaction/keyboardime.html)
- **Mouse.** Give on-screen Return and Exit buttons. A click outside an overlay closes it. Horizontal lists get arrow buttons for the pointer, dimmed at the ends. [input methods](https://developer.samsung.com/smarttv/design/input-methods.html)
- **A sync worker (Tizen 6.0, Chromium 76).** Seen on a UE50AU7170 with the hand-built ES5 copy of the sync worker
  inside a `.wgt`: it starts from `file://` and synced a real source in 39.5 s while a 4K MKV played on AVPlay, which
  kept its time. That panel's `active_cons` stayed at 1 (the film) through the lists, the guide and a 75 MB `get.php`:
  it does not count downloads. The shipped build's worker (ES2017, `lowerWorker`) is not yet tried on a set.
- **Chromium by year.** 2017 M47, 2018 M56, 2019 M63, 2020 M69, 2021 M76, 2022 M85, 2023 M94, 2024 M108, 2025 M120, 2026 M130. 2016 is WebKit. [web engine](https://developer.samsung.com/smarttv/develop/specifications/web-engine-specifications.html)
- **Store.** Seller Office is free with a Samsung account (18+), with an "Individual" seller group (no registration
  number); a free app pays nothing (Billing = Free). But a Public Seller publishes only in the United States: other
  countries need Partner status, granted by the country's Content Manager after a request (1:1 Q&A for their email,
  then Membership › Partnership) and an offline agreement. On 16 Nov 2026 Samsung refused Partner status to an M3U/Xtream
  player as a final decision: playlists and Xtream logins are "access mechanisms, not content licences", with no
  "authorised content supply framework" ([flutter-tizen #851](https://github.com/flutter-tizen/flutter-tizen/issues/851)).
  Companies' IPTV players are in the Italian store, and so is Jellyfin (2026, after about three months of review).
  Releases need a packaged `.wgt` (hosted apps need a Partner group), an App UI Description on Samsung's template, a
  test source per model group that QA can play (an untestable feature is a critical defect), and in the EU an
  Accessibility Act declaration of conformity. One developer reports that 2020 and older models can no longer be
  picked (since March 2025). Reviews take 4 weeks to 3 months; every update is certified again.
  [membership](https://developer.samsung.com/tv-seller-office/guides/membership/becoming-seller-office-member.html),
  [registration Q&A](https://developer.samsung.com/tv-seller-office/faq/application-registration.html)

### LG webOS

- **Two modes.** The Magic Remote pointer is the main mode. An arrow key switches to 5-way and hides the pointer; shaking the remote brings it back. Apps must work fully in 5-way. [Magic Remote](https://webostv.developer.lge.com/develop/guides/magic-remote)
- **Pointer visibility.** `cursorStateChange` (`event.detail.visibility`, webOS 2+); keys 1536/1537 on webOS 1. When the Launcher or Settings opens over the app, the window gets `blur` and pointer events stop. [system UI visibility](https://webostv.developer.lge.com/develop/guides/system-ui-visibility)
- **Self-checklist.**
  - Every screen works with the arrows, OK and Back.
  - Every object shows a selection effect.
  - The wheel scrolls what is under the pointer.
  - Holding an arrow speeds up the list.
  - Loading has a visual cue.

  [self-checklist](https://webostv.developer.lge.com/distribute/app-self-checklist)

- **Keys.** OK 13, Back 461, colour keys 403–406, Play 415, Pause 19, FF 417, Rewind 412, Stop 413. Holding Back exits to Home.
- **Back.**
  - Back goes to the previous page.
  - **On the entry page, webOS 6+:** use `webOS.platformBack()` for the system exit popup, or draw your own popup and call `window.close()`.
  - **webOS 5 and older:** Back goes to the Home launcher.
  - **webOS 23–25 (self-checklist, Dec 2026):** Back on the entry page "must display the Home screen, rather than a
    previous page"; the Back guide and the `platformBack` reference still describe the 6.0+ popup.
  - **Handling 461 yourself:** set `"disableBackHistoryAPI": true`.
  - **No close button:** apps may not draw one.
  - **`platformBack` without webOSTV.js:** the library (and Enact's `@enact/webos`) only calls
    `(window.webOSSystem ?? window.PalmSystem).platformBack()`, objects the web runtime puts in every app's page: no
    Luna service, no ACG.

  MonkTV: webOS 23 and later (Chromium 94+, so a webOS 22 set updated to 23 counts too) leave at once
  (`rootBack: 'leave'`) through the runtime's `platformBack()`, falling back to `window.close()`; older webOS ask in
  MonkTV's own dialog, whose Exit calls `window.close()`. Not yet tried on a webOS 23+ set: the self-checklist says
  Home, the API reference says the popup. [back button](https://webostv.developer.lge.com/develop/guides/back-button),
  [platformBack](https://webostv.developer.lge.com/develop/references/webostvjs-webos)

- **Lifecycle.** `visibilitychange` with `document.hidden` means suspended. `webOSRelaunch` fires when a running app is launched again. [app lifecycle](https://webostv.developer.lge.com/develop/guides/app-lifecycle-management)
- **Sizes.**
  - 1920×1080 by default; `"resolution": "1280x720"` in appinfo.json for 720p.
  - Keep text and controls 20 px inside each edge.
  - Text at least 20 px at 1080p.
  - Button images at least 75×75.

  [resolution](https://webostv.developer.lge.com/develop/specifications/app-resolution), [overscan](https://webostv.developer.lge.com/develop/guides/overscan)

- **Keyboard.** Full width and a third of the height: keep a third of the screen free below each field. It cannot be turned off. [virtual keyboard](https://webostv.developer.lge.com/develop/guides/virtual-keyboard)
- **Theme.** Dark by default. [color](https://webostv.developer.lge.com/develop/guides/color)
- **Chromium by version.** webOS 3 (2016–17) 38, webOS 4 (2018–19) 53, webOS 5 (2020) 68, webOS 6 (2021) 79, webOS 22 87, webOS 23 94, webOS 24 108, webOS 25 120, webOS 26 132. [web engine](https://webostv.developer.lge.com/develop/specifications/web-api-and-web-engine)
- **Media.** HTML5 `<video src>` hands the URL to LG's media pipeline. LG's streaming page lists HLS v3 (webOS 1–3.5),
  v5 (4.0/4.5), v7 (5.0+), progressive HTTP(S), Live Seek from 3.0, no EXT-X-MEDIA on 3.5 and older, "Playback speed
  other than 1.0: Not supported", and unmentioned formats as "not supported or not recommended": MPEG-TS over HTTP is
  not named as a protocol, only `.ts` among the codec pages' containers. A resume by `currentTime` reads from 0 then from the target;
  `mediaOption`'s `transmission.playTime.start` (ms) starts there. `luna://com.webos.media` exists, but its direct use
  is "strongly discouraged" (webOS OSE). [streaming](https://webostv.developer.lge.com/develop/specifications/streaming-protocol-drm),
  [codecs](https://webostv.developer.lge.com/develop/specifications/video-audio-30),
  [resume](https://webostv.developer.lge.com/develop/guides/resuming-media-with-mediaoption)
- **`play()` returns nothing before Chromium 50** (webOS 3 and 4; seen on a webOS 3 TV): never chain `.catch` on it.
- **Old engines (webOS 3–6, Tizen and VIDAA on 68) ignore `overflow: clip`** (Chromium 90): clip with `hidden`.
- **Storage on webOS 3: ~20 MB** (seen on a webOS 3 set: `webkitTemporaryStorage` quota 19.9 MB; a big Xtream source's
  lists stored plain reached 21.9 MB, then every write failed with `QuotaExceededError` and syncs failed). Chromium 38
  has no CompressionStream: big values go gzipped with fflate.
- **A sync worker (webOS 3).** Seen on a webOS 3 set (49UJ701V) with a hand-built copy of the sync worker: an ES5
  worker file in the package starts from the `file://` page; it opens the page's IndexedDB (each reads the other's
  writes) and its XHR reaches a panel on another origin. A worker there has TextDecoder, Promise, Map and Symbol, but no
  fetch, AbortController or CompressionStream (the build's worker brings the first two: `lowerWorker`). A real source
  (10,594 channels, 29,636 films, 7,508 series and their guide) synced in 126 s while a film played: the film never
  waited and no page task passed 200 ms; under a 4K MKV, 135 s and one task of 328 ms. Available memory fell from 207
  to 136 MB (80 MB under 4K) and came back only when the worker was terminated, so each sync has a fresh one. The
  shipped build's worker (started by the SystemJS chunk, its prelude from `lowerWorker`) is not yet tried on a set.
- **Store.** LG Seller Lounge takes Individual Sellers (a personal name, shown as Seller ID) as well as companies, with
  no fee and no country limit; the app has no price field, so it is free unless the seller signs a webOS Pay contract
  (Test Info: Billing and In-App Ad "Not applicable"). M3U/Xtream players are in the Italian store and still being
  approved in 2026, with player-only descriptions ("does not provide any content"). QA (official average 2–3 weeks;
  reports of 1–2 months per round) needs the self-checklist, a UX scenario and a test source reachable from Korea; a
  rejection costs a round. The public store API shows the seller's account e-mail (`sellrUserId`), so use a dedicated
  one. Images: the icon's background must be the store tile's colour (one flat colour), and the splash must not read
  as a black screen and carry little text. The package's version must be 1.0.0 or higher ("File Version can't smaller
  than 1.0.0", Dec 2026), and a later one never lower. From March 2027 `appinfo.json` needs `requiredACG`. In Nov 2026
  a developer found the non-Korean sign-up page returning 404; LG forum staff pointed to sellerlounge@lge.com.
  [app ecosystem](https://webostv.developer.lge.com/distribute/app-ecosystem),
  [approval](https://webostv.developer.lge.com/distribute/app-approval-process)

### Hisense VIDAA

No official documentation could be read; the store takes only partners' hosted HTTPS apps. The notes below come from community ports and are unverified ([stremio-vidaa-tv](https://github.com/NoobyGains/stremio-vidaa-tv), [vidaa-edge](https://github.com/weinzii/vidaa-edge)).

- **Store.** No public developer portal: "The Partner Portal is invite-only" (VIDAA's privacy policy, Feb 2026), and the
  old become-a-partner page is gone. The contact form at [v-home.com](https://v-home.com/csp/) (VIDAA is now "V") has a
  Developer option, with no stated outcome. Reported terms vary: a USD 1,000 yearly fee (2023), a no-cost distribution
  agreement (2024, never seen to lead to a listing), an NDA for the specs. Emby got no answer to repeated requests
  (Oct 2025), and no individual developer is known to have got in. Partner apps are web apps hosted over HTTPS by the
  partner, so http:// sources would be mixed content. IPTV players (all from companies) are in the Italian store.
  Agencies publish only their own white-label apps.
- **Install without the store.** (1) A bookmark in the TV's browser. (2) [Sidee](https://github.com/Empi9245/Sidee): an app on a computer pairs with the TV by PIN over its MQTT/TLS control channel and adds a home tile for any URL; no DNS change; mainly tested on U09.60. (3) [vidaa-edge](https://github.com/weinzii/vidaa-edge) and stremio-vidaa-tv's installer: the TV's DNS points `vidaahub.com` at a computer, whose page calls `Hisense_installApp` or writes `websdk/Appinfo.json`; then restart the TV. Some projectors ignore added tiles, so only the bookmark works there. The tile only opens a URL: the files must still be served, over `http://` for IPTV.
- **Exit.** `window.close()` does nothing; use `Hisense_Exit()`.
- **Storage.** A site gets ~9 MB (seen on a U06.12 TV: a source's lists filled it, then every write failed with `QuotaExceededError`, a 1 KB one too); `navigator.storage.estimate()` never answers. Big values go gzipped, a list is stored once when room runs out, and a refused copy (an account row) never stops Play.
- **Engine.** VIDAA U6 runs Chromium 88; newer firmware runs ≥96. Seen on a VIDAA U6 set (firmware U06.12): Vewd Core 4.21, `Chrome/84.0.4147.140 … OPR/46 OMI/4.21.2.50 … VIDAA/6.0(Hisense;SmartTV;55A56FEVS;…)`, Devtools disabled; a 1280×720 page at devicePixelRatio 1.5 that fills the screen, the viewport meta ignored, and `visualViewport.scale` 1.5 (the pixel ratio again: a TV has no pinch zoom), which libraries that multiply by it (react-native-web's Dimensions) take for a 1920×1080 window.
- **Media.** VIDAA's WebApp Development Technical Guide (rev 2.3.5, 2020, a partner PDF now only in web archives; read
  by the player's design review, not re-read since): `<video>` is the only player (no `Hisense_*` media API); HTTP 1.1
  progressive, HLS v3 ("basic features"), DASH and MSS; containers MPEG2-TS (H.264 with AAC, MP3, AC-3) and ISO BMFF;
  no in-band subtitles for progressive and HLS. Its media table (older chips) lists `load()`, `volume`, `emptied`,
  `durationchange`, `error` and the track lists' events as unsupported, yet the U06.12 fired `error` and ran `load()`:
  each is to measure per firmware, not a fact.
- **Viewport.** Some firmware reports a 720p viewport, so scale the layout.
- **Input modes.** The built-in browser shows a mouse cursor; a home-screen tile gets D-pad focus. Support both.
- **On-screen keyboard.** A window over the app (seen on a U06.12 TV): OK on a field opens it and the page loses the focus; it sends the page no keys while open; on confirm the field gets the focus back with the whole text (one `insertText` input event); a cancel gives the focus back with no text. So every key the page gets is the remote's, even in a field, and Back there is Backspace (8): MonkTV treats it as Back (`keyboardOverlay`). It drops input on some firmware: search after a pause or on OK. Long links go through "Type on your phone" (the computer serving the app relays the page).
- **Sync worker.** Not tried on a set. The page is served over `http://`, so the worker is an ordinary same-origin one;
  one that does not start leaves syncs in the page.
- **Keys.** Back is Backspace 8 (some remotes send Escape 27); CH± is 427/428. These codes are in `packages/platform/src/dom/keys-vidaa.ts`, taken from community ports and never checked on a TV.

### MonkTV must

1. Run on the arrows, OK and Back alone everywhere; colour keys stay optional shortcuts.
2. Give every focusable thing one focus style. Focus stops at row ends without wrapping, and holding a key speeds it up.
3. **With a pointer** (webOS, the VIDAA browser, a Tizen mouse):
   - hover moves the focus and the focus keeps its look, ring included (done: every control's `usePress` and every
     list cell take `onHoverIn`; LG's Enact does the same), so the focused control is the one pointed at;
   - a Magic Remote's OK sends keyCode 13 and, over what the pointer is on, a click (LG's Enact keeps the pointer mode
     on that key): OK goes to the focused control only while the pointer is on it, and the key and its click press
     once (`ui/keyRest` `okGoesToFocus`, `ui/press` `firstOfTwin`);
   - a focus moved by hovering never scrolls (`focusScrolls`): the page and its rows stay under the pointer;
   - the wheel scrolls the page; every sideways list gets arrow buttons at its ends while the pointer shows, dimmed
     where it ends, that turn it (done: `ui/SideArrows`, on the rows, the cast, the seasons, Sport's chips and the avatar picker);
   - an arrow key hides the pointer (webOS's `cursorStateChange`; a mouse's next real move shows it again, a scroll
     under a still pointer does not).
   - tried on a webOS 3 set with its Magic Remote (hover, OK, the row arrows); webOS 4 and later not yet.
4. **Back** goes back one step. On Home, Back opens our own exit dialog, and only Yes exits: `tizen…exit()`, `window.close()` on webOS 22 and older, `Hisense_Exit()` on VIDAA. On webOS 23+ Back on Home leaves to Home at once, not yet tried on such a set (`platformBack()`). Never take a long press of Back or Exit; never draw a close button.
5. **Hidden app** (`visibilitychange`): pause and close the stream (also our one-stream rule). On return, check that links still work.
   **Player keys:** Play 415, Pause 19, Play/Pause (Tizen 10252), Rewind 412, Fast-forward 417 and Stop 413 work on a
   live channel as on a film: pause on the same connection, 10 s inside what the stream holds, Stop leaves. With the
   Magic Remote's pointer every live control is a button (prev/next channel, ±10 s, Back to live).
6. **Layout:**
   - 1920×1080, scaled to 1280×720 by the viewport;
   - everything at least 20 px inside the edges;
   - text at least 20 px, body about 24–28 px;
   - focus targets at least 75 px.
7. **Text fields:** keep a third of the screen free below each one, search after a pause or on Done, and use `type="search"`.
8. **Oldest engine:** Chromium 68 on webOS and Tizen. Animate only transform and opacity, and keep rows virtualised.
9. **Look:** a dark theme, a loader on every visible wait, and a 16:9 frame.

## Desktop (macOS, Windows) and web browsers

`…/` = https://developer.apple.com/design/human-interface-guidelines/.

**Licences of the desktop builds** (checked Dec 2026): each bundles Qt (LGPL 3.0) and a GPL build of mpv (Homebrew's on
macOS, Ubuntu's on Linux, shinchiro's on Windows, with rubberband and dvdnav); FFmpeg is GPL on macOS (Homebrew's: GPL
3.0 or later, with x264 and x265) and Linux (Ubuntu's) and LGPL on Windows (BtbN's). MonkTV's MPL 2.0 allows the GPL as a
secondary licence, so these builds go out under the GPL's terms: Settings › Licences names them, but their libraries'
sources are not yet given with a release. LGPL builds of mpv and FFmpeg (which the player only decodes with) would
leave the desktop under the LGPL, as Android and iOS are.

### macOS

- **Oldest macOS** (checked Dec 2026): Homebrew's libraries run on the macOS they were built for and newer, and Homebrew
  builds for the last three. So the release is made on GitHub's `macos-15` and runs on macOS 15 (Sequoia) and later;
  made on 26, it asked for 26. When Homebrew drops 15, or for older ones still, Qt's own packages and an mpv built
  here would be needed. Intel: Homebrew has no Mac build of them any more
- **Full screen**: the system's own, from the green button, View › Enter Full Screen and Control‑Command‑F. (…/going-full-screen)
- **Menu bar**:
  - lists every command, including those in context menus;
  - Settings… goes in the app menu with Command‑,;
  - a View menu holds full screen and the sidebar toggle.
  - (…/the-menu-bar)
- **Context menus**:
  - open on secondary click or Control‑click;
  - every action also exists in the main UI;
  - actions that don't apply are hidden, not dimmed;
  - no keyboard shortcuts are shown inside them.
  - (…/context-menus)
- **Keys**:
  - Space plays and pauses video. (…/playing-video)
  - Command‑W, Command‑Q, Command‑F and Tab/Shift‑Tab keep their usual meaning.
  - The app's own shortcuts are Command plus a letter. (…/keyboards)
- **Focus**: a highlight on list and grid items, a ring on fields. Focus never moves without the user. (…/focus-and-selection)
- **Pointer**:
  - Hover shows as scale, tint or shadow on large elements, and as tint only where items are packed close together.
  - Hover-only controls also need a touch path and an entry in the context menu.
  - Carousels may show buttons for mice without a scroll wheel.
  - (…/pointing-devices)
- **Media controls**: the lock screen and Control Center come from MPNowPlayingInfoCenter and MPRemoteCommandCenter. ([docs](https://developer.apple.com/documentation/mediaplayer/mpnowplayinginfocenter))

### Windows

- **Layout**: by window width, in effective pixels. ([breakpoints](https://learn.microsoft.com/en-us/windows/apps/design/layout/screen-sizes-and-breakpoints-for-responsive-design))

  | Size   | Width (epx) |
  | ------ | ----------- |
  | Small  | < 640       |
  | Medium | 641–1007    |
  | Large  | ≥ 1008      |

- **Keyboard**:
  - Tab moves between groups, and the arrows move inside a list or grid.
  - Home and End go to the first and last item; Page Up and Page Down move one viewport.
  - Esc cancels a dialog or menu.
  - The focus visual shows only for keyboard, gamepad or remote. ([keyboard interactions](https://learn.microsoft.com/en-us/windows/apps/design/input/keyboard-interactions))
- **Context menus**: right-click or press and hold. Frequent commands also stay visible in the UI. ([menus](https://learn.microsoft.com/en-us/windows/apps/design/controls/menus-and-context-menus))
- **Mouse**: hover informs, left-click runs the main action, right-click shows commands, and the wheel scrolls. ([mouse](https://learn.microsoft.com/en-us/windows/apps/design/input/mouse-interactions))
- **Back**: at the top left, or in the title bar when the title bar is custom. ([navigation](https://learn.microsoft.com/en-us/windows/apps/design/basics/navigation-history-and-backwards-navigation))
- **Title bar**: the system caption buttons stay, so snap layouts still appear (Win+Z, hover on maximise). ([snap](https://learn.microsoft.com/en-us/windows/apps/desktop/modernize/ui/apply-snap-layout-menu))
- **Media controls**: SMTC is automatic only with Windows' MediaPlayer. Any other player must integrate it by hand. ([SMTC](https://learn.microsoft.com/en-us/windows/apps/develop/media-playback/integrate-with-systemmediatransportcontrols))

### Web browsers

- **Focus**: the focus ring shows only on `:focus-visible`. ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/:focus-visible))
- **Hover**: only inside `@media (hover: hover) and (pointer: fine)`, branching on `pointerType` so touch never sticks in a hover state. ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/hover))
- **History**: every screen and dialog is a history entry, so browser Back, Alt+Left, Command‑[ and the mouse back button (`MouseEvent.button` 3) all work. ([History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API))
- **Right-click menu**: the `contextmenu` event, which also covers the keyboard's menu key, on cards and titles only, never on fields or links. ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Element/contextmenu_event))
- **Single-key shortcuts**: active only inside the player (WCAG 2.1.4). ([WCAG](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html))
- **Player keys**:
  - YouTube: Space/K play, J/L ±10 s, ←/→ ±5 s, ↑/↓ volume, M mute, F full screen (Esc leaves), C captions, 0–9 a percentage, Shift+? the list. ([YouTube](https://support.google.com/youtube/answer/7631406))
- **Full screen and PiP**:
  - `requestFullscreen()` needs a user gesture, and Esc always leaves.
  - `requestPictureInPicture()` works on `<video>`; Document PiP is Chromium only. WebKit reports
    `pictureInPictureEnabled` where it cannot float (some WebKit builds): ask `webkitSupportsPresentationMode` first.
    A tab hidden with its video floating fires `visibilitychange` hidden like any hidden tab. ([Fullscreen](https://developer.mozilla.org/en-US/docs/Web/API/Fullscreen_API), [PiP](https://developer.mozilla.org/en-US/docs/Web/API/Picture-in-Picture_API))
- **Media Session**: metadata plus play, pause, seekbackward, seekforward, seekto and stop handlers. ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Media_Session_API))
- **Scrolling**: `scroll-snap-type: … proximity`, never mandatory, and `overscroll-behavior: contain` on rows so a sideways swipe does not go Back. ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/overscroll-behavior))
- **Touch drags**: `touch-action` is read at `touchstart`, so a drag that starts later (a row held, then carried)
  cancels its own `touchmove`s instead, from a non-passive listener and only while it drags: a listener that cancels
  every move keeps the finger from scrolling the page at all. Safari scrolls only moves nobody cancelled.
  ([MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action))
- **Preferences**: `prefers-reduced-motion` swaps slides and zooms for fades; `prefers-color-scheme` is followed in Auto.

### MonkTV must

1. **Focus and hover**: keyboard focus only through `:focus-visible`. Done: a press of the mouse, a finger or a pen hides
   the ring until the next key (`platform.watchPointerPress`, `ui/keyRest.ts`); the focus stays where it was. Mouse hover is a light tint or scale, gated by `(hover: hover) and (pointer: fine)`, and never moves focus. Touch never shows hover.
   Done: `platform.mouse` (that query, browsers and the desktop) and every `Pressable` shows the wash role under its
   content while the mouse is over it, in its corners.
2. **Back is one history**. Browser Back, Alt+Left, Command‑[, the mouse back button and the app's own Back all go back.
   - Esc closes the top dialog, menu, search or full screen first, then acts as Back.
   - Backspace means Back only outside text fields.
3. **Card menu**: right-click, Control‑click and the menu key open the same card dialog as a long press or a held OK. Every action in it is also on the title page.
   Done: `contextmenu` on whatever takes a long press is that long press (`ui/press.tsx`).
4. **Player keys**, inside the player only:
   - Space or K play and pause; ←/→ seek; J/L move 10 s; ↑/↓ change the volume.
   - M mutes; F or a double-click goes full screen; Esc leaves it.
     Done: F, a double-click and a button in the player (`platform.window`); the player never goes full screen by
     itself.
   - C turns subtitles on and off; 0–9 jump to a percentage; ? lists the keys.
   - Each button's tooltip names its key.
5. **Live channels**: ↑/↓ zap. Each zap fully closes the old stream before opening the new one (one-stream rule).
6. **Rows**: trackpad, Shift+wheel and arrows; `proximity` snapping at most; `overscroll-behavior: contain`. Arrow buttons that appear on hover for mice without a horizontal wheel are still an open decision, because of gestures-over-buttons.
7. **Layout**: by window width (< 640 / 641–1007 / ≥ 1008). Narrow windows collapse the side menu, and nothing essential sits at the bottom edge.
8. **Desktop shell (Qt)**:
   - native full screen (Control‑Command‑F on macOS, F11 on Windows);
   - on macOS, a menu bar with Settings… (Command‑,), View › Full Screen, Command‑W and Command‑Q;
   - on Windows, the system caption buttons (snap layouts).
   - Not verified:
     - libmpv bypasses the OS media controls, so the shell must feed MPNowPlayingInfoCenter on macOS and SMTC on Windows itself;
     - whether Qt WebEngine passes the mouse back button through is untested;
   - Other servers: Qt WebEngine (6.14) applies CORS to its `file:` page even with `localContentCanAccessRemoteUrls`
     (21 Dec 2026, offscreen: AniSkip, open to any origin, answered; IntroDB and a server sending no CORS headers were
     refused). The shell passes Chromium `--disable-web-security` (`main.cpp`), safe because navigation never leaves the
     app's page; then the page and a worker it starts read both.
9. **Web**: Media Session metadata and handlers; PiP and full screen only from a user gesture.
   Done: PiP (the player's button), what plays (title, art) and its keys (play, pause, ±10 s, next and previous
   episode), in `player/src/web/browser.ts`.
10. **Reduced motion**: slides and zooms become fades or nothing.

## Downloads

Where a film can be kept on the device, researched in December 2026.

- **iPhone, iPad**: background `URLSession`. It goes on while the app is suspended or the phone locked; the user
  swiping the app away in the app switcher cancels it. A transfer that starts while the app is in the background is
  treated as discretionary (the system may wait for Wi-Fi and power).
  [Apple](https://developer.apple.com/documentation/foundation/downloading-files-in-the-background) One an app starts
  when woken for the end of another also waits 60 s, then 120 (measured in the Simulator: nsurlsessiond's "Set request
  delay"): a season got slower with each episode. From iOS 26 an app that asks while on screen may run on until its work ends
  (`BGContinuedProcessingTask`), with a Live Activity where the user can end it; the app is not told who ended it, so
  the file goes on in the system's session.
  [Apple](https://developer.apple.com/documentation/backgroundtasks/performing-long-running-tasks-on-ios-and-ipados)
  Apple wants the task's identifier to start with the bundle's: signed again under another one, the app may be
  refused, and its files go on as before iOS 26.
  The Simulator has no such tasks, and this one is not yet tried on an iPhone. Before iOS 26 a season still waits
  between its episodes.
- **Android, Android TV**: a foreground service of type `dataSync`, six hours a day from Android 15.
  [Android](https://developer.android.com/about/versions/15/behavior-changes-15#datasync-timeout)
- **Samsung**: the Download API, public privileges `download`, `filesystem.read` and `filesystem.write`; AVPlay opens a
  file by its path. Not yet tried on a set.
  [Samsung](https://developer.samsung.com/smarttv/develop/api-references/tizen-web-device-api-references/download-api.html)
- **Browsers**: the origin's private file system; the browser's own quota (`navigator.storage.estimate()`), and it may
  empty it when the device runs low unless `persist()` is granted. Safari 26 or later (`createWritable`). Only on a
  page over https or on localhost, as its service worker: a page over plain http has neither.
- **Not on LG** (an app keeps about 20 MB), **VIDAA** (about 9 MB per site) nor **Apple TV** (500 KB that last; the
  rest the system deletes at will). **Fire TV on Vega**: not looked into on a device, so off.
- **Store builds have none**: Apple's guideline 5.2.3 forbids saving media from third-party sources without their
  authorization (`docs/store.md`).

## What a player cannot do

A control is hidden only where the device truly cannot; these are the ones, and why.

- **The web: no audio delay.** A page delays sound only through Web Audio, and a `<video>` routed through it plays
  silence for any stream from another server without CORS, which IPTV servers rarely send.
- **Fire TV (Vega): no speed and no request headers.** Amazon's w3cmedia lists `playbackRate` as unsupported, and in
  URL mode the system sends its own requests. Its own captions are drawn by the system (their text is not handed over:
  no look, no delay), and no documented call sets Now Playing's title for a `VideoPlayer`.
- **Samsung (AVPlay): no speed** (no 0.5–2× with sound), and image subtitles (PGS, DVB) stay empty: AVPlay hands over
  their data, not text, and draws nothing.
- **AVPlayer: no audio delay** (AVFoundation has no offset for the sound alone); mpv plays the streams that need one.
- **Media3: a live TS cannot be rewound** (it would open again from the start); a live HLS playlist's window can.
- **Media3: MPEG-2 and other video only where the device decodes it.** Media3 has no software video decoder (its FFmpeg
  extension decodes audio): a broadcast SD channel in MPEG-2 plays its sound over black on a phone without the
  decoder; TV boxes usually have one. MP2, AC-3, E-AC-3, DTS and TrueHD the device cannot decode go to FFmpeg's
  decoders instead; other audio it lacks (AC-4) stays unplayable, and its track says so.
