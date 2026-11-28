// Budget (DESIGN §6): 14 MB-shaped gz XMLTV with the channel filter ingests in ≤ 500 ms in Node (reported; asserted
// ≤ 1.5 s). Peak RSS / heap deltas are reported. The document is the synthetic user-scale XMLTV widened to 3 days.
import { describe, expect, it } from 'vitest';
import { buildNameIndex, ingestXmltv } from '../src/index';
import { fflateGunzip, nativeGunzip } from '../src/gunzip';
import type { GunzipLike } from '../src/index';
import { enc, gz, reader, split } from './helpers';
// @ts-ignore -- plain ESM module without types
import { generate } from '../../../fixtures/iptv/gen.mjs';

const fx = generate({ seed: 1, scale: 'user' });
const plain = enc.encode([...fx.xmltv({ days: [-1, 2] })].join(''));
const z = gz(plain);
const live = JSON.parse([...fx.files.find((f: { path: string }) => f.path === 'player_api/get_live_streams.json').chunks()].join('')) as { epg_channel_id?: string | null }[];
const owned = new Set(live.map((r) => r.epg_channel_id).filter((v): v is string => !!v).map((s) => s.trim().toLowerCase()));
const window: [number, number] = [fx.catalog.anchor - 86400, fx.catalog.anchor + 2 * 86400];

async function once(g: GunzipLike) {
  const rss0 = process.memoryUsage().rss, heap0 = process.memoryUsage().heapUsed;
  let rss = rss0, heap = heap0, n = 0;
  const sink = {
    channel() { /* counted by the result */ },
    programmes(b: readonly unknown[]) {
      n += b.length;
      const m = process.memoryUsage();
      if (m.rss > rss) rss = m.rss;
      if (m.heapUsed > heap) heap = m.heapUsed;
    },
  };
  const t = performance.now();
  const res = await ingestXmltv(reader(split(z, 65536)), sink, { owned, window, gunzip: () => Promise.resolve(g) });
  const ms = performance.now() - t;
  return { ms, res, n, rssMB: (rss - rss0) / 1048576, heapMB: (heap - heap0) / 1048576 };
}

describe('perf', () => {
  it.each([['fflate', fflateGunzip], ['native', () => nativeGunzip() as GunzipLike]] as const)(
    '%s: 14 MB-shaped gz XMLTV with the owned filter', async (name, make) => {
      expect(plain.length).toBeGreaterThan(13 * 1048576);
      await once(make()); // warm-up (JIT, lazy fflate import)
      const runs = [await once(make()), await once(make()), await once(make())].sort((a, b) => a.ms - b.ms);
      const med = runs[1]!;
      console.log(`[report] xmltv ${name}: ${(plain.length / 1048576).toFixed(1)} MB plain / ${(z.length / 1048576).toFixed(2)} MB gz, ` +
        `${med.res.channels} channels, ${med.res.programmes} programmes kept (${med.res.dropped} dropped), median ${med.ms.toFixed(0)} ms ` +
        `(budget 500 ms), peak RSS delta ${med.rssMB.toFixed(1)} MB, peak heap delta ${med.heapMB.toFixed(1)} MB`);
      expect(med.res.programmes).toBe(med.n);
      expect(med.res.programmes).toBeGreaterThan(20_000);
      expect(med.ms).toBeLessThan(1500);
    }, 60_000);

  it('fflate + name index over the 9,086 live names (unowned channels matched by name)', async () => {
    const names = live.map((r) => (r as { name?: string }).name ?? '');
    const t0 = performance.now();
    const nameIndex = buildNameIndex((i) => names[i] as string, names.length);
    const build = performance.now() - t0;
    const t = performance.now();
    const res = await ingestXmltv(reader(split(z, 65536)), { channel() {}, programmes() {} }, { owned, window, nameIndex, gunzip: () => Promise.resolve(fflateGunzip()) });
    const ms = performance.now() - t;
    console.log(`[report] xmltv fflate + name index: build ${build.toFixed(0)} ms, ingest ${ms.toFixed(0)} ms, ${res.programmes} programmes`);
    expect(ms).toBeLessThan(1500);
  }, 60_000);
});
