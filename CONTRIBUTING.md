# Contributing

Read [docs/architecture.md](docs/architecture.md) first, above all **"One stream"**.

## Never commit

Provider links, usernames, passwords, API keys, device ids, signing files, or pictures and logs from a real account. This is
also true for a private repository: everyone who is invited can read its whole history. Use the mock servers in `tests/`.
If it happens, change the password or key at once; deleting the file is not enough.

## Workflow

`main` must always work. Make small commits that each pass the checks, with a message that says what changed and why. For a
bigger change, or one that touches playback, open a pull request so that someone else reads it.

| Before you push | |
|---|---|
| Always | `pnpm check` and, after it, `pnpm typecheck` and `pnpm lint:app` |
| Screens, data, web or TV builds | `MONKTV_E2E_REBUILD=1 pnpm iptv:e2e` (about 3 minutes) |
| **Anything that opens or closes a stream** | `pnpm iptv:e2e:connections` (about 25 minutes; on GitHub: Actions → "Slow tests (manual)") |
| Android or iPhone | The tests in `apps/iptv/native/device-tests`, with the pictures looked at |

Run `pnpm build` after a change in `packages/`: the apps read its `dist/`. All tests, also `pnpm check`, need the videos of
`pnpm fixtures` (ffmpeg, once); the browser tests also need `pnpm exec playwright install`. The iPhone and Android tests use bigger videos: `pnpm fixtures:media` (about 1 GB).

## Tests

- A bug fix starts with a test that fails because of the bug.
- **Request counts do not show what a person sees.** Test playback with real touches or remote keys in the normal app, and look
  at the pictures: a running clock is no proof of a picture.
- Tests make no sound, never use a real provider by default, and never open two streams.
- Say what was not tested (which device, which format) in the commit or pull request and, if it matters, in
  [docs/decisions.md](docs/decisions.md).

## Code

- TypeScript, strict. Comments say **why**, in plain English. A name that explains itself needs no comment.
- `pnpm lint:arch` checks the layers. If it stops you, move the shared part down instead of adding an exception.
- **A new dependency** needs a reason, a maintained library, an exact version that is at least two weeks old, and a place in
  only the builds that need it. Do not approve the "skills" that pnpm offers when it installs.
- Text on screen goes in `strings.ts`, in Italian and English.
