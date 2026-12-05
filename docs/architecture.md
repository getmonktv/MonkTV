# Architecture

## Layout

```
apps/web           Vite shell: web, Tizen, webOS, VIDAA.
apps/native        Expo shell: Android phone/tablet/TV, iPhone/iPad, Apple TV.
apps/desktop       Qt shell: Windows, macOS, Linux. The web app's `desktop` build in Qt WebEngine over libmpv.
apps/vega          React Native for Vega shell: Fire TV on Vega OS (its own React 19.2, Amazon's React Native 0.83).
packages/app       Shared screens and state. React + React Native primitives (react-native-web on web/TV).
packages/player    The only way to play. Owns the one-connection rule. Web and native engines behind one API.
packages/sources   One Source interface: Xtream, M3U, Stalker, Jellyfin, Stremio add-ons. Credentials, indexes, XMLTV,
                   guide search (`Guide.search`), `foldText`, `channelLabel`.
packages/catalog   Public catalogs: TMDB (bundled key, user override) or Cinemeta (no key). User rows: TMDB filters,
                   a pasted link (`parseListLink`): TMDB pages (list, collection, person, company, network, keyword,
                   genre) with the app's key, MDBList lists by their keyless public JSON (native only: no CORS).
                   Skip segments (`findSegments`, no key): IntroDB by IMDb id (native only: its CORS allows its own
                   site), then AniSkip for anime through ARM's IMDb/TMDB → MyAnimeList map.
packages/platform  Keys, lifecycle, network, keep-awake, storage (kv + secrets), fetch, locale, speech to text,
                   Picture and image prefetch; the device's `look`, `Surface`, `Tabs`, the animation kit (`animation`, `usePan`),
                   `setAppearance`, `ready()`, the launcher's Watch Next row (`launcher`, Android TV). One entry per
                   target.
```

Each package's `src/types.ts` is its contract. Packages are consumed as TypeScript source (no prebuild).

## Platform selection

Only by **package export conditions**, never by runtime checks on the platform or on a source kind:

- `package.json` `exports` lists target keys before `default`, with no `browser` key:
  `{ "tizen": …, "webos": …, "vidaa": …, "vega": …, "react-native": …, "web": …, "default": … }`. `default` is Node
  (tests): memory storage.
