# Decisions

Product decisions the owners took, and what is planned for later. Add every new decision here, in the commit that
applies it.

## Decided

- **MonkTV names no other app as its model** (owners, 9 Dec 2026, before going public): code, docs, tests and commit
  messages say what MonkTV does and why, on its own terms. Apps and services MonkTV works with (Stremio add-ons,
  Jellyfin, TMDB, the streaming services in the catalog) are named where it uses them.
- **Free everywhere.** MonkTV is open source and free on every device, in every build, with every essential feature.
  No ads, no data sold, no build or feature that only paying users get for watching.
- **Each device plays with its own native player** (owners, from the start; written down 11 Dec 2026): AVPlayer on
  Apple devices, Media3 on Android, AVPlay on Samsung, LG's media pipeline on webOS, Amazon's player on Vega, the
  `<video>` element in a browser. Other engines (mpv, hls.js, mpegts.js) are only additions or a fallback for what the
  native player cannot play, so playback works everywhere. Native unless another engine does better (owners, 11 Dec
  2026: "everything native unless there is a better way, one that plays more"): it plays more, or it plays the same
  while keeping the one-connection rule, which the native one cannot. So HLS on Apple devices stays on mpv (owners,
  11 Dec 2026). Samsung has no speed control (AVPlay has no 0.5–2× with sound), and on Tizen 5.5 sets, which give
  no reason for a failure, a file the set cannot decode stops as a refusal rather than trying the next source: never
  a second connection on a full account (owners, 11 Dec 2026). Whether LG's pipeline plays raw TS is measured on a set
  before anything is decided (owners, 11 Dec 2026). Samsung plays through AVPlay and webOS through LG's
  pipeline since 11 Dec 2026 (neither yet seen on a set). Apple devices play MP4 files with AVPlayer and give mpv
  HLS, MPEG-TS (Xtream live and catch-up), MKV and the codecs AVPlayer does not decode (Dec 2026): the one-connection
  rule comes first, and AVPlayer's HLS close cannot be confirmed (`docs/handoff.md`). Browsers keep hls.js wherever
  MSE exists: their own HLS asks again around a refusal (WebKit, measured), which the one-connection rule forbids;
  `<video>` HLS only where there is no MSE.
- **Every feature wherever the device can do it** (owners, 11 Dec 2026: "whoever has it must show it… always put
  everything, and only where it cannot be done does it not show"): each player feature (audio delay, subtitle delay
  and look, speed, tracks, picture in picture…) is built on every device whose player or OS can do it, with native
  code where a library hides it; a control is hidden only where the device truly cannot, and `docs/handoff.md` says
  why for each.
- **Two subtitle languages at once** (owners, 11 Dec 2026): a second subtitle line in another language, both at the
  bottom, the second just above the first. The profile remembers the second language (Settings), and the Subtitles
  panel changes it while a video plays. Built on every device that can show it, as the rule above says.
- **MonkTV draws the subtitles itself** (owners, 12 Dec 2026): the players hand over the text and the app draws it, one
  look on every device, simple and effective: size, height, colour (white, yellow, cyan) and background (outline, box,
  none). Two languages are one block, the second a little smaller above the first. Chosen over merging both languages
  into one file for the player: Android and Vega cannot take a file without opening the stream again. Tried first on a
  bench (Chromium, Android emulator): lines drawn within 2–18 ms of their time.
  mpv keeps reading subtitle files itself (owners, 12 Dec 2026): the app reading them everywhere would be simpler, but
  a downloaded file's line would be lost in the floating picture on iPhone and iPad, where mpv draws it.
- **No server or proxy for streams, ever.** No relay, converter or transcoder of ours: bandwidth, provider bans of
  datacenter IPs, credentials passing through us and legal risk rule it out.
- **The browser says why.** When the web app cannot play a stream or load a list, it names the cause (HTTP on an HTTPS
  page, a provider without CORS, a format the browser cannot decode, headers a browser cannot send) and offers the
  native or desktop app for that device. It never just says "unsupported".
