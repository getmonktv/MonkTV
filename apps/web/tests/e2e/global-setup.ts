// The IPTV mock on free ports for the whole run; its URL reaches the tests through process.env.
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../tests/iptv-mock/server.mjs';

export default async function globalSetup(): Promise<() => Promise<void>> {
  const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 });
  process.env.MONKTV_E2E_MOCK = m.url;
  return async () => { await m.close(); };
}
