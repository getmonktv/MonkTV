// One Expo app for phones, tablets and TVs. EXPO_TV=1 prebuilds the TV variant (Android TV, Google TV, Fire TV; Apple TV
// with -p ios) through @react-native-tvos/config-tv. `expo prebuild` generates android/ and ios/, which are not committed.
// Expo evaluates this file as CommonJS (its own TypeScript transform): no import.meta; paths are relative to the app.
import type { ExpoConfig } from 'expo/config';
import {
  AndroidConfig,
  type ConfigPlugin,
  withAndroidManifest,
  withPlugins,
  withPodfile,
  withSettingsGradle,
} from 'expo/config-plugins';
import { execFileSync } from 'node:child_process';
import { locales } from './locales.ts';
import { version } from './package.json';

/** Expo's config, with plugins as Expo applies them (withPlugins): its ExpoConfig type leaves function plugins out. */
type AppConfig = Omit<ExpoConfig, 'plugins'> & { plugins: Parameters<typeof withPlugins>[1] };
const tv = process.env.EXPO_TV === '1';
// Night: the root view's and the launch screen's colour (docs/design.md › App icon and assets). Every image is written
// by scripts/icons.ts from the mark's masters.
const NIGHT = '#0F0D0B';

// The build number (Android's versionCode, iOS's CFBundleVersion): the stores take a new upload only with a higher one,
// and an alpha keeps the version (0.1.0-alpha builds 0.1.0). The count of commits on main grows with every build; a
// shallow clone would count 1, so it is refused (CI checks out with fetch-depth 0).
const git = (...args: string[]): string => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('rev-parse', '--is-shallow-repository') === 'true') throw new Error('a shallow clone: fetch the history first');
const build = Number(git('rev-list', '--count', 'HEAD'));

// expo-video plays trailers on iPhone, iPad and Apple TV (packages/player/src/native/clip.ios.ts). Android plays them in
// react-native-video, its streams' engine: no second Media3 (expo-video pins another version), so Gradle never links it
// (an Expo module: react-native.config.ts cannot leave it out). @monktv/platform's Android module (the phone input's
// server, the launcher's Watch Next row) is linked into TV builds only;
// TV builds have no player gestures, no portrait lock, no haptics and nothing to paste, so no expo-brightness, system-volume (the player's
// device volume, packages/player/native), expo-screen-orientation, expo-haptics or expo-clipboard. They keep picture-in-picture for its
// media session (the system's controls), floating nothing.
const withAndroidExcludes: ConfigPlugin = (config) => {
  const out = [
    'expo-video',
    ...(tv
      ? ['expo-brightness', 'system-volume', 'expo-screen-orientation', 'expo-haptics', 'expo-clipboard']
      : ['@monktv/platform']),
  ]
    .map((m) => `'${m}'`)
    .join(', ');
  return withSettingsGradle(config, (c) => {
    const at = 'expoAutolinking.useExpoModules()';
    if (!c.modResults.contents.includes(at)) throw new Error(`settings.gradle has no ${at}`);
    c.modResults.contents = c.modResults.contents.replace(at, `expoAutolinking.exclude = [${out}]\n${at}`);
    return c;
  });
};

// Apple TV links no Liquid Glass (TV builds show none), nor what tvOS lacks: brightness, the system volume
// (MPVolumeView), screen orientation, the Speech framework, haptics, the clipboard, a photo library (autolinking would skip these with
// a warning; the image manipulator only serves the picker). It plays trailers in expo-video, as iPhones do.
const APPLE_TV_EXCLUDES = [
  'expo-glass-effect',
  'expo-brightness',
  'system-volume',
  'expo-screen-orientation',
  'expo-speech-recognition',
  'expo-haptics',
  'expo-clipboard',
  'expo-image-picker',
  'expo-image-manipulator',
];
const withAppleTVExcludes: ConfigPlugin = (config) => {
  if (!tv) return config;
  return withPodfile(config, (c) => {
    const at = 'use_expo_modules!';
    if (!c.modResults.contents.includes(`  ${at}\n`)) throw new Error(`Podfile has no ${at}`);
    const list = APPLE_TV_EXCLUDES.map((m) => `'${m}'`).join(', ');
    c.modResults.contents = c.modResults.contents.replace(`  ${at}\n`, `  ${at}(exclude: [${list}])\n`);
    return c;
  });
};

// The Apple TV icon (its three layers at each size, which tvOS moves apart under the focus) and Top Shelf (the lockup
// on the TV tile), written by scripts/icons.ts from docs/design/mark.
const layers = (n: string) => ({
  back: `./assets/tvos/${n}-back.png`,
  middle: `./assets/tvos/${n}-middle.png`,
  front: `./assets/tvos/${n}-front.png`,
});
const APPLE_TV_IMAGES = {
  iconLayers: layers('icon'),
  iconSmallLayers: layers('iconSmall'),
  iconSmall2xLayers: layers('iconSmall2x'),
  ...Object.fromEntries(
    ['topShelf', 'topShelf2x', 'topShelfWide', 'topShelfWide2x'].map((n) => [n, `./assets/tvos/${n}.png`]),
  ),
};

