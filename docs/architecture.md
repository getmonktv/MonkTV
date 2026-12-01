# Architecture

## Layout

```
apps/web           Vite shell: web, Tizen, webOS (VIDAA later).
apps/native        Expo shell: Android phone/tablet/TV, iPhone/iPad (tvOS later).
packages/app       Shared screens and state. React + React Native primitives (react-native-web on web/TV).
packages/player    The only way to play. Owns the one-connection rule. Web and native engines behind one API.
packages/sources   One Source interface: Xtream, M3U, Stalker, Jellyfin, Stremio add-ons. Credentials, indexes, XMLTV.
packages/catalog   Public catalogs: TMDB (bundled key, user override) or Cinemeta (no key).
packages/platform  Keys, lifecycle, network, keep-awake, storage (kv + secrets), fetch, locale. One entry per target.
```

Each package's `src/types.ts` is its contract. Packages are consumed as TypeScript source (no prebuild).

## Platform selection

Only by **package export conditions**, never by runtime checks on the platform or on a source kind:

- `package.json` `exports` lists target keys before `default`, with no `browser` key:
  `{ "tizen": …, "webos": …, "react-native": …, "web": …, "default": … }`. `default` is Node (tests): memory storage.
- Vite: `resolve.conditions: [mode, ...defaultClientConditions]`, one build per mode.
- Metro: package exports are on; `.android`/`.ios` suffixes apply to relative imports inside the native entry.
- TypeScript: one tsconfig per condition set (`customConditions`); every entry ends with `satisfies <Contract>`.

## Flow

- **Content** comes from `catalog`. Home is the first screen and works with no source. There is no onboarding.
- **Sources** are one ordered list (`SourceEntry[]` in kv); the app never sees a credential. Adding never fetches a
  link that may be a stream: one that does not look like a list is asked about first (`needs: ['playlist']`). A
  source is edited in place (`addSource(…, replaceId)`, same id, so user state stays), renamed by the app, synced
  again on demand, and its row shows why its last sync failed and its account (`Source.account()`: end date, streams
  allowed). Playlists and panels take a guide link of the user's (`SourceInput.epg`, `Source.setGuide`). The title page calls
  `findAll` and shows every candidate grouped by source in user order. Play walks the sure, supported candidates in user
  order, one `playback.open` each: after `not-found` or `unsupported` try the next candidate, after `network` skip to the
  next source, stop on `refused`, `busy`, `offline` or superseded and tell the user.
- **Titles that no catalog knows** (home videos, provider-only series) are not shown.
- **User state** (progress, watched, favourites, last used `{sourceId, key, group}`) is owned by the app, keyed by
  title or episode (`tmdb:movie:603`, `tmdb:tv:1399:2:5`) or channel (`live:<source>:<channel>`), and keeps a small
  title snapshot so Home renders without catalog requests.
- **Next episode**: catalog seasons and episodes, then `findAll` for the next one, preferring the last source and group.
- **Adult content** is hidden unless the user shows it (behind an optional PIN, locked again at every start): Xtream
  and Stalker flags, playlist groups or channels named so (`m3u/parse.ts` ADULT_RE), and Stremio add-ons whose
  manifest says so (`Source.adult()`, left out of `sources.enabled()`).
- **Live**: channels from every enabled source that has them; the guide from `source.guide()`. CH± presses are coalesced
  by the app into one open after the key rests. Catch-up is a new open, not a seek.
- **Sync** runs in-thread with streaming parsers that yield, on every platform, only while nothing plays.

## One connection

