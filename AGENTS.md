# MonkTV

Guide for anyone, person or agent, changing this repository. Only the rules below are fixed: code, architecture,
libraries, tools and UI can all be replaced when something better comes along.

## What MonkTV is

- **One app for every device**: phones, tablets, TVs, web and desktop, from one codebase. Platform differences live in
  packages behind a common API; the app does not know which implementation it uses, and each build contains only what
  its platform needs.
- **Content is separate from sources.** Posters, lists and details come from public catalogs (TMDB, Cinemeta,
  MDBList); streams come from the user's own sources (Xtream, M3U, Stalker, Jellyfin, Emby, Plex, Stremio add-ons). Users order
  their sources; Play tries them in that order, one at a time, and the title page lets them pick any source found.
- **Minimal.** As little setup as possible, few sections, few options, nothing that strays from watching. Every screen
  follows `docs/design.md` and moves as `docs/motion.md` says. Scrolling stays fast, even on slow TVs.
- **Free and private.** Every essential feature is free in every build. Sources, passwords and links stay on the device.

## The pillars

1. **Each device plays with its own native player**: AVPlayer on Apple devices, Media3 on Android, AVPlay on Samsung,
   LG's pipeline on webOS, Amazon's player on Fire TV, `<video>` in a browser. Another engine (mpv, hls.js, mpegts.js)
   is used only where it plays more, or plays the same while keeping the one-connection rule, which the native one
   cannot.
2. **One IPTV connection, always.** Never open more than one stream at a time, whatever the account allows: providers
   count every open stream, and an extra one can stop playback on another device.
   - Really close the old stream (cancel its requests and wait for that), then open the new one at once. No fixed
     waits.
   - This covers zapping, seeking, previews, source changes, retries, errors, the background and multiple tabs.
   - Never preload or probe a stream.
   - If the server still counts the old stream and refuses the new one, tell the user. Never work around the limit.
3. **Every feature wherever the device can do it**, with native code where a library hides it. A control is hidden
   only where the device truly cannot, and the reason is written down (`docs/platforms.md`).
4. **One look on every device.** Shared code that every platform depends on, not one variant per platform: subtitles,
   for example, are drawn by the app from the text each player hands over.
5. **No server or proxy of ours.** No relay, transcoding or remuxing. When a platform cannot play something, the app
   says why instead of "unsupported".
6. **Credentials stay on the device**: never in logs, errors, commits or catalog requests. Never commit API keys.

## How to work

- Fix the cause in the right layer, even if everything above it must change. No temporary patches.
- Keep it simple: fewer files, less code, popular maintained libraries. Write code a person would write: clear names,
  short comments that say why, no repetition.
- TypeScript only: no `.js`, `.mjs` or `.cjs` files, configs and scripts included; lean on inferred types.
- Before a big decision, research how mature media software and each platform's guidelines solve it, and measure tools
  before choosing them: they must work for every build. Write what you learn in the docs once.
- Describe MonkTV on its own terms: never name another app as a model, in code, docs, tests or commits.
- Test like a user, with touch or a remote, and look at the screenshots: passing tests do not prove a video is
  visible. Tests are silent and use the mock servers (`pnpm mock`); a real account only with its owner's permission and
  no other stream open. An emulator is not a device: never report something as working that was not tried.
- Work on `main` in small commits. Keep the docs short, current and in English, and update them in the same commit.

## Docs

- `docs/product.md`: what the app does for its users, screen by screen, and why. Read before changing a feature.
- `docs/architecture.md`: where code lives, how platforms are picked, the mechanisms and the traps. Read before
  changing a package, the player or a source.
- `docs/platforms.md`: each ecosystem's conventions and limits (iOS, Android, Apple TV, Android TV, Fire TV, Tizen,
  webOS, VIDAA, desktop, web), and what each player can and cannot do. Research a question once and add the answer.
- `docs/design.md` (with `docs/design/ink.html` and `docs/design/mark/`): how every screen looks and behaves.
- `docs/motion.md`: how everything moves, per platform, with its budgets.
- `docs/store.md`: the store listings' text, the notes for reviewers, the screenshots and what each store still needs.
- Each package (`packages/*`, `apps/*`) has a `README.md` with its API and how to build it; its code examples are
  copies of its `examples/` files, which `pnpm check` compiles.
- `pnpm check` runs everything a commit needs: format, lint, types, unit tests and each build's contents.
