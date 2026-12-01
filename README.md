# MonkTV

Universal media player for movies, series and live TV: one codebase, every device.

Read [CLAUDE.md](CLAUDE.md) (rules), then [docs/handoff.md](docs/handoff.md) (current state and known traps).

```sh
pnpm install && pnpm build   # rebuild after changes in packages/
pnpm fixtures                # test videos, needs ffmpeg
pnpm iptv:build              # web, Tizen, webOS
pnpm iptv:mock               # fake provider, port 4100
pnpm check                   # build, lint, types, unit tests, web and TV bundles
pnpm iptv:e2e                # browsers (first: pnpm exec playwright install)
pnpm iptv:e2e:connections    # one-connection rule, ~27 min
```

Android and iPhone: `scripts/` (builds) and `device-tests/` (emulators) in `apps/iptv/native`. Each script's header explains its
use. Touch tests need `pnpm fixtures:media` (~1 GB).
