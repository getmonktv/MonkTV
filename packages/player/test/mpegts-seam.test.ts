// mpegts.js cannot run in Node (it needs MSE): its seam is checked in its own source, as hls.js's is in gate.test.ts.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { liveConfig } from '../src/web/engine';

const root = dirname(createRequire(import.meta.url).resolve('mpegts.js/package.json'));
const src = (f: string) => readFileSync(join(root, 'src', f), 'utf8');

describe('mpegts.js', () => {
  it('still keeps the config its live sync reads at each timeupdate where liveConfig finds it (recheck after every update)', () => {
    expect(src('player/mse-player.ts')).toMatch(/_player_engine/);
    expect(src('player/player-engine-main-thread.ts')).toMatch(/new LiveLatencySynchronizer\(\s*this\._config/);
    expect(src('player/live-latency-synchronizer.ts')).toMatch(/_onMediaTimeUpdate[\s\S]*this\._config\.liveSync/);
    const cfg = { liveSync: true };
    expect(liveConfig({ _player_engine: { _config: cfg } })).toBe(cfg);
    expect(liveConfig({})).toBeUndefined();
  });
});
