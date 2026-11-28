import { defineConfig } from '@playwright/test';

// Store contract on real IndexedDB in Chromium, Firefox and WebKit, plus the user-scale snapshot write/read timings.
// Nothing here plays media; the browsers are muted anyway (SILENCE rule).
const PORT = 4187;
export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: {
    command: `pnpm exec vite packages/catalog-store/test/browser --port ${PORT} --strictPort`,
    cwd: '../../../..',
    url: `http://localhost:${PORT}/`,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium', launchOptions: { args: ['--mute-audio'] } } },
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0' } } } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
