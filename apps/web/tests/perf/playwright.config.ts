// Slow-TV performance of the webOS build (lowEnd and isTV: a Chrome/68 user agent), at CPU throttle 1×, 6× and 20×,
// offline against the IPTV mock at scale 'user' (about 9k channels). Not part of `pnpm e2e`: it builds the TV target
// and takes minutes.
//   pnpm perf            (MONKTV_PERF_RATES=1,6 to choose the rates; MONKTV_PERF_DIST=<dir> measures a webOS build made
//                         elsewhere, an older version for instance)
// Results: test-results/perf/results.json and a table on stdout.
import { defineConfig } from '@playwright/test';
import base from '../e2e/playwright.config';

const PORT = Number(process.env.MONKTV_PERF_PORT || 5391);
// Read by the e2e global setup, which starts the mock.
process.env.MONKTV_MOCK_SCALE = 'user';
const DIST = process.env.MONKTV_PERF_DIST || '../../test-results/perf/dist';

export default defineConfig({
  ...base,
  testDir: '.',
  globalSetup: '../e2e/global-setup.ts',
  timeout: 60 * 60_000,
  outputDir: '../../../../test-results/perf/out',
  use: { ...base.use, baseURL: `http://localhost:${PORT}/` },
  webServer: {
    // A production build of the webOS target with the mock's TMDB key, served as built.
    command:
      `${process.env.MONKTV_PERF_DIST ? '' : `pnpm exec vite build --mode webos --outDir ${DIST} --emptyOutDir --logLevel error && `}` +
      `pnpm exec vite preview --mode webos --outDir ${DIST} --port ${PORT} --strictPort`,
    cwd: new URL('../..', import.meta.url).pathname,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: { MONKTV_TMDB_KEY: 'tmdb-test-key' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
