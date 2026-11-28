// Smoke test of the packaged TV build from file:// (DESIGN §2.7, §7.3): Chromium only, always muted (--mute-audio and
// ?muted=1 for the player). Two projects: with and without --allow-file-access-from-files (a packaged .wgt/.ipk origin
// behaves like the former; desktop Chromium's plain file:// blocks the Worker, which exercises the in-thread fallback).
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  globalSetup: './global-setup.ts',
  use: { browserName: 'chromium', headless: true },
  projects: [
    { name: 'tizen-file-access', use: { launchOptions: { args: ['--mute-audio', '--allow-file-access-from-files'] } } },
    { name: 'tizen-file-plain', use: { launchOptions: { args: ['--mute-audio'] } } },
  ],
});
