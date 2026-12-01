// Expo's defaults already fit the workspace: they watch every package, resolve package exports and add the
// 'react-native' condition on Android and iOS, so @monktv/* load their native entries (docs/architecture.md).
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');
const { getDefaultConfig } = require('expo/metro-config');

// The bundled TMDB key lives in the repo-root .env.local, shared with the web shell (MONKTV_TMDB_KEY there). Metro
// workers inherit process.env, and babel-preset-expo inlines EXPO_PUBLIC_* into the bundle. A key already in the
// environment (CI) wins. It is never logged.
if (!process.env.EXPO_PUBLIC_TMDB_KEY) {
  let env = {};
  try {
    env = parseEnv(fs.readFileSync(path.join(__dirname, '../../.env.local'), 'utf8'));
  } catch {
    /* no key: Cinemeta */
  }
  const key = env.EXPO_PUBLIC_TMDB_KEY || env.MONKTV_TMDB_KEY;
  if (key) process.env.EXPO_PUBLIC_TMDB_KEY = key;
}

const config = getDefaultConfig(__dirname);
// Fewer parallel transforms on a small or hot machine.
if (process.env.METRO_MAX_WORKERS) config.maxWorkers = Number(process.env.METRO_MAX_WORKERS);
module.exports = config;
