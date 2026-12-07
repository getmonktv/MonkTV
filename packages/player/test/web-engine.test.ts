import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Format } from '../src/types';
import { createWebEngine, liveConfig, support } from '../src/web/engine';

const device = vi.hoisted(() => ({ isTV: false }));
vi.mock('@monktv/platform', () => ({ platform: device }));

/** A web engine on a <video> that claims `claims` and fails (code 4, before any data) each file it opens. */
function setup(claims: string[]) {
  vi.stubGlobal('document', {
    createElement: () => ({ canPlayType: (t: string) => (claims.includes(t) ? 'maybe' : '') }),
  });
  const v = Object.assign(new EventTarget(), {
    textTracks: Object.assign(new EventTarget(), { length: 0 }),
    error: null as { code: number; message: string } | null,
    src: '',
    preload: '',
    playbackRate: 1,
    volume: 1,
    removeAttribute: () => undefined,
    load: () => undefined,
  });
  const engine = createWebEngine();
  engine.attach(v as unknown as HTMLVideoElement);
  return async (format: Format) => {
    const opened = engine.open(
      { url: 'http://example.com/file', format, live: false },
      new AbortController().signal,
      () => undefined,
    );
    await Promise.resolve();
    v.error = { code: 4, message: '' };
    v.dispatchEvent(new Event('error'));
    return opened.then(
      () => 'opened',
      (e: { reason: string }) => e.reason,
    );
  };
}

afterEach(() => {
  device.isTV = false;
  vi.unstubAllGlobals();
});

describe('web engine: Matroska', () => {
  it('a TV that answers nothing for it tries it; a browser that answers nothing does not', () => {
    setup([]);
    expect(support('mkv')).toBe('no');
    device.isTV = true;
    expect(support('mkv')).toBe('maybe');
    expect(support('mp4')).toBe('no');
  });

  it('a TV that could not open it says unsupported (the next candidate), a claimed format refused', async () => {
    device.isTV = true;
    const open = setup(['video/mp4']);
    expect(await open('mkv')).toBe('unsupported');
    expect(await open('mp4')).toBe('refused');
  });
});

// mpegts.js cannot run in Node (it needs MSE): its seam is checked in its own source, as hls.js's is in gate.test.ts.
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
