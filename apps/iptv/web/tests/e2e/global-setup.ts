// E2E/perf servers (DESIGN §7.2, §7.3): the IPTV mock (small scale by default; specs pick other scales per URL with
// the `/x/scale=user/` toggle) plus a static server for dist/ over http and https. Ephemeral ports, so parallel
// checkouts never collide; URLs reach the workers through process.env. Builds web + tizen + webos when a dist is
// missing (MONKTV_E2E_REBUILD=1 forces it).
import { execSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';
// @ts-ignore untyped .mjs test helper
import { serveStatic } from './static-server.mjs';

const WEB = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');
const WS = resolve(WEB, '../../..');

export default async function globalSetup(): Promise<() => Promise<void>> {
  for (const t of ['web', 'tizen', 'webos']) {
    const d = resolve(WEB, 'dist', t);
    if (process.env.MONKTV_E2E_REBUILD === '1' || !existsSync(resolve(d, 'index.html')) || !existsSync(resolve(d, 'data-worker.js')) || !existsSync(resolve(d, 'epg-addon.js'))) {
      execSync(`pnpm run build:${t}`, { cwd: WEB, stdio: 'inherit' });
    }
  }
  const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: 0 });
  const certs = resolve(WS, 'tests/iptv-mock/.certs');
  const tls = existsSync(resolve(certs, 'key.pem')) ? { key: readFileSync(resolve(certs, 'key.pem')), cert: readFileSync(resolve(certs, 'cert.pem')) } : undefined;
  const http = await serveStatic(resolve(WEB, 'dist'));
  const https = tls ? await serveStatic(resolve(WEB, 'dist'), { tls }) : undefined;
  process.env.MONKTV_E2E_MOCK = m.url;
  process.env.MONKTV_E2E_MOCK_HTTPS = m.httpsUrl ?? '';
  process.env.MONKTV_E2E_APP = http.url;
  process.env.MONKTV_E2E_APP_HTTPS = https?.url ?? '';
  process.env.MONKTV_E2E_DIST = resolve(WEB, 'dist');
  process.env.MONKTV_E2E_RUN = String(Date.now());
  return async () => { await http.close(); await https?.close(); await m.close(); };
}