// react-native-svg's podspec finds React Native by the folder above `require.resolve('react-native/package.json')`:
// under pnpm that is the store's react-native-tvos, whose node_modules has no `react-native`, and `pod install` stops
// ("Invalid RNSVG.podspec"). Its documented fallback is REACT_NATIVE_NODE_MODULES_DIR: this app's node_modules, where
// `react-native` is linked. Set at the top of the Podfile, so every `pod install` has it (a value from the shell wins).
const withReactNativeDir: ConfigPlugin = (config) =>
  withPodfile(config, (c) => {
    const line = "ENV['REACT_NATIVE_NODE_MODULES_DIR'] ||= File.expand_path('../node_modules', __dir__)";
    if (!c.modResults.contents.includes(line)) c.modResults.contents = `${line}\n${c.modResults.contents}`;
    return c;
  });

// Picture in picture on phones and tablets (packages/player/native/picture-in-picture): the activity may float, and
// floating (or resizing its window) changes its smallest width, which must not recreate it (the player would close).
const withPictureInPicture: ConfigPlugin = (config) =>
  withAndroidManifest(config, (c) => {
    if (tv) return c;
    const main = AndroidConfig.Manifest.getMainActivityOrThrow(c.modResults);
    main.$['android:supportsPictureInPicture'] = 'true';
    const changes = new Set((main.$['android:configChanges'] ?? '').split('|').filter(Boolean));
    for (const k of ['orientation', 'screenSize', 'smallestScreenSize', 'screenLayout']) changes.add(k);
    main.$['android:configChanges'] = [...changes].join('|');
    return c;
  });

// Downloads (packages/player/native/stream-connections Downloads.kt): the service that goes on while the app is not on
// screen, its notification, and what they ask for. Store builds have no downloads (docs/store.md), so none of it.
const store = process.env.MONKTV_TRAILER_EMBED === '1';
const withDownloads: ConfigPlugin = (config) =>
  withAndroidManifest(config, (c) => {
    if (store) return c;
    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(c.modResults);
    const name = 'tv.monk.streams.DownloadService';
    const services = (app.service = app.service || []);
    if (!services.some((s) => s.$['android:name'] === name))
      services.push({
        $: { 'android:name': name, 'android:exported': 'false', 'android:foregroundServiceType': 'dataSync' },
      });
    AndroidConfig.Permissions.ensurePermissions(
      c.modResults,
      ['FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_DATA_SYNC', 'POST_NOTIFICATIONS', 'WAKE_LOCK'].map(
        (p) => `android.permission.${p}`,
      ),
    );
    return c;
  });

// Voice search asks for RECORD_AUDIO, which on its own makes Google Play offer the app only to devices with a microphone:
// most TVs and boxes have none of their own. Without one, Search shows no microphone or the recognizer says so.
const withOptionalMicrophone: ConfigPlugin = (config) =>
  withAndroidManifest(config, (c) => {
    const m = c.modResults.manifest;
    const features = (m['uses-feature'] = m['uses-feature'] || []);
    const name = 'android.hardware.microphone';
    if (!features.some((f) => f.$['android:name'] === name))
      features.push({ $: { 'android:name': name, 'android:required': 'false' } });
    return c;
  });

