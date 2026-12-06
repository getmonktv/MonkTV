# MonkTV

One media app for movies, series and live TV on phones, tablets, TVs and the web, from one codebase. Posters, lists
and details come from public catalogs (TMDB or Cinemeta); playback comes from the user's own sources (Xtream, M3U,
Stalker, Jellyfin, Stremio add-ons), tried in the order the user sets, with never more than one IPTV stream open.

Read [CLAUDE.md](CLAUDE.md) (rules), [docs/architecture.md](docs/architecture.md) (layout and mechanisms),
[docs/design.md](docs/design.md) (UI), [docs/handoff.md](docs/handoff.md) (state, building, traps) and
[docs/decisions.md](docs/decisions.md) (product decisions and plans).

```sh
pnpm install
pnpm fixtures         # test media into test-streams/ (needs ffmpeg)
pnpm dev              # web app on the Vite dev server
pnpm check            # types, lint, unit tests, every web/TV build with es-check and its contents, side by side
pnpm e2e              # user-like browser tests against the IPTV mock (first: pnpm exec playwright install chromium)
```

Also: `pnpm e2e:player` (one-connection tests of the web engines), `pnpm perf` (slow-TV scrolling, takes minutes),
`pnpm mock` (IPTV mock server), `pnpm native:export` (Android, iOS and Android TV bundles, always without the TMDB key), `pnpm format`. Android APK and iOS IPA: `apps/native/scripts/`.
A bundled TMDB key goes in `.env.local` as `MONKTV_TMDB_KEY` (never committed); without it the web app uses Cinemeta
(English only, no cast photos). Native builds read the same file on the Mac that bundles: copy it there before
`prebuild:ios` or Xcode. Without it Metro stops (`expo start`, `ipa.sh`, `apk.sh`, and the bundle step of Release builds:
Xcode's Archive, Gradle's assembleRelease; a Debug run in Xcode bundles nothing, so there `expo start` stops);
`NO_TMDB=1` builds on Cinemeta on purpose.
