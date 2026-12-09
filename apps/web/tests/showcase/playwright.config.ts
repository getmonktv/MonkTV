// The README's screenshots and clips (docs/media/): the e2e build (MONKTV_E2E_BUILD, its dev stand-ins) served as built,
// headless Chromium, one test at a time. Its catalog is Blender Studio's open films (catalog.ts), downloaded once into
// test-results/showcase-cache; the IPTV mock is the source. Needs ffmpeg and cwebp/img2webp (libwebp) on the PATH.
//   pnpm showcase    (MONKTV_SHOWCASE_PORT to move the port)
import { defineConfig } from '@playwright/test';
import base from '../e2e/playwright.config';

const PORT = Number(process.env.MONKTV_SHOWCASE_PORT || 5395);
const DIST = '../../test-results/showcase/dist';
const chromium = base.projects!.find((p) => p.name === 'chromium')!;

export default defineConfig({
  ...base,
  testDir: '.',
  timeout: 600_000,
  fullyParallel: false,
  workers: 1,
  outputDir: '../../../../test-results/showcase/output',
  use: { ...base.use, baseURL: `http://localhost:${PORT}` },
  projects: [chromium],
  webServer: {
    ...base.webServer,
    command:
      `pnpm exec vite build --mode web --outDir ${DIST} --emptyOutDir --logLevel error && ` +
      `pnpm exec vite preview --mode web --outDir ${DIST} --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
  } as typeof base.webServer,
});
