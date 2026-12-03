// One Expo app for phones, tablets and TVs. EXPO_TV=1 prebuilds the TV variant (Android TV, Google TV, Fire TV; tvOS
// later) through @react-native-tvos/config-tv. `expo prebuild` generates android/ and ios/, which are not committed.
const { withGradleProperties, withSettingsGradle } = require('expo/config-plugins');
const tv = process.env.EXPO_TV === '1';
const INK = '#0A1326';
// The logo's navy: the adaptive icon's background, behind adaptive-icon.png (the mark inside the safe zone), and the
// launch screen's, into which the splash art's feathered edges melt.
const NAVY = '#182E5A';

// expo-video plays trailers on phones (packages/player/src/native/direct.ts) with Media3 1.9.1, as its build.gradle
// pins it, and Gradle would run react-native-video and StreamConnections, made for 1.8.0, on that one too: phones
// build them for 1.9.1 (both read RNVideo_media3Version). TVs show no trailers: their build links no expo-video (an
// Expo module: react-native.config.js cannot leave it out) and keeps 1.8.0.
function withTrailerVideo(config) {
  if (!tv)
    return withGradleProperties(config, (c) => {
      c.modResults = c.modResults.filter((p) => p.type !== 'property' || p.key !== 'RNVideo_media3Version');
      c.modResults.push({ type: 'property', key: 'RNVideo_media3Version', value: '1.9.1' });
      return c;
    });
  return withSettingsGradle(config, (c) => {
    const at = 'expoAutolinking.useExpoModules()';
    if (!c.modResults.contents.includes(at)) throw new Error(`settings.gradle has no ${at}`);
    c.modResults.contents = c.modResults.contents.replace(at, `expoAutolinking.exclude = ['expo-video']\n${at}`);
    return c;
  });
}

module.exports = {
  name: 'MonkTV',
  slug: 'monktv',
  version: require('./package.json').version,
  orientation: 'default',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: INK,
  android: {
    adaptiveIcon: { foregroundImage: './assets/adaptive-icon.png', backgroundColor: NAVY },
    // Placeholder id, to be confirmed by the owner before the first store release.
    package: 'tv.monk.app',
    // Phones take the system Back gesture's OnBackInvoked path (Android 16 enforces it); TVs keep their remote's Back.
    predictiveBackGestureEnabled: !tv,
    // From Expo's template; the app uses none of them.
    blockedPermissions: ['SYSTEM_ALERT_WINDOW', 'VIBRATE', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE'].map(
      (p) => `android.permission.${p}`,
    ),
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
    // The Android TV launcher banner (320×180). Fire TV ignores it: its store listing sets one.
    ...(tv ? [['@react-native-tvos/config-tv', { isTV: true, androidTVBanner: './assets/tv_banner.png' }]] : []),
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
    // Cleartext: most IPTV panels are http only and Android blocks it by default.
    ['expo-build-properties', { android: { usesCleartextTraffic: true }, ios: { deploymentTarget: '16.4' } }],
    // Media3 is the Android engine; iOS uses mpv (react-native.config.js keeps the library out of the iOS build).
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
    // Secrets are device-bound: Android must not restore them on another install.
    ['expo-secure-store', { configureAndroidBackup: true }],
    // No white strip behind the navigation buttons; `light` = light buttons.
    ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
    withTrailerVideo,
  ],
};
