# MonkTV rules

Only these rules are fixed. Code, architecture, libraries, tools and UI can all be replaced.

## Product

- One app for every device: phones, tablets, TVs, web, desktop. Support as many formats as possible.
- One codebase. Platform differences live in packages behind a common API; the app does not know which implementation it uses.
  Each build contains only what its platform needs.
- Content is separate from sources, as in ARVIO: posters, lists and details come from public catalogs (TMDB, Cinemeta, MDBList).
- Users order their sources. Play tries them in that order, one at a time. The title page lets users pick any source found.
- As little setup as possible. The UX follows ARVIO closely: its sections, layouts, behaviour and minimalism,
  reproduced in our code without its name or logo. Better than ARVIO is welcome; extras that stray from it are not.
  Every screen follows `docs/design.md`.
- Scrolling must be fast, even on slow TVs.

## One IPTV connection, always

**Never open more than one stream at a time**, whatever the account allows. Accounts are shared: an extra stream can kick someone off.

1. Really close the old stream (cancel its requests and wait for that), then open the new one at once. **No fixed waits.**
2. This covers zapping, seeking, previews, source changes, retries, errors, background and multiple tabs.
3. Never preload or probe streams.
4. If the server still counts the old stream and refuses the new one, tell the user. Never work around the limit.

## Constraints

- No server or proxy of ours. No transcoding or remuxing. If a platform cannot play something, say so.
- Credentials and links stay on the device: never in logs, errors, commits or metadata requests. Never commit API keys.

## How to work

- Fix the cause in the right layer, even if everything above it must change. No temporary patches.
- Keep it simple: fewer files, less code, popular maintained libraries.
- Measure tools before choosing them (Node, Bun, Vite+, linters, formatters). They must work for every build.
- Before big decisions, check how ARVIO, Stremio, Nuvio, TiviMate, Jellyfin and Swiftfin do it.
- Test like a user, with touch or a remote, and **look at the screenshots**. Passing tests do not prove that video is visible.
- Tests must be silent and use the mock servers. Use a real account only with its owner's permission and 0 active connections.
- Emulators are not real devices. Never report something as working if it was not tested.
- Work on `main`. Keep these docs short, current and in English.
