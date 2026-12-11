// The VIDAA build as a Hisense TV opens it: built, served over http:// (VIDAA runs apps from a URL), 1920×1080, a VIDAA
// U6 user agent (Chromium 88: lowEnd), remote keys only, the e2e suite's mocks. Playwright's Chromium, not 88: its
// locators need Chromium 105+ (docs/handoff.md).
//   pnpm e2e:vidaa
import { defineConfig } from '@playwright/test';
import base from '../e2e/playwright.config';

const PORT = Number(process.env.MONKTV_E2E_PORT || 5291);
const DIST = '../../test-results/vidaa/dist';
const e2e = base.projects!.find((p) => p.name === 'chromium')!;

export default defineConfig({
  ...base,
  testDir: '.',
  // One at a time: the tests share one IPTV mock, and V1 and V7 check its maxStreams, which two tests streaming at once
  // would read as 2.
  fullyParallel: false,
  workers: 1,
  globalSetup: '../global-setup.ts',
  outputDir: '../../../../test-results/vidaa/out',
  projects: [
    {
      name: 'vidaa',
      use: {
        ...e2e.use,
        viewport: { width: 1920, height: 1080 },
        userAgent:
          'Mozilla/5.0 (X11; Linux aarch64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/88.0.4324.187 Safari/537.36 ' +
          'VIDAA/6.0(Hisense;SmartTV;55A6G;MTK9602/V0000.06.12A.N0406;UHD;55A6G;)',
      },
    },
  ],
  webServer: {
    command:
      `pnpm exec vite build --mode vidaa --outDir ${DIST} --emptyOutDir --logLevel error && ` +
      `pnpm exec vite preview --mode vidaa --outDir ${DIST} --port ${PORT} --strictPort --bypass-lock`,
    cwd: new URL('../..', import.meta.url).pathname,
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 300_000,
    env: { MONKTV_TMDB_KEY: 'tmdb-test-key' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
