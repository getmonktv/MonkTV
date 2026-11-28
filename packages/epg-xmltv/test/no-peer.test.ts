// The root entry never reaches fflate (DESIGN §1.3/§1.4); htmlparser2 is imported by src/sax.ts only (J2).
// Follows relative imports from the entry, in src (always) and in dist (when built).
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const pkg = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;

function reachable(entry: string, ext: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const queue = [entry];
  while (queue.length) {
    const file = queue.pop() as string;
    if (out.has(file) || !existsSync(file)) continue;
    const specs = [...readFileSync(file, 'utf8').matchAll(SPEC)].map((m) => m[1] as string);
    out.set(file, specs.filter((s) => !s.startsWith('.')));
    for (const s of specs) if (s.startsWith('.')) queue.push(resolve(dirname(file), s.endsWith(ext) ? s : s + ext));
  }
  return out;
}
const bare = (files: Map<string, string[]>): Set<string> => new Set([...files.values()].flat());

describe('import boundaries', () => {
  it('src: the root graph never references fflate; only sax.ts imports htmlparser2', () => {
    const files = reachable(resolve(pkg, 'src/index.ts'), '.ts');
    expect(files.size).toBeGreaterThan(3);
    expect([...bare(files)].filter((s) => s.startsWith('fflate'))).toEqual([]);
    const withHp = readdirSync(resolve(pkg, 'src')).filter((f) => readFileSync(resolve(pkg, 'src', f), 'utf8').includes('htmlparser2'));
    expect(withHp).toEqual(['sax.ts']);
  });

  it('src: ./gunzip loads fflate only through import()', () => {
    const src = readFileSync(resolve(pkg, 'src/gunzip.ts'), 'utf8');
    expect(src).toMatch(/import\('fflate'\)/);
    expect(src).not.toMatch(/^import [^'"]*['"]fflate['"]/m);
  });

  it.skipIf(!existsSync(resolve(pkg, 'dist/index.js')))('dist: index.js never references fflate; gunzip.js imports it lazily only', () => {
    const files = reachable(resolve(pkg, 'dist/index.js'), '.js');
    expect([...bare(files)].filter((s) => s.startsWith('fflate'))).toEqual([]);
    const gz = readFileSync(resolve(pkg, 'dist/gunzip.js'), 'utf8');
    expect(gz).toMatch(/import\(\s*["']fflate["']\s*\)/);
    expect(gz).not.toMatch(/\bfrom\s*["']fflate["']/);
  });
});
