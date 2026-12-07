// One Expo app for phones, tablets and TVs. EXPO_TV=1 prebuilds the TV variant (Android TV, Google TV, Fire TV; Apple TV
// with -p ios) through @react-native-tvos/config-tv. `expo prebuild` generates android/ and ios/, which are not committed.
// Expo evaluates this file as CommonJS (its own TypeScript transform): no import.meta, paths come from projectRoot.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { ConfigContext, ExpoConfig } from 'expo/config';
import {
  type ConfigPlugin,
  withAndroidManifest,
  withPlugins,
  withPodfile,
  withSettingsGradle,
} from 'expo/config-plugins';
import { version } from './package.json';

/** Expo's config, with plugins as Expo applies them (withPlugins): its ExpoConfig type leaves function plugins out. */
type AppConfig = Omit<ExpoConfig, 'plugins'> & { plugins: Parameters<typeof withPlugins>[1] };
const tv = process.env.EXPO_TV === '1';
const INK = '#0A1020';
// The logo's navy: the adaptive icon's background, behind adaptive-icon.png (the mark inside the safe zone), and the
// launch screen's, into which the splash art's feathered edges melt.
const NAVY = '#182E5A';

// expo-video plays trailers on iPhone, iPad and Apple TV (packages/player/src/native/clip.ios.ts). Android plays them in
// react-native-video, its streams' engine: no second Media3 (expo-video pins another version), so Gradle never links it
// (an Expo module: react-native.config.ts cannot leave it out). @monktv/platform's Android module (the phone input's
// server, the launcher's Watch Next row) is linked into TV builds only;
// TV builds have no player gestures, no portrait lock and no haptics, so no expo-brightness, expo-screen-orientation or
// expo-haptics.
const withAndroidExcludes: ConfigPlugin = (config) => {
  const out = [
    'expo-video',
    ...(tv ? ['expo-brightness', 'expo-screen-orientation', 'expo-haptics'] : ['@monktv/platform']),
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

// Apple TV links no Liquid Glass (TV builds show none), nor what tvOS lacks: brightness, screen orientation, the Speech
// framework, haptics, a photo library (autolinking would skip these with a warning; the image manipulator only serves
// the picker). It plays trailers in expo-video, as iPhones do.
const APPLE_TV_EXCLUDES = [
  'expo-glass-effect',
  'expo-brightness',
  'expo-screen-orientation',
  'expo-speech-recognition',
  'expo-haptics',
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

// The Apple TV icon and Top Shelf: the splash's logo on the navy it melts into, sized by macOS's sips at prebuild into
// .expo/tvos (not committed; remade when the splash changes). Flat: every layer of the icon is the same image.
function appleTVImages(root: string) {
  const src = join(root, 'assets/splash.png');
  const dir = join(root, '.expo/tvos');
  const sizes = {
    icon: [1280, 768, 540],
    iconSmall: [400, 240, 170],
    iconSmall2x: [800, 480, 340],
    topShelf: [1920, 720, 440],
    topShelf2x: [3840, 1440, 880],
    topShelfWide: [2320, 720, 440],
    topShelfWide2x: [4640, 1440, 880],
  } satisfies Record<string, [number, number, number]>;
  const run = (...a: string[]) => execFileSync('sips', a, { stdio: 'ignore' });
  return Object.fromEntries(
    Object.entries(sizes).map(([name, [w, h, logo]]) => {
      const to = join(dir, `${name}.png`);
      if (!existsSync(to) || statSync(to).mtimeMs <= statSync(src).mtimeMs) {
        mkdirSync(dir, { recursive: true });
        run('-Z', String(logo), src, '--out', to);
        run('-p', String(h), String(w), '--padColor', NAVY.slice(1), to, '--out', to);
      }
      return [name, to];
    }),
  );
}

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

export default ({ projectRoot }: ConfigContext): AppConfig => ({
  name: 'MonkTV',
  slug: 'monktv',
  version,
  orientation: 'default',
  icon: './assets/icon.png',
  // Phones and tablets report the device's appearance (Settings › Appearance › Auto; the app forces Dark or Light
  // otherwise); TVs are dark.
  userInterfaceStyle: tv ? 'dark' : 'automatic',
  backgroundColor: INK,
  android: {
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: NAVY },
    // Placeholder id, to be confirmed by the owner before the first store release.
    package: 'tv.monk.app',
    // Phones take the system Back gesture's OnBackInvoked path (Android 16 enforces it); TVs keep their remote's Back.
    predictiveBackGestureEnabled: !tv,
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
    bundleIdentifier: 'tv.monk.app',
    supportsTablet: true,
    infoPlist: {
      // Most IPTV panels are http only.
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
      NSLocalNetworkUsageDescription: 'MonkTV reaches servers on your home network, such as Jellyfin.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  plugins: [
    // The Android TV launcher banner (320×180; Fire TV ignores it: its store listing sets one), the Apple TV icon and
    // Top Shelf (only on a Mac, where tvOS builds are made), tvOS at least as the iOS build (16.4).
    ...(tv
      ? ([
          [
            '@react-native-tvos/config-tv',
            {
              isTV: true,
              androidTVBanner: './assets/tv_banner.png',
              tvosDeploymentTarget: '16.4',
              ...(process.platform === 'darwin' ? { appleTVImages: appleTVImages(projectRoot) } : {}),
            },
          ],
        ] satisfies AppConfig['plugins'])
      : []),
    // The big logo, until the first screen is ready (platform.ready()). iOS: 260 pt wide, the logo about 213 pt.
    // Android 12+ shows only the 192 dp circle of a 288 dp icon area: the logo, centred on its smallest enclosing
    // circle, is about 159 dp there, the most it allows.
    [
      'expo-splash-screen',
      {
        backgroundColor: NAVY,
        image: './assets/splash.png',
        imageWidth: 260,
        android: { image: './assets/splash-android.png', imageWidth: 196 },
      },
    ],
    // The root view is ink: no white flash between the splash and the first screen (then the theme's own colour).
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
    // Secrets are device-bound: Android must not restore them on another install.
    ['expo-secure-store', { configureAndroidBackup: true }],
    // No white strip behind the navigation buttons; `light` = light buttons.
    ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
    withAndroidExcludes,
    withAppleTVExcludes,
    withReactNativeDir,
  ],
});
