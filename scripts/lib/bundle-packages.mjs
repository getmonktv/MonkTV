// Lists the npm packages whose files ended up in a Vite build, from the sourcemaps' `sources` (no bundler plugin).
// Workspace packages (@monktv/*) are matched by their path under packages/ as well.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';

export function walk(dir, ext) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...walk(p, ext));
    else if (p.endsWith(ext)) out.push(p);
  }
  return out;
}

const NM = /node_modules\/((?:@[^/]+\/)?[^/]+)\/(.*)$/;
const WS = /\/packages\/(player-core|player-web|player-subs-ass)\/(.*)$/;
const WS_NAME = { 'player-core': '@monktv/player-core', 'player-web': '@monktv/player-web', 'player-subs-ass': '@monktv/player-subs-ass' };

/** Returns Map<package, Set<file inside the package>> for every source in every *.map under distDir. */
export function bundlePackages(distDir) {
  const pkgs = new Map();
  for (const map of walk(distDir, '.map')) {
    const json = JSON.parse(readFileSync(map, 'utf8'));
    for (const s of json.sources ?? []) {
      const abs = resolve(dirname(map), json.sourceRoot ?? '', s).replace(/\\/g, '/');
      let name, file;
      const nm = abs.lastIndexOf('node_modules/') >= 0 ? NM.exec(abs.slice(abs.lastIndexOf('node_modules/'))) : null;
      if (nm) { name = nm[1]; file = nm[2]; }
      else { const ws = WS.exec(abs); if (ws) { name = WS_NAME[ws[1]]; file = ws[2]; } }
      if (!name || name.startsWith('.vite')) continue;
      if (!pkgs.has(name)) pkgs.set(name, new Set());
      pkgs.get(name).add(file);
    }
  }
  return pkgs;
}

/** Returns Map<package, Set<package root dir>> from the real paths in the sourcemaps (pnpm store paths included),
 *  so transitive packages that are not hoisted to the top-level node_modules (core-js, systemjs) still resolve. */
export function bundlePackageRoots(distDir) {
  const roots = new Map();
  for (const map of walk(distDir, '.map')) {
    const json = JSON.parse(readFileSync(map, 'utf8'));
    for (const s of json.sources ?? []) {
      const abs = resolve(dirname(map), json.sourceRoot ?? '', s).replace(/\\/g, '/');
      const i = abs.lastIndexOf('node_modules/');
      if (i < 0) continue;
      const nm = NM.exec(abs.slice(i));
      if (!nm || nm[1].startsWith('.vite')) continue;
      const root = abs.slice(0, i + 'node_modules/'.length + nm[1].length);
      if (!roots.has(nm[1])) roots.set(nm[1], new Set());
      roots.get(nm[1]).add(root);
    }
  }
  return roots;
}
