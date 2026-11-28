// Builds web + tizen when their dist is missing (TUO_SMOKE_REBUILD=1 forces it) and serves the mock at small scale.
// The mock URL reaches the tests through process.env (set before the workers start).
import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
// @ts-ignore untyped .mjs test helper
import { startMock } from '../../../../../tests/iptv-mock/server.mjs';

const WEB = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');

export default async function globalSetup(): Promise<() => Promise<void>> {
  for (const t of ['web', 'tizen']) {
    if (process.env.TUO_SMOKE_REBUILD === '1' || !existsSync(resolve(WEB, 'dist', t, 'index.html')) || !existsSync(resolve(WEB, 'dist', t, 'data-worker.js'))) {
      execSync(`pnpm run build:${t}`, { cwd: WEB, stdio: 'inherit' });
    }
  }
  const m = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false });
  process.env.TUO_SMOKE_MOCK = m.url;
  process.env.TUO_SMOKE_DIST = resolve(WEB, 'dist');
  return async () => { await m.close(); };
}
