# Product

What MonkTV does for its users and why. The pillars are in `AGENTS.md`; how screens look is in `docs/design.md`.

## Navigation

- **Menu** on wide screens and TVs: Search, Home, Movies, Series, TV, Sport, Library, Settings. On phones: Home, Browse (Movies
  and Series on one page, switched only by tapping the words, never by a sideways swipe), TV (TV | Sport, the same way), Library, and Search as a
  round button at the bar's end. Settings is Home's gear on phones.
- **One search**, started where it was opened: a removable chip (Movies, Series, Channels, Library) scopes it, "Also
  in" shows the rest. No page keeps its own search; on phones pulling a page down from its top opens it. The empty
  search offers Movies | Series | Anime | Channels (Channels only when a source has live channels). A typed query sets
  the filters aside, because the catalog's text search cannot filter.
- **Sheets** on phones touch the screen's edges and slide up from below; wide screens and TVs use a centred dialog, and a side panel only in
  the player and for a title's sources.
- **One-time tips**: a card with a ✕ that also leaves after 8 seconds on screen; on a TV it leaves at the first key,
  which still does its job. One at a time, never under a sheet or a dialog.

## Home, titles and the library

- Home's rows are set in Settings (a switch each, the user's own too); the Library's lists are the user's own (Watchlist,
  Favourites, those they make) and never appear on Home.
- **One Save** on a title's page and in a card's menu says which lists hold it, the Watchlist among them: two buttons for
  the same thing would leave the user to guess which is which.
- **The Library is rows**, as Home: what is in progress, the downloads, then every list, the app's and the user's alike.
  A row's heading opens all of it. It is made for a great deal: thousands of titles, tens of lists, whole series
  downloaded. Tabs would mix the app's fixed sections with lists the user names.
- A Continue watching card plays on tap; its held menu has More info for the title page.
- **Hide unavailable** (Settings › Sources, per profile, off by default) hides catalog titles none of the sources has (a search that finds only those says "Not in your sources"),
  everywhere but the Library. Titles whose availability cannot be known stay visible.
- Cards in view get their title page's logo and backdrop once scrolling stops, from the catalog only, never a source.
- **Add-ons' lists** are Home rows of any kind (films, series, anime, YouTube-like channels, live TV); their live TV
  lists are also channels in TV, a category per list. A title only an
  add-on knows opens a page made from what the add-on says (its videos as episodes) and plays from that add-on.
  Search shows such titles too, "From add-ons", from the add-ons that can search.
- **Downloads** keep films and episodes on the device, to watch with no network (a plane, a train), wherever the device
  can keep them (`docs/platforms.md` › Downloads):
  - Download is on the title page: a film at once, a series by episode or by season (what is
    out). It takes the file Play would; the title page's Sources has a download button on each file to choose another.
    Playlists (HLS) and live channels are not files, so they have none.
  - **One at a time, never beside a stream**: a download is a stream to the provider. Press Play and it stops, its
    connection closed first; it goes on from there when the player closes. What is already downloaded plays while
    another downloads, since it asks the provider nothing. It goes on while the app is not on screen, waits for Wi-Fi
    on phones (Settings › Playback lets it use mobile data) and starts again by itself when the network comes back.
  - **Where it is and how far** is said where the download was asked for: the button shows the percent, and a line under
    it the size and Library › Downloads, which it opens. Library has a dot in the menu while something downloads.
  - **Library › Downloads** lists them by title, a series opening its episodes, with what each is doing, the space
    used and the space free. Hold one, or its
    menu: pause, go on, delete. Manage deletes the watched ones or all. Nothing is ever deleted by itself, and
    500 MB of the device always stay free.
  - **With no network** the app opens on Library › Downloads; a downloaded title's page, its episodes, its art and
    its subtitles (two per language the profile reads) open from the device, and progress is kept as always.
  - Play on a downloaded title plays the file on the device, on the network too.
