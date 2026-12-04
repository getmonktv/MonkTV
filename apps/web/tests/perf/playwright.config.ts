// Slow-TV performance of the webOS build (lowEnd and isTV: a Chrome/68 user agent), at CPU throttle 1×, 6× and 20×,
// offline against the IPTV mock at scale 'user' (about 9k channels); a source's first sync (sync.spec.ts: the longest
// task while it downloads and parses); a large Trakt account's first sync (accounts.spec.ts); and loading
// (loading.spec.ts): the web build on a phone and the webOS build, with the HTTP cache on, behind a local HTTPS front for the catalog and its images. Not
// part of `pnpm e2e`: it builds two targets and takes minutes.
//   pnpm perf            (MONKTV_PERF_RATES=1,6 to choose the rates; MONKTV_PERF_DIST=<dir> measures a webOS build made
//                         elsewhere, an older version for instance)
// Ports: MONKTV_PERF_PORT (webOS, 5391), MONKTV_PERF_WEB_PORT (web, 5393), MONKTV_PERF_FRONT_PORT (HTTPS front, 5392).
// Results: test-results/perf/results.json, sync-results.json, loading.json and a table on stdout.
import { defineConfig, type PlaywrightTestConfig } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import base from '../e2e/playwright.config';

const PORT = Number(process.env.MONKTV_PERF_PORT || 5391);
const WEB_PORT = Number(process.env.MONKTV_PERF_WEB_PORT || 5393);
const FRONT_PORT = Number(process.env.MONKTV_PERF_FRONT_PORT || 5392);
// Read by the e2e global setup, which starts the mock.
process.env.MONKTV_MOCK_SCALE = 'user';
const DIST = process.env.MONKTV_PERF_DIST || '../../test-results/perf/dist';
const WEB_DIST = '../../test-results/perf/dist-web';
const cwd = new URL('../..', import.meta.url).pathname;
/** A production build of a target with the mock's TMDB key, served as built. */
const served = (mode: string, port: number, dist: string, build: boolean) => ({
  command:
    `${build ? `pnpm exec vite build --mode ${mode} --outDir ${dist} --emptyOutDir --logLevel error && ` : ''}` +
    `pnpm exec vite preview --mode ${mode} --outDir ${dist} --port ${port} --strictPort`,
  cwd,
  url: `http://localhost:${port}/`,
  reuseExistingServer: false,
  timeout: 300_000,
  // Synthetic keys: the catalog and the Trakt / SIMKL mocks (accounts.spec.ts).
  env: {
    MONKTV_TMDB_KEY: 'tmdb-test-key',
    MONKTV_TRAKT_CLIENT_ID: 'trakt-test-id',
    MONKTV_TRAKT_CLIENT_SECRET: 'trakt-test-secret',
    MONKTV_SIMKL_CLIENT_ID: 'simkl-test-id',
  },
  stdout: 'ignore' as const,
  stderr: 'pipe' as const,
});

/** The hosts loading.spec.ts's HTTPS front answers for. */
export const FRONT_HOSTS = ['image.tmdb.org', 'api.themoviedb.org', 'images.metahub.space'];
/** Its self-signed certificate, made at most twice a day (nothing committed). */
export const FRONT_DIR = join(new URL('../../../..', import.meta.url).pathname, 'test-results', 'perf', 'front');
function frontSpki(): string {
  mkdirSync(FRONT_DIR, { recursive: true });
  const key = join(FRONT_DIR, 'key.pem'),
    cert = join(FRONT_DIR, 'cert.pem');
  if (!existsSync(cert) || Date.now() - statSync(cert).mtimeMs > 12 * 3600_000)
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=monktv-perf'].concat([
        '-keyout',
        key,
        '-out',
        cert,
        '-addext',
        `subjectAltName=${FRONT_HOSTS.map((h) => `DNS:${h}`).join(',')}`,
      ]),
      { stdio: 'ignore' },
    );
  const pem = execFileSync('openssl', ['x509', '-in', cert, '-pubkey', '-noout']);
  const der = execFileSync('openssl', ['pkey', '-pubin', '-outform', 'der'], { input: pem });
  return execFileSync('openssl', ['dgst', '-sha256', '-binary'], { input: der }).toString('base64');
}
// The catalog's hosts resolve to the front, every other host off this machine to nothing; Chromium trusts the front's
// key (a certificate error would keep its answers out of the HTTP cache).
const frontArgs = [
  `--host-resolver-rules=${FRONT_HOSTS.map((h) => `MAP ${h} 127.0.0.1:${FRONT_PORT}`).join(', ')}, MAP * ~NOTFOUND, EXCLUDE localhost`,
  `--ignore-certificate-errors-spki-list=${frontSpki()}`,
];
const projects: PlaywrightTestConfig['projects'] = (base.projects ?? []).map((p) =>
  p.name === 'chromium'
    ? {
        ...p,
        use: {
          ...p.use,
          launchOptions: { ...p.use?.launchOptions, args: [...(p.use?.launchOptions?.args ?? []), ...frontArgs] },
        },
      }
    : p,
);

export default defineConfig({
  ...base,
  projects,
  testDir: '.',
  globalSetup: '../e2e/global-setup.ts',
  timeout: 60 * 60_000,
  outputDir: '../../../../test-results/perf/out',
  use: { ...base.use, baseURL: `http://localhost:${PORT}/` },
  webServer: [served('webos', PORT, DIST, !process.env.MONKTV_PERF_DIST), served('web', WEB_PORT, WEB_DIST, true)],
});
