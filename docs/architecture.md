# Architecture

## The parts

```
  public lists and details          the user's own sources
  meta-tmdb  meta-mdblist           source-xtream  source-m3u  source-stalker
  meta-cinemeta                     source-jellyfin   stremio-addon
        │  (meta-core)                     │  (source-core)
        └──────────────┬───────────────────┘
                 catalog-store, epg-xmltv            (local data)
                       │
                 apps/iptv/app                       (screens and logic, shared)
                       │  one player API (player-core)
        ┌──────────────┴───────────────┐
   player-web                     player-native
   <video>, hls.js, Shaka,        Media3 (Android), libmpv (iPhone)
   mpegts.js
```

- **What to watch and where it plays from are separate.** Public lists give cards; the sources are searched for the title only
  when it is needed. A new kind of source is a new package on `source-core`, not a change to the screens.
- **The packages never know the app.** `player-core` has no dependencies, no DOM and no platform branches.
- **Each build lists its own parts.** `#app-plugins/*`, `#monktv-preset` (web, TV) and `#native-engine` (native) choose them in
  `apps/iptv/web/targets` and `apps/iptv/native/targets`. `pnpm test:preset-contents` fails when a web or TV build contains
  something that it must not.
- **Platform differences are separate files**, next to each other: `x.ts`, `x.native.ts`, `x.tizen.ts`, `x.webos.ts`.
- On the web and TVs, downloads, parsing and the catalog run in a worker (`data/worker-main.ts`), so big lists do not block
  the screens. Screens talk to it through `DataClient`. The native apps have no worker: the same code runs beside the screens
  and gives them time between its steps (`data/host.native.ts`).

## The layers of the app

Inside `apps/iptv/app/src`, imports only go **down**. `pnpm lint:arch` (also in CI) fails otherwise; the rules are in
[.dependency-cruiser.mjs](../.dependency-cruiser.mjs).

| Layer | Folders | What it holds |
|---|---|---|
| Shell | `shell/` | Starts the services, opens the screens |
| Screens | `screens/<name>/` | One folder per screen. **A screen never imports another screen** |
| Features | `features/` | What several screens share: live channels, library, catalog grid, title buttons, PIN, settings forms |
| Services | `data/` `player/` `content/` `addons/` `settings/` `platform/` `focus/` `nav/` `hooks/` `ui/` | Data, playback, preferences, remote keys, shared components |
| Helpers | `lib/` | Text, time. Needs nothing but the contracts |
| Contracts | `contracts/` | The types that the layers agree on |

`App.tsx` and `main.tsx` put the parts together, and `services.tsx` hands the services to the screens. `testing/`,
`integration/`, `*.test.*` and `testkit.*` are tests: they may import anything and are never shipped. `integration/` tests
several real screens together, with the real shell.

**Where does new code go?** Used by one screen: in that screen's folder. By two: in `features/`. Not about a screen at all: in a
service or in `lib/`.

## One stream

This rule comes first. Many providers count connections, and one too many can disconnect someone else on the account.

1. **At most one stream is open, whatever the account allows.** The old one is really closed first: its requests are
   cancelled, and that is awaited.
2. **Then the new one opens at once.** There is no fixed wait between two streams. A panel may go on counting a closed stream
   for some seconds: nothing in the app can change that, so it may refuse the next one. The app says so.
3. **Nothing opens while the app is hidden.** Retries are few and limited.
4. **Only the newest action counts.** An older press that is still reading what to play never opens a stream.

All of it is decided in **one place**, `player/controller.ts`. It is long on purpose: do not spread what opens and closes
streams over several files. Parts that do not decide that are separate (`limits.ts`, `seek.ts`). Each platform closes for real in
its own way:

| Platform | How a stream is closed |
|---|---|
| Web, Tizen, webOS | `player-web`, with its own mpegts.js loader whose `abort()` always aborts |
| Android | `modules/stream-connections`: nothing is sent until the calls before it are cancelled |
| iPhone | `modules/mpv-player`: nothing opens until every older player has closed. Film seeks close, then open. mpv opens HLS by itself |

After a change to the controller, a player package or a native module, run the strict tests ([CONTRIBUTING.md](../CONTRIBUTING.md)).
After an update of react-native-video, Media3 or MPVKit, count the requests again
([apps/iptv/native/README.md](../apps/iptv/native/README.md)).

## Other rules

- **Names.** The app is called MonkTV and the packages `@monktv/*`. The app ids (`dev.tuo.*`, and those of Tizen and webOS) and the
  names of saved data (`tuo-catalog`, `tuo:`, `tuo.sources` and the like) keep the old name on purpose. With other ids, phones and
  TVs would install it as a second app, without the user's lists; with other data names, an installed app would lose them. The ids
  must be settled before the first public release.
- **Existing libraries, used as documented.** No patches, no forks, no conversion, no server or proxy of our own. When a
  platform cannot do something, the app says so.
- **Private data stays on the device.** Links and passwords are never in logs or errors. Secrets are write-only for the
  screens. Metadata services get no provider credentials.
- **Performance on slow TVs.** `pnpm size` limits what a build weighs, and `pnpm es-check` keeps the code readable for
  Chromium 68. Screens get row numbers from the catalog, never big lists of objects.
- **Two languages.** Each `strings.ts` has Italian and English, with the same keys.