- **The Library's lists are the user's own**, kept on the device: Watchlist, Favourites and the lists the user makes,
  only to keep titles in order. They never appear on Home; Home's rows live in Settings, a separate thing (Dec 2026).
- **Continue watching is in the Library too** (owners, 8 Dec 2026): a fixed section, first and the one the Library opens
  on, beside Watchlist and Favourites; every title in progress, newest first, as Home's row (a tap plays, the same held
  menu). Home keeps its row.
- **More info from a Continue watching card** (owners, 8 Dec 2026): its tap plays, so its held menu has More info, its
  second item, opening the title page (a series' on that episode's season). Cards whose tap opens the page do not repeat
  it.
- **Menu order** on wide screens and TVs: Search, Home, Movies, Series, TV, Library, Settings. TV sits with the other
  things to watch, before the Library (Dec 2026).
- **Phones' menu**: Home, Browse (Movies and Series on one page, a Movies | Series switch), TV, Library, and Search
  apart at the bar's end as a round button, iOS 26's search tab (the system's own on an iPhone). Settings stays Home's
  gear (Dec 2026).
- **One search**, started where it was opened (a removable chip: Movies, Series, Channels and its category, My
  library; everything from anywhere else), "Also in" for the rest; no page keeps its own search. On phones a page pulled
  down from its top opens it; no search field or button at the top of pages (Dec 2026).
- **Picture in picture** (a button, never on TVs): in browsers and on desktop first (Dec 2026). Only public
  APIs: on macOS the app's own window turns small, not Apple's private PiP framework. On iPhone, iPad and Android
  phones and tablets as other apps do (owners, Dec 2026): the button, and by itself when the user leaves the app while
  a video plays; play/pause, ±10 s and the next episode in the window where the system has the button (Android);
  the same stream while it floats, closed with the window, the full player back where it was on restore.
- **Logos of the cards in view** (owners, 8 Dec 2026): once a phone's (or a mouse's) view stops scrolling, the cards in
  view (at most 8 a row) get their title page's logo (TMDB's images) and backdrop ahead, so a tap opens the page
  complete. Only at rest, only the catalog: never while scrolling or with a key held, never a source. A TV keeps warming
  the card the focus rests on.
- **The player's audio, subtitles and speed** (owners, 8 Dec 2026; design A): three controls under a phone's bar (three
  buttons on wide screens and TVs), each opening only its own panel: Audio (always there once a track is known, one
  too), Subtitles (each language once, a language of several versions opens its page) and Speed; the gear keeps the rest
  (picture, next episode, skipping). A panel's list stays still while it is open: tracks found later wait behind
  "3 new · Show". The subtitles' look is also in Settings › Audio and subtitles, which replaces Languages (the app's
  language moves to Appearance). It fixes what was wrong on an iPhone: audio missing with one track, one list mixing
  audio and subtitles, rows jumping in while scrolling, two buttons opening the same sheet.
- **Subtitle versions say what they were made for, best timed first** (owners, 8 Dec 2026). OpenSubtitles' versions were
  "File 1", "File 2", which did not say what changes between them. Each now names the release it was timed to in short
  words ("BluRay · EXAMPLE", "WEB-DL · 1080p", SDH), read from the add-on's own fields; the one whose release matches
  the source that plays (group, cut, resolution, then frame rate where both are known) comes first with "Matches this
  source" and is what the profile's language picks by itself. No match: the add-on's order. The file's own tracks always
  stay first.
- **Search's typed query sets the filters aside** (owners, 8 Dec 2026): TMDB's text search cannot filter,
  so a typed query hides the chosen filters and shows its results; the filters come back when the field is empty.
- **Channels in Search's switch** (owner, 9 Dec 2026): the empty Search's switch is Movies | Series | Anime | Channels
  (Film | Serie | Anime | Canali), Channels only when a source has live channels. Picked, it searches only channels and
  programmes, as TV's pulled-down Search (the same Channels scope and its recent searches).
