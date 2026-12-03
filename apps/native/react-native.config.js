// Each build has only its own engine: react-native-video (Media3) on Android, mpv (packages/player/native) on iOS. TV
// builds (EXPO_TV=1, also for the Gradle run) link no WebView: they show no trailers. react-native-screens draws the
// iPhone's tab bar only: Android draws its own bar, TVs a rail. expo-video, the trailer player of iPhone and iPad, is an
// Expo module: app.config.js leaves it out of every Android build.
const tv = process.env.EXPO_TV === '1';
module.exports = {
  dependencies: {
    'react-native-video': { platforms: { ios: null } },
    'react-native-webview': tv ? { platforms: { android: null, ios: null } } : {},
    'react-native-screens': { platforms: { android: null, ...(tv ? { ios: null } : {}) } },
  },
};
