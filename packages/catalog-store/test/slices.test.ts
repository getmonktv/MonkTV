// Pauses (React Native): the same bytes as without them, and nothing stale is stored when something changes meanwhile.
import { expect, it, vi } from 'vitest';
// @ts-ignore -- plain ESM module without types
import { generate } from '../../../fixtures/iptv/gen.mjs';
import { createCatalogStore } from '../src/index';
import { createMemoryBackend } from '../src/memory';
import { eachRow, sortRows } from '../src/slices';
import { feed, FIXTURE_PAIR, fixtureRows } from './fixture-rows';

const tick = (): Promise<void> => Promise.resolve();
const opts = { deviceClass: 'desktop' as const, now: () => 1_700_000_000_000 };
const small = fixtureRows(generate({ seed: 1, scale: 'small' }).catalog, { locators: true });

it('sortRows with pauses = the plain sort, for every size around the run and merge limits', async () => {
  let seed = 7;
  const rnd = (n: number): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  for (const n of [0, 1, 2, 511, 512, 513, 1023, 1024, 1025, 1537, 5000]) {
    const v = Uint32Array.from({ length: n }, () => rnd(50)); // many equal keys: the index decides
    const cmp = (a: number, b: number): number => (v[b]! - v[a]!) || (a - b);
    const idx = (): Uint32Array => Uint32Array.from({ length: n }, (_x, i) => i);
    const breathe = vi.fn(tick);
    const a = idx();
    expect(await sortRows(a, cmp, breathe)).toBe(a);
    expect(a).toEqual(idx().sort(cmp));
    expect(breathe.mock.calls.length > 0).toBe(n > 512);
  }
});

it('eachRow visits every row once, in order, and asks for a pause often', async () => {
  const seen: number[] = [];
  const breathe = vi.fn(tick);
  await eachRow(1000, (i) => { seen.push(i); }, breathe);
  expect([seen.length, seen[0], seen[999], breathe.mock.calls.length]).toEqual([1000, 0, 999, 16]);
});

const run = async (breathe?: () => Promise<void> | undefined) => {
  const b = createMemoryBackend();
  const store = createCatalogStore(b, breathe ? { ...opts, breathe } : opts);
  await store.open();
  const w = store.writer('src_a', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
  await feed(w, small);
  await w.commit();
  return { b, store };
};
const bytes = (b: ReturnType<typeof createMemoryBackend>): Record<string, string> => {
  const out: Record<string, string> = {};
  b.chunks.forEach((v, k) => { out[k] = Buffer.from(v).toString('base64'); });
  return out;
};

it('commit, derive and the guide store the same bytes with and without pauses', async () => {
  const breathe = vi.fn(tick);
  const [x, y] = [await run(), await run(breathe)];
  const during = breathe.mock.calls.length;
  for (const { store } of [x, y]) {
    await store.derive('src_a');
    const e = store.epg.writer('src_a');
    for (let c = 0; c < 40; c++) e.programmes(Array.from({ length: 30 }, (_x, i) => ({ ch: `c${39 - c}`, start: 1000 * (30 - i), stop: 1000 * (31 - i), title: `t${i % 7}` })) as never);
    await e.commit();
  }
  expect(during).toBeGreaterThan(0);
  expect(breathe.mock.calls.length).toBeGreaterThan(during);
  expect(bytes(y.b)).toEqual(bytes(x.b));
  expect([...y.b.kvMap.entries()]).toEqual([...x.b.kvMap.entries()]);
});

/** Runs `act` once, in the first pause after `arm()`. */
const inPause = (act: () => Promise<unknown>) => {
  let armed = false, done: Promise<unknown> | undefined;
  return { arm: () => { armed = true; }, done: () => done, breathe: (): Promise<void> | undefined => {
    if (!armed) return undefined;
    armed = false;
    done = act();
    return done.then(() => undefined);
  } };
};

it('a commit during a derive pause wins: the derive of the older rows stores nothing', async () => {
  const p = inPause(async () => {
    const w = h.store.writer('src_a', ['live'], { pairs: [FIXTURE_PAIR] });
    w.live!.categories([{ rid: 'n', name: 'N', order: 0 }] as never);
    await w.live!.rows([{ rid: 1, name: 'New', cats: [0] }] as never);
    await w.commit();
  });
  const h = await run(p.breathe);
  p.arm();
  await h.store.derive('src_a');
  await p.done();
  const live = h.store.snapshot('src_a')!.live!;
  expect([live.count, live.name(0)]).toEqual([1, 'New']);
  const again = createCatalogStore(h.b, opts);
  await again.open();
  expect(again.snapshot('src_a')!.live!.name(0)).toBe('New');
});

it.each(['commit', 'derive', 'guide'] as const)('a source removed during a pause of %s stays removed', async (step) => {
  let removal: Promise<void> | undefined, armed = false;
  // The removal starts while the step is paused, and waits for it: the pause must not wait for the removal.
  const breathe = (): Promise<void> | undefined => {
    if (!armed) return undefined;
    armed = false;
    return Promise.resolve().then(() => { removal = store.removeSource('src_a'); });
  };
  const b = createMemoryBackend();
  const store = createCatalogStore(b, { ...opts, breathe });
  await store.open();
  const w = store.writer('src_a', ['live', 'movie', 'series'], { pairs: [FIXTURE_PAIR] });
  await feed(w, small);
  const guide = store.epg.writer('src_a');
  guide.programmes(Array.from({ length: 600 }, (_x, i) => ({ ch: 'c', start: i, stop: i + 1, title: 't' })) as never);
  if (step !== 'commit') await w.commit();
  armed = true;
  await expect(step === 'commit' ? w.commit() : step === 'derive' ? store.derive('src_a') : guide.commit()).rejects.toMatchObject({ code: 'REMOVED' });
  expect(removal).toBeDefined();
  await removal;
  expect([store.snapshot('src_a'), b.chunks.size, b.manifestMap.size, b.secretMap.size, [...b.kvMap.keys()].filter((k) => k.includes('src_a'))])
    .toEqual([undefined, 0, 0, 0, []]);
});
