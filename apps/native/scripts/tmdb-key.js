// The TMDB key a native build bundles: EXPO_PUBLIC_TMDB_KEY or MONKTV_TMDB_KEY in the environment (CI), else
// MONKTV_TMDB_KEY in the repo-root .env.local (shared with the web shell); none with NO_TMDB=1 (a build on Cinemeta on
// purpose). It is never printed, only whether there is one. `accountKeys()`: the Trakt and SIMKL app keys, the same way.
//   require('./scripts/tmdb-key').tmdbKey()   the key, or '' (metro.config.js)
//   node scripts/tmdb-key.js                  exits 1 without a key (ipa.sh, apk.sh before building)
//   node scripts/tmdb-key.js <bundle | ->     prints "TMDB key: bundled | missing", exits 1 when missing (after building)
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const ENV_FILE = path.join(__dirname, '../../../.env.local');

function envFile() {
  try {
    return parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch {
    return {}; // no file
  }
}

/** The Trakt and SIMKL app keys, from the environment or .env.local like the TMDB key; '' for each one missing. Never
 *  printed. */
function accountKeys() {
  const env = envFile();
  const get = (name) => process.env[name] || env[name] || '';
  return {
    traktId: get('MONKTV_TRAKT_CLIENT_ID'),
    traktSecret: get('MONKTV_TRAKT_CLIENT_SECRET'),
    simklId: get('MONKTV_SIMKL_CLIENT_ID'),
  };
}

function tmdbKey() {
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
module.exports = { tmdbKey, accountKeys, ENV_FILE };

if (require.main === module) {
  const key = tmdbKey();
  const bundle = process.argv[2];
  if (!bundle) process.exit(key ? 0 : 1);
  const bundled = !!key && fs.readFileSync(bundle === '-' ? 0 : bundle).includes(key);
  console.log(`TMDB key: ${bundled ? 'bundled' : 'missing'}`);
  process.exit(bundled ? 0 : 1);
}
