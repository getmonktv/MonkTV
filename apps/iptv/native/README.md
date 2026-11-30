# Android app

Expo app (phones, Android TV, Fire TV) around the shared screens in `../app`. Design and limits: `DECISIONI.md`, "Android".

Needs JDK 17 and the Android SDK (platform 37, build-tools 37.0.0, NDK 27.1.12297006, CMake 3.22.1).

```sh
pnpm build                                   # the workspace packages (their dist is what Metro reads)
export JAVA_HOME=… ANDROID_HOME=…
pnpm --filter @tuo-app/iptv-native prebuild:tv
cd apps/iptv/native/android
METRO_MAX_WORKERS=2 ./gradlew :app:assembleRelease -PreactNativeArchitectures=arm64-v8a --max-workers=3
```

- The release build is signed with the template's debug key: for testing only, never for a store.
- `prebuild:tv` makes one APK that starts on both phones and TVs; the app reads `Platform.isTV` at start.
- Metro's cache does not see a rebuilt workspace package in `app/build/generated/assets`: delete that folder first.
- Test builds: `EXPO_PUBLIC_TUO_MUTED=1` (no sound), `EXPO_PUBLIC_TUO_LAG=1` (logs blocked moments and the playback
  position), `EXPO_PUBLIC_TUO_META_BASE` (metadata from a local server). They are inlined at build time.
- `modules/stream-connections` (Kotlin, linked by Expo) cancels the requests of a closed stream, through react-native-video's
  experimental plugin API. After an update check that `setSrc` and `buildMediaSource` still call it (DESIGN §2.4).
- After updating react-native-video or Media3, count the requests of a refused stream and of a dropped one again.
