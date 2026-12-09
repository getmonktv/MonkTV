# @monktv/vega

The React Native for Vega shell: Fire TV on Vega OS. [main.ts](main.ts) configures
[@monktv/app](../../packages/app/README.md) and registers it; [index.js](index.js) loads [polyfills.ts](polyfills.ts)
first, as the Vega CLI bundles only `index.js`. It runs Amazon's React Native 0.83: [metro.config.ts](metro.config.ts)
resolves the packages' `vega` entries, React Native as `@amazon-devices/react-native-kepler`, Amazon's ports of svg and
safe-area, and `.kepler.tsx` files. Storage is Amazon's AsyncStorage, the player the native engine over
`react-native-w3cmedia` (no request headers: Stalker fails as unsupported). [manifest.toml](manifest.toml) declares
the app (its id is still a placeholder) and must allow cleartext.

## Develop and build

```sh
pnpm --filter @monktv/vega start            # Metro
pnpm vega:bundle                            # the JS bundle only, into dist/
pnpm --filter @monktv/vega build            # release .vpkg for aarch64 and armv7: scripts/vpkg.sh [out dir]
vega run-app .build/monktv_aarch64.vpkg     # install and run (wipes data; vega device install-app -p keeps it)
```

[scripts/vpkg.sh](scripts/vpkg.sh) needs the Vega SDK (`vega` on PATH or in `~/vega/bin`; how to install it:
[docs/handoff.md](../../docs/handoff.md#building)) and checks that the bundle holds only Vega's engine. The Vega
Virtual Device reaches the Mac at `10.0.2.2`.

## Environment

`MONKTV_TMDB_KEY` in the repo-root `.env.local`, or in the environment (never committed, never printed), read by the
repo's [scripts/tmdb-key.ts](../../scripts/tmdb-key.ts), which apps/native shares. Without it `build` stops
(`NO_TMDB=1` builds on Cinemeta on purpose) and Metro alone warns and builds on Cinemeta.
[babel.config.ts](babel.config.ts) inlines it and nothing else from the environment.

## Docs

Fire TV's conventions: [docs/platforms.md](../../docs/platforms.md) (Fire TV / Vega OS). What was verified, and on
what: [docs/handoff.md](../../docs/handoff.md).
