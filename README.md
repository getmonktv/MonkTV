<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/hero-night.svg">
    <img alt="MonkTV" src="docs/design/brand/hero-day.svg" width="100%">
  </picture>
</p>

<p align="center">
  <b>Movies, series and live TV in one calm app, on every screen you own.</b><br>
  Your own sources, tried in your order, one stream at a time.
</p>

<p align="center">
  <img alt="Version 0.1.0 alpha" src="https://img.shields.io/badge/version-0.1.0--alpha-E0432A?style=flat-square&labelColor=1B1713">
  <a href="LICENSE"><img alt="Licence MPL-2.0" src="https://img.shields.io/badge/licence-MPL--2.0-F2EBDD?style=flat-square&labelColor=1B1713"></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-only-F2EBDD?style=flat-square&labelColor=1B1713">
</p>

> [!NOTE]
> **This is the first alpha.** We are testing it every day on our own devices, and so far it has been very stable.
> The beta is close.

<p align="center">
  <a href="#get-it">Get it</a> ·
  <a href="#build-it">Build it</a> ·
  <a href="docs/architecture.md">How it works</a> ·
  <a href="CONTRIBUTING.md">Contribute</a>
</p>

<p align="center">
  <img alt="MonkTV on a TV, driven by a remote: Home, a title, then playing" src="docs/media/tv-tour.webp" width="74%">
  <img alt="MonkTV on a phone: Home, then a title" src="docs/media/phone-tour.webp" width="19%">
</p>

## What it is

MonkTV is a player for what you already have: an IPTV subscription, an M3U playlist, a Jellyfin server, Stremio
add-ons. It does not sell, host or find content.

- **Content apart from sources.** Posters, details, people, trailers and lists come from public catalogs (TMDB, or
  Cinemeta with no key). Your sources only play, so every title looks complete even when your playlist is a mess.
- **Your sources, your order.** Xtream panels, M3U playlists, Stalker portals, Jellyfin and Stremio add-ons. Play tries
  them one at a time in the order you set; the title page lists every one it found, so you can pick.
- **One stream, always.** Accounts are often shared and a second stream can push someone off. MonkTV closes the
  old stream, waits until it is really closed, then opens the next. It never preloads or probes, and when your
  provider still counts the last stream, it tells you instead of working around it.
- **Every screen.** Phones, tablets, TVs, desktops and browsers, from one codebase. Every option exists on every
  device, adapted to its remote, touch or mouse, and the guide scrolls fast even on old TVs.
- **No server of ours.** Your sources, sign-ins and links stay on your device. No ads, no tracking, no account needed.

<table>
  <tr>
    <td width="50%"><img alt="Home on a TV" src="docs/media/tv-home.webp"><br><sub><b>Home</b> · posters and details from the catalog, rows you choose</sub></td>
    <td width="50%"><img alt="A title's page on a TV" src="docs/media/tv-title.webp"><br><sub><b>A title</b> · Play tries your sources in your order</sub></td>
  </tr>
  <tr>
    <td width="50%"><img alt="The TV guide" src="docs/media/tv-guide.webp"><br><sub><b>Live TV</b> · channels, the guide, catch-up</sub></td>
    <td width="50%"><img alt="The player" src="docs/media/tv-player.webp"><br><sub><b>The player</b> · audio, subtitles, speed, one stream</sub></td>
  </tr>
</table>
<p align="center">
  <img alt="Home on a phone, by day" src="docs/media/phone-home.webp" width="24%">
  <img alt="A title on a phone, by day" src="docs/media/phone-title.webp" width="24%">
  <img alt="Home in a browser, by day" src="docs/media/desktop-browse.webp" width="49%">
</p>

## The monk

The mark is a brush ensō that is a monk's head, with a vermilion Play on his forehead. He is not decoration: his eyes
tell you what the app is doing, in the launch screen, while a video opens, when a source fails.

<table>
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-still-night-512.png">
        <img alt="Still" src="docs/design/brand/mark-still-day-512.png" width="96">
      </picture><br>
      <b>Still</b><br><sub>Calm. Nothing is asked of you.</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-drawing-night-512.png">
        <img alt="Drawing" src="docs/design/brand/mark-drawing-day-512.png" width="96">
      </picture><br>
      <b>Drawing</b><br><sub>Working: opening, syncing, searching.</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-one-eye-open-night-512.png">
        <img alt="One eye open" src="docs/design/brand/mark-one-eye-open-day-512.png" width="96">
      </picture><br>
      <b>One eye open</b><br><sub>Something did not go right.</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-awake-night-512.png">
        <img alt="Awake" src="docs/design/brand/mark-awake-day-512.png" width="96">
      </picture><br>
      <b>Awake</b><br><sub>Ready, playing, done.</sub>
    </td>
  </tr>
