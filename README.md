<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/hero-night.svg">
    <img alt="MonkTV" src="docs/design/brand/hero-day.svg" width="100%">
  </picture>
</p>

<p align="center">
  <b>Movies, series and live TV from your IPTV, playlists, Jellyfin and Stremio add-ons.</b><br>
  On phones, tablets, TVs, computers and the web.
</p>

<p align="center">
  <img alt="Version 0.1.0 alpha" src="https://img.shields.io/badge/version-0.1.0--alpha-E0432A?style=flat-square&labelColor=1B1713">
  <a href="LICENSE"><img alt="Licence MPL-2.0" src="https://img.shields.io/badge/licence-MPL--2.0-F2EBDD?style=flat-square&labelColor=1B1713"></a>
</p>

> [!NOTE]
> **This is an early alpha.** We use it every day on an iPhone, and it has run well on a Mac, an LG TV, a Samsung TV, a
> Hisense TV and in the browser. Most other devices have never run it on real hardware yet: expect bugs, and please
> [tell us](#try-it-and-tell-us) what you find.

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

MonkTV is a media player: you bring the sources (an IPTV subscription, an M3U playlist, a Jellyfin server, Stremio
add-ons) and it turns them into one library of movies, series and channels. It does not provide any content.

- **Movie and series pages.** Posters, descriptions, cast and trailers come from TMDB (or Cinemeta without a
  TMDB key), whichever source the title comes from.
- **All your sources in one place.** Add as many as you want and put them in order: Play uses the first one that has
  the title, and the title page lists all of them so you can choose.
- **Live TV with a guide.** Channels by category, a TV guide, catch-up where your provider offers it, pause and rewind
  on live channels. Big channel lists stay fast, even on old TVs.
- **Every device.** iPhone, iPad, Android, Android TV, Fire TV, Apple TV, Samsung, LG and Hisense TVs, macOS, Windows,
  Linux and the browser, with every feature each device's player allows.
- **Private.** Your sources and passwords stay on your device. No ads, no tracking, no account.

<table>
  <tr>
    <td width="50%"><img alt="Home on a TV" src="docs/media/tv-home.webp"><br><sub>Home</sub></td>
    <td width="50%"><img alt="A title's page on a TV" src="docs/media/tv-title.webp"><br><sub>Title page</sub></td>
  </tr>
  <tr>
    <td width="50%"><img alt="The TV guide" src="docs/media/tv-guide.webp"><br><sub>TV guide</sub></td>
    <td width="50%"><img alt="The player" src="docs/media/tv-player.webp"><br><sub>Player</sub></td>
  </tr>
</table>
<p align="center">
  <img alt="Home on a phone, light theme" src="docs/media/phone-home.webp" width="24%">
  <img alt="A title on a phone, light theme" src="docs/media/phone-title.webp" width="24%">
  <img alt="Home in a browser, light theme" src="docs/media/desktop-browse.webp" width="49%">
</p>

## The logo

The logo is a monk drawn with a single brush stroke. In the app, his face also shows what is happening:

<table>
  <tr>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-still-night-512.png">
        <img alt="Idle" src="docs/design/brand/mark-still-day-512.png" width="96">
      </picture><br>
      <sub>Idle</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-drawing-night-512.png">
        <img alt="Loading" src="docs/design/brand/mark-drawing-day-512.png" width="96">
      </picture><br>
      <sub>Loading</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-one-eye-open-night-512.png">
        <img alt="Something went wrong" src="docs/design/brand/mark-one-eye-open-day-512.png" width="96">
      </picture><br>
      <sub>Something went wrong</sub>
    </td>
    <td align="center" width="25%">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/mark-awake-night-512.png">
        <img alt="Ready" src="docs/design/brand/mark-awake-day-512.png" width="96">
      </picture><br>
      <sub>Ready</sub>
    </td>
  </tr>
</table>

## Get it

MonkTV is not in any store yet: it will come to each one in turn, and this table will link it there. For now,
download your device's file from the latest release ([v0.1.0-alpha](https://github.com/getmonktv/MonkTV/releases/tag/v0.1.0-alpha)),
or [build it](#build-it) yourself. The last column says honestly where each build has run so far.

| Device                            | File                                                                                                                              | Store                        | Tested                                                                |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | --------------------------------------------------------------------- |
| iPhone, iPad                      | [`MonkTV-ios-unsigned.ipa`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-ios-unsigned.ipa)           | App Store: not yet           | Daily on an iPhone; iPad Simulator only                               |
| Apple TV                          | [`MonkTV-tvos-unsigned.ipa`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-tvos-unsigned.ipa)         | App Store: not yet           | Simulator only                                                        |
| Android phones and tablets        | [`MonkTV-android.apk`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-android.apk)                     | Google Play: not yet         | Emulator only                                                         |
| Android TV, Google TV, Fire TV    | [`MonkTV-android-tv.apk`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-android-tv.apk)               | Google Play, Amazon: not yet | Android TV emulator, as Amazon advises for Fire TV; never on a device |
| Fire TV Stick 4K Select (Vega OS) | None: Vega installs apps only from the store                                                                                      | Amazon: not yet              | Vega Virtual Device only                                              |
| LG TVs (webOS 3 and later)        | [`MonkTV-webos.ipk`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-webos.ipk)                         | LG Content Store: not yet    | On a webOS 3 TV                                                       |
| Samsung TVs (Tizen)               | [`MonkTV-tizen-web.zip`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-tizen-web.zip)                 | Samsung Apps: not yet        | On a Samsung TV                                                       |
| Hisense TVs (VIDAA)               | [`MonkTV-vidaa.zip`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-vidaa.zip)                         | VIDAA Store: not yet         | On a VIDAA TV; live channels do not play yet                          |
| macOS                             | [`MonkTV-macos.zip`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-macos.zip)                         | Mac App Store: not yet       | On a Mac                                                              |
| Windows                           | [`MonkTV-windows-x64.zip`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-windows-x64.zip)             | Microsoft Store: not yet     | Built on GitHub; never run on a PC                                    |
| Linux                             | [`MonkTV-linux-x86_64.AppImage`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-linux-x86_64.AppImage) | Flathub: not yet             | Built on GitHub; never run on a PC                                    |
| Web browsers                      | [`MonkTV-web.zip`](https://github.com/getmonktv/MonkTV/releases/download/v0.1.0-alpha/MonkTV-web.zip)                             | —                            | Chromium and WebKit, by the end-to-end tests                          |

How to install each file:

- **iPhone, iPad, Apple TV**: the files are unsigned; sign them with your Apple account, then install them.
- **Android, Android TV, Fire TV**: open the APK on the device and allow installs from the app that opened it. On a
  Fire TV, the Downloader app with the APK's link does it (every Fire TV but the 4K Select, which runs Vega OS).
- **LG**: turn on Developer Mode on the TV, then `ares-install MonkTV-webos.ipk`.
- **Samsung**: the zip holds the app's files; a TV installs them only as a package signed with your Samsung
  certificate ([apps/web](apps/web/README.md)).
- **Hisense**: the zip's files are served on your home network, and the TV opens them ([apps/web](apps/web/README.md)).
- **macOS**: unzip and open it. It is not notarized yet: the first time, allow it in System Settings › Privacy &
  Security › Open Anyway.
- **Windows**: unzip and run `MonkTV.exe`. **Linux**: make the AppImage executable and run it.
- **Web**: put the zip's files on any web server.

## Try it and tell us

We need people to try MonkTV, on as many devices as possible: phones, tablets, TVs, streaming sticks, computers. Every
report helps, the bad ones most of all: what worked, what did not, what felt slow or confusing, what you missed.
[Open an issue](https://github.com/getmonktv/MonkTV/issues/new/choose) with your device and what you saw. Never paste
a playlist link, a server address or a password.

## Roadmap

- **An optional MonkTV account**: your profiles, progress, lists and sources in sync on every device you use.
- **More to watch from your account**: new ways to find and enjoy what your sources already have.
- **The stores**: App Store, Google Play, Amazon, LG and Samsung, once each build has been tried on real devices.
- **Windows and Linux** tried on real PCs, and live channels on Hisense TVs.
- **More languages** than English and Italian.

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
  app["packages/app<br/>screens and navigation"]
  web --> app
  native --> app
  vega --> app
  desktop -. hosts .-> web
  app --> platform["platform<br/>device-specific code"]
  app --> player["player<br/>video playback"]
  app --> sources["sources<br/>IPTV, playlists,<br/>Jellyfin, add-ons"]
  app --> catalog["catalog<br/>TMDB, Cinemeta, MDBList"]
```

The same React app runs on every device. Code that differs per device lives in the `platform` and `player`
packages, and each build includes only the code its device needs. More in [docs/architecture.md](docs/architecture.md)
and in each package's README.

## Contribute

Bug reports, tests on real devices and small fixes are very welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md).
Please report security issues privately, as [SECURITY.md](SECURITY.md) explains.

## Licence

The code is under the [Mozilla Public License 2.0](LICENSE). The MonkTV name and logo are not:
see [TRADEMARKS.md](TRADEMARKS.md).

MonkTV does not include any content. Only use it with sources you are allowed to watch.

This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming availability data comes from
JustWatch.

<sub>The films in the screenshots are Blender Studio's open movies, under CC BY: [credits](docs/media/CREDITS.md).</sub>
