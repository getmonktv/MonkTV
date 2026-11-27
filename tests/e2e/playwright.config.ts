import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

const edge = existsSync('/Applications/Microsoft Edge.app') || existsSync('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe') || existsSync('/opt/microsoft/msedge/msedge');
const chromiumArgs = ['--autoplay-policy=no-user-gesture-required', '--mute-audio'];

export default defineConfig({
  testDir: '.',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: '../../test-results/e2e.json' }]],
  use: { baseURL: 'http://localhost:4000', ignoreHTTPSErrors: true },
  webServer: { command: 'node tests/server.mjs', cwd: '../..', url: 'http://localhost:4000/__stats', reuseExistingServer: true },
  projects: [
    { name: 'chrome', use: { browserName: 'chromium', channel: 'chrome', launchOptions: { args: chromiumArgs } } },
    ...(edge ? [{ name: 'msedge', use: { browserName: 'chromium' as const, channel: 'msedge', launchOptions: { args: chromiumArgs } } }] : []),
    { name: 'firefox', use: { browserName: 'firefox', launchOptions: { firefoxUserPrefs: { 'media.autoplay.default': 0, 'media.volume_scale': '0.0' } } } },
    { name: 'webkit-engine-not-safari', use: { browserName: 'webkit' } },
  ],
});
