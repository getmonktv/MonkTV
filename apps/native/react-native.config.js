// Each build has only its own engine: react-native-video (Media3) on Android, mpv (packages/player/native) on iOS. TV
// builds (EXPO_TV=1, also for the Gradle run) link no WebView: their trailers play only in the device's player. react-native-screens draws the
// iPhone's tab bar only: Android draws its own bar, TVs a rail. expo-video, the trailer player of iPhone, iPad and Apple TV, is an
// Expo module: app.config.js leaves it out of every Android build.
// The shared packages depend on Amazon's React Native for Vega modules for their Vega entries (apps/vega): never linked
// here.
const tv = process.env.EXPO_TV === '1';
const VEGA_ONLY = { platforms: { android: null, ios: null } };
module.exports = {
  dependencies: {
    '@amazon-devices/react-native-async-storage__async-storage': VEGA_ONLY,
    '@amazon-devices/react-linear-gradient': VEGA_ONLY,
    '@amazon-devices/react-native-w3cmedia': VEGA_ONLY,
    'react-native-video': { platforms: { ios: null } },
    'react-native-webview': tv ? { platforms: { android: null, ios: null } } : {},
    'react-native-screens': { platforms: { android: null, ...(tv ? { ios: null } : {}) } },
  },
};
