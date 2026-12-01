// Q3 licensing. Writes LICENSE (MIT) and THIRD_PARTY_NOTICES for every workspace package, reading each
// dependency/peer license from its INSTALLED package.json (never hardcoded).
//   node scripts/notices.mjs                -> packages/*/{LICENSE,THIRD_PARTY_NOTICES}
//   node scripts/notices.mjs --bundle <dir> -> <dir>/THIRD_PARTY_NOTICES for the packages found in its sourcemaps
import { existsSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bundlePackages, bundlePackageRoots } from './lib/bundle-packages.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const YEAR = 2026;
const MIT = `MIT License

Copyright (c) ${YEAR} @monktv/player authors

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

/** package.json read from a real package root (the path a sourcemap points at), or null. */
function fromRoot(name, roots, distDir) {
  for (const raw of roots ?? []) {
    let dir = raw;
    // plugin-legacy builds its polyfill chunk in a separate pass, so its sourcemap paths are relative to another
    // directory; the pnpm store segment (<pkg>@<version>/node_modules/<pkg>) still pins the exact package version.
    const store = new RegExp(`/([^/]+@[^/]+)/node_modules/${name.replace('/', '\\/')}$`).exec(raw);
    if (!existsSync(dir) && store) {
      for (let up = distDir; ; up = dirname(up)) {
        const cand = join(up, 'node_modules', '.pnpm', store[1], 'node_modules', name);
        if (existsSync(cand)) { dir = cand; break; }
        if (dirname(up) === up) break;
      }
    }
    const p = join(dir, 'package.json');
    if (!existsSync(p)) continue;
    const json = JSON.parse(readFileSync(p, 'utf8'));
    if (json.name === name) return { json, dir };
  }
  return null;
}

const unresolved = [];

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
    if (!info) { unresolved.push(name); parts.push(`${name} (${kind}): NOT INSTALLED, license not verified`, ''); continue; }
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
  const pkgs = [...bundlePackages(dist).keys()].filter((n) => !n.startsWith('@monktv/')).sort();
  const roots = bundlePackageRoots(dist);
  // Resolve from the real path in the sourcemap first: transitive deps of @vitejs/plugin-legacy (core-js, systemjs)
  // live only in the pnpm store, not in a top-level node_modules.
  const entries = pkgs.map((name) => ({ name, kind: 'bundled', info: fromRoot(name, roots.get(name), dist) ?? installed(name, dirname(dist)) }));
  writeFileSync(join(dist, 'THIRD_PARTY_NOTICES'), notices(entries, `Third-party code bundled in this build (from its sourcemaps): ${pkgs.length ? pkgs.join(', ') : 'none'}.`));
  console.log(`notices ${args[1]}: ${pkgs.join(', ') || '(none)'}`);
} else {
  // Every workspace package. Runtime dependencies are walked transitively (htmlparser2 brings the BSD-2-Clause
  // entities/domhandler/domutils/domelementtype, DESIGN §1.3); optional peers are listed as declared.
  const dirs = readdirSync(join(root, 'packages')).filter((d) => existsSync(join(root, 'packages', d, 'package.json'))).sort();
  for (const p of dirs) {
    const dir = join(root, 'packages', p);
    const json = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
    writeFileSync(join(dir, 'LICENSE'), MIT);
    const entries = [];
    const seen = new Set();
    const walk = (name, from, kind) => {
      if (name.startsWith('@monktv/') || seen.has(name)) return;
      seen.add(name);
      const info = installed(name, from);
      entries.push({ name, kind, info });
      if (info) for (const dep of Object.keys(info.json.dependencies ?? {})) walk(dep, realpathSync(info.dir), `dependency of ${name}`);
    };
    for (const name of Object.keys(json.dependencies ?? {})) walk(name, dir, 'dependency');
    for (const name of Object.keys(json.peerDependencies ?? {})) if (!name.startsWith('@monktv/')) entries.push({ name, kind: 'optional peer', info: installed(name, dir) });
    writeFileSync(join(dir, 'THIRD_PARTY_NOTICES'), notices(entries, `${json.name} is MIT licensed (see LICENSE). Third-party packages it depends on or loads as optional peers: ${entries.length ? entries.map((e) => e.name).join(', ') : 'none'}.`));
    console.log(`${json.name}: LICENSE + THIRD_PARTY_NOTICES (${entries.map((e) => `${e.name} ${e.info?.json.license}`).join(', ') || 'no third-party deps'})`);
  }
}

// A bundled package whose license cannot be read breaks Q3: fail the build instead of writing a placeholder.
if (unresolved.length) {
  console.error(`notices: license not resolved for ${[...new Set(unresolved)].join(', ')}`);
  process.exit(1);
}
