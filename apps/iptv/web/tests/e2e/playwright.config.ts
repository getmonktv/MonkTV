// IPTV app e2e + perf (DESIGN §6, §7.3). Silence is mandatory: Chromium --mute-audio, Firefox media.volume_scale 0,
// WebKit has no mute flag, so every page is opened with ?muted=1 (the player starts muted) in every project.
// Projects:
//   chromium / firefox / webkit   functional specs against dist/web over http(s)
//   tv-file-access / tv-file-plain  dist/tizen + dist/webos from file:// (Chromium with / without --allow-file-access-from-files)
//   connections                   connections.spec.ts, Chromium only: provider connection audit (stream timeline)
//   perf                          perf.spec.ts, Chromium only (CDP throttling, heap, worker target); `pnpm iptv:perf`
import { defineConfig } from '@playwright/test';

const chromiumArgs = ['--mute-audio', '--autoplay-policy=no-user-gesture-required'];
const FUNCTIONAL = /(functional|stretch)\.spec\.ts/;

export default defineConfig({
  testDir: '.',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './global-setup.ts',
  outputDir: '../../../../../test-results/iptv-e2e',
  use: { headless: true, ignoreHTTPSErrors: true, viewport: { width: 1280, height: 720 }, actionTimeout: 20_000 },
  projects: [
    { name: 'chromium', testMatch: FUNCTIONAL, use: { browserName: 'chromium', launchOptions: { args: chromiumArgs } } },
    { name: 'firefox', testMatch: FUNCTIONAL, use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.volume_scale': '0.0', 'media.autoplay.default': 0 } } } },
    { name: 'webkit', testMatch: FUNCTIONAL, use: { browserName: 'webkit' } },
    { name: 'tv-file-access', testMatch: /tv-file\.spec\.ts/, use: { browserName: 'chromium', launchOptions: { args: [...chromiumArgs, '--allow-file-access-from-files'] } } },
    { name: 'tv-file-plain', testMatch: /tv-file\.spec\.ts/, use: { browserName: 'chromium', launchOptions: { args: chromiumArgs } } },
    { name: 'connections', testMatch: /connections\.spec\.ts/, timeout: 900_000, use: { browserName: 'chromium', launchOptions: { args: chromiumArgs } } },
    { name: 'perf', testMatch: /perf\.spec\.ts/, timeout: 900_000, use: { browserName: 'chromium', launchOptions: { args: chromiumArgs } } },
  ],
});