- **Sport** is a section of the menu on wide screens and TVs and heads TV's categories there; on phones, where the bar
  has no room for a fifth tab, TV opens with the words TV | Sport on top, so it is one tap from the bar. It is what a
  fan opens to know what is on, who scored and where to watch it: the games and events of about sixty competitions
  (football's leagues and cups, NBA, NFL, NHL, MLB, Formula 1, IndyCar, NASCAR, UFC, tennis, golf, rugby).
  - **A day at a time**, from two days ago to six ahead, today first. A day goes from 6 to 6: a night game abroad
    belongs to the evening before it.
  - **The teams you follow come first**, then each competition once: those you follow, those with a game on, those the
    user's channels show, the most watched; in each, what plays, what is to come, what ended. Today ends with the next
    game of the followed football teams that have one within two weeks.
  - **A row of chips narrows it**, the same whatever is chosen: all, what plays now (and how many), the sports of the
    day; one press goes from a sport to another. A sport shows its competitions in a second row, those followed first;
    a competition (a tap on its heading does the same) shows only its games, under a line with a star to follow it and
    its **table**: groups, conferences, a championship's drivers and constructors. A sport with one competition that
    day shows that line at once. A day it does not play offers its next one, however far.
  - **A row says how it went**: the score and the minute, the scorers and red cards (wide screens), the points per
    period, penalties, extra time, the two legs' total; who lost is grey.
  - **OK plays the channel that shows the game now** (found in the user's own guides: a programme that names both sides,
    or the competition, at that time). Before that a channel shows something else, so OK opens the **game's page**, as
    for any game no channel shows and any game held (a one-time tip says so).
  - **The game's page**: the score with both crests, a star on each team to follow it (a one-time tip), the scorers, how
    it was won, before it starts each side's last five results; a button per channel that shows it, the channel that
    will, or one that searches the channels for it; a game that ended plays again from the archive of the channel that
    aired it. Then, for football, the line-ups drawn on a pitch, the stats, a timeline and the league's table, asked
    again every minute while it plays; for the others the points per period or set, basketball's best players, a race's
    order, a card's fights.
  - Results come from ESPN's public scoreboards, asked from the device only while the page shows (a game on: every 30
    seconds). The games show at once; their channels fill in as the guides answer. Guides reach four days ahead, so the
    last days of the row have no channels yet.
  - Sport stays in its section: a **Sport row on Home** is off until turned on in Settings › Home, for users with a
    source of channels: what plays and what starts within 12 hours, the followed teams' games first, then those the
    user's channels air; OK does as in Sport.

## Playing

- The player's bottom row has Audio, Subtitles and Speed, each opening only its own panel; the gear keeps the rest
  (picture, next episode, skipping). A panel's list stays still while open: tracks found later wait behind "Show".
- **Subtitles** are drawn by MonkTV, the same everywhere: size, height, colour (white, yellow, cyan) and background
  (outline, box, none). A second language can show at the same time, a little smaller above the first, remembered per
  profile. Only my languages (per profile, on by default) lists just the profile's subtitle languages. Downloaded
  versions say what release they were timed to, and the one that matches the source plays first; when the source's
  add-on gives its file's hash, a version made for that very file comes before all.
- **Picture in picture**: a button on phones, tablets, browsers and desktop (never TVs); phones also float the video
  when the user leaves the app. The same stream keeps playing; closing the window closes it.
- **Full screen** on a computer (the desktop app, a browser with a mouse) is the user's: video plays in the window as
  it is, and the player's button, F or a double-click turns full screen on and off; Esc leaves it before the player, and leaving the
  player leaves it. Phones and touch screens go full screen by themselves.
- **The system's own controls** (lock screen, notification shade, Control Center, media keys, headphones) show what
  plays and control it.
- **An account in use**: right after our own stream the provider may still count it for a few seconds, so the app checks
  the count again quietly for 3 seconds before asking; it never opens a stream while the count is full unless the user
  says so.
- **Torrents** from add-ons play once the user gives the address of their own TorrServer (Settings › Sources): on
  this device or one at home. Until then torrent rows are not shown. If TorrServer does not answer the app says so and
  points to that setting; if nobody shares a torrent, Play moves on to the next source.
- **YouTube videos** from add-ons are a source like the others (tagged YouTube) on phones, tablets and TV boxes; where
  the device cannot play them they are not listed.
