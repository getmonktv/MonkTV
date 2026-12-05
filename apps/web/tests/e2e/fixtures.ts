// Each test worker has its own IPTV, Stremio, Jellyfin and Trakt / SIMKL mocks on free ports, so workers run in
// parallel and a mock's counters (streams opened, requests) only ever see one test at a time. Their URLs reach the
// helpers through process.env. Specs import `test` from here.
import { join } from 'node:path';
import { test as base } from '@playwright/test';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../tests/iptv-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { start as startStremio } from '../../../../tests/stremio-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { start as startJellyfin } from '../../../../tests/jellyfin-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { start as startTrackers } from '../../../../tests/trackers-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { STREAMS } from '../../../../tests/test-streams.mjs';

export const test = base.extend<{ fresh: void }, { mocks: void }>({
  // Every test starts with the mock's counters at zero (streams opened, in flight, requests).
  fresh: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await fetch(`${process.env.MONKTV_E2E_MOCK}/__reset`);
      await use();
    },
    { auto: true },
  ],
  mocks: [
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 });
      const s = await startStremio();
      const j = await startJellyfin({ movies: 30, file: STREAMS && join(STREAMS, 'mp4_h264_aac.mp4') });
      const k = await startTrackers();
      process.env.MONKTV_E2E_MOCK = m.url;
      process.env.MONKTV_E2E_TRACKERS = k.url;
      process.env.MONKTV_E2E_STREMIO = s.url;
      process.env.MONKTV_E2E_JELLYFIN = j.url;
      await use();
      await Promise.all([m.close(), s.close(), j.close(), k.close()]);
    },
    { scope: 'worker', auto: true },
  ],
});
export { expect } from '@playwright/test';