</table>

The look is **Ink & seal**: Paper by day, Night after dark, and one red that only ever means Play, pressed or live.
The rules are in [docs/design.md](docs/design.md) and [docs/motion.md](docs/motion.md).

## Get it

MonkTV is in its first **alpha**, with the beta close. Builds are attached to each
[release](https://github.com/getmonktv/MonkTV/releases); until a platform has one, [build it](#build-it) yourself.

| Device                         | Build                       | Tested                                       |
| ------------------------------ | --------------------------- | -------------------------------------------- |
| Web browsers                   | `apps/web`                  | Chromium and WebKit, by the end-to-end tests |
| iPhone, iPad                   | `apps/native` (mpv)         | Daily on an iPhone; iPad Simulator only      |
| Apple TV                       | `apps/native`, tvOS (mpv)   | Simulator only                               |
| Android phones and tablets     | `apps/native` (Media3)      | Builds; never run on a device                |
| Android TV, Google TV, Fire TV | `apps/native`, TV (Media3)  | Builds; never run on a device                |
| Fire TV on Vega OS             | `apps/vega`                 | Vega Virtual Device only                     |
| LG TVs (webOS 3 and later)     | `apps/web`, webOS           | On a webOS 3 TV                              |
| Hisense TVs (VIDAA)            | `apps/web`, VIDAA           | On a VIDAA TV; live channels do not play yet |
| Samsung TVs (Tizen)            | `apps/web`, Tizen           | Builds; never run on a TV                    |
| macOS                          | `apps/desktop` (Qt and mpv) | On a Mac                                     |
| Windows, Linux                 | `apps/desktop`              | Never built yet                              |

What was checked where, in detail: [docs/handoff.md](docs/handoff.md). If you run MonkTV on a device marked
"never", an [issue](https://github.com/getmonktv/MonkTV/issues/new/choose) saying how it went helps a lot.

## Build it

You need Node 26+, pnpm (`corepack enable`) and ffmpeg for the test media.

```sh
pnpm install
pnpm dev          # the web app on the Vite dev server
pnpm check        # types, lint, formatting, unit tests and every web and TV build
pnpm fixtures     # the test media, once (needs ffmpeg)
pnpm e2e          # user-like browser tests against the mock servers (first: pnpm exec playwright install chromium)
```

Posters in your language need a TMDB key: put yours in `.env.local` as `MONKTV_TMDB_KEY` (never committed); without
one the app uses Cinemeta, in English. Phones, Apple TV and Android TV: [apps/native](apps/native/README.md). TVs and
the web: [apps/web](apps/web/README.md). Desktop: [apps/desktop](apps/desktop/README.md). Fire TV on Vega OS:
[apps/vega](apps/vega/README.md).

## How it is built

```mermaid
flowchart LR
  subgraph shells [Shells]
    web["apps/web<br/>browsers, Tizen, webOS, VIDAA"]
    desktop["apps/desktop<br/>Qt + mpv"]
    native["apps/native<br/>iOS, Android, tvOS, Android TV"]
    vega["apps/vega<br/>Fire TV on Vega OS"]
  end
  app["packages/app<br/>every screen, once"]
  web --> app
  native --> app
  vega --> app
  desktop -. hosts .-> web
  app --> platform["platform<br/>keys, storage, look"]
  app --> player["player<br/>one stream, every engine"]
  app --> sources["sources<br/>Xtream, M3U, Stalker,<br/>Jellyfin, add-ons"]
  app --> catalog["catalog<br/>TMDB, Cinemeta, MDBList"]
```

The app is one React component that never knows which device it runs on: what differs lives in `platform` and
`player`, picked per build, so each build carries only its own code. [docs/architecture.md](docs/architecture.md)
has the layout, the mechanisms and the traps; each package's README has its API.

## Contribute

Bugs, tests on real devices and focused fixes are the most welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) first:
it has the few rules that never bend (one stream, no server, credentials stay on the device). Security issues go
through [SECURITY.md](SECURITY.md), never a public issue.

## Licence

The code is under the [Mozilla Public License 2.0](LICENSE). The MonkTV name and logo are not:
see [TRADEMARKS.md](TRADEMARKS.md).

MonkTV plays only what you give it. Use it with sources you have the right to watch.

This product uses the TMDB API but is not endorsed or certified by TMDB. Where titles stream: data from JustWatch.

<sub>The films in the screenshots are Blender Studio's open movies, under CC BY: [credits](docs/media/CREDITS.md).</sub>
