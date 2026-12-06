// The TMDB key a native build bundles: EXPO_PUBLIC_TMDB_KEY or MONKTV_TMDB_KEY in the environment (CI), else
// MONKTV_TMDB_KEY in the repo-root .env.local (shared with the web shell); none with NO_TMDB=1 (a build on Cinemeta on
// purpose). It is never printed, only whether there is one. `accountKeys()`: the Trakt and SIMKL app keys, the same way.
//   import { tmdbKey } from './scripts/tmdb-key.ts'   the key, or '' (metro.config.ts)
//   node scripts/tmdb-key.ts                        exits 1 without a key (ipa.sh, apk.sh before building)
//   node scripts/tmdb-key.ts <bundle | ->           prints "TMDB key: bundled | missing", exits 1 when missing (after
//                                                   building)
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

export const ENV_FILE = join(import.meta.dirname, '../../../.env.local');

function envFile(): NodeJS.Dict<string> {
  try {
    return parseEnv(readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return {}; // no file
  }
}

/** The Trakt and SIMKL app keys, from the environment or .env.local like the TMDB key; '' for each one missing. Never
 *  printed. */
export function accountKeys() {
  const env = envFile();
  const get = (name: string) => process.env[name] || env[name] || '';
  return {
    traktId: get('MONKTV_TRAKT_CLIENT_ID'),
    traktSecret: get('MONKTV_TRAKT_CLIENT_SECRET'),
    simklId: get('MONKTV_SIMKL_CLIENT_ID'),
  };
}

export function tmdbKey() {
  if (process.env.NO_TMDB === '1') return '';
  const env = envFile();
  return (
    process.env.EXPO_PUBLIC_TMDB_KEY ||
    process.env.MONKTV_TMDB_KEY ||
    env.EXPO_PUBLIC_TMDB_KEY ||
    env.MONKTV_TMDB_KEY ||
    ''
  );
}

if (import.meta.main) {
  const key = tmdbKey();
  const bundle = process.argv[2];
  if (!bundle) process.exit(key ? 0 : 1);
  const bundled = !!key && readFileSync(bundle === '-' ? 0 : bundle).includes(key);
  console.log(`TMDB key: ${bundled ? 'bundled' : 'missing'}`);
  process.exit(bundled ? 0 : 1);
}