export default (): AppConfig => ({
  name: 'MonkTV',
  slug: 'monktv',
  version,
  orientation: 'default',
  icon: './assets/icon.png',
  // Phones and tablets report the device's appearance (Settings › Appearance › Auto; the app forces Dark or Light
  // otherwise); TVs are dark.
  // An add-on site's Install button opens a stremio:// link: the app takes it and offers to add the add-on.
  scheme: 'stremio',
  userInterfaceStyle: tv ? 'dark' : 'automatic',
  locales,
  backgroundColor: NIGHT,
  android: {
    // The mark in its safe circle on the Night tile; the one-colour mark for themed icons (Android 13+).
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundImage: './assets/adaptive-background.png',
      monochromeImage: './assets/adaptive-monochrome.png',
    },
    // Placeholder id, to be confirmed by the owner before the first store release.
    package: 'tv.monk.app',
    versionCode: build,
    // Off: React Native listens to the OnBackInvoked path only from Android 16, so on Android 13–15 an opted-in app
    // leaves on Back. Off, Back reaches the app as a key everywhere; the app takes every Back, so nothing is lost.
    predictiveBackGestureEnabled: false,
    // From Expo's template, and expo-brightness's (the player sets only its own window's brightness); the app uses none.
    blockedPermissions: [
      'SYSTEM_ALERT_WINDOW',
      'VIBRATE',
      'READ_EXTERNAL_STORAGE',
      'WRITE_EXTERNAL_STORAGE',
      'WRITE_SETTINGS',
    ].map((p) => `android.permission.${p}`),
  },
  ios: {
    // iOS 18+: the board's dark icon (the Night tile) for Any appearance, the App Store's, and for Dark; tinted the
    // one-colour mark (docs/design.md › App icon and assets).
    icon: { dark: './assets/icon.png', light: './assets/icon.png', tinted: './assets/icon-tinted.png' },
    bundleIdentifier: 'tv.monk.app',
    buildNumber: String(build),
    supportsTablet: true,
    infoPlist: {
      // Most IPTV panels are http only.
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
      NSLocalNetworkUsageDescription: 'MonkTV reaches servers on your home network, such as Jellyfin, Emby or Plex.',
      ITSAppUsesNonExemptEncryption: false,
      // Picture in picture (AVKit asks for it): the picture plays on in its window while the app is in the background.
      // The app is not kept awake otherwise, but for its downloads (below): hidden without a floating picture, the player closes its stream at once
      // (MpvPlayerView), and with nothing playing iOS suspends it as before.
      ...(tv ? {} : { UIBackgroundModes: ['audio'] }),
      // Downloads.swift: the queue goes on in the background (iOS 26). Store builds have no downloads.
      ...(tv || store ? {} : { BGTaskSchedulerPermittedIdentifiers: ['tv.monk.app.downloads'] }),
    },
  },
  plugins: [
    // The Android TV launcher banner (320×180; Fire TV ignores it: its store listing sets one), the Apple TV icon and
    // Top Shelf, tvOS at least as the iOS build (16.4).
    ...(tv
      ? ([
          [
            '@react-native-tvos/config-tv',
            {
              isTV: true,
              androidTVBanner: './assets/tv_banner.png',
              tvosDeploymentTarget: '16.4',
              appleTVImages: APPLE_TV_IMAGES,
            },
          ],
        ] satisfies AppConfig['plugins'])
      : []),
    // The app icon's drawing off (ink at .4, Stone Play) on Night until the first screen is ready (platform.ready()),
    // 118 pt; Android 12+ shows only the 192 dp circle of a 288 dp icon area: the mark inside it at 118 dp.
    [
      'expo-splash-screen',
      {
        backgroundColor: NIGHT,
        image: './assets/splash.png',
        imageWidth: 118,
        android: { image: './assets/splash-android.png', imageWidth: 196 },
      },
    ],
    // The root view is Night: no white flash between the splash and the first screen (then the theme's own colour).
    'expo-system-ui',
    // Allo, embedded at build (no wait at start), its licence beside it (docs/design.md › Type).
    [
      'expo-font',
      {
        fonts: ['Regular', 'Medium', 'SemiBold', 'Bold'].map((w) => `../../packages/app/fonts/Allo-${w}.otf`),
      },
    ],
    // Cleartext: most IPTV panels are http only and Android blocks it by default.
    ['expo-build-properties', { android: { usesCleartextTraffic: true }, ios: { deploymentTarget: '16.4' } }],
    // Media3 is the Android engine; iOS uses mpv (react-native.config.ts keeps the library out of the iOS build).
    [
      'react-native-video',
      {
        androidExtensions: {
          useExoplayerRtsp: false,
          useExoplayerSmoothStreaming: true,
          useExoplayerDash: true,
          useExoplayerHls: true,
        },
      },
    ],
    // A profile's photo (packages/platform/src/native/photo.ts): the system's photo picker, which needs no permission on
    // Android 13+ (older ones get the backported picker). No camera: CAMERA would also make Google Play ask TVs for one.
    // The microphone string is voice search's (below), whichever plugin writes it.
    [
      'expo-image-picker',
      {
        photosPermission: 'MonkTV opens your photos only for the profile picture you choose.',
        cameraPermission: false,
        microphonePermission: 'MonkTV listens to the microphone only while you search by voice.',
      },
    ],
    // Voice search in Search (packages/platform/src/native/speech.ts): the iOS usage strings, Android's RECORD_AUDIO
    // and the visibility of the device's speech recognizers. Asked for on the first press of the microphone.
    [
      'expo-speech-recognition',
      {
        microphonePermission: 'MonkTV listens to the microphone only while you search by voice.',
        speechRecognitionPermission: 'MonkTV turns what you say into the text of your search.',
      },
    ],
    withOptionalMicrophone,
    withPictureInPicture,
    withDownloads,
    // Secrets are device-bound: Android must not restore them on another install.
    ['expo-secure-store', { configureAndroidBackup: true }],
    // No white strip behind the navigation buttons; `light` = light buttons.
    ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
    withAndroidExcludes,
    withAppleTVExcludes,
    withReactNativeDir,
  ],
});