`playback.open(resolve)` is the only way to open a stream. Its rules are in `packages/player/src/types.ts`. In short:
close and confirm before opening, newest call wins, refusals are never retried, engines never retry by themselves,
nothing probes or preloads, hidden means closed, a live drop reopens only after a real offline → online change.
Xtream checks that the account is not full inside `stream()`, which runs after the old stream is closed: a full
account is refused whoever holds the connection (a panel counts a closed stream for seconds, and nothing tells ours
from someone else's), and the user is told. A refusal by a `Source.limited` source (IPTV) says the account may be in
use; others say the server refused the file. Subtitle files of a stream (`Stream.subtitles`, Stremio) are fetched
only when selected and are not streams. "No transcoding or remuxing" means no server does it: hls.js and mpegts.js
repackage TS for MSE inside the browser, which is how a browser plays TS at all.

## App

`packages/app/src`: `ui/` (tokens, Focusable, Button, IconButton, Chip, Card, Poster, Row, PosterGrid, FocusList, Line,
TextField, Sheet, Toast, Facts, HeroArt, EmptyState), `nav/` (stack, Back ladder, `useBack`/`useKey`), `i18n/` (`useStrings({ en, it })`),
`state/` (settings, sources, user), `play/` (the only caller of `playback.open`), `shell/` (root, menu, routes, screen
contract, video box), `screens/<id>/` (one folder per screen). A piece two screens need lives in `ui/`.

- A screen module default-exports `(props: ScreenProps) => ReactElement` (`shell/screen.ts`): `params`, `saved` and
  `save(state)` (restore state lives in the nav entry). Only the top screen is mounted; its box starts after the rail.
- Focus is norigin everywhere. Screen keys go through `platform.onKey` (newest first, before norigin); the shell's Back
  ladder is the oldest handler: pop, then the menu, then the exit prompt. Lists and rows move by position (norigin
  `nextFocusResolver`, no geometry search). Key rest (`ui/keyRest.ts`, fed by `platform.watchKeys`, which sees every
  key and repeat) is 120 ms without a key; an image gets a new source only at rest, and Home mounts the rows beyond
  the view only once it rests.
- Shells call `configure({ tmdbKey, fontFamily, cssTransitions })` before mounting `App`.
- The one VideoSurface fills the screen under a screen with video; a screen can name a box for it instead
  (`useVideoBox`, Live's preview).
- `pnpm e2e`: user-like Playwright tests of the web build (keys at 1920×1080, taps at 390×844), offline against
  `tests/iptv-mock` (panel, playlists, streams, TMDB and Cinemeta answers), `tests/stremio-mock` and
  `tests/jellyfin-mock`: every kind of source added by hand and played (Stalker only in unit tests).
- `pnpm perf`: the webOS build (Chrome/68 user agent: slow TV) at CPU throttle 1×, 6×, 20× against the mock at scale
  `user`: key → second frame p90 (budgets 50 ms at 1×, 100 ms at 6×), mounted cells, image requests during a held key,
  warm start. Not part of `pnpm e2e` or `pnpm check`.

## Web targets

Serve the web build over `http://` for IPTV: https pages block http panels and streams. On http:// and Chromium 68
there are no Web Locks, Wake Lock, `crypto.subtle`, `crypto.randomUUID`, `AbortSignal.any` or `AbortSignal.timeout`.
TV builds run from `file://` (classic scripts, no `crossorigin`). Tizen must load `$WEBAPIS/webapis/webapis.js`.
On the web the browser's Back is the app's Back (one history entry kept in front); it leaves only from the exit prompt.
Packages: `pnpm --filter @monktv/web package:tizen <out.wgt>` (Tizen CLI and a Samsung certificate profile) and
`package:webos <out.ipk>` (`ares-package`).

## Tooling

Node 26 LTS, pnpm, Vite 8, Vitest, TypeScript, oxlint, oxfmt. Measured on this repo on 2026-12-01 and rejected for now:
Bun (1.5 does not exist; `bun --bun vitest` changed a test result) and Vite+ (pins older Vite/Rolldown/oxlint, broke the
build-contents check, wrote an invalid lint config).
Lint: oxlint, correctness rules plus import boundaries (`.oxlintrc.json`): `packages/app` imports only package roots and
`/types`, no engines or renderers; `packages/catalog` never imports `@monktv/sources`. Format: oxfmt (`.oxfmtrc.json`).
The Chromium 68 gate is es-check on the TV builds.
