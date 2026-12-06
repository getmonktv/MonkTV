// TypeScript only (CLAUDE.md): fails when the repo holds a JavaScript file that no tool requires. Run by `pnpm check`.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

/** JavaScript a tool loads only as JavaScript; each says why in its first lines. */
const ALLOWED = new Set(['apps/vega/index.js']);

// Tracked and new (not ignored) files: a JavaScript file fails before it is committed.
const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.js', '*.mjs', '*.cjs', '*.jsx'],
  { encoding: 'utf8', cwd: new URL('..', import.meta.url) },
)
  .split('\0')
  .filter((f) => f && existsSync(new URL(`../${f}`, import.meta.url)) && !ALLOWED.has(f));
if (files.length) {
  console.error(
    `TypeScript only: convert these to .ts (or say in ALLOWED why a tool needs JavaScript):\n${files.join('\n')}`,
  );
  process.exit(1);
}
