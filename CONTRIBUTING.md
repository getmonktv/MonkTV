# Contributing

Thanks for helping. MonkTV is in alpha and some platforms have never run on a real device (the README's table lists
them). Read [AGENTS.md](AGENTS.md) first: it holds the rules every change follows. Small, focused pull requests are the
easiest to review.

## Before you start

- **Bugs**: open an issue with the template. Say the device, the build and the source kind (Xtream, M3U, Stalker,
  Jellyfin, Stremio add-on), never the source itself.
- **Features**: open an issue first. MonkTV keeps screens and settings to a minimum, so new ones are discussed before
  anyone builds them.
- **Security**: never in a public issue. See [SECURITY.md](SECURITY.md).

## Rules

The full rules (also read by coding assistants) are in [CLAUDE.md](CLAUDE.md). These are the ones most often broken:

- **One IPTV connection, always.** Never open a second stream while one is open, never preload or probe a stream, and
  close the old one (cancel its requests and wait for that) before opening the next. No fixed waits.
- **No server or proxy of ours**, no transcoding or remuxing. If a platform cannot play something, the app says why.
- **Credentials and links stay on the device**: never in logs, errors, issues, commits, screenshots or metadata
  requests.
- **One codebase.** Platform differences live in packages behind a common API; the app never knows which
  implementation it runs on, and each build contains only its platform's code.
- **TypeScript only**, configs and scripts included; lean on inferred types.

## Set up

You need Node 26+ and pnpm (`corepack enable` gives you the right version), and ffmpeg for the test media.

```sh
pnpm install
pnpm fixtures   # test media into test-streams/ (needs ffmpeg)
pnpm dev        # the web app on the Vite dev server
```

Without a TMDB key the web app uses Cinemeta (English only). To use TMDB, put your own key in `.env.local` as
`MONKTV_TMDB_KEY`; it is gitignored and must never be committed. Native, desktop and TV builds: each
app's README under [apps/](apps).

## Find your way

- [docs/architecture.md](docs/architecture.md): where code lives, how a platform is picked, and the known pitfalls.
  Read it before changing a package, the player or a source.
- Each package (`packages/*`, `apps/*`) has a README with its API.
- UI: [docs/design.md](docs/design.md) (how every screen looks), [docs/motion.md](docs/motion.md) (how it moves),
  [docs/platforms.md](docs/platforms.md) (each ecosystem's conventions: back, focus, long press, safe areas).
- Words on screen live in a `strings.ts` beside the screen that shows them, in English and Italian. A new string needs
  both.

## Check your change

```sh
pnpm check      # types, lint, formatting, unit tests, every web and TV build
pnpm e2e        # user-like browser tests against the mock servers (first: pnpm exec playwright install chromium)
pnpm format     # formats the files
```

Tests are silent and use the mock servers in `tests/`; they never touch a real account. For a UI change, test it like
a user (touch on a phone size, arrow keys at 1920×1080 for a TV) in the light and the dark theme, and attach
screenshots to the pull request. A passing test does not prove that a video is visible: look at it.

## Pull requests

- One change per pull request, in small commits. Each commit passes `pnpm check` and updates the docs it makes stale.
- The commit message says what changed and why, in plain English.
- Fix the cause in the layer it belongs to, not a workaround above it.
- Describe what MonkTV does without comparing it to other apps.

By opening a pull request you agree that your contribution is licensed under the [MPL-2.0](LICENSE), the project's
licence. The MonkTV name and logo are not part of that licence: see [TRADEMARKS.md](TRADEMARKS.md).

## Testing traps

- Run `pnpm fixtures` before browser tests: without `test-streams/` the IPTV mock answers 503 for media. A worktree uses
  the main checkout's through `tests/test-streams.ts`.
- A Mac that sleeps during a test invalidates it. A killed run can keep its Vite port: kill it or move the ports
  (`MONKTV_E2E_PORT`, `MONKTV_PERF_PORT`, `MONKTV_PERF_WEB_PORT`, `MONKTV_PERF_FRONT_PORT`).
