// User-like end-to-end tests of the web build: Chromium, keys like a remote at 1920×1080 and clicks at 390×844; the
// phone tests (@phone in the title) also in WebKit as an iPhone 14 (390×844, touch). Offline and silent: the IPTV mock
// (tests/iptv-mock, started per worker by fixtures.ts on free ports) serves the panel, the streams and TMDB / Cinemeta answers;
// every other request is answered locally or blocked (helpers.ts). The app is a production build of the web target with
// the mock's TMDB key, served as built (a page loads in a fraction of the dev server's time). Screenshots go to MONKTV_E2E_SHOTS (default test-results/e2e-shots).
//   pnpm e2e           Chromium, every test
//   pnpm e2e:iphone    WebKit iPhone, the @phone tests
import { defineConfig, devices } from '@playwright/test';
import { chromium, webkit } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.MONKTV_E2E_PORT || 5291);
const DIST = '../../test-results/e2e/dist';

const cache =
  process.env.PLAYWRIGHT_BROWSERS_PATH ??
  join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
/** The installed builds of a browser, newest first. */
const installed = (prefix: string): string[] =>
  existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => d.indexOf(prefix) === 0)
        .sort()
        .reverse()
    : [];

// The browser build this Playwright expects, or else the newest one already installed (no download).
function chromiumPath(): string | undefined {
  if (existsSync(chromium.executablePath())) return undefined;
  for (const d of installed('chromium_headless_shell-')) {
    const sub = readdirSync(join(cache, d)).find((x) => existsSync(join(cache, d, x, 'chrome-headless-shell')));
    if (sub) return join(cache, d, sub, 'chrome-headless-shell');
  }
  return undefined;
}
function webkitPath(): string | undefined {
  if (existsSync(webkit.executablePath())) return undefined;
  const d = installed('webkit-').find((x) => existsSync(join(cache, x, 'pw_run.sh')));
  return d ? join(cache, d, 'pw_run.sh') : undefined;
}
const executablePath = chromiumPath();
const webkitExecutable = webkitPath();

export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  // Each worker has its own mocks (fixtures.ts). The tests mostly wait on the app and the video, not the CPU: 8 at once
  // took half the time of 4 with no failure, even on a loaded machine (Dec 2026).
  fullyParallel: true,
  workers: 8,
  reporter: [['list']],
  outputDir: '../../../../test-results/app-e2e',
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    locale: 'en-US',
    actionTimeout: 20_000,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        browserName: 'chromium',
        launchOptions: {
          ...(executablePath ? { executablePath } : {}),
          args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
        },
      },
    },
    {
      name: 'webkit-iphone',
      grep: /@phone/,
      use: {
        ...devices['iPhone 14'],
        browserName: 'webkit',
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 3,
        isMobile: true,
        hasTouch: true,
        launchOptions: webkitExecutable ? { executablePath: webkitExecutable } : {},
      },
    },
  ],
  webServer: {
    command:
      `pnpm exec vite build --mode web --outDir ${DIST} --emptyOutDir --logLevel error && ` +
      `pnpm exec vite preview --mode web --outDir ${DIST} --port ${PORT} --strictPort`,
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      // The dev stand-ins (?phone=1, ?look=) in this build only.
      MONKTV_E2E_BUILD: '1',
      MONKTV_TMDB_KEY: 'tmdb-test-key',
      // Synthetic app keys: Trakt and SIMKL answer from tests/trackers-mock (helpers.ts).
      MONKTV_TRAKT_CLIENT_ID: 'trakt-test-id',
      MONKTV_TRAKT_CLIENT_SECRET: 'trakt-test-secret',
      MONKTV_SIMKL_CLIENT_ID: 'simkl-test-id',
      // Where the "Use the MonkTV app" button leads in a browser that cannot play something (never opened by tests).
      MONKTV_APP_URL_DESKTOP: 'https://example.org/monktv/desktop',
      MONKTV_APP_URL_IOS: 'https://example.org/monktv/ios',
      MONKTV_APP_URL_ANDROID: 'https://example.org/monktv/android',
    },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
