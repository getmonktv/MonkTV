// One Expo app, two Android variants (DESIGN §1.4): APP_TARGET=tv (Android TV, Google TV, Fire TV) and phone. `expo
// prebuild` generates android/, which is not committed.
const tv = process.env.APP_TARGET === 'tv';

module.exports = {
  name: 'MonkTV',
  slug: 'monktv',
  version: '0.1.0',
  orientation: tv ? 'landscape' : 'default',
  userInterfaceStyle: 'dark',
  backgroundColor: '#06070A',
  android: {
    package: 'dev.tuo.iptv',
    // From Expo's template; the app uses none of them.
    blockedPermissions: ['SYSTEM_ALERT_WINDOW', 'VIBRATE', 'READ_EXTERNAL_STORAGE', 'WRITE_EXTERNAL_STORAGE'].map((p) => `android.permission.${p}`),
  },
  ios: {
    bundleIdentifier: 'dev.tuo.iptv',
    supportsTablet: true,
    // Most IPTV panels are http only.
    infoPlist: {
      NSAppTransportSecurity: { NSAllowsArbitraryLoads: true },
      NSLocalNetworkUsageDescription: 'Serve per raggiungere i server della tua rete di casa, come Jellyfin.',
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  extra: { target: tv ? 'android-tv' : 'android' },
  plugins: [
    ...(tv ? [['@react-native-tvos/config-tv', { isTV: true }]] : []),
    // Most IPTV panels are http only: cleartext is what the native player is for (Android blocks it by default).
    ['expo-build-properties', { android: { usesCleartextTraffic: true }, ios: { deploymentTarget: '16.4' } }],
    ['react-native-video', { androidExtensions: { useExoplayerRtsp: false, useExoplayerSmoothStreaming: true, useExoplayerDash: true, useExoplayerHls: true } }],
    ['expo-secure-store', { configureAndroidBackup: true }],
    'expo-sqlite',
    'expo-localization',
    'expo-system-ui',
    // No white strip behind the navigation buttons; `light` = light buttons.
    ['expo-navigation-bar', { enforceContrast: false, style: 'light' }],
  ],
};
