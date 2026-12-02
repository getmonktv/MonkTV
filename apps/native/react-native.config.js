// Each build has only its own engine: react-native-video (Media3) on Android, mpv (packages/player/native) on iOS. TV
// builds (EXPO_TV=1, also for the Gradle run) link no WebView: they show no trailers.
const tv = process.env.EXPO_TV === '1';
module.exports = {
  dependencies: {
    'react-native-video': { platforms: { ios: null } },
    'react-native-webview': tv ? { platforms: { android: null, ios: null } } : {},
  },
};
