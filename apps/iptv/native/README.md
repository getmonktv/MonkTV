# Android app

Expo app (phones, Android TV, Fire TV) around the shared screens in `../app`. Design and limits: `docs/decisions.md`, "Android".

Needs JDK 17 and the Android SDK (platform 37, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1).

```sh
pnpm build                                   # the workspace packages (their dist is what Metro reads)
export JAVA_HOME=… ANDROID_HOME=…
pnpm --filter @monktv-app/iptv-native prebuild:tv
cd apps/iptv/native/android
METRO_MAX_WORKERS=2 ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=3
```

- The release build is signed with the template's debug key: for testing only, never for a store.
- `prebuild:tv` makes one APK that starts on both phones and TVs; the app reads `Platform.isTV` at start.
- Metro's cache does not see a rebuilt workspace package in `app/build/generated/assets`: delete that folder first.
- Test builds: `EXPO_PUBLIC_MONKTV_MUTED=1` (no sound), `EXPO_PUBLIC_MONKTV_LAG=1` (logs blocked moments and the playback
  position), `EXPO_PUBLIC_MONKTV_META_BASE` (metadata from a local server). They are inlined at build time.
- `modules/stream-connections` (Kotlin, linked by Expo) cancels the requests of a closed stream, through react-native-video's
  experimental plugin API. After an update check that `setSrc` and `buildMediaSource` still call it (DESIGN §2.4).
- What a user sees on a phone: `scripts/apk.sh <out.apk>`, then `device-tests/android-ui.sh <out.apk>` (real touches on the normal app,
  an emulator without sound). Look at the pictures in `.build/tap-android-*.png`. `device-tests/android.sh` only counts requests.
- After updating react-native-video or Media3, count the requests of a refused stream and of a dropped one again.

## iPhone

The same app with libmpv instead of Media3 (`targets/engine.ios.ts`, `modules/mpv-player`). Needs Xcode with the iOS platform,
and CocoaPods. `scripts/ipa.sh` makes an **unsigned** IPA: iOS installs it only once it is signed (Xcode, AltStore, SideStore).
It must be signed with a Keychain entitlement: without one the app cannot save credentials ("A required entitlement is not
present").

- `pod install` needs `REACT_NATIVE_NODE_MODULES_DIR=<this folder>/node_modules` (react-native-svg looks for React Native by
  its folder name, and this app uses react-native-tvos).
- MPVKit is LGPL and linked statically. Before anyone else gets the app: its notices and the LGPL's relinking terms.
- After updating MPVKit: the list of parts in `MpvPlayer.podspec`, and every test of `device-tests/`.
- `modules/mpv-player/scripts/cacert.mjs` writes the root certificates again.
- Tests on the simulator (silent): `device-tests/run.sh all` (the module alone), and with `ENTRY=entry.app-test.tsx DRIVER=app-driver.mjs`
  the real app. `entry.*-test.tsx` are never in the normal build.
  These drivers bypass the screens: they count requests and do not show what a user sees.
- **What a user sees:** `ENTRY=index.ts device-tests/run.sh build`, then `device-tests/ui.sh` (real taps on the normal app, silent). Look at
  the pictures in `.build/tap-*.png`: a running clock is no proof of a picture. Keep the Mac's lid open.
  `LINK_FILE=<file> device-tests/ui.sh -only-testing:Tap/TapTests/testR0_RealFilm` uses a real account: nothing plays while the panel
  counts a connection, and at the end the app and its data are removed. Never commit its pictures.
