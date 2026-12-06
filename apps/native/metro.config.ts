// Expo's defaults already fit the workspace: they watch every package, resolve package exports and add the
// 'react-native' condition on Android and iOS, so @monktv/* load their native entries (docs/architecture.md).
import { getDefaultConfig } from 'expo/metro-config';
import { ENV_FILE, accountKeys, tmdbKey } from './scripts/tmdb-key.ts';

// The bundled TMDB key (scripts/tmdb-key.ts). Metro workers inherit process.env, and babel-preset-expo inlines
// EXPO_PUBLIC_* into the bundle. It is never logged. Without one Metro stops, unless NO_TMDB=1 asks for a build on
// Cinemeta: `expo start` (what a Debug run in Xcode loads the app from: Xcode's bundle step skips Debug builds) and the
// bundle step of Release builds (Xcode's Archive, ipa.sh, Gradle's assembleRelease, apk.sh).
const key = tmdbKey();
const CINEMETA = 'Cinemeta: English only, no cast photos, no similar titles';
if (key) process.env.EXPO_PUBLIC_TMDB_KEY = key;
else if (process.env.NO_TMDB === '1') console.warn(`MonkTV: NO_TMDB=1, this build uses ${CINEMETA}.`);
else
  throw new Error(
    `MonkTV: no TMDB key. Put MONKTV_TMDB_KEY=<key> in ${ENV_FILE} and build again. To build without it on ` +
      `purpose (${CINEMETA}), set NO_TMDB=1: in the shell for expo, ipa.sh and apk.sh; for a Release build in Xcode, ` +
      'add `export NO_TMDB=1` to apps/native/ios/.xcode.env.local.',
  );

// Trakt and SIMKL app keys (optional): inlined the same way; without them the app has no accounts.
const acc = accountKeys();
if (acc.traktId && acc.traktSecret) {
  process.env.EXPO_PUBLIC_TRAKT_CLIENT_ID = acc.traktId;
  process.env.EXPO_PUBLIC_TRAKT_CLIENT_SECRET = acc.traktSecret;
}
if (acc.simklId) process.env.EXPO_PUBLIC_SIMKL_CLIENT_ID = acc.simklId;
const accounts = `${acc.traktId && acc.traktSecret ? 'trakt' : ''}+${acc.simklId ? 'simkl' : ''}`;

// Store builds: MONKTV_TRAILER_EMBED=1 plays trailers only in YouTube's embedded player, with no stream extraction in
// the bundle (packages/player/src/native/index.ts, docs/handoff.md).
const embed = process.env.MONKTV_TRAILER_EMBED === '1';
if (embed) process.env.EXPO_PUBLIC_TRAILER_EMBED = '1';
// TV builds (EXPO_TV=1) link neither the WebView nor the trailer player, and install on phones too: the bundle knows it
// is a TV build, not only the device (packages/player/src/native/index.ts). Set either way: a switch left unset is not
// inlined, and the code behind it would stay in the bundle (the phone input of packages/platform/src/native/index.ts).
const tv = process.env.EXPO_TV === '1';
process.env.EXPO_PUBLIC_TV = tv ? '1' : '0';

const config = getDefaultConfig(import.meta.dirname);
const workers = Number(process.env.METRO_MAX_WORKERS);
export default {
  ...config,
  // The key and the switches are inlined when a file is transformed: a cache made without them (or with them) must not
  // be reused.
  cacheVersion: `${config.cacheVersion}:${key ? 'tmdb-key' : 'no-tmdb-key'}:${embed ? 'embed' : 'direct'}:${tv ? 'tv' : 'phone'}:${accounts}`,
  // Fewer parallel transforms on a small or hot machine (METRO_MAX_WORKERS).
  ...(workers ? { maxWorkers: workers } : {}),
};
