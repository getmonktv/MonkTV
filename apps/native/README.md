# @monktv/native

The Expo shell: one app for iPhone, iPad, Android phones and tablets, and, with `EXPO_TV=1`, Android TV, Google TV,
Fire TV (Fire OS) and Apple TV. [index.ts](index.ts) configures [@monktv/app](../../packages/app/README.md) and
registers it; Metro resolves the packages' `react-native` entries (`.ios` / `.android` files inside them), and the
build-time switches `EXPO_PUBLIC_TV` and `EXPO_PUBLIC_TRAILER_EMBED` drop what a build does not have (touch code from TV
builds, trailer extraction from store builds). Only native engines: no web engine is bundled. React Native is
react-native-tvos. The app's settings are in [app.config.ts](app.config.ts); the player's native modules in
[packages/player/native](../../packages/player/native).

## Develop

```sh
pnpm --filter @monktv/native prebuild:ios      # or prebuild:android, prebuild:tv (Android TV), prebuild:tvos
pnpm --filter @monktv/native start             # Metro (expo start), then run the app from Xcode or Android Studio
```

Prebuild again after pulling native changes, or the app crashes at launch.

## Build

- iPhone, iPad (IPA): [scripts/ipa.sh](scripts/ipa.sh) `<out.ipa>`: unsigned, sign it to install
- Android (APK): [scripts/apk.sh](scripts/apk.sh) `<out.apk>`: TV variant by default (installs on phones too), `TV=0`
  the phone one; debug signature
- Apple TV: [scripts/tvos.sh](scripts/tvos.sh) `<out.ipa>` or `<out.app>`: `.app` for the tvOS Simulator
- JS bundles only: `pnpm native:export` (always without the TMDB key)

Each script's header lists what it needs (Xcode and CocoaPods, or the Android SDK and a JDK 17) and checks that the
bundle holds only its own engine. `MONKTV_TRAILER_EMBED=1` makes a store build (YouTube's player, no extraction).
The build number (versionCode, CFBundleVersion) is the count of commits on main, so each build's is higher; a shallow
clone is refused.

## Environment

`MONKTV_TMDB_KEY` in the repo-root `.env.local` of the machine that bundles, or in its environment (never committed,
never printed), read by the repo's [scripts/tmdb-key.ts](../../scripts/tmdb-key.ts), which apps/vega shares. Without
it Metro stops; `NO_TMDB=1` builds on Cinemeta on purpose. [metro.config.ts](metro.config.ts) inlines it as
`EXPO_PUBLIC_TMDB_KEY`.

## Docs

Each ecosystem's conventions (Back, menus, haptics, focus, safe areas): [docs/platforms.md](../../docs/platforms.md).

## Building traps

- After pulling native changes: `pnpm install`, then `pnpm --filter @monktv/native prebuild:ios` (or `prebuild:android`,
  `prebuild:tv`); without it the app crashes at launch or on the title page.
- A key from the shell does not reach an Xcode started from the Dock: put `NO_TMDB=1` or the key's file in reach of
  `apps/native/ios/.xcode.env.local`.
- `scripts/ipa.sh` builds unsigned: sign it to install (a free Apple account's profile lasts 7 days; trust the
  developer in Settings › General › VPN & Device Management). Simulator builds keep signing on, or the keychain refuses
  the app and saving a source fails.
- Store builds: `MONKTV_TRAILER_EMBED=1` (no trailer extraction, YouTube's player instead). The scripts print `trailers:
  extracted | YouTube player only` and fail on a mismatch.