- **Browse switches sides only with its words**: on a phone, Movies | Series change only with a tap on the words (a
  remote or keys on the words elsewhere); a sideways swipe across the page scrolls a row or turns the billboard and
  never changes the side, since a swipe that sometimes scrolls and sometimes switches confused (owners, 8 Dec 2026).
- **Sheets touch the screen's edges** on phones (narrow screens), as classic bottom sheets (owners, 8 Dec 2026):
  attached to the left, right and bottom edges, rounded only at the top, with no margin around them; iOS 26's glass
  sheet no longer floats inside the screen. They slide up from below the screen to open and down off it to close,
  however they close (wide screens, tablets included, and TVs: the side panel, in from the right edge and out to it;
  whether tablets get the bottom sheet too is open, docs/handoff.md).
- **One-time tips: a ✕ and a timer** (owners, 8 Dec 2026; the timer 11 Dec 2026: "both a ✕ and timed, the
  bar going to the left"): a card at the bottom with the bulb, the text and a ✕; a tap anywhere on it (or a
  swipe down, or a click) closes it, and the touch never passes to what is under it. It also goes after 8 s on
  screen, a line at its foot draining to the left; that time counts only while it shows (not under a sheet, a dialog
  or the launch screen), and it is seen once closed or timed out. One at a time, never under a sheet
  or a dialog. On a TV (a remote, no pointer) it goes at the first key press, which still does its job, and is seen
  then.
