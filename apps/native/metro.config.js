// Expo's defaults already fit the workspace: they watch every package, resolve package exports and add the
// 'react-native' condition on Android and iOS, so @monktv/* load their native entries (docs/architecture.md).
const { getDefaultConfig } = require('expo/metro-config');
const { ENV_FILE, tmdbKey } = require('./scripts/tmdb-key');

// The bundled TMDB key (scripts/tmdb-key.js). Metro workers inherit process.env, and babel-preset-expo inlines
// EXPO_PUBLIC_* into the bundle. It is never logged; a build without one says so in Xcode's log and in `expo start`.
const key = tmdbKey();
if (key) process.env.EXPO_PUBLIC_TMDB_KEY = key;
else
  console.warn(
    `MonkTV: no TMDB key (MONKTV_TMDB_KEY in ${ENV_FILE}). This build uses Cinemeta: English only, no cast photos, ` +
      'no similar titles.',
  );

const config = getDefaultConfig(__dirname);
// The key is inlined when a file is transformed: a cache made without it (or with it) must not be reused.
config.cacheVersion = `${config.cacheVersion}:${key ? 'tmdb-key' : 'no-tmdb-key'}`;
// Fewer parallel transforms on a small or hot machine.
if (process.env.METRO_MAX_WORKERS) config.maxWorkers = Number(process.env.METRO_MAX_WORKERS);
module.exports = config;