- Vite: `resolve.conditions: [mode, ...defaultClientConditions]`, one build per mode.
- Metro: package exports are on; `.android`/`.ios` suffixes apply to relative imports inside the native entry.
  `apps/vega/metro.config.js` adds the `vega` condition (and not `import`: Babel's ESM helpers break Vega's system
  bundle), resolves `react`, `react-native` (as `@amazon-devices/react-native-kepler`) and its own dependencies from
  the app whoever imports them, and maps `react-native-svg` and `react-native-safe-area-context` to Amazon's ports. Its
  platform is `kepler`: `native/input.kepler.tsx` replaces `native/input.tsx` (the remote's events).
- TypeScript: one tsconfig per condition set (`customConditions`); every entry ends with `satisfies <Contract>`.

## Flow

- **Content** comes from `catalog`. Home is the first screen and works with no source. There is no onboarding: until a
  source exists, Home shows a Get started card above its rows (the remote's first focus; phones: under the hero) whose
  Add a source opens the kind chooser; "Not now" or any source ever added ends it for good (kv `app:home:started`). The
  catalog keeps each list's first page on the device (one kv value, titles only, never a key or a request): shown at
  once for 3 days, refreshed in the background after 6 h, shown offline for 30 days.
- **Sources** are one ordered list (`SourceEntry[]` in kv); the app never sees a credential. Adding never fetches a
  link that may be a stream: one that does not look like a list is asked about first (`needs: ['playlist']`). A
  source is edited in place (`addSource(…, replaceId)`, same id, so user state stays), renamed by the app, synced
  again on demand, and its row shows why its last sync failed and its account (`Source.account()`: end date, streams
  allowed). Playlists and panels take a guide link of the user's (`SourceInput.epg`, `Source.setGuide`) and a guide
  time shift (`Source.setGuideShift`, kept when the link changes). A new source is named after the provider (M3U
  `#PLAYLIST:`, Jellyfin `ServerName`), else the brand of its host, never the host. The title page calls
  `findAll` and shows every candidate grouped by source in user order. Play walks the sure, supported candidates in user
  order, one `playback.open` each: after `not-found` or `unsupported` try the next candidate, after `network` skip to the
  next source, stop on `refused`, `busy`, `in-use`, `offline` or superseded and tell the user. When nothing opened it
  never says "not found" for a source that could not search (`not-ready` before its first sync, an error, a timeout)
  or that found only uncertain or unplayable candidates: it says which, and the title page lists them. A candidate is
  sure with the same TMDB id and the same title or year, or with no id, the same title and year; titles come from
  every TMDB translation, so a panel named in Italian matches an English app; on Cinemeta its `moviedb_id` and the
  year do.
- **Home** shows its rows in the user's order (Settings › Home): built-in rows move but stay; the user's own rows
  (TMDB filters or a pasted link, up to 20) are added, edited and removed. A link is read when it rests, its kind
  from the link itself (no type to pick, no key to ask the user for); its preview, named by TMDB, must show titles
  before Add. Trakt, Simkl, IMDb and Letterboxd links are refused with a reason; without TMDB there are no own rows.
  The first rows warm in that order before the first frame. The hero is picked once per app start from the Top 10 and
  trending rows, never one of the last 5 shown (kv `app:home:heroes`); phones swipe it as a pager of up to 6. A
  Continue watching card held 500 ms (touch, or OK on a remote: a control with a long press presses on OK's release)
  offers "Remove from Continue watching": the title leaves the row and keeps its progress; on a remote the focus goes
  to the card that took its place.
  On TVs (`u.tv`) the focused poster of a Home row (Row's `opens`) opens at key rest into a 16:9 card of the poster's height (as ARVIO's
  Netflix home): the backdrop, the title's logo (from the hero's detail, which follows the focus; else the name) and a
  short synopsis; no trailer. The other cards and the row keep their size. Its width changes at once and only its art
  fades in (280 ms, off on `lowEnd`): no layout is animated, and a held key opens nothing.
  **Layouts** (Settings › Appearance › Layout, per profile, also in the guided setup; wide screens only, phones keep
  their bar and Home): MonkTV (the default: the rail, the billboard, the rows above) and Cards (ARVIO's TV home,
  `Frame.cards`). Cards: the menu is a bar along the top (`TopBar`: the profile's avatar, which opens the picker, the
  sections as icon and label pills, Settings and the clock; `Frame.bar`, the screens' box starts below it as it starts
  after the rail, so Up reaches it; the page's colour runs under it), Home has no billboard and starts on the first
  row, every row has large 2:3 posters (`'card'`), and the focused row keeps under its cards the hero's facts line
  (`Facts`, the IMDb badge once known) and two lines of synopsis (the hero follows the focus at rest). The focused poster
  opens after 500 ms of key rest into a 16:9 card of its height (backdrop, logo or name), pushing the next ones, and
  1 s after the focus came plays the hero's trailer inside, muted and cropped (the player's `Trailer`, so the bare
  picture of section Player), only while the Title page's conditions hold (device, Settings › Playback › Trailers,
  motion, top screen, no sheet, nothing playing); a move or a key unmounts it at once (one trailer at a time, none
  during held keys).
- **Adding a source** starts with its kind (Xtream, M3U, Stalker, Jellyfin, Stremio, or any link):
  `SourceInput.kind` limits detection to that kind; "any link" detects every kind.
- **Type on your phone** (Android TV builds on a TV only: `platform.phoneInput`, undefined everywhere else): the add
  form and Search offer a button that opens a QR code of `http://<TV's LAN IPv4>:<free port>/<128-bit one-time
  token>`. While the dialog is open a tiny HTTP server of the TV (`packages/platform/android`, Kotlin, no library)
  listens on that private address only, answers only that path and private, link-local or loopback peers, serves the
  page (`phone-page.ts`: the field labels, never a value, so no link or sign-in leaves the TV) and takes one POST of
  JSON values (64 KB at most; a connection gets 5 s in all; a request already accepted when the code closes is
  refused; the answer carries its server's address, so an older code's answer never fills a newer form), then stops.
  The phone's Send is off until a field is filled; an answer that fills nothing changes nothing. The values fill the TV's fields; the user still presses Add (Search searches
  at once). The dialog, and with it the server, closes on Back, after the answer, after 10 min, or when the app is
  hidden. Nothing is logged; the LAN leg is plain HTTP, like ARVIO's. The QR is drawn as one SVG path (`uqr`). Only the
  TV bundle carries the page and the module (`EXPO_PUBLIC_TV`, `tests/build-contents.mjs`); phone builds do not link
  the Kotlin (app.config.js). The dev server's `?phone=1` stands in for it in `phone-input.spec.ts`.
- **Titles that no catalog knows** (home videos, provider-only series) are not shown.
- **Profiles** (`state/profiles.ts`, kv `app:profiles`, on the device only): up to 6, each a name, a colour (the avatar
  initial), an optional PIN and a kids flag (no adult content; Settings shows only Profiles; no source buttons).
  Everything is per profile: progress, watched, favourites, recent searches, settings (Home's rows, theme and accent
  among them: `settingsKey`), Trakt and SIMKL accounts, and the profile's own sources. Only global sources are shared
  (`state/sources.ts`: an entry with no `owner`; each profile keeps its own order in `app:sources:order`). A new source
  is for all profiles or only the one in use (the add form's "Available to", changed later on the source's page);
  removing a profile removes its own sources. ARVIO keeps every playlist per profile; the global choice is ours.
  "Who's watching?" (`shell/Profiles.tsx`) takes the sections' place at start when there is more than one. The first
  profile, `main`, keeps the single user's keys as they were (nothing copied); the others use `<key>:<id>`.
- **Guided setup** (`screens/settings/Setup.tsx`, Settings' page `setup`, no menu): a new device (nothing saved) and
  every profile made later start with it instead of the sections (`Profile.setup`): name and colour, sources (with who
  sees them; skippable; not for kids), the look (theme, mode, accent, layout), done. Centred column, step bars on
  top. It replaced Home's Get started card.
- **User state** (per profile: progress, watched, favourites, last used `{sourceId, key, group}`, taken off Continue
  watching until played again) is owned by the app, keyed by
  title or episode (`tmdb:movie:603`, `tmdb:tv:1399:2:5`) or channel (`live:<source>:<channel>`), and keeps a small
  title snapshot so Home renders without catalog requests. A watched episode keeps the one after it (`next`: season,
  episode, air date), looked up in the catalog (`episodeAfter`, metadata only) once per playback (the lookup the player's Up Next
  uses) when it ends or passes 95 %, or when it is marked watched on the title page; it is not looked up again later, so a season announced
  or a lookup failed offline after that brings nothing until another episode is finished. Continue watching takes one
  card per title from its newest episode in progress (30 s or more) and its newest watched one: in progress resumes
  when newer, or later in the series (an older episode seen again); else the episode after the watched one, past those
  already watched, resumes if it has progress, or shows once its air date has come (unknown: not shown), labelled
  "S2 E6 · Next episode" with no progress, and plays from the start on the finished one's source and group first; a
  film or a last episode watched leaves the row.
- **Launcher row** (Android TV builds only): Home's Continue watching is mirrored in the launcher's Watch Next row
  (`platform.launcher`; `state/launcher.ts`; `WatchNextModule.kt` in `packages/platform/android`, linked only with
  `EXPO_TV=1`, a no-op on a phone or without the TV provider). One program per title, kept by its catalog id:
  updated in place, deleted when it leaves Home's row (finished, removed by the user). Published once the user data is
  loaded, 3 s after a change of the cards and at once when the app is hidden; positions and times in whole minutes, so
  playing changes a card once a minute. Catalog data only (name, overview, TMDB or Cinemeta art URLs, season and
  episode, progress). A card starts the app's own activity (explicit intent, `monktv://title/<id>`, read by
  `Linking`, the starting link once per app): `openFromLauncher` stops the player, drops it from every section's stack
  and shows the title page on Home's stack; nothing opens a stream until the user picks Play or Resume. A refused
  publish is sent again at the next change or hide; one row the provider refuses leaves the others. A program the user
  removed in the launcher stays removed until the title is watched again.
- **Apple TV** (`EXPO_TV=1 expo prebuild -p ios`, `apps/native/scripts/tvos.sh`): the same TV bundle as Android TV
  (`EXPO_PUBLIC_TV`), Metro's platform `ios`. `packages/platform/src/native/tv.ios.ts` adds nothing where
  `tv.android.ts` adds the launcher row, the phone input and voice search (tvOS has no Speech framework). The Podfile
  links no expo-video, expo-glass-effect, expo-brightness, expo-screen-orientation or expo-speech-recognition
  (app.config.js), and react-native.config.js no WebView or react-native-screens. The engine is the iPhone's mpv
  (MPVKit has tvOS slices; Swiftfin uses VLCKit there), with no EDR switch on the layer (tvOS has none). The Siri
  Remote comes through react-native-tvos' TVEventHandler like Android TV's keys (norigin owns the focus; an invisible
  native view keeps the system's); Menu is Back (`setBackLeaves`: it leaves the app only from a root with nothing to
  close), Play/Pause is `playpause`. Icon and Top Shelf: the splash logo on navy, made by `sips` at prebuild (flat;
  no dynamic Top Shelf).
- **Next episode**: catalog seasons and episodes, then `findAll` for the next one, preferring the last source and group.
  An episode that ends with a next one shows the Up Next card in place of the HUD (its code, name and still, else the
  show's backdrop): Play now (focused; OK or a tap), or a 10 s countdown (off with Settings › Play the next episode),
  plays it through `playNext`, the normal play path, so the ended stream is closed before the next opens; nothing is
  searched or opened before. Back or Cancel leaves for the show's title page. The countdown runs to a deadline, only
  while the card is mounted and the app is shown (a hidden app starts it again). Credits (skip segments) open the
  same card early with `offerNext('credits')`; there Back hides it and the episode plays on. After the last episode,
  and after a film, the player leaves.
- **Skip segments**: the player looks up an episode's or a film's intro, recap and credits once
  (`findSegments`: IMDb id, else TMDB id, season and episode; never a stream, a source or a credential). IntroDB answers
  only native apps; AniSkip, by the one MyAnimeList id ARM maps a show to, only for a first season (several entries
  could be another season's times). The catalog cannot tell anime apart, so ARM is asked for every first-season episode
  without IntroDB times. The IMDb id is fetched from the catalog only if a database will use it. While a segment plays (to 1 s before its end, if it fits in the file) a Skip button
  sits at the bottom right: alone over a hidden HUD it has the focus for 15 s (OK skips, Back hides it, other keys act
  as usual and the first one shows the HUD with the bar focused); with the HUD it ends the button row, and Back that
  hides the HUD keeps it from coming back alone. Skip seeks to
  the segment's end. Credits with a next episode open Up Next with `offerNext('credits')` instead (Back hides it and the
  episode plays on); without one, Skip credits. Settings › Skip intros and recaps (off by default) skips those while
  playing, once each per playback.
- **Player panels** (titles, TV and touch): they show what is asked for (`PlayState.asked`: while another episode
  opens, that one). The HUD's Episodes lists the season's episodes from the catalog (metadata only; a windowed
  `FocusList`, so a season of hundreds stays light; more than one season: its first line lists them, Back returns), the
  Sources panel what the search found (`PlayState.found`, the play controller's: the walk's search goes on after the
  open, the title page's sheet fills it too and it is kept while that episode plays), the one that plays pinned.
  Browsing opens nothing; the panel searches only when nothing was searched for what plays, or after a sync that ended
  while a source had no lists, and never in place of a walk's search. A pick is a normal open: `playTitle` for an
  episode (last source and group first), `playCandidate` for a source; every new request saves the position first, so
  another source resumes where the last one was.
- **Playback sheet** (the player's Playback button, ARVIO's player panels): speed (files of known length; a phone's held finger is 2× through the same `adjust`), the picture (Fit,
  Stretch, Zoom: `VideoSurfaceProps.fit`, kept until the app restarts; a box route always fits), the subtitles' size,
  place, colour and background (`Preferences.subtitles`, kept in settings, applied to every stream) and delay, and the
  sound's delay. `playback.adjust` changes the open stream only: every open starts from `NO_ADJUSTMENTS`. Each entry's
  static `controls` says what its engine can do, and the sheet shows only that: web, Tizen, webOS (`<video>`: a `::cue`
  rule, the track box moved up with `::-webkit-media-text-track-container`, cue times shifted; no audio delay); iOS
  (mpv's `speed`, `sub-*`, `audio-delay`; Zoom and Stretch scale the canvas, and Zoom raises the subtitles by what it
  cuts); Android (react-native-video: speed, size, place, sized against the player's box; Media3 draws the cues in the
  picture's frame, so Zoom moves them in by what it cuts, from the picture's size; no delays; colour and background
  follow the system's caption settings). Nothing here sends a request.
- **Adult content** is hidden unless the user shows it (behind an optional PIN, locked again at every start and profile
  switch; always hidden on a kids profile, `adultShown`): Xtream
  and Stalker flags, playlist groups or channels named so (`m3u/parse.ts` ADULT_RE), and Stremio add-ons whose
  manifest says so (`Source.adult()`, left out of `sources.enabled()`).
- **TV** (`screens/tv`, one section for live channels and their guide, as ARVIO's TV screen: `ui/screens/tv/live/
  LiveTvScreen.kt`): channels from every enabled source that has them, the guide from `source.guide()`. Wide (TV,
  desktop, tablet): a category drawer (`CategorySidebar.kt`, `LiveDrawerWorkspace.kt`: Search, Favourites, Recent, each
  source and its groups; 232 dp) that pushes the screen when it opens; on top the focused programme
  (`MiniPlayer.kt` GuideProgrammeSummary) with the preview on the right (its VideoCard, 304 × 147 dp); under them the
  guide (`EpgGrid.kt`, `ChannelRow.kt`, `ChannelProgrammeCanvas.kt`: a channel column of 196 dp, rows of 32 dp, 4 dp a
  minute, the NOW pill and line in the accent). Sizes are ARVIO's dp × 2 on a 1080p screen (`tv/Epg.tsx` sizes).
  Remote: the screen opens on the drawer; focus there changes nothing, OK shows a category and goes to its channels
  (the row left in each category is remembered), Right goes back to them; Left or Back on a channel opens the drawer,
  Back in the drawer leaves. Right on a channel goes to the programme on now; Left and Right walk programmes (Left
  stops at a past one the channel does not keep: back to the channel), Up and Down keep the time, Back returns to the
  channel. A row is one focusable whose ring sits on its channel or its programme (`GridState.zone`), so a key renders
  two rows. OK on a channel or on the programme on now plays it in the preview, on the one that plays goes full
  screen (ARVIO's `channelRowInteractionAction`, `epgProgramInteractionAction`); a past programme kept: catch-up, full
  screen; any other programme: the Schedule sheet at it. A held OK or Menu opens the channel's menu
  (`ChannelContextMenu.kt`: watch from the start, next show, favourite, hide its category), on a group the category's
  (`CategorySidebar.kt`: hide, move). Digits pick by number (`0` recalls), FF/RW move the time 30 min, Info opens the
  schedule. The drawer's Search is a centred panel (`SearchOverlay.kt`): channels of every category, programmes on now
  (play) and later (schedule), "Search everywhere"; a pick opens its category and focuses its row. Phones (ARVIO's
  touch layout, `LiveTvGroupHome.kt`, `MobileChannelList.kt`): a categories page (🔍, the last channel, All channels,
  Favourites and Recent tiles, every category; a long press on one opens its menu), then a category's page with the
  preview under the header and its channels (★, a long press opens the menu) or, by its switch, their guide (the
  compact grid: 164 dp column, 52 dp rows, 3.2 dp a minute). The guide's time is one timeline a week either way of
  now; a finger drags it and flings it (`platform.useDragX`, touch builds only), the remote's focus pushes it on half
  hours; it opens with now 30 dp in. Rows render only the programmes of a span around the window (`spanOf`); a row's
  strip moves with the window and only the cells at its edges render again. Nothing opens on focus, scroll, drag,
  drawer, menu or typing. Routes declare `video: 'full' | 'box'`; TV is a box route: the preview shows in the box it
  names and full screen reuses the stream. Groups can be hidden and ordered per source (`Settings.groups`); hidden
  channels are left out everywhere. Taps open directly (the gate keeps the newest); CH±, ⌃⌄ and recall share one
  pending target and open once at rest. CH± walks the list the channel was opened from (`playChannel(…, { zap })`:
  TV's category, Search's results, Home's favourites). Catch-up is a new open, not a seek. In the full-screen player,
  Left (or Guide, or the Channels button) opens the channel list over the picture (`player/Channels.tsx`):
  categories, channels and the focused channel's guide on wide screens; the category pill, the channels and ⓘ on
  phones. Browsing opens nothing; OK or a tap plays through `playChannel`. Shared pieces live in `screens/live`
  (data, model, the time axis `grid.ts`, the Schedule sheet, cells).
- **Search** (the round button, "Search everything"): catalog titles, channels (ranked: number > exact > prefix >
  word > contains), categories, and programmes from `Guide.search` (a lazy title index, now → +24 h, 2+ characters).
  Scoped searches: Movies and Series search only their type (`search/movie`, `search/tv`) and end with "Search
  everywhere"; TV's search finds channels of every category and the guide's programmes (on TV it is the first entry of
  its drawer). Typing and focus never open a stream. **Voice**: a microphone at the end of Search's field
  (`TextField.onVoice`, `platform.speech`) where the device has speech to text: expo-speech-recognition on Android and
  iOS (Android needs a recognition service; the microphone is asked for on the first press), the Web Speech API on
  the web (only on a secure page: http:// refuses the microphone); none on Tizen and webOS. The words fill the field
  as they are spoken, in the app's language; the phrase is searched like a submitted one. A second press ends the
  phrase, Back or leaving cancels. The audio goes to the system's recognizer, which may use its own service.
- **Accounts** (Trakt, SIMKL; optional, Settings › Accounts, `state/accounts.ts` over `state/trackers.ts`): shown only
  when the build has the service's app keys. Login is the services' device code: the code, the page and a QR code of
  it (Trakt's carries the code), polled at the service's interval; phones and browsers can also open the page. Tokens
  are per profile (switching profile stops the old one's login and sync; removing a profile deletes its accounts) in
  `platform.secrets` (`account:<id>`, another profile's `account:<profile>:<id>`), refreshed a day before they expire (Trakt) or after a 401; a refused
  refresh asks to sign in again. A sync runs at start and when the app is shown (at most every 15 min), 2 s after the
  user changes a favourite or a watched mark, after a playback and on Sync now; never while a title plays (a running
  one stops when a title starts). Each first asks what moved (Trakt `/sync/last_activities`, SIMKL `/sync/activities`)
  and stops there when nothing did; otherwise Trakt re-reads only the lists that moved, one after the other, and SIMKL
  takes its library once (films, series, anime, one after the other), then only what changed since its last `all`
  (`date_from`), its ids when something was removed and the paused playback when that moved (SIMKL suspends apps that
  pull whole libraries). The account as last pulled, with those activity times, is kept per account (kv
  `app:accounts:<id>`, another profile's `app:accounts:<profile>:<id>`), with what both sides held after the last sync: an addition on either side is copied, a removal
  on either side is copied, a rewatch (a position) removes nothing. Both sides are matched by any id they share (TMDB,
  IMDb, TVDB), so a title one side knows by IMDb only stays one title. The watchlist is the user's favourite titles,
  shown on Home as **My list**; on SIMKL a title has one status, so one already there as watching, completed or on hold
  counts as listed and is never moved to plan to watch (watching a listed film keeps it on My list). At most 200
  favourites come from an account and 300 watched films or episodes per sync, newest first with the service's times
  (older history is only remembered as both sides'); the newest episode of up to 20 series gets its next one from the
  catalog (Continue watching); paused playback newer than the device's resumes at its percentage of the catalog's
  runtime. Everything a sync brings in is one update of the user store; its cap drops entries that only say watched
  before any with progress, a source or a next episode. New titles are named by the catalog (TMDB id, else IMDb).
  Scrobbles, one after the other per account: start when a title plays, pause when paused or left before 95 %, stop at
  95 % or the end (where the app marks it watched too). Only catalog ids, season and episode numbers, progress and
  times are sent: never a source, a stream or a credential.
- **Sync** runs in-thread with streaming parsers that yield, on every platform, only while nothing plays. Each source
  syncs every 24 h (a failed one after 1 h), but at start one that has synced before waits 6 minutes, as ARVIO does:
  its stored lists show and the start stays light. A source that never synced, Update now and an added or edited
  source sync at once. A body is read in chunks of at most 16 KB (`bounded`, also after gunzip): a reader slower than
  the network gets chunks of megabytes, and a parser only yields between chunks. A JSON list is cut into its items by
  a small scanner that skips strings with `indexOf`, and each item goes to the native `JSON.parse` (a JS tokenizer was
  most of a sync's CPU). The lists and the guide are stored in pages of about 1000 rows (`kvSetRows`), one task each:
  a whole list was one JSON text, made and read in one task of seconds. New pages go to the slot not in use and the
  list switches to them last, so an aborted sync keeps the previous lists whole.

## One connection

`playback.open(resolve)` is the only way to open a stream. Its rules are in `packages/player/src/types.ts`. In short:
close and confirm before opening, newest call wins, refusals are never retried, engines never retry by themselves,
nothing probes or preloads, hidden means closed, a live drop reopens only after a real offline → online change.
Xtream's `inUse()` (an API call) runs inside `resolve`, after the close. With _Check the account first_ on (the
default), a full count asks the user: Retry, Open anyway or Cancel. Off, the panel decides. A panel refusal is shown
and never retried. A live stream that buffers for 20 s ends as 'network'. The browser's `<video>` reconnects a
progressive file by itself, sequentially; that is accepted. A refusal by a `Source.limited` source (IPTV) says the
account may be in use; others say the server refused the file. Subtitle files (`Stream.subtitles`: add-ons,
Jellyfin) are fetched by the app only when selected and are not streams: shown by the browser on the web, given to
mpv as a local file on iOS, not yet on Android. A film sends only its first request to its URL: the later ones (index,
seeks, resume) go where that request was redirected, because XC_VM / Xtream Codes panels count a connection for every
redirect they hand out; a failing target gets one fresh redirect per playback; live streams never reuse one (iOS
`HttpSource`, Android `StreamConnections`; Chromium's `<video>` already reuses the target, measured in headless
Chromium only, not on Tizen or webOS, and an expired target ends the film as 'network' there). Authorization never
goes to the target on Android; on iOS FFmpeg follows the first request's redirect with every header, and a 410 from
the target ends the film (FFmpeg does not name it). A trailer
(`Trailer`) borrows the device's one video with `playback.lend`; `open` stops it and waits for
that first; another tab's open does the same through the slot. It plays only while no other tab holds the slot (a
holder that does not answer within 1 s is gone), and never where no holder can be stored. Trailers come from the catalog as YouTube ids
(`TitleDetail.trailers`, app language then English): muted after the title page rests 2 s, in a box nothing covers;
never on low-end devices. **Only the bare picture shows, never YouTube's title, logo, buttons or end screen, and
nothing opens YouTube**: a trailer is revealed once it plays and takes no touch or pointer. Phones, tablets and TV builds
first ask InnerTube's player API for the stream (`native/youtube.ts`: the iOS app's HLS, else the Quest app's MP4; one
request at a time, never a probe, cancelled when the trailer stops) and play it cropped to the box in the device's
player (`native/clip.*.ts`: expo-video on iPhone, iPad and Apple TV; on Android and Android TV react-native-video,
whose requests go through StreamConnections like a stream's). When that fails before playing, the art stays: YouTube's
player in a WebView drew its own pause button over the picture. Only store builds (`MONKTV_TRAILER_EMBED=1`), which
may not extract, use that WebView (`native/embed.ts`) on phones and tablets. The web and VIDAA (pages over http(s)) play YouTube's player itself
(`web/trailer.ts`); where a page cannot reach the stream (CORS) only that player exists, so it is shown bare: no
controls, its frame taller than the box by a quarter of the picture above and below (`embedFrame`), so its title,
channel, logo and buttons lie outside the clipped box, and ended 20 s before the video's end (its end screen). Tizen,
webOS and the desktop run from file://, which YouTube refuses, and cannot reach the stream: they show the art. This
breaks YouTube's terms (the owner's choice); store builds leave the extraction out (`MONKTV_TRAILER_EMBED=1`; a store
TV build then has no trailers). "No transcoding or remuxing" means no server does it: hls.js and mpegts.js
repackage TS for MSE inside the browser, which is how a browser plays TS at all.

## App

`packages/app/src`: `ui/` (theme and motion, Focusable, Button, IconButton, Chip, Card, Poster, Row, PosterGrid,
FocusList, Line, TextField, Sheet, Layer, Header, Segmented, Toast, Facts, HeroArt, Logo, EmptyState), `nav/` (a stack per section, Back ladder, `useBack`/`useKey`), `i18n/` (`useStrings({ en, it })`),
`state/` (settings, sources, user), `play/` (the only caller of `playback.open`), `shell/` (root, menu, routes, screen
contract, video box), `screens/<id>/` (one folder per screen). A piece two screens need lives in `ui/`.

- **Sections** (`shell/sections.ts`): nav keeps one stack per section (`NavState.stacks`, keyed by the root screen and
  its `type`). On the system's tab bar (iPhone) a tab shows its stack as it was left (`nav.select`), choosing the one
  shown goes back to its root, and a tab shows the section of it seen last . The app's
  own menus (rail, dock, M3 bar) start a section at its root (`nav.reset`), as TV rails do, and mark the section the
  top screen starts (Settings opened from a title page). An iPhone's bar (the system's, or the dock before iOS 26.1;
  `Chrome.gear`) holds Home, Movies, Series, TV and Search, as Apple Music and TV do: a compact UITabBarController
  shows five items, the search tab included, and puts the rest under "More". Settings is then a gear at the top right
  of Home's hero, pushed in the section shown with Back. `openSettings` is the one way in: pushed from a page; from the
  player it replaces the player where tabs keep their pages, so a section that is left never keeps the player on top.
  `nav.reset` also starts a section from a screen (a search with its text, TV on a category). Back
  walks the shown stack only.
- A screen module default-exports `(props: ScreenProps) => ReactElement` (`shell/screen.ts`): `params`, `saved`,
  `save(state)` (restore state lives in the nav entry) and `top`. Only the top screen is mounted, except on devices
  with the iOS edge swipe (`look.edgeSwipe`): there the Stack keeps the page below inside `<Activity mode="hidden">`
  (state kept, effects off) so it can follow the finger; `top` is false for it. A screen's box starts after the rail.
- **Themes** (per profile settings `theme`, `mode`, `oled`, `accent`; default Navy, Dark, Gold): a family (Navy,
  Graphite, Nord, Ocean, Forest, Ember, Rosé) defines a dark and a light palette, its own accent and a shape: corner
  scale (`round`, sharp Graphite 0.45 … round Rosé 1.7), controls (`pill` or `rect`: buttons, chips, segmented tracks,
  menu items take `Ui.radius.control`), glow strength (`PageGlow`, `glow()`; 0 in Graphite) and glass (a card's top
  light in `surface()`; 0 = flat). Mode is Auto (the device's appearance via `platform.systemScheme`: browsers'
  prefers-color-scheme, React Native's Appearance; TVs report none and stay dark), Dark or Light; Pure black (`oled`)
  is the dark mode on #000. Picking a family also picks its accent; the accent stays a choice of its own (six, each
  with a dark-page and a darker light-page tone). `ui/theme.ts` `paletteOf()` builds one `Palette`; `theme.test.ts`
  checks WCAG for every family × mode × OLED × accent. Settings saved with the old `blue`/`oled`/`light` load as Navy
  Dark / Dark + Pure black / Light. The style is "dark premium": a page with soft radial glows (three static gradients
  under each page, clipped), cards and lines as a translucent fill with a light from the top and a hairline edge
  (`surface()`, `panelLight()`: gradients, never backdrop blur), one accent for primary actions (`accentFill()` with a
  soft `glow()`), selection (an accent tint, accent text and an accent bar) and progress; everything else is the
  family's greys (`bone`, `ash`), section captions are the spaced upper-case `label` type. The focus is a thin accent
  ring with a soft glow (`Ring`, test id `ring`; no glow on `lowEnd`), a lighter card and a 3 % growth (5 % for
  cards). A change swaps `color` in place, drops the cached `Ui` (radii come from the shape) and the app tree remounts
  once under a key (stores, nav and player are module state; the video never moves). The `media` palette (the family's
  dark mode with the same accent) keeps video and artwork surfaces dark in Light, where titles show as text instead of
  TMDB's white logos. `platform.setAppearance` makes the system bars, keyboard, glass and the iOS system tab bar follow
  the mode (in Auto iOS gets no override); system chrome (iOS glass, Material bars and switches) keeps its shape and
  takes the accent. MONKTV_E2E_THEME=family[-light][-oled] draws an e2e run in a theme.
- **Motion**: one kit (`platform.animation`: CSS on the DOM, `Animated` with the native driver on native). Only
  opacity and transform, 300 ms or less, enter-only (popping and closing are instant, nothing waits on an animation);
  off on `lowEnd` and with Animations off in Settings; reduced motion keeps fades of 200 ms or less, with no movement
  and no pulse. Skeletons pulse in the content's final places. On native a value already at its target is never set or
  animated again: Fabric re-renders an animated view each time a native animation ends.
- **Chrome per device** (`look.idiom`): on an iPhone (`look.systemTabs`) the system draws the tab bar: platform
  `Tabs` is react-native-screens' `Tabs.Host` (a UITabBarController; Liquid Glass on iOS 26, minimized while the
  content scrolls down, Search as the system's search tab; the classic bar before iOS 26). Each tab gets its own safe
  area (its bottom holds the bar), the tabs opened stay mounted inside a hidden `Activity` and keep their stacks, and
  every background is clear so the VideoSurface shows through; the bar hides with the menu (the player, forms).
  Elsewhere `Tabs` mounts only the section shown and the app draws its menu: a Material 3 bar on Android (`m3`), the
  dock on the web (`dock`, also under `?look=apple-glass`: a browser has no system bar), the rail on wide screens and
  TVs. iPad keeps the rail. `BackButton`, sheets, dialogs and switches follow the idiom. Native phones drag a sheet
  down by its grabber (`usePan`); the web and TVs keep ✕ and the cover tap. Glass is drawn by `Surface`.
- **Player**: a paused film or episode shows its synopsis (the episode's, else the title's) and "Ends at 22:47" (the
  clock time it ends if played on, in the locale's format: under the clock on wide screens, under the name on phones).
  Both mount only while paused and shown: one timeout, set for the minute the end time turns, is all they run. Live
  channels show neither. Native engines keep a paused file 'paused' while a seek loads, as `<video>` does.
- **Player gestures** (touch builds only: `platform.useGestures`, `packages/platform/src/gestures.ts` on PanResponder;
  Tizen, webOS and `EXPO_TV=1` bundles have neither it nor expo-brightness, nor the phone's portrait lock; a browser only on a touch screen, so a
  mouse keeps the plain click and no lock): a tap toggles the HUD after 300 ms; a
  double tap on the left/right half seeks −/+10 s (each quick tap after it 10 s more) with `playback.seek` on the same
  stream; a held finger plays a file at 2× (`playback.setRate`) until it lifts; a vertical slide on the left half sets
  the screen's brightness (`platform.brightness`, expo-brightness: native only; handed back while the app is hidden and when the player leaves), on the
  right half the video's own volume (`playback.setVolume`, where `playback.volumeControl`: not in iOS browsers). The
  lock button hides the HUD and leaves only the tap, which (like any key) shows "Tap to unlock". A screen reader
  activates the picture as one tap.
- **Title page**: on touch a fixed bar holds Back above the page; the media box (16:9, from `heroBox`; top-right on
  wide screens) holds the backdrop or the trailer and nothing is drawn over it. Images load by a window computed from
  the sections' reported heights; `measureLayout` is used only by `reveal` (keys). Nothing is shown and then replaced
  (as ARVIO; also the billboard and an opened card): the name's slot stays empty until the detail and the logo image
  decide between logo and name (`useSettled`, 1.5 s at most), then fades in; the facts line is one line that shows
  with the detail, with the IMDb badge's place kept until IMDb answers (no TMDB star).
- **Launch screen**: the logo on navy `#182E5A` (expo-splash-screen on native, `#splash` in `index.html` on the DOM);
  `App` calls `platform.ready()` once the first screen is ready.
- Focus is norigin everywhere. Screen keys go through `platform.onKey` (newest first, before norigin); the shell's Back
  ladder is the oldest handler: pop, then the menu, then the exit prompt. Overlays (`ui/Layer`: every Sheet and
  Dialog) cover the menu and the video and are modal: their key handler answers `'focus'`, so the screen below sees
  no key (`pass` lets CH± through the account dialog). Lists and rows move by position (norigin
  `nextFocusResolver`, no geometry search). Key rest (`ui/keyRest.ts`, fed by `platform.watchKeys`, which sees every
  key and repeat) is 120 ms without a key. Images draw through `platform`'s `Picture` (expo-image on native, a plain
  `<img>` on web and TV) and `platform.prefetchImages`; an image gets a new source only at key rest, and failed URLs
  are remembered for 10 min. iOS draws the catalog's image as it is (no `allowDownscaling`: expo-image redraws it on
  the main thread at every load). Home mounts the rows beyond the view at rest for keys, at once on touch.
- Forms are full-screen pages (`Route.menu` per entry). `KeyboardAvoidingView` (padding) wraps the form and the layer,
  less the home indicator (`keyboardVerticalOffset={-insets.bottom}`): their bottom bars keep clear of it themselves.
  Only the full-screen player turns to landscape on phones; it keeps clear of the side insets (`Frame.left/right`).
  Touch targets on phones are 44 pt (`u.button`).
- Shells call `configure({ tmdbKey, trakt, simklClientId, version, fontFamily, fontsReady })` before mounting `App`.
  The Trakt and SIMKL keys (`MONKTV_TRAKT_CLIENT_ID`, `MONKTV_TRAKT_CLIENT_SECRET`, `MONKTV_SIMKL_CLIENT_ID`) come
  from `.env.local` like the TMDB key (Vite `define`; Metro `EXPO_PUBLIC_*`, `accountKeys()`), are optional and never
  printed. The native TMDB key comes from the repo's `.env.local` (`apps/native/scripts/tmdb-key.js`): Metro stops
  without one (`expo start`, the bundle step of Release builds in Xcode and Gradle; a Debug run in Xcode bundles nothing) unless `NO_TMDB=1` asks for
  Cinemeta on purpose.
- The one VideoSurface fills the screen under a `'full'` route; a `'box'` route names a box for it (`useVideoBox`).
- `pnpm e2e`: user-like Playwright tests of the web build in Chromium (keys at 1920×1080, taps at 390×844);
  `pnpm e2e:iphone` runs the `@phone` ones in WebKit as an iPhone 14 (touch). Offline against
  `tests/iptv-mock` (panel, playlists, streams, TMDB and Cinemeta answers), `tests/stremio-mock`,
  `tests/jellyfin-mock` and `tests/trackers-mock` (Trakt and SIMKL, with synthetic app keys): every kind of source
  added by hand and played (Stalker only in unit tests). The skip segment databases are refused unless a test answers
  them (`mockSegments`).
  `MONKTV_E2E_THEME=blue|oled|light` and `MONKTV_E2E_ACCENT=gold|blue|…` run any spec in that look (shots carry it); YouTube is a local stub
  (`/youtube/iframe_api` of the IPTV mock, `trailer.spec.ts`), blocked everywhere else.
- `pnpm e2e:vidaa`: the VIDAA build, served as built, with a VIDAA U6 user agent, by remote key codes (`vidaa.spec.ts`).
- `pnpm perf`: the webOS build (Chrome/68 user agent: slow TV) at CPU throttle 1×, 6×, 20× against the mock at scale
  `user`: key → second frame p90 (budgets 50 ms at 1×, 100 ms at 6×), mounted cells, image requests during a held key,
  warm start, TV search typing, the TV guide with its preview playing and the full-screen channel list; `sync.spec.ts`: the longest task during a first sync (budgets
  100 ms at 1×, 200 ms at 6×); `loading.spec.ts`: cold and warm start, fling and title tap on a
  phone, behind a local HTTPS front with the HTTP cache on (Home's Get started card done with, as for a returning user;
  the other perf specs start on it as a first run). Not part of `pnpm e2e` or `pnpm check`.

## Vega

`packages/platform/src/vega` and `packages/player/src/vega` are Vega's entries; the remote, Root and animation kit are
the native builds' (`native/ui.tsx`, `native/motion.ts`). Remote keys come from Vega's `TVEventHandler` (a held key
repeats as presses: the first repeat becomes react-native-tvos' `long*` event), Back from `BackHandler`. Storage is
`@amazon-devices/react-native-async-storage__async-storage` (its module is declared in `manifest.toml`: the build does
not add it), images React Native's `Image`, gradients Amazon's react-native-linear-gradient port. Visibility is
`AppState` (Home sends 'background'). No network state API without Expo: `online` stays true. `apps/vega/polyfills.ts`
adds `TextDecoder` (`@sinonjs/text-encoding`; Vega's Hermes has none).
The player is the native engine (`native/engine.ts`) over `@amazon-devices/react-native-w3cmedia`'s `VideoPlayer` in
URL mode (`src`, `load()`, `play()` once its `KeplerVideoSurfaceView` has a surface); `stop()` is `deinitialize()`,
which releases the system's player and its requests, before the next view exists. No Shaka/MSE: HLS is the system's
URL mode ('maybe'), MPEG-TS and MP4 'yes'; a stream with request headers ends as 'unsupported' (URL mode cannot send
them). `manifest.toml` allows cleartext to every host
(`[network-traffic-policy.cleartext]`): without it the system's player refuses `http://`. The system's player follows
redirects itself: a film's later requests may go back to the panel URL (unmeasured).

## Web targets

Serve the web build over `http://` for IPTV: https pages block http panels and streams. On http:// and Chromium 68
there are no Web Locks, Wake Lock, `crypto.subtle`, `crypto.randomUUID`, `AbortSignal.any` or `AbortSignal.timeout`.
TV builds run from `file://` (classic scripts, no `crossorigin`). Tizen must load `$WEBAPIS/webapis/webapis.js`.
`apps/web/targets/<target>/` is each build's public folder (TV manifests, `icon.png`). On the web the browser's Back is the app's Back (one history entry kept in front); it leaves only from the exit prompt.
VIDAA has no packaged apps: the TV opens a URL, so `dist/vidaa` (the same Chromium 68 build; Back is key code 8, leaving
is `Hisense_Exit`) is served over http:// on the user's network (`serve:vidaa` or any static server), never by us.
Packages: `pnpm --filter @monktv/web package:tizen <out.wgt>` (Tizen CLI and a Samsung certificate profile) and
`package:webos <out.ipk>` (`ares-package`).

## Desktop

`apps/desktop` (C++, Qt 6 Quick + WebEngine + WebChannel, libmpv, FFmpeg's libavformat): the `desktop` build of the
web app (ES modules, from `file://` inside the app, with remote URLs allowed as the TV apps have them; browser rules
otherwise, so no Stalker) in a `WebEngineView` with a see-through background over an OpenGL item where libmpv draws
(its render API), as Plex, Jellyfin Desktop and Stremio 4 do. Chromium cannot decode HEVC, AC3 or DTS and MKV, and
nothing may transcode, so the picture is mpv's. Measured 4 Dec 2026 on an M-series Mac before choosing: Electron 39 with
the same page starts faster (0.9 s against 1.8 s), is smaller (256 MB before mpv) and uses more memory (414 MB against
~340 MB), but cannot put mpv's picture under its page on every system (a native view per OS, no transparency over a
child window on Windows); `tauri-plugin-libmpv` is tested on Windows only. Qt's scene graph composes both everywhere.

- The page reaches the one player over Qt WebChannel (`window.__monktvShell`, `apps/desktop/src/Player.h`). The
  player package's `desktop` entry is the native engine with the iPhone's mpv driver (`player/src/mpv.ts`): the shell
  mirrors the iOS module (`Player.cpp` ≈ `MpvPlayerView` + `MpvCore`, `HttpSource.cpp` ≈ `HttpSource.swift`): the open
  closes whatever is open and waits for mpv's end of file and the source's last request (3 s, else `stillOpen`), a
  progressive file is read one request at a time to where its first redirect led, an HLS master is read and closed
  before mpv opens one variant (a separate audio playlist is refused), mpv never reconnects or retries.
- `underPage` (player): the picture is under the page, so the app paints no background of its own and the
  VideoSurface paints the ink around the picture's box (an outer `box-shadow`); the box's place goes to the shell.
- Platform `desktop`: the DOM platform with a see-through page (`clearPage`), browser keys, Wake Lock and gamepads
  (`dom/gamepad.ts`: the standard mapping as key events). No trailers (YouTube refuses a `file://` page).
- One instance (a lock file): a second copy would be a second player. A minimized window hides the page, so the
  stream closes. The page's console is not logged. Storage is the WebEngine profile `MonkTV` in the user's app data.
- macOS: `apps/desktop/scripts/app.sh <dir>` (Homebrew Qt and mpv; macdeployqt; ad-hoc signed). Windows (MSVC Qt,
  shinchiro's libmpv, BtbN's LGPL FFmpeg; zip) and Linux (AppImage): `.github/workflows/desktop.yml`, by hand.
  `MONKTV_DESKTOP_PAGE` loads another page (a dev server), `QTWEBENGINE_REMOTE_DEBUGGING=<port>` opens DevTools.

## Tooling

Node 26 LTS, pnpm, Vite 8, Vitest, TypeScript, oxlint, oxfmt. Measured on this repo on 2026-12-01 and rejected for now:
Bun (1.5 does not exist; `bun --bun vitest` changed a test result) and Vite+ (pins older Vite/Rolldown/oxlint, broke the
build-contents check, wrote an invalid lint config).
Lint: oxlint, correctness rules plus import boundaries (`.oxlintrc.json`): `packages/app` imports only package roots and
`/types`, no engines or renderers; `packages/catalog` never imports `@monktv/sources`; no flex `gap` in a `style`
(`scripts/oxlint-monktv.js`: Chromium 68 lacks it). Format: oxfmt (`.oxfmtrc.json`).
The Chromium 68 gate is es-check on the TV builds (syntax) and that lint rule (layout).
