# MonkTV rules

Only these rules are fixed. Code, architecture, libraries, tools and UI can all be replaced.

## Product

- One app for every device: phones, tablets, TVs, web, desktop. Support as many formats as possible.
- One codebase. Platform differences live in packages behind a common API; the app does not know which implementation it uses.
  Each build contains only what its platform needs.
- Content is separate from sources, as in ARVIO: posters, lists and details come from public catalogs (TMDB, Cinemeta, MDBList).
- Users order their sources. Play tries them in that order, one at a time. The title page lets users pick any source found.
- As little setup as possible. The UX follows ARVIO closely ([github.com/ProdigyV21/ARVIO](https://github.com/ProdigyV21/ARVIO),
  Kotlin: read its code before designing): its sections, layouts, behaviour and minimalism, reproduced in our code without
  its name or logo. Better than ARVIO is welcome; extras that stray from it are not. Every screen follows `docs/design.md`
  and moves as `docs/motion.md` says.
- Every option exists on every device, adapted to it. Essential features are free in every build.
- Scrolling must be fast, even on slow TVs.

## One IPTV connection, always

**Never open more than one stream at a time**, whatever the account allows. Accounts are shared: an extra stream can kick someone off.

1. Really close the old stream (cancel its requests and wait for that), then open the new one at once. **No fixed waits.**
2. This covers zapping, seeking, previews, source changes, retries, errors, background and multiple tabs.
3. Never preload or probe streams.
4. If the server still counts the old stream and refuses the new one, tell the user. Never work around the limit.

## Constraints

- No server or proxy of ours. No transcoding or remuxing. If a platform cannot play something, say why.
- Credentials and links stay on the device: never in logs, errors, commits or metadata requests. Never commit API keys.

## How to work

- Fix the cause in the right layer, even if everything above it must change. No temporary patches.
- Keep it simple: fewer files, less code, popular maintained libraries.
- TypeScript only: no .js/.mjs/.cjs files; configs and scripts too; lean on inferred types.
- Before big decisions, check how ARVIO, Stremio, Nuvio, TiviMate, Jellyfin and Swiftfin do it. Measure tools before
  choosing them: they must work for every build.
- Test like a user, with touch or a remote, and **look at the screenshots**. Passing tests do not prove that video is visible.
- Tests are silent and use the mock servers. A real account only with its owner's permission and 0 active connections.
- Emulators are not real devices. Never report something as working if it was not tested.
- Work on `main`, in separate commits. Keep the docs short, current and in English; update them in the same commit.

## Docs

- `docs/architecture.md`: where code lives, how platforms are picked, the mechanisms and the traps. Read before changing
  a package, the player or a source.
- `docs/design.md`: how every screen looks and behaves (the Ink & seal look, the mark and its moods, components).
  Read before any UI change. `docs/design/ink.html` is its visual spec, `docs/design/mark/` the mark's files.
- `docs/motion.md`: how everything moves, per platform, with its budgets. Read before any animation.
- `docs/platforms.md`: each ecosystem's own conventions (iOS, Android, Apple TV, Android TV, Fire TV, Tizen, webOS,
  VIDAA, desktop, web: back, exit, long press and menus, haptics, focus, safe areas). Read before any interaction
  change; research a new question once and add the answer there.
- `docs/handoff.md`: what each platform has verified, what was never run on a device, how to build, open decisions.
- Each package (`packages/*`, `apps/*`) has a `README.md` with its API and usage; its code examples are copies of its
  `examples/` files, which `pnpm check` compiles. Update it in the same commit as the API.
- `docs/decisions.md`: the owners' product decisions and plans for later (monetization, account, GitHub). Read before
  proposing anything about pricing, servers or distribution; add every new decision there.
