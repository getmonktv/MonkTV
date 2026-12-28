# @monktv/web

The Vite shell: mounts [@monktv/app](../../packages/app/README.md) into a page ([src/main.tsx](src/main.tsx)) and builds
it once per target, each with only its own code (`vite build --mode <target>` picks the packages' export condition):

| Mode      | Output         | Runs on                                                                                 |
| --------- | -------------- | --------------------------------------------------------------------------------------- |
| `web`     | `dist/web`     | Current browsers (ES modules); over `http://` for IPTV (https pages block http streams) |
| `tizen`   | `dist/tizen`   | Samsung TVs, from `file://` (classic scripts for Chromium 68, ES2017)                   |
| `webos`   | `dist/webos`   | LG TVs, from `file://`, down to webOS 3 (Chromium 38: ES5, unminified)                  |
| `vidaa`   | `dist/vidaa`   | Hisense TVs: served over `http://` on the user's network, never by us                   |
| `desktop` | `dist/desktop` | The page inside the [desktop app](../desktop/README.md)                                 |

Every build also emits the sync worker (`assets/sync-worker-<hash>.js`, from [src/sync-worker.ts](src/sync-worker.ts)):
each source's sync runs there, off the page, on `@monktv/platform/worker` (no DOM). It is a classic script, lowered on
TVs as the page is (webOS: ES5 by Babel; Tizen, VIDAA: ES2017) with its own polyfills in front (core-js modules its code
needs, and on webOS AbortController and fetch). The dev server does not use it. The `web` build also has a service
worker (`sw.js`, from [src/service-worker.ts](src/service-worker.ts)): the page opens with no network, for what was
downloaded; it keeps the build's own files only. Each target's manifest and icons are
in [targets/](targets). Every build loads Allo's four static WOFF2
([packages/app/fonts/allo.css](../../packages/app/fonts/allo.css)) and ships its licence (`licenses/OFL.txt`).

## Develop

```sh
pnpm dev                                  # the web build on the Vite dev server
pnpm --filter @monktv/web serve:vidaa     # the built VIDAA files on the network (after build:vidaa), and the
                                          # relay of VIDAA's "Type on your phone" (vite.config.ts)
```

Under the dev server and in the e2e tests' build (`__MONKTV_DEV_LOOK__`, never in a shipped build):
`?look=apple|apple-glass|material` draws a phone's chrome, `?phone=1` stands in for Android TV's "Type on your phone".

## Build and package

```sh
pnpm build                                          # every mode (also part of pnpm check)
pnpm --filter @monktv/web build:tizen               # one mode
pnpm --filter @monktv/web package:tizen <out.wgt>   # signed Tizen package: scripts/wgt.sh
pnpm --filter @monktv/web package:webos <out.ipk>   # webOS package: scripts/ipk.sh
```

[scripts/wgt.sh](scripts/wgt.sh) needs the Tizen CLI and a Samsung certificate profile; [scripts/ipk.sh](scripts/ipk.sh)
the webOS CLI (`ares-package`). Both check the build's contents and syntax first.

## Environment

The repo-root `.env.local` (never committed, never printed): `MONKTV_TMDB_KEY` (without it: Cinemeta), and for the
web build `MONKTV_APP_URL_DESKTOP` / `_IOS` / `_ANDROID` (the "Use the MonkTV app" link). [vite.config.ts](vite.config.ts)
inlines them.

## Tests

```sh
pnpm e2e           # the app like a user (Chromium, keys and taps) against the mocks
pnpm e2e:iphone    # @phone tests in WebKit
pnpm e2e:vidaa     # VIDAA's user agent and key codes
pnpm perf          # the webOS build at CPU throttle (takes minutes)
node scripts/old-engines.ts 38   # the webOS build in Chromium 38, 53 or 68 (Docker)
pnpm showcase      # the README's screenshots and clips into docs/media/ (needs ffmpeg and libwebp)
```

Run `pnpm fixtures` once first; in a worktree outside the main checkout set
`MONKTV_TEST_STREAMS=<main checkout>/test-streams`, and move the ports when another run is going (`MONKTV_E2E_PORT`).
More in [docs/architecture.md](../../docs/architecture.md#tooling-and-tests); per-TV conventions in
[docs/platforms.md](../../docs/platforms.md).

## A Samsung TV

Tizen Studio's `web-cli` installer, then `package-manager-cli.bin install Certificate-Manager cert-add-on
TV-SAMSUNG-Extension-Tools` (on Apple silicon install Rosetta first: `sdb` and the bundled JDK are x86_64). On the set:
Apps, 12345, Developer mode on with the computer's IP, restart. `sdb connect <tv>`; in Certificate Manager make a
Samsung TV profile (a Samsung account login, the set's DUID read over sdb); `PROFILE=<name> scripts/wgt.sh <out.wgt>`,
then `tizen install -n <out.wgt> -t <model>`. `sdb shell 0 debug tdbwA5e0UT.MonkTV` prints the inspector's port (forward
it with `sdb forward`). The set takes no screenshots: look at the TV.