- **Hide unavailable**: a setting in Settings › Sources (every device, per profile, off by default) hides the titles
  none of the user's sources has everywhere catalog titles appear: Home's rows and billboard, Movies and Series (rows,
  billboard, View all, the filtered grid), Search and its Discover, a person's page, the title page's saga and More
  like this; never the Library (the user's own lists), My list or Continue watching. Titles whose availability the
  device cannot know (an add-on, Jellyfin, no source, before a first sync) stay visible (owners, 8 Dec 2026).
- **Settings say what they do in their name** (owners, Dec 2026): every setting gets a clear name, in Italian and
  English, the same in Settings and the player's gear; the owners approved the Italian wording. The notes under them
  went (owners, 9 Dec 2026): a note stays only where the name cannot say something the user would not guess; the same
  for hints, taglines and empty states everywhere. The JustWatch credit TMDB's terms require stays, as "Source:
  JustWatch" (docs/design.md › Words).
- **A busy account right after our own stream** (owner, 9 Dec 2026: zapping fast often leaves the provider full for a
  few seconds): with Warn if the account is busy on, a full count within 30 s of our own stream from that source is
  asked again every second, quietly, for 3 s; only then the dialog asks, and it still checks each second and goes by
  itself, opening the channel, once the count frees. A full count with no recent stream of ours asks at once. Each
  check is one account API call, never a stream; nothing opens while the count is full unless the user says so.
- **Only my languages** (owner, 8 Dec 2026): no search in the Subtitles panel; a per-profile switch, on by default,
  shows only the subtitles in the profile's subtitle languages (a first and a second one), the file's own and what
  plays, all of them when none is in those languages or subtitles are off. Settings › Audio and subtitles has the
  second language and the switch; the panel has the same switch under its rows.
- **First run: three questions, then in** — a new device and every profile added later answer Name, Avatar and,
  optionally, a first source (today's kind chooser, or Later), one full-screen question each, the monk above them
  drawing his ensō by thirds; the last answer stamps his Play and wakes him into Home. No empty picker, no creation
  dialog, no done page; Add profile in Settings ends in the new profile (owners, 8 Dec 2026).

- **Avatars are our own** (Dec 2026): 18 brush drawings in the Ink identity replace emoji images; no avatar set from
  another app or an emoji font. Saved avatars map to the new ones without a prompt.
- **Identity: Ink & seal.** A brush ensō that is a monk's head with closed eyes and a vermilion Play triangle on his
  forehead; his moods (Still, Drawing, One eye open, Awake) are the app's states. Paper by day, Night after dark,
  vermilion only for Play, pressed and live. The identity changes no layout, section or behaviour (`docs/design.md`,
  `docs/motion.md`) (Dec 2026). The mark and wordmark are the first Ink board's, exactly: its dry-brush ensō, closed
  eyes and plain Play triangle, "Monk" in Shippori Mincho with TV in a solid vermilion box; the later spiral ring,
  square seal, serif wordmark and flat eyes stay only as options in `docs/design/mark/options/` (Dec 2026). Compared
  side by side, the owners kept the first board's closed eyes over the later N1 lids, and confirmed the open eyes drawn
  in its hand for Awake and One eye open (Dec 2026). Themes: 4 grounds and 4 pigments (Warm and Vermilion by default),
  not asked in the first run, changeable in Settings › Appearance on every device (Dec 2026). The board's stamp too
  (1.7 → 1, 320 ms, overshoot, from (110, 79)) and its soft light on the dark icon, the TV tile and the Night lockup;
  Play buttons carry the plain triangle, never a square. All app text in Allo (Dec 2026). Eyes and Play: eyes closed
  when the app is calm or working and asks nothing, closed with the ring turning while it works, one eye open when
  something did not go right, both open when ready, starting or done; the Play is vermilion when you can watch and Stone
  whenever one eye is open (chosen over an always-red Play and over a third, outline Play, now retired), absent while
  Drawing; no sources and nothing found are Still with the red Play, not errors (Dec 2026). The hero brush everywhere:
  every size, icon and splash draws the board's dry-brush stroke and tail, never the board's simplified symbol; the logo
  files are kept reusable in `docs/design/brand/` (Dec 2026). One drawing of the monk everywhere, only scaled: the hero
  brush at every size, in every icon, favicon and splash; no size-tuned cuts, heavier outlines, larger Play, other eyes
  or bare ring in place of his face (owners, Dec 2026). The launch: he is off with his eyes closed (the app icon's
  drawing, ink at .4, the Play Stone), then wakes up when the app is ready: he lights up, the Play is stamped vermilion,
  his eyes open, the splash fades (620 ms; a cut where motion is off); it replaces the launch wipe (owners, Dec 2026).
  Every piece of UI is a deterministic component of the design system (props, tokens and platform only; one per pattern)
  and screens only compose them; iOS and iPadOS 26+ keep the system's Liquid Glass (tab bar and search tab, navigation
  bars, system sheets, menus and alerts, controls over video), tinted by Ink, with the flat Ink surfaces elsewhere
  (`docs/design.md` › Principles) (Dec 2026). Open: one loop on old TVs, the parts the board never drew and the
  trademark check (`docs/handoff.md` › Open decisions).

## Later (not now: the app comes first)

- **Distribution**: first the IPA and APK given directly, then the stores.
- **GitHub organization**: the repo lives in the `getmonktv` organization and is public as 0.1.0-alpha (owners,
  9 Dec 2026) under the **MPL-2.0** (file-level copyleft: changes to MonkTV's files stay open, while the App Store and
  closed SDKs stay possible). The name and logo are not under the licence (`TRADEMARKS.md`). Next, builds move to GitHub
  Actions (free for public repos, macOS included): checks, e2e, web, desktop, APK, unsigned IPA, tvOS, TV packages,
  published as GitHub Releases. Devices are still tested by hand.
- **Every release has a file for every device** (owners, 12 Dec 2026): a tag builds them on GitHub Actions
  (`release.yml`): Android TV and phone APKs, unsigned iPhone and Apple TV IPAs, macOS, Windows and Linux, the webOS
  IPK, the web, Tizen and VIDAA bundles (Tizen's package is signed by hand with the owners' certificates). Fire TV is
  built by hand (Amazon's SDK).
- **Web app**: free, hosted as static files.
- **Website** (owners, 9 Dec 2026): the public site lives in `getmonktv/website` (Astro, static, no JavaScript,
  cookies or analytics; English and Italian; the Ink look, the brand kit and `docs/media`'s screenshots). It stays
  private, and no host is chosen yet (owners: no GitHub Pages for now). It says only what is true today: when a
  feature or a device's status changes, update it too.
