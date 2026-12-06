// Each package's README: its TypeScript examples are copies of its examples/ files (which `pnpm -r typecheck` compiles),
// and its relative links lead to files that exist.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PACKAGES = ['packages', 'apps'].flatMap((d) => readdirSync(join(ROOT, d)).map((p) => join(d, p)));
const flat = (s: string): string => s.replace(/\s+/g, ' ').trim();

describe('READMEs', () => {
  it.each(PACKAGES)('%s has one', (p) => expect(existsSync(join(ROOT, p, 'README.md'))).toBe(true));

  it.each(PACKAGES)('%s: examples compile, links lead somewhere', (p) => {
    const dir = join(ROOT, p);
    const readme = readFileSync(join(dir, 'README.md'), 'utf8');
    const examples = existsSync(join(dir, 'examples'))
      ? readdirSync(join(dir, 'examples'))
          .map((f) => readFileSync(join(dir, 'examples', f), 'utf8'))
          .join('\n')
      : '';
    for (const [, code] of readme.matchAll(/```tsx?\n([\s\S]*?)```/g))
      expect(flat(examples), `not in ${p}/examples:\n${code}`).toContain(flat(code!));
    for (const [, link] of readme.matchAll(/\]\(([^)#\s]+)(?:#[^)]*)?\)/g))
      if (!/^[a-z]+:/.test(link!)) expect(existsSync(join(dir, link!)), `${p}: ${link}`).toBe(true);
  });
});
