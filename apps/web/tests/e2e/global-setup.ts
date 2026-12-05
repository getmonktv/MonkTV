// The perf suite's mocks (the e2e suite has its own per worker: fixtures.ts), on free ports for the whole run; their URLs reach the tests
// through process.env.
// The perf suite asks for a bigger scale (MONKTV_MOCK_SCALE).
import { join } from 'node:path';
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

export default async function globalSetup(): Promise<() => Promise<void>> {
  const m = await startMock({ scale: process.env.MONKTV_MOCK_SCALE || 'small', port: 0, port2: 0, httpsPort: 0 });
  const s = await startStremio();
  const j = await startJellyfin({
    movies: 30,
    file: STREAMS && join(STREAMS, 'mp4_h264_aac.mp4'),
  });
  const k = await startTrackers();
  process.env.MONKTV_E2E_MOCK = m.url;
  process.env.MONKTV_E2E_TRACKERS = k.url;
  process.env.MONKTV_E2E_STREMIO = s.url;
  process.env.MONKTV_E2E_JELLYFIN = j.url;
  return async () => {
    await Promise.all([m.close(), s.close(), j.close(), k.close()]);
  };
}
