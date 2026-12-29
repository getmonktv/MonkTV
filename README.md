<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/design/brand/hero-night.svg">
    <img alt="MonkTV" src="docs/design/brand/hero-day.svg" width="100%">
  </picture>
</p>

<p align="center">
  <b>Movies, series and live TV from your IPTV, playlists, Jellyfin, Emby, Plex and Stremio add-ons.</b><br>
  On phones, tablets, TVs, computers and the web.
</p>

<p align="center">
  <img alt="Latest version" src="https://img.shields.io/github/v/release/getmonktv/MonkTV?label=version&style=flat-square&color=E0432A&labelColor=1B1713">
  <a href="LICENSE"><img alt="Licence MPL-2.0" src="https://img.shields.io/badge/licence-MPL--2.0-F2EBDD?style=flat-square&labelColor=1B1713"></a>
</p>

> [!NOTE]
> **This is an early alpha.** We use it every day on an iPhone, and it has run well on an Android phone, an Android TV,
> a Mac, an LG TV, a Samsung TV, a Hisense TV and in the browser. iPad, Apple TV, Fire TV, Windows and Linux have never
> been tried on real hardware: expect bugs, and please [tell us](#try-it-and-tell-us) what you find.

<p align="center">
  <a href="#get-it">Get it</a> ·
  <a href="#build-it">Build it</a> ·
  <a href="docs/architecture.md">How it works</a> ·
  <a href="CONTRIBUTING.md">Contribute</a> ·
  <a href="https://www.reddit.com/r/MonkTV/">Community</a>
</p>

<p align="center">
  <img alt="MonkTV on a TV, driven by a remote: Home, a title, then playing" src="docs/media/tv-tour.webp" width="74%">
  <img alt="MonkTV on a phone: Home, then a title" src="docs/media/phone-tour.webp" width="19%">
</p>

## What it is

MonkTV is a media player: you bring the sources (an IPTV subscription, an M3U playlist, a Jellyfin, Emby
or Plex server, Stremio add-ons) and it turns them into one library of movies, series and channels. It does not provide any content.

- Play uses the first of your sources that has the title, in the order you set; the title page lists the others.
- Skip intro, recap and credits, by hand or automatically.
- Two subtitle languages at once, one above the other, in the size, colour and background you choose.
- Picture in picture on phones, tablets and computers.
- Films and episodes downloaded to watch offline, with the space they take in view (not on LG, Hisense and Apple TV,
  which leave apps no room).
- TV guide (your provider's or any XMLTV link), catch-up, pause and rewind on live channels.
- Sport: the day's games and results, your teams first, and which of your channels show them.
- Search, by voice too, for movies, series, people and channels.
- Home rows you choose, from TMDB, MDBList or your add-ons; a watchlist, favourites and your own lists.
- Stremio add-ons install from their site or from the list in the app; torrents play through your own TorrServer.
- Profiles, each with its own history and languages, kids profiles and a PIN.
- In English, Italian, French, Spanish, German, Portuguese (Brazil), Chinese (simplified), Japanese and Korean.
- One connection: the old stream is closed before the next one opens, since providers count every open stream.
- No ads, no tracking, no account. Your sources and passwords stay on your device.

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

Each link gives the [latest release](https://github.com/getmonktv/MonkTV/releases/latest). MonkTV is not in any store
yet. You can also [build it](#build-it) yourself.

| Device                                 | Download                                                                                                                    | How to install                                                                                    | Tested                                                       |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| iPhone, iPad                           | [`MonkTV-ios-unsigned.ipa`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-ios-unsigned.ipa)           | Sign it with your Apple account, then install it                                                  | Daily on an iPhone; iPad only in the Simulator               |
| Apple TV                               | [`MonkTV-tvos-unsigned.ipa`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-tvos-unsigned.ipa)         | Sign it with your Apple account, then install it                                                  | Simulator only                                               |
| Android phones and tablets             | [`MonkTV-android.apk`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-android.apk)                     | Open it on the device and allow installs from the app that opened it                              | On an Android phone                                          |
| Android TV, Google TV                  | [`MonkTV-android-tv.apk`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-android-tv.apk)               | Open it on the TV and allow installs from the app that opened it                                  | On an Android TV                                             |
| **Fire TV** (Stick, Cube, Fire TV TVs) | Downloader code **9019075**                                                                                                 | In the Downloader app type `9019075`: it installs the latest APK                                  | Android TV emulator, as Amazon advises; not yet on a Fire TV |
| Fire TV Stick 4K Select (Vega OS)      | Coming with the Amazon Appstore                                                                                             | Vega installs apps only from the Appstore                                                         | Vega Virtual Device only                                     |
| LG TVs (webOS 3 and later)             | [`MonkTV-webos.ipk`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-webos.ipk)                         | Turn on Developer Mode, then `ares-install MonkTV-webos.ipk`                                      | On a webOS 3 TV                                              |
| Samsung TVs (Tizen)                    | [`MonkTV-tizen-web.zip`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-tizen-web.zip)                 | Package it signed with your Samsung certificate ([how](apps/web/README.md))                       | On a Samsung TV                                              |
| Hisense TVs (VIDAA)                    | [`MonkTV-vidaa.zip`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-vidaa.zip)                         | Serve its files on your home network; the TV opens them ([how](apps/web/README.md))               | On a VIDAA TV; live channels do not play yet                 |
| macOS 15 and later (Apple silicon)     | [`MonkTV-macos.zip`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-macos.zip)                         | Unzip and open it; the first time, allow it in System Settings › Privacy & Security › Open Anyway | On a Mac                                                     |
| Windows                                | [`MonkTV-windows-x64.zip`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-windows-x64.zip)             | Unzip and run `MonkTV.exe`                                                                        | Built on GitHub; never run on a PC                           |
| Linux                                  | [`MonkTV-linux-x86_64.AppImage`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-linux-x86_64.AppImage) | Make it executable and run it                                                                     | Built on GitHub; never run on a PC                           |
| Web browsers                           | [`MonkTV-web.zip`](https://github.com/getmonktv/MonkTV/releases/latest/download/MonkTV-web.zip)                             | Put its files on any web server                                                                   | Chromium and WebKit, by the end-to-end tests                 |

## Try it and tell us

If you try MonkTV on a device, [open an issue](https://github.com/getmonktv/MonkTV/issues/new/choose) with its model
and what you saw, even if everything worked. Never paste a playlist link, a server address or a password.

Questions, ideas and news: [r/MonkTV](https://www.reddit.com/r/MonkTV/) on Reddit.

## Roadmap

- **An optional MonkTV account**: your profiles, progress, lists and sources in sync on every device you use.
- **The stores**: App Store, Google Play, Amazon, LG and Samsung, once each build has been tried on real devices.
- **Windows and Linux** tried on real PCs, and live channels on Hisense TVs.

## Build it

You need Node 26+, pnpm (`npm install -g pnpm`) and ffmpeg for the test media.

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
  app --> sources["sources<br/>IPTV, playlists,<br/>media servers, add-ons"]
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
