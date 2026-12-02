# MonkTV

One media app for movies, series and live TV on phones, tablets, TVs and the web, from one codebase. Posters, lists
and details come from public catalogs (TMDB or Cinemeta); playback comes from the user's own sources (Xtream, M3U,
Stalker, Jellyfin, Stremio add-ons), tried in the order the user sets, with never more than one IPTV stream open.

Read [CLAUDE.md](CLAUDE.md) (rules), [docs/architecture.md](docs/architecture.md) (layout and contracts) and
[docs/handoff.md](docs/handoff.md) (current state, traps, open decisions).

```sh
pnpm install
pnpm fixtures         # test media into test-streams/ (needs ffmpeg)
pnpm dev              # web app on the Vite dev server
pnpm check            # types, lint, unit tests, web/Tizen/webOS builds and their contents
pnpm e2e              # user-like browser tests against the IPTV mock (first: pnpm exec playwright install chromium)
```

Also: `pnpm e2e:player` (one-connection tests of the web engines), `pnpm perf` (slow-TV scrolling, takes minutes),
`pnpm mock` (IPTV mock server), `pnpm native:export` (Android and iOS bundles), `pnpm format`. Android APK and iOS IPA: `apps/native/scripts/`.
A bundled TMDB key goes in `.env.local` as `MONKTV_TMDB_KEY` (never committed); without it the app uses Cinemeta
(English only, no cast photos). Native builds read the same file on the Mac that bundles: copy it there before
`prebuild:ios` or Xcode. Without it Metro warns, and `ipa.sh`/`apk.sh` stop unless `NO_TMDB=1`.
