// pnpm check: TypeScript only, types, lint, formatting, unit tests, every web/TV build with its syntax gate, then what
// each build contains. The steps run side by side (a build's es-check as soon as it is built, build-contents once all
// are); each step's output is printed whole when it ends, and the check fails if any step fails.
import { spawn } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const web = resolve(root, 'apps/web');
const TARGETS = ['web', 'tizen', 'webos', 'vidaa', 'desktop'];

/** Runs a command; resolves with its exit code, its output printed in one block. */
function run(name: string, cmd: string, args: string[], cwd = root): Promise<number> {
  const t0 = Date.now();
  return new Promise<number>((done) => {
    const p = spawn(cmd, args, { cwd, env: { ...process.env, FORCE_COLOR: '1' } });
    let out = '';
    p.stdout.on('data', (d: Buffer) => (out += d));
    p.stderr.on('data', (d: Buffer) => (out += d));
    p.on('close', (code) => {
      const s = ((Date.now() - t0) / 1000).toFixed(1);
      process.stdout.write(
        `\n── ${code ? 'FAIL' : 'ok'} ${name} (${s} s)\n${code ? out : out.trim() ? `${tail(out)}\n` : ''}`,
      );
      done(code ?? 1);
    });
  });
}
/** The last lines of a passing step: its summary. */
const tail = (s: string): string => s.trimEnd().split('\n').slice(-3).join('\n');

const bin = (b: string): string => resolve(root, 'node_modules/.bin', b);
const t0 = Date.now();
const builds = TARGETS.map((t) =>
  run(`build ${t}`, bin('vite'), ['build', '--mode', t, '--logLevel', 'warn'], web).then((code) =>
    code ? code : run(`es-check ${t}`, 'bash', ['scripts/es-check.sh', t]),
  ),
);
const codes = await Promise.all([
  run('ts-only', process.execPath, ['scripts/ts-only.ts']),
  run('typecheck', 'pnpm', ['-r', '--workspace-concurrency=8', 'typecheck']),
  run('typecheck node', bin('tsc'), ['-p', 'tsconfig.json']),
  run('oxlint', bin('oxlint'), []),
  run('oxfmt', bin('oxfmt'), ['--check']),
  run('vitest', bin('vitest'), ['run']),
  Promise.all(builds).then((c) =>
    c.some(Boolean) ? 1 : run('build-contents', process.execPath, ['tests/build-contents.ts']),
  ),
]);
const failed = codes.some(Boolean);
console.log(`\n${failed ? 'FAILED' : 'passed'} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exit(failed ? 1 : 0);