- **Installing an add-on** from its site: the Install button opens MonkTV on the add form with the link filled, and
  Add adds it (phones, tablets, Android TV and computers; in a browser and on other TVs the link is pasted). An add-on already there with other
  settings (a site's configure page gives a new link each time) is asked about first: Replace it keeps its place,
  name and rows, or Keep both. **Browse add-ons** on the add-on form lists the add-ons the Stremio community lists
  (searchable; adult ones left out): picking one fills the form, Add stays the user's.
- **A stream from a download service** (debrid) says Cached when it plays at once, Downloads first when the service
  must fetch it (listed last, never played on its own); a torrent says its seeders.
- **In each source, the releases in the user's audio language come first** (Settings › Audio language, else the
  device's), then the best picture; a torrent no one seeds comes last, and among the same quality the most seeded.
- **The player says the real quality** (4K, 1080p, 720p, SD) beside the title or the channel: the playing picture's own,
  since names are often missing or wrong.
- **A source's link and sign-in stay readable**: its page opens them in the form they were typed in, filled in (the
  password behind the eye), to change or, on phones, tablets, browsers and the desktop, to copy; an Xtream panel's also
  as one playlist link. A Jellyfin or Emby password is not kept, so it is typed again to save a change.
- **Plex is signed in to on Plex's own site**, so MonkTV never sees the password: a TV shows a QR code that opens it, the
  other devices a button, and both the code to type at plex.tv/link. The page adds the account's server by itself; with
  several it asks which one. The server is found again at home and away. Its page has Sign in again in place of a link.
- **From a media server** (Jellyfin, Emby, Plex) MonkTV plays the original files, never a converted copy: every version
  is listed with its quality, and what the device cannot play says why. Their live TV is not shown.
- **Sources update by themselves** once a day while nothing plays. In a browser and on TVs they also update beside a
  video that has played for 30 seconds, and Refresh works while watching; the video always comes first (a stall stops
  the update for an hour), and a TV that closed twice during such an update keeps them for when nothing plays.
- **The browser says why** it cannot play a stream or load a list (an http stream on an https page, a provider without
  CORS, a format it cannot decode, headers it cannot send) and points to the app for that device.

## Profiles and first run

- A new device, and every profile added later, answers three questions (name, avatar, an optional first source), one
  screen each, then goes straight to Home.
- "Who's watching?" adds profiles too, except when there is a kids profile and every other one has a PIN: then only
  Settings › Profiles does, or a child could make a profile that sees everything.
- Avatars are MonkTV's own brush drawings.
- The app speaks the device's language (English, Italian, French, Spanish, German, Brazilian Portuguese, simplified
  Chinese, Japanese, Korean; English for the others), or the one chosen in Settings › Appearance.
- Every setting has a clear name in every language, the same in Settings and in the player; a note appears only where
  the name cannot say something the user would not guess.

## Identity

Ink & seal: a brush ensō that is a monk's head with closed eyes and a vermilion Play on his forehead. His moods (Still,
Drawing, One eye open, Awake) are the app's states. One drawing everywhere, only scaled. Paper by day, Night after
dark, vermilion only for Play, pressed and live. Details in `docs/design.md`; the files in `docs/design/brand/`.

## Releases

To release: GitHub › Actions › release › Run workflow, with the version (`gh workflow run release.yml -f version=0.2.0`).
`.github/workflows/release.yml` checks the code, writes the version in every build and the changelog, tags, builds and
publishes. The changelog is each commit's first sentence (up to a semicolon) since the last release, with its author
(`cliff.toml`), so that sentence is written for users; the GitHub Release's text also ends with a link to r/MonkTV, which
is in Settings › About too. Commits that start with README, Docs, docs/, Store or CI are left out.

Every release has a file for every device. A Tizen package is signed with the owners' certificates and Fire TV is built
with Amazon's SDK, both by hand. Each release is the latest one (never a pre-release, whatever its name says), so the
README's Get it table links each device's file as `releases/latest/download/<file>` and never needs a change.

**The app says when a newer version is out**, since outside a store nothing else would: once per version a tip on Home,
then a line at the top of Settings › About that opens the release's page (a QR code on a TV). It downloads nothing by
itself. Not in a browser, whose page is updated by whoever serves it, in store builds, on Fire TV's Vega OS (Amazon's
store only) or in a kids profile.
