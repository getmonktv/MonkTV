# Changelog

<!-- releases -->

## [0.2.0-alpha](https://github.com/getmonktv/MonkTV/compare/v0.1.0-alpha...v0.2.0-alpha) - 2026-12-18

- Torrents from add-ons play through the user's own TorrServer: its address in Settings › Sources (off until set, torrent rows hidden until then) by @orls0xF ([c3f3819](https://github.com/getmonktv/MonkTV/commit/c3f381916bdb895ac5701ef9802ee97356e25e54))
- YouTube videos from add-ons (a ytId, or a youtube.com / youtu.be link) are sources tagged YouTube where the player can ask YouTube for a stream: the trailers' request, made only on Play, its HLS or MP4 played like any stream by @orls0xF ([c225a0a](https://github.com/getmonktv/MonkTV/commit/c225a0afc68f9cd23328dd0f227059d6b2c5d070))
- YouTube from add-ons plays on Apple devices: its HLS keeps the sound in a playlist of its own, which mpv's one-connection pick refuses, so a stream whose server counts no connections (Stream.unlimited, set on YouTube's) plays in AVPlayer reading the URL itself, without the loader by @orls0xF ([b8ffdf7](https://github.com/getmonktv/MonkTV/commit/b8ffdf765743a2aeb7aa6ec5c902d40c3b75f093))
- Android: Back stays in the app on Android 13–15 by @orls0xF ([44bc7ad](https://github.com/getmonktv/MonkTV/commit/44bc7ad8c2b9e58fb3bd7296773139720d4b6d2f))
- Add-on streams read their links and headers where add-ons write them: request headers from headers beside the link and in behaviorHints too, proxyHeaders.request winning by @orls0xF ([dc8e172](https://github.com/getmonktv/MonkTV/commit/dc8e1723e1851b6470d57dbbb79c5a4389111edb))
- An add-on site's Install button opens MonkTV: Android, Android TV, iPhone and iPad register the stremio scheme, and the link (platform.onAddonLink) opens the add form filled, over Settings › Sources, with no keyboard by @orls0xF ([b89ebbb](https://github.com/getmonktv/MonkTV/commit/b89ebbb61086263a220529ee802d2f57cba2d07c))
- The same add-on again asks first: an entry keeps its manifest id (SourceEntry.key), and a new link whose key one of the profile's entries has comes back from addSource as { twin }, before anything is saved by @orls0xF ([d7677d8](https://github.com/getmonktv/MonkTV/commit/d7677d899df15e8a52a42a21fd5944b4da379e16))
- The desktop app opens add-on install links: macOS takes the stremio scheme from its Info.plist and hands the link to the running app by @orls0xF ([ab24357](https://github.com/getmonktv/MonkTV/commit/ab24357e82a8f9f99bbb7a47cda2620b0f467d03))
- Add-ons that take TMDB or Kitsu ids are asked by them: the first id a stream resource takes of the title's IMDb, TMDB (tmdb:&lt;id>[:s:e]) and Kitsu ones (kitsu:&lt;id>[:episode]), under the title's type or else anime by @orls0xF ([bf2fae0](https://github.com/getmonktv/MonkTV/commit/bf2fae0ffc55d1975a71bf13361a064e005d7faf))
- Add-ons' own titles: lists of any type (channels, live TV, anime…) show, beside their IMDb titles, the ones the add-on gives a page of by @orls0xF ([575c440](https://github.com/getmonktv/MonkTV/commit/575c44093bbe5cb7c4e28b4cdc4acdcfaf1dba85))
- Add-ons' live TV lists are channels in TV, a category per list, read once a session by @orls0xF ([710dc04](https://github.com/getmonktv/MonkTV/commit/710dc040638c652a485b803144ad5b25dc4b0c74))
- Sources say where they stand on the user's download service and add-ons can be picked from the community's list by @orls0xF ([2d9fd82](https://github.com/getmonktv/MonkTV/commit/2d9fd82e91c87d86bdef5b3630c55c5e8a9193b5))
- The sources panel lists only the sources that had something to ask for the title: Source.asks (an add-on: an id it takes) leaves the others out of findAll's search as unasked, no longer "Not found here" by @orls0xF ([6828172](https://github.com/getmonktv/MonkTV/commit/682817224cfb4b3db290f4fa452c698f691cab88))
- Library: the sections have short names that fit a phone's width whole (Watching, Watchlist, Favourites, Lists; In corso, Da guardare, Preferiti, Liste), no longer scrolled sideways by @orls0xF ([1bb1a64](https://github.com/getmonktv/MonkTV/commit/1bb1a64f2f6e9b193d8f5b1e224d5651c50ace52))
- Releases are the latest one, never a pre-release: the README links each device's file as releases/latest/download/&lt;file>, which stays right on every release (a Downloader code can point at it once) by @orls0xF ([d1101b1](https://github.com/getmonktv/MonkTV/commit/d1101b1992bc63a3093f1827d6aa35f3cc2bc93b))
- Sheets and dialogs lay out in a SafeAreaView: a dialog and a side sheet keep inside every edge of the safe area, and a phone's sheet keeps its surface on the screen's edges with its content inside (the larger of 20 and the inset on the sides, the home indicator below), so over the landscape player no title, close button or row goes under the Dynamic Island on either side by @edomod ([91d12f5](https://github.com/getmonktv/MonkTV/commit/91d12f59a92158e7a9e598fd267de31d121df9e7))
- Toasts and tips lay out in a SafeAreaView with the left and right edges, so their 92 % width is of the safe width and a tip over the landscape player stays clear of the Dynamic Island by @edomod ([b144881](https://github.com/getmonktv/MonkTV/commit/b144881b0d847f6dfbd1a73cfebcf98dfbaf7145))
- The player's gesture guide, channel number badge and error card keep inside the player's controls box (the larger of the gutter and the inset on the sides, the status bar and home indicator above and below), and the wide Channels overlay clears the home indicator by @edomod ([4fab9cd](https://github.com/getmonktv/MonkTV/commit/4fab9cda2ab5707b3dd3aece3271219750034863))
- Desktop: the picture shows again by @edomod ([c1d5780](https://github.com/getmonktv/MonkTV/commit/c1d5780de9824817ee1a5c4f7f9786ec70fe8acf))
- Platform: window, where the app is a window the user sizes (the desktop app, a browser with a mouse): its full screen (full, setFull, onFull), the user's choice by @edomod ([48cfae0](https://github.com/getmonktv/MonkTV/commit/48cfae0ac4e9a90b17a6463b8d292e8ca8a11906))
- The player plays in the window on a computer (owner, 15 Dec 2026): full screen only when the user asks, with the player's button (expand, collapse), F or a double-click on the picture by @edomod ([56d6b5e](https://github.com/getmonktv/MonkTV/commit/56d6b5ede71a3e3920eefcf7ac583e52f5542cf1))
- Desktop, macOS: no crash on a seek by @edomod ([2dbafb7](https://github.com/getmonktv/MonkTV/commit/2dbafb7f22b8d1f5e0902d4b00e4d57a92cbf7b7))
- The system's bar dragged to a time seeks to that time: SystemCommand { to } ('seek' from the native side) by @edomod ([d50bb91](https://github.com/getmonktv/MonkTV/commit/d50bb9183f0c03b53466c71090ff271752d50941))
- TV manifests ready for the stores by @edomod ([a45161d](https://github.com/getmonktv/MonkTV/commit/a45161d5b34355e6b007bbf89ba4f1a3aac0b0b2))
- Player: a length that moves while a file plays is no length by @edomod ([dac37b1](https://github.com/getmonktv/MonkTV/commit/dac37b176734384582bdc22d5bcd80762e67498b))
- Player: Next episode over the last 15 s only when the length is the episode's by @edomod ([34ffd7f](https://github.com/getmonktv/MonkTV/commit/34ffd7f3974ab6be71eb885c981cb8183716fb49))
- The website is online at https://getmonktv.github.io/website/: the test playlist and the privacy page have their addresses by @orls0xF ([e3f954a](https://github.com/getmonktv/MonkTV/commit/e3f954ab6cf8ec74423d4a532f7a42fee6529570))
- Settings › About: Privacy policy, the website's privacy page in the app's language (Google Play wants it in the app) by @orls0xF ([6076930](https://github.com/getmonktv/MonkTV/commit/6076930e150526cfdb044db7450b46cdb5c13c8e))
- Contact: getmonktv@gmail.com by @edomod ([c141afd](https://github.com/getmonktv/MonkTV/commit/c141afdceb1acacfde8f3bf87660e32370f6f298))
- TV pointer (LG's Magic Remote, a TV's mouse): hovering moves the focus on every control, list cell and guide row, and the focus keeps its look, ring included, as LG's own apps do and its QA wants (the ring hid while the pointer showed, and most controls never took the focus: what was lit was not what the pointer was on) by @edomod ([8438759](https://github.com/getmonktv/MonkTV/commit/84387594fd8cb39a3e62d9b551b678faed09b055))
- LG: on webOS 23 and later Back on Home leaves to the TV's Home at once, as LG's self-checklist asks for webOS 23–25 by @edomod ([5a602a6](https://github.com/getmonktv/MonkTV/commit/5a602a6cf843f29d0720e997e103adef5479185b))
- webOS and LG's store: the icons on flat Night (#0F0D0B, no soft light), as LG rejects an icon whose ground differs from its store tile, which is one flat colour by @edomod ([08ae354](https://github.com/getmonktv/MonkTV/commit/08ae354a12bee9764b468d00ae2dd7187e635d54))
- Player: a stream the device's player could not open and does not say why is 'unknown', no longer 'refused' by @edomod ([49bdef4](https://github.com/getmonktv/MonkTV/commit/49bdef4c735c213753cd46d484cbaf0126e254e7))
- Reviews of the LG fixes: webOS 23+'s Back to Home is marked as not yet tried on such a set wherever it is stated by @edomod ([1b6a16d](https://github.com/getmonktv/MonkTV/commit/1b6a16dce4396f6ebc9a982e8f50a0b158f86abd))
- TV pointer: the arrows are one component for every sideways list (ui/SideArrows): the rows, the title's cast and seasons and the avatar picker, whose items past the edge a pointer could not reach (hovering never scrolls, the wheel scrolls the page) by @edomod ([8a69e99](https://github.com/getmonktv/MonkTV/commit/8a69e9936cb051553ef1fd40f7ee43c42e7dd6dc))
- Player: an answer no demuxer reads is 'unknown', no longer 'refused' by @edomod ([6e6868e](https://github.com/getmonktv/MonkTV/commit/6e6868e477898b9a2dfaf6085cf44f6c748515f3))
- Android: a link whose URL does not say its format lets its first answer say by @edomod ([4dea7e6](https://github.com/getmonktv/MonkTV/commit/4dea7e65da424bf8e9c8fe7473c89488532053b8))
- Sources: what memory drops as a sync stores is one function, synced(id, step) by @edomod ([4215cd4](https://github.com/getmonktv/MonkTV/commit/4215cd4bfe360ffdf0c51d0f5daf0fb85b7973cd))
- Sources: every request enters its server through a Lane, and every stored name reaches the manifest through record by @edomod ([b3c496b](https://github.com/getmonktv/MonkTV/commit/b3c496bc1ab312c90af835986b63f7ee65ea02a9))
- Platform: @monktv/platform/worker, the platform a web worker can have by @edomod ([e8895af](https://github.com/getmonktv/MonkTV/commit/e8895afff0b4dedff3bc6ae37dd08375dd85e7bb))
- Web and VIDAA: a link whose URL does not say its format lets its first answer say, on that one request by @edomod ([b539ac8](https://github.com/getmonktv/MonkTV/commit/b539ac8a195f28a11bd526ed77f0650dcd620547))
- Sources: a sync can run in a web worker by @edomod ([83b84b0](https://github.com/getmonktv/MonkTV/commit/83b84b0ce9537986463dc23d96d4e7a006d90a1f))
- Play: an open asks its source nothing until a running sync has stopped by @edomod ([d27c05a](https://github.com/getmonktv/MonkTV/commit/d27c05ae3c4eed5d8d10da335b0dde6ef4a4d1bb))
- Sources: a sync in a worker runs beside a steady video too, so a TV that is always playing still gets its lists by @edomod ([a0128cf](https://github.com/getmonktv/MonkTV/commit/a0128cf6555c07efd9e3028f7c4f7202af6e9fb7))
- mpv (iPhone, iPad, Apple TV, desktop): a link whose URL does not say its format lets its first answer say, on that one request by @edomod ([4d7b81d](https://github.com/getmonktv/MonkTV/commit/4d7b81d8eb5f6580df08f1d9d46986808cf3c4dc))
- Settings: About says where sources update, in a build that can sync in a worker: "Source updates: in the background", or "in the page" once a worker failed on this device and syncs moved there for the run (syncPlace() from @monktv/sources, read as About opens) by @edomod ([2389a08](https://github.com/getmonktv/MonkTV/commit/2389a087f87107517cc68dd5be58c4074ffbdacd))
- Web and TV: sources sync in a worker on every DOM build by @edomod ([7398a02](https://github.com/getmonktv/MonkTV/commit/7398a025a66f65de78341b059cdd459fda1179bb))
- Web: the webOS sync worker's Babel pass is compact by choice by @edomod ([5ddc077](https://github.com/getmonktv/MonkTV/commit/5ddc07761fd082bd6b6d9aaca798dfe9a03e3f20))
- Tests: a source updates beside a video, in the e2e suite and in the TVs' old engines by @edomod ([2f3712e](https://github.com/getmonktv/MonkTV/commit/2f3712e4d9845a6a85f3fee932501607da58efaa))
- Sources: a sync drops the page's memory of the old lists before they download, wherever it runs by @edomod ([c380868](https://github.com/getmonktv/MonkTV/commit/c38086863ab1e1fb34362d253ecdf78e52fe804e))
- Sources: the sync worker's proof of storage is stored once, so a full store still syncs by @edomod ([bf2d904](https://github.com/getmonktv/MonkTV/commit/bf2d904b5fb12469e157ce8b18be234dc9404250))
- Sources: on a file:// page, a server that is down no longer turns the sync worker off by @edomod ([9bdb704](https://github.com/getmonktv/MonkTV/commit/9bdb70460b68d83e6b3462489d6c62985901d023))
- Sources: a source whose worker reached no server is tried in the page only while nothing plays by @edomod ([fa89574](https://github.com/getmonktv/MonkTV/commit/fa8957477bc9b29566dbb4fa9d54bd6fb8414210))
- Sources: a source's trial tries its worker again first, and the page only right after it by @edomod ([8d4e7c6](https://github.com/getmonktv/MonkTV/commit/8d4e7c6728921fb681d5381e95f84bc28fb039d0))
- App: no sync starts while Play works, though its video says nothing plays by @edomod ([989f6fb](https://github.com/getmonktv/MonkTV/commit/989f6fbef62e87e38ef8a7b1184ae60817ea1133))
- Player: a live TS on Android reports where it plays, not 2.5 billion hours behind live by @edomod ([19b56ac](https://github.com/getmonktv/MonkTV/commit/19b56ac126696b2c82a8c34a3c6277ea95d65e09))
- Android: Media3 decodes the audio the device cannot with FFmpeg's decoders: broadcast TV's MP2 above all by @edomod ([188e392](https://github.com/getmonktv/MonkTV/commit/188e39204a2a0b62132f8afe1e1b5655f5bf1f87))
- Settings: Licences names the libraries each build's player links in by @edomod ([d3e5209](https://github.com/getmonktv/MonkTV/commit/d3e52092d105bd4e95106bd003a9c44903c6c487))
- Add-ons: a torrent's seeders written 👥 78 are read too, as IlCorsaroViola writes them (every one of its rows had none) by @orls0xF ([ef2af1d](https://github.com/getmonktv/MonkTV/commit/ef2af1dae345db107ebf6235c7cffc034f2b6cbd))
- Sources: in each source the releases in the user's audio language come first, and a torrent no one seeds last by @orls0xF ([e095885](https://github.com/getmonktv/MonkTV/commit/e095885d75df67d101c08b298a67eb3d3fb180a0))
- Look: small things that read better from the sofa by @orls0xF ([3f9f86f](https://github.com/getmonktv/MonkTV/commit/3f9f86f8bc33567e0acc07078bf538e079762996))
- Channels: a name's trailing quality marks (Rai 1 FHD, Sky Sport | UHD, Canale 5 HD HEVC) leave it for an outline chip, as a country prefix does by @orls0xF ([4a19b39](https://github.com/getmonktv/MonkTV/commit/4a19b39e8c44697c21d196d3e906f8f52f4f4376))
- Player: on wide screens and TVs the channel list (categories, channels, guide) is a panel inside the left edge, 24 from the screen's edges, rounded, on the surface with its line edge, as the side sheets sit inside the right one by @orls0xF ([1b66fc5](https://github.com/getmonktv/MonkTV/commit/1b66fc563fa92416a22fb09a47c4255fca7eaea4))
- Panels: a sheet's title follows the icon of the button that opens it (audio, subtitles, speed, playback, episodes, sources), so a panel reads as the one just asked for by @orls0xF ([9c56d96](https://github.com/getmonktv/MonkTV/commit/9c56d96a938b997eb269c29e1c48d2103cc676ca))
- Person: what they are known for under the name (Attrice, Regista: TMDB's known_for_department, the word by gender), the age beside the birth date (or the age reached), the whole portrait 2:3 on wide screens and TVs (phones keep the square), and the biography's first sentence in text colour, the rest in text2 by @orls0xF ([d89c034](https://github.com/getmonktv/MonkTV/commit/d89c03409a5f4a73f65eb0e5a2d1aa13fc4a7356))
- Library: a list's cover is a stack (one or two flat plates peek above it, raised with a line2 edge) and its band says how many titles it holds by @orls0xF ([0cd041a](https://github.com/getmonktv/MonkTV/commit/0cd041a7de5cee38f459a52c4bd7be89f35515a2))
- Type on your phone: the dialog's one sentence becomes three numbered steps (scan the code, fill in the page, tap Send), the network note says why a phone on a guest network or a VPN cannot reach the TV, and the TV's address is a chip to match the page's by @orls0xF ([701f790](https://github.com/getmonktv/MonkTV/commit/701f7902d1db7706e39df841037718d6b3f67de5))
- Sheets: a list of choices that does not fit is cut through the middle of its last row shown, so there is clearly more below before Down is pressed by @orls0xF ([16f2115](https://github.com/getmonktv/MonkTV/commit/16f211587f4a36b6c663b852cf9b18308fdee561))
- Sport: today's games and events of about fifty competitions, a category at the head of TV (a tile on phones) by @orls0xF ([504a99f](https://github.com/getmonktv/MonkTV/commit/504a99fcfcb44415374a4ecc0459cf044bf5eed6))
- Sport is a section of the menu on wide screens and TVs (Search, Home, Movies, Series, TV, Sport, Library, Settings), with the ball icon: it was only TV's first category, hard to find by @orls0xF ([3673150](https://github.com/getmonktv/MonkTV/commit/3673150e9e0847c20af11b7b579941cf6efbe880))
- Sport: the channel is found even under a crowded name (Guide.search's keep drops a programme before its limit counts it: "Inter" no longer loses the game to 20 other programmes) by @orls0xF ([74f4e01](https://github.com/getmonktv/MonkTV/commit/74f4e0196d574ff23cd29bc9d1f3b0f062b79daa))
- Home: a Sport row after Favourite channels (an own row, moved or hidden in Settings), for users with a source of channels: what plays and what starts within 12 hours, those their channels air first, each a card with the score and minute (or the start, its PM or session) big on stone, Live, and the sides over the competition and channel by @orls0xF ([9e7cbd8](https://github.com/getmonktv/MonkTV/commit/9e7cbd83ce6bd9f22888f406d22f556f9b5406e4))
- Sport: a game's page by @orls0xF ([19647bc](https://github.com/getmonktv/MonkTV/commit/19647bc35654760aa648c31733641f716268e7a2))
- Subtitles: a file found by the stream's hash (exact, first in its language since 710dc040) no longer reads "File 16": one that matches the source is told apart by that and takes no number, so the unnamed ones after it count without it by @orls0xF ([347c671](https://github.com/getmonktv/MonkTV/commit/347c67137ec6a185f48fcabd1cfbfb7b2a67342c))
- Player: while a zap opens the next channel, the name line's logo is that channel's, as its number and name already were (it kept the one still playing) by @orls0xF ([ca963df](https://github.com/getmonktv/MonkTV/commit/ca963dff1380b4c7fdd106cf780edd8d8931ae02))
- TV guide grid: a channel's name drops its quality marks for chips (FHD, SD, 1080p) as the lists do, and a channel that keeps past programmes shows ↺ before its star by @orls0xF ([12eb113](https://github.com/getmonktv/MonkTV/commit/12eb1134806358137c84ec8e7f5ee34ee5a54aeb))
- Person page: someone who died reads both dates and the age reached (aged 45; morto/morta a 45 anni) instead of N years old, and a date never breaks inside by @orls0xF ([f481602](https://github.com/getmonktv/MonkTV/commit/f481602709de65706767bb622d81e36bda9e0d95))
- Sport: a remote's focus moving along the sports' chips scrolls them just enough to show the focused one whole, as the seasons do, and a TV's pointer gets the row's side arrows by @orls0xF ([70ffd48](https://github.com/getmonktv/MonkTV/commit/70ffd487280473428e97f588ea59e7cc85d68671))
- Android and iOS builds: the build number (versionCode, CFBundleVersion) is the count of commits on main (now 1148) instead of 1, so a store takes each new upload, alphas of one version included by @orls0xF ([02bf555](https://github.com/getmonktv/MonkTV/commit/02bf555c7e457a7b2925d9bd47169d1a754e4862))
- Player on a touch tablet: under the bar, what plays (English · Subtitles off · 1×), as on phones, each opening its panel by @orls0xF ([e97c176](https://github.com/getmonktv/MonkTV/commit/e97c1768a33b1fa939e9119d949fcbc44b4dde84))
- Tabular figures wherever a time ticks or lines up: the menu's and the player's clocks, when it ends, the scrub, a programme's times in the guide, TV and the player, the guide's ruler, the hour picker, sync lines and the match's status, so digits no longer shift as they change by @orls0xF ([44491fe](https://github.com/getmonktv/MonkTV/commit/44491fe331f03013e4d7583d237b7745bebb900e))
- Panels and menus: a panel that acts on one thing says which under its title (Sources: For S2 E5; Episodes: the series; Add to: the title) by @orls0xF ([49c1619](https://github.com/getmonktv/MonkTV/commit/49c1619203141069313ae45bd05499e2c09e27b0))
- Sport: a golf tournament (ESPN's one competition holding the whole field) keeps its days, as a tennis one does, so on its third day the channel airing it now is found instead of only a programme around its first tee time by @orls0xF ([1fa6393](https://github.com/getmonktv/MonkTV/commit/1fa639365aa70560e4c1cf98bea06c6851cb8727))
- Sport: a test of how often the day is asked: everything at first, then only the competitions with a game on, all every 5 minutes, tennis and golf apart every 15 and asked again at the next round when they failed by @orls0xF ([ac58092](https://github.com/getmonktv/MonkTV/commit/ac580922deeed343306b054f6edd7ff73007d3bf))
- TV on phones: the words TV | Sport on top, as Browse's Film | Series, so Sport is one tap from the bar (which has no room for a fifth tab) instead of a tile inside TV by @orls0xF ([1cead60](https://github.com/getmonktv/MonkTV/commit/1cead608c57f229b1134e4de0e60c381a43277de))

### Contributors

- @orls0xF
- @edomod

## 0.1.0-alpha

The first public alpha. Used every day on an iPhone, and run on a Mac, an LG TV, a Hisense TV and in the browser; most
other devices have never run it on real hardware yet.

- Apps for iPhone, iPad, Android phones and tablets, Android TV and Google TV, Fire TV, Apple TV, Samsung, LG (webOS 3
  and later) and Hisense TVs, macOS, Windows, Linux and the web.
- Sources: Xtream, M3U playlists, Stalker portals, Jellyfin and Stremio add-ons, in the order you choose.
- Movie and series pages with posters, descriptions, cast and trailers from TMDB, or Cinemeta without a TMDB key. Home
  rows from TMDB and MDBList lists.
- Live TV: categories, TV guide, catch-up, pause and rewind on live channels, quick channel switching.
- Player: audio and subtitle tracks, subtitles from add-ons, playback speed, skip intro and recap, next episode, picture
  in picture.
- Profiles with avatars, kids profiles and a PIN.
- Library: Continue watching, Watchlist, Favourites and your own lists.
- Light and dark themes, with four backgrounds and four accent colours.
- English and Italian.

Not yet tested on a real device: iPad and Apple TV (Simulator only), Android phones and tablets, Android TV and Google
TV, Fire TV (Vega OS on Amazon's virtual device only), Samsung TVs, Windows and Linux. On Hisense TVs, live channels do
not play yet.
