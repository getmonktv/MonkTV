import { defineConfig } from '@playwright/test';
import { chromium, firefox, webkit } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Uses the exact browser build this Playwright expects, or else the newest one already installed (no download).
const cache =
  process.env.PLAYWRIGHT_BROWSERS_PATH ??
  join(homedir(), process.platform === 'darwin' ? 'Library/Caches/ms-playwright' : '.cache/ms-playwright');
function installed(
  expected: string,
  prefix: string,
  find: (dir: string) => string | undefined,
): string | false | undefined {
  if (existsSync(expected)) return undefined; // the default works
  const dirs = existsSync(cache)
    ? readdirSync(cache)
        .filter((d) => d.indexOf(prefix) === 0)
        .sort()
        .reverse()
    : [];
  for (const d of dirs) {
    const p = find(join(cache, d));
    if (p && existsSync(p)) return p;
  }
  return false;
}
const sub = (dir: string, file: string) => {
  const s = readdirSync(dir).find((d) => existsSync(join(dir, d, file)));
  return s && join(dir, s, file);
};
const browsers = [
  {
    name: 'chromium',
    type: 'chromium' as const,
    path: installed(chromium.executablePath(), 'chromium_headless_shell-', (d) => sub(d, 'chrome-headless-shell')),
  },
  {
    name: 'webkit',
    type: 'webkit' as const,
    path: installed(webkit.executablePath(), 'webkit-', (d) => join(d, 'pw_run.sh')),
  },
  {
    name: 'firefox',
    type: 'firefox' as const,
    path: installed(
      firefox.executablePath(),
      'firefox-',
      (d) => sub(d, 'Nightly.app/Contents/MacOS/firefox') ?? join(d, 'firefox/firefox'),
    ),
  },
].filter((b) => b.path !== false);

export default defineConfig({
  testDir: '.',
  timeout: 180_000,
  workers: 1,
  reporter: [['list']],
  outputDir: '../../../../test-results/player-browser',
  projects: browsers.map((b) => ({
    name: b.name,
    use: {
      browserName: b.type,
      launchOptions: {
        ...(b.path ? { executablePath: b.path } : {}),
        ...(b.type === 'chromium' ? { args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] } : {}),
      },
    },
  })),
});
