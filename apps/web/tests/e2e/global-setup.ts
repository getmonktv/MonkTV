// The IPTV, Stremio and Jellyfin mocks on free ports for the whole run; their URLs reach the tests through process.env.
// The perf suite asks for a bigger scale (MONKTV_MOCK_SCALE).
import { fileURLToPath } from 'node:url';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../tests/iptv-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { start as startStremio } from '../../../../tests/stremio-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { start as startJellyfin } from '../../../../tests/jellyfin-mock/server.mjs';

export default async function globalSetup(): Promise<() => Promise<void>> {
  const m = await startMock({ scale: process.env.MONKTV_MOCK_SCALE || 'small', port: 0, port2: 0, httpsPort: 0 });
  const s = await startStremio();
  const j = await startJellyfin({
    movies: 30,
    file: fileURLToPath(new URL('../../../../test-streams/mp4_h264_aac.mp4', import.meta.url)),
  });
  process.env.MONKTV_E2E_MOCK = m.url;
  process.env.MONKTV_E2E_STREMIO = s.url;
  process.env.MONKTV_E2E_JELLYFIN = j.url;
  return async () => {
    await Promise.all([m.close(), s.close(), j.close()]);
  };
}
