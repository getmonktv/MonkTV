// React Native for Vega bundles the shared packages with the 'vega' export condition (docs/architecture.md), against
// this app's React and Amazon's React Native: the packages' own react and react-native-tvos are never bundled. Vega
// ports of native libraries (`@amazon-devices/*`) replace the originals by name.
import { join, resolve } from 'node:path';
import { getDefaultConfig, mergeConfig } from '@react-native/metro-config';
import { accountKeys, tmdbKey } from '../native/scripts/tmdb-key.ts';
import pkg from './package.json' with { type: 'json' };

// The bundled keys, as in apps/native (inlined by babel.config.ts, never logged). No key: Cinemeta.
const key = tmdbKey();
if (key) process.env.MONKTV_TMDB_KEY = key;
else console.warn('MonkTV: no TMDB key (.env.local MONKTV_TMDB_KEY): this build uses Cinemeta.');
const acc = accountKeys();
if (acc.traktId && acc.traktSecret) {
  process.env.MONKTV_TRAKT_CLIENT_ID = acc.traktId;
  process.env.MONKTV_TRAKT_CLIENT_SECRET = acc.traktSecret;
}
if (acc.simklId) process.env.MONKTV_SIMKL_CLIENT_ID = acc.simklId;

const root = resolve(import.meta.dirname, '../..');
const here = join(import.meta.dirname, 'index.js');
/** Resolved from this app, whoever imports them: one copy of each in the bundle. */
const OWN = new Set(Object.keys(pkg.dependencies));
const PORTS = new Map(
  Object.entries({
    // Amazon's React Native (the out-of-tree 'kepler' platform): the CLI's own mapping is lost with a resolveRequest.
    'react-native': '@amazon-devices/react-native-kepler',
    'react-native-safe-area-context': '@amazon-devices/react-native-safe-area-context',
    'react-native-svg': '@amazon-devices/react-native-svg',
  }),
);

export default mergeConfig(getDefaultConfig(import.meta.dirname), {
  watchFolders: [root],
  cacheVersion: `monktv-vega:${key ? 'tmdb-key' : 'no-tmdb-key'}:${acc.traktId ? 'trakt' : ''}:${acc.simklId ? 'simkl' : ''}`,
  resolver: {
    unstable_enablePackageExports: true,
    unstable_conditionNames: ['vega', 'react-native', 'require'],
    resolveRequest(context, name, platform) {
      const [, base = '', rest = ''] = /^(@[^/]+\/[^/]+|[^/]+)(\/.*)?$/.exec(name) ?? [];
      const port = PORTS.get(base);
      if (port) return context.resolveRequest({ ...context, originModulePath: here }, port + rest, platform);
      if (OWN.has(base)) return context.resolveRequest({ ...context, originModulePath: here }, name, platform);
      return context.resolveRequest(context, name, platform);
    },
  },
});
