// User-like end-to-end tests of the web build: Chromium, keys like a remote at 1920×1080 and clicks at 390×844.
// Offline and silent: the IPTV mock (tests/iptv-mock, started by global-setup.ts on free ports) serves the panel, the
// streams and TMDB / Cinemeta answers; every other request is answered locally or blocked (helpers.ts). The app runs
// on the Vite dev server with the mock's TMDB key. Screenshots go to MONKTV_E2E_SHOTS (default test-results/e2e-shots).
//   pnpm e2e
import { defineConfig } from '@playwright/test';
import { chromium } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.MONKTV_E2E_PORT || 5291);

// The browser build this Playwright expects, or else the newest headless shell already installed (no download).
function chromiumPath(): string | undefined {
  if (existsSync(chromium.executablePath())) return undefined;
  const cache =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
  const dirs = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => d.indexOf('chromium_headless_shell-') === 0)
        .sort()
        .reverse()
    : [];
  for (const d of dirs) {
    const sub = readdirSync(join(cache, d)).find((x) => existsSync(join(cache, d, x, 'chrome-headless-shell')));
    if (sub) return join(cache, d, sub, 'chrome-headless-shell');
  }
  return undefined;
}
const executablePath = chromiumPath();

export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './global-setup.ts',
  outputDir: '../../../../test-results/app-e2e',
  use: {
    baseURL: `http://localhost:${PORT}`,
    headless: true,
    locale: 'en-US',
    actionTimeout: 20_000,
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'],
    },
  },
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
  webServer: {
    // --bypass-lock: another dev server of this project (a developer's) may run beside the tests.
    command: `pnpm exec vite --mode web --port ${PORT} --strictPort --bypass-lock`,
    cwd: fileURLToPath(new URL('../..', import.meta.url)),
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { MONKTV_TMDB_KEY: 'tmdb-test-key' },
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
