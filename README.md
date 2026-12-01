# MonkTV

One media app for phones, TVs and the web, and the player it is built on. It shows public lists of films and series (TMDB,
MDBList) and plays them from **your own sources**: Xtream Codes, M3U, Stalker, Jellyfin or Stremio add-ons. Live TV has a guide.

The app has **no content and no server of its own**, and never converts video. On each platform it uses the best existing
player, in its documented way, and each build contains only what its platform can use.

| Platform | Player | State |
|---|---|---|
| Web | `<video>`, hls.js, Shaka, mpegts.js | works, browser limits apply (CORS, formats) |
| Samsung TV (Tizen), LG TV (webOS) | `<video>`, hls.js, mpegts.js | builds pass from `file://` in Chromium; not tried on real TVs |
| Android phone, Android TV, Fire TV | Media3, through react-native-video | tested on emulators; not on real devices |
| iPhone | libmpv, through MPVKit | tested on the simulator; not on a real iPhone |

tvOS, desktop and VIDAA are not built. The details and known limits are in [docs/decisions.md](docs/decisions.md).

## Start

You need Node 24 and [pnpm](https://pnpm.io) (the version in `package.json`), and ffmpeg for the test videos.

```sh
pnpm install
pnpm build                  # the packages: everything else reads their dist/
pnpm iptv:build             # the web, Tizen and webOS apps, in apps/iptv/web/dist
pnpm fixtures               # small test videos, in test-streams/ (once; the tests need them)
pnpm check                  # what CI runs first
```

- **Web and TV builds:** [apps/iptv/web/README.md](apps/iptv/web/README.md)
- **Android and iPhone:** [apps/iptv/native/README.md](apps/iptv/native/README.md)
- **Try it without a provider:** `pnpm iptv:mock` starts a made-up one ([tests/iptv-mock](tests/iptv-mock/README.md)).

## What is where

```
apps/
  iptv/app/       the shared app: screens and logic, the same on every platform
  iptv/web/       its web, Tizen and webOS builds
  iptv/native/    its Android and iPhone builds, native modules, tests on emulators (device-tests/)
  demo/           a page to try the player alone
packages/
  player-*        one player API: core, web, native, subtitles
  source-*        where things play from: Xtream, M3U, Stalker, Jellyfin
  meta-*          what there is to watch: TMDB, MDBList, Cinemeta
  catalog-store   the local catalog            epg-xmltv       the TV guide
  stremio-addon   Stremio add-ons
tests/            browser tests and mock servers          fixtures/   test data and builds
docs/             architecture, decisions, research       scripts/    build helpers
```

**Read first:** [docs/architecture.md](docs/architecture.md), then [CONTRIBUTING.md](CONTRIBUTING.md).
