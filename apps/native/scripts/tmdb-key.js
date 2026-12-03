// The TMDB key a native build bundles: EXPO_PUBLIC_TMDB_KEY or MONKTV_TMDB_KEY in the environment (CI), else
// MONKTV_TMDB_KEY in the repo-root .env.local (shared with the web shell); none with NO_TMDB=1 (a build on Cinemeta on
// purpose). It is never printed, only whether there is one.
//   require('./scripts/tmdb-key').tmdbKey()   the key, or '' (metro.config.js)
//   node scripts/tmdb-key.js                  exits 1 without a key (ipa.sh, apk.sh before building)
//   node scripts/tmdb-key.js <bundle | ->     prints "TMDB key: bundled | missing", exits 1 when missing (after building)
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const ENV_FILE = path.join(__dirname, '../../../.env.local');

function tmdbKey() {
  if (process.env.NO_TMDB === '1') return '';
  let env = {};
  try {
    env = parseEnv(fs.readFileSync(ENV_FILE, 'utf8'));
  } catch {
    /* no file */
  }
  return (
    process.env.EXPO_PUBLIC_TMDB_KEY ||
    process.env.MONKTV_TMDB_KEY ||
    env.EXPO_PUBLIC_TMDB_KEY ||
    env.MONKTV_TMDB_KEY ||
    ''
  );
}
module.exports = { tmdbKey, ENV_FILE };

if (require.main === module) {
  const key = tmdbKey();
  const bundle = process.argv[2];
  if (!bundle) process.exit(key ? 0 : 1);
  const bundled = !!key && fs.readFileSync(bundle === '-' ? 0 : bundle).includes(key);
  console.log(`TMDB key: ${bundled ? 'bundled' : 'missing'}`);
  process.exit(bundled ? 0 : 1);
}
