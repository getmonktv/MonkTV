// Q3 licensing. Writes LICENSE (MIT) and THIRD_PARTY_NOTICES for every workspace package, reading each
// dependency/peer license from its INSTALLED package.json (never hardcoded).
//   node scripts/notices.mjs                -> packages/*/{LICENSE,THIRD_PARTY_NOTICES}
//   node scripts/notices.mjs --bundle <dir> -> <dir>/THIRD_PARTY_NOTICES for the packages found in its sourcemaps
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundlePackages } from './lib/bundle-packages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const YEAR = 2026;
const MIT = `MIT License

Copyright (c) ${YEAR} @tuo/player authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/** Installed package.json of `name`, resolved from `fromDir` (pnpm layout safe). */
function installed(name, fromDir) {
  let dir = fromDir;
  while (true) {
    const p = join(dir, 'node_modules', name, 'package.json');
    if (existsSync(p)) return { json: JSON.parse(readFileSync(p, 'utf8')), dir: dirname(p) };
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  try {
    const p = createRequire(join(fromDir, 'x.js')).resolve(`${name}/package.json`);
    return { json: JSON.parse(readFileSync(p, 'utf8')), dir: dirname(p) };
  } catch { return null; }
}

function licenseText(dir) {
  const f = readdirSync(dir).find((n) => /^(licen[sc]e|copying)(\.(md|txt))?$/i.test(n));
  return f ? readFileSync(join(dir, f), 'utf8').trim() : null;
}

function repo(json) {
  const r = typeof json.repository === 'string' ? json.repository : json.repository?.url;
  return (r ?? json.homepage ?? '').replace(/^git\+/, '').replace(/\.git$/, '');
}

const LGPL_NOTE = (j) => `This package uses JASSUB ${j.version} (${j.license}) as a separate, unmodified library loaded at runtime;
its worker and WASM binaries are shipped as separate replaceable files (workerUrl / wasmUrl options).
Under the LGPL you may replace them with a modified build. Corresponding source code:
${repo(j)}/tree/${j.version}  (npm: https://www.npmjs.com/package/jassub/v/${j.version})`;

function notices(entries, header) {
  const parts = [header, ''];
  for (const { name, kind, info } of entries) {
    if (!info) { parts.push(`${name} (${kind}): NOT INSTALLED, license not verified`, ''); continue; }
    const j = info.json;
    parts.push('-'.repeat(78), `${name}@${j.version}  [${kind}]`, `License: ${j.license ?? 'UNKNOWN'}`, `Source: ${repo(j)}`);
    if (name === 'jassub') parts.push('', LGPL_NOTE(j));
    const text = licenseText(info.dir);
    if (text) parts.push('', text);
    parts.push('');
  }
  return parts.join('\n');
}

const args = process.argv.slice(2);
if (args[0] === '--bundle') {
  const dist = resolve(args[1]);
  const pkgs = [...bundlePackages(dist).keys()].filter((n) => !n.startsWith('@tuo/')).sort();
  const entries = pkgs.map((name) => ({ name, kind: 'bundled', info: installed(name, dirname(dist)) }));
  writeFileSync(join(dist, 'THIRD_PARTY_NOTICES'), notices(entries, `Third-party code bundled in this build (from its sourcemaps): ${pkgs.length ? pkgs.join(', ') : 'none'}.`));
  console.log(`notices ${args[1]}: ${pkgs.join(', ') || '(none)'}`);
} else {
  for (const p of ['core', 'web', 'subs-ass']) {
    const dir = join(root, 'packages', p);
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    writeFileSync(join(dir, 'LICENSE'), MIT);
    const entries = [];
    for (const [field, kind] of [['dependencies', 'dependency'], ['peerDependencies', 'optional peer']]) {
      for (const name of Object.keys(json[field] ?? {})) if (!name.startsWith('@tuo/')) entries.push({ name, kind, info: installed(name, dir) });
    }
    writeFileSync(join(dir, 'THIRD_PARTY_NOTICES'), notices(entries, `${json.name} is MIT licensed (see LICENSE). Third-party packages it depends on or loads as optional peers: ${entries.length ? entries.map((e) => e.name).join(', ') : 'none'}.`));
    console.log(`${json.name}: LICENSE + THIRD_PARTY_NOTICES (${entries.map((e) => `${e.name} ${e.info?.json.license}`).join(', ') || 'no third-party deps'})`);
  }
}
