// Prepares a release: node scripts/release.ts 0.2.0 (or 0.2.0-beta). Writes the version where each build reads it, adds
// the release's section to CHANGELOG.md (git-cliff, cliff.toml), commits and tags. It pushes nothing, so it can be tried
// on a clone. Run by .github/workflows/release.yml, with GITHUB_TOKEN (the authors' @handles) and NOTES (the file that
// takes the section alone, the GitHub Release's text).
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const git = (...args: string[]): string => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

/** Where the version is written. The packages/ are never published: theirs mean nothing. */
const PLACES: [file: string, version: RegExp][] = [
  ['apps/native/package.json', /(?<="version": ")[\d.]+/], // Android, iPhone, iPad, Apple TV
  ['apps/web/package.json', /(?<="version": ")[\d.]+/], // the web app, every web TV and the desktop's UI
  ['apps/web/targets/tizen/config.xml', /(?<=<widget [^>]* version=")[\d.]+/],
  ['apps/web/targets/webos/appinfo.json', /(?<="version": ")[\d.]+/],
  ['apps/desktop/CMakeLists.txt', /(?<=project\(MonkTV VERSION )[\d.]+/],
  ['apps/vega/package.json', /(?<="version": ")[\d.]+/],
  ['apps/vega/manifest.toml', /(?<=^version = ")[\d.]+/m],
  ['packages/sources/src/jellyfin/index.ts', /(?<=const VERSION = ')[\d.]+/], // what a Jellyfin server lists
];

const version = (process.argv[2] ?? '').replace(/^v/, '');
// The stores and the manifests take numbers only: a suffix (-alpha) stays in the tag and the changelog.
const numbers = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))(?:-[0-9A-Za-z.-]+)?$/.exec(version)?.[1];
if (!numbers) throw new Error(`"${version}" is not a version: 0.2.0 or 0.2.0-beta`);
const tag = `v${version}`;
if (git('tag', '-l', tag)) throw new Error(`${tag} already exists`);
if (git('status', '--porcelain')) throw new Error('commit or stash your changes first');

for (const [file, at] of PLACES) {
  const path = resolve(root, file);
  const text = readFileSync(path, 'utf8');
  if (!at.test(text)) throw new Error(`${file}: no version found`);
  writeFileSync(path, text.replace(at, numbers));
}

const cliff = (...args: string[]): void => {
  const offline = process.env.GITHUB_TOKEN ? [] : ['--offline'];
  const all = ['dlx', 'git-cliff@2.14.2', ...offline, '--unreleased', '--tag', tag, ...args];
  execFileSync('pnpm', all, { cwd: root, stdio: 'inherit' });
};
if (process.env.NOTES) {
  cliff('--strip', 'all', '--output', process.env.NOTES);
  const community = '[r/MonkTV](https://www.reddit.com/r/MonkTV/)';
  appendFileSync(process.env.NOTES, `\nTried it? Tell us on which device, and what you would add: ${community}\n`);
}
cliff('--prepend', 'CHANGELOG.md');
const oxfmt = resolve(root, 'node_modules/.bin/oxfmt');
if (existsSync(oxfmt)) execFileSync(oxfmt, ['CHANGELOG.md'], { cwd: root, stdio: 'inherit' });

git('commit', '--quiet', '-m', `Release ${tag}`, '--', 'CHANGELOG.md', ...PLACES.map(([file]) => file));
git('tag', '-a', tag, '-m', `MonkTV ${version}`);
console.log(`${tag} is ready on ${git('rev-parse', '--short', 'HEAD')}`);
