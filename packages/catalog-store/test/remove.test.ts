// Removing a source while its data is being written, the groups of a section, and the user record as it is in memory.
import { describe, expect, it } from 'vitest';
import type { LiveRow, MovieRow } from '@monktv/source-core';
import { createCatalogStore } from '../src/index';
import { createMemoryBackend, type MemoryBackend } from '../src/memory';

const NOW = Date.UTC(2026, 10, 28, 20, 0, 0);
const opts = { deviceClass: 'desktop' as const, now: () => NOW };
const PAIR = { u: 'USER1', p: 'SECRET1' };
const CAT = [{ rid: '1', name: 'All', order: 0 }];
const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 5); });
const gate = () => { let open!: () => void; const wait = new Promise<void>((r) => { open = r; }); return { wait, open }; };

const live = (n: number): LiveRow[] => Array.from({ length: n }, (_x, i) => ({
  rid: i + 1, name: `Channel ${i}`, cats: [0], ext: 0, epgId: `ch${i}`,
  loc: { k: 'url' as const, url: `http://p.example/live/${PAIR.u}/${PAIR.p}/${i}.ts` },
}));
const movies = (names: string[]): MovieRow[] => names.map((name, i) => ({ rid: 100 + i, name, cats: [0], ext: 0 }));

async function storeWith() {
  const b = createMemoryBackend();
  const store = createCatalogStore(b, opts);
  await store.open();
  const write = (n: number) => {
    const w = store.writer('src_a', ['live'], { pairs: [PAIR] });
    w.live!.categories(CAT);
    w.live!.rows(live(n));
    return w;
  };
  return { b, store, write };
}
/** Everything of the source in the backend. */
const left = (b: MemoryBackend): string[] => [
  ...b.chunks.keys(), ...b.manifestMap.keys(), ...b.secretMap.keys(), ...Array.from(b.kvMap.keys()).filter((k) => k.includes('src_a')),
  ...Object.keys((b.kvMap.get('epg:#') as object | undefined) ?? {}),
];

describe('removeSource while the source is being written', () => {
  it.each(['secrets.set', 'putGeneration'] as const)('during a commit, waiting in %s', async (at) => {
    const { b, store, write } = await storeWith();
    const g = gate();
    let reached = false;
    const hold = <A extends unknown[], R>(f: (...a: A) => Promise<R>) => async (...a: A): Promise<R> => { reached = true; await g.wait; return f(...a); };
    if (at === 'secrets.set') b.secrets.set = hold(b.secrets.set); else b.putGeneration = hold(b.putGeneration.bind(b));
    const commit = write(3).commit();
    const refused = expect(commit).rejects.toMatchObject({ code: 'REMOVED' });
    await tick();
    expect(reached).toBe(true);
    const removed = store.removeSource('src_a');
    expect(store.snapshot('src_a')).toBeUndefined();
    await tick();
    g.open();
    await refused;
    await removed;
    expect(left(b)).toEqual([]);
    expect(store.snapshot('src_a')).toBeUndefined();
  });

  it('a writer or an EPG writer made before the removal cannot commit after it; a new one can', async () => {
    const { b, store, write } = await storeWith();
    await write(2).commit();
    const w = write(3), e = store.epg.writer('src_a');
    e.programmes([{ ch: 'ch1', start: NOW / 1000, stop: NOW / 1000 + 60, title: 'T' }]);
    await store.removeSource('src_a');
    await expect(w.commit()).rejects.toMatchObject({ code: 'REMOVED' });
    await expect(e.commit()).rejects.toMatchObject({ code: 'REMOVED' });
    expect(left(b)).toEqual([]);
    expect(store.epg.horizon('src_a')).toBe(0);
    await write(1).commit();
    expect(store.snapshot('src_a')!.live!.count).toBe(1);
  });

  it('during derive', async () => {
    const { b, store, write } = await storeWith();
    await write(3).commit();
    const g = gate();
    const put = b.putGeneration.bind(b);
    b.putGeneration = async (...a) => { await g.wait; return put(...a); };
    const refused = expect(store.derive('src_a')).rejects.toMatchObject({ code: 'REMOVED' });
    await tick();
    const removed = store.removeSource('src_a');
    g.open();
    await refused;
    await removed;
    expect(left(b)).toEqual([]);
    expect(store.snapshot('src_a')).toBeUndefined();
  });

  it('during an EPG commit', async () => {
    const { b, store, write } = await storeWith();
    await write(3).commit();
    const g = gate();
    const set = b.kv.set;
    b.kv.set = async (k, v) => { if (k === 'epg:src_a') await g.wait; return set(k, v); };
    const e = store.epg.writer('src_a');
    e.programmes([{ ch: 'ch1', start: NOW / 1000, stop: NOW / 1000 + 60, title: 'T', desc: 'D' }]);
    const refused = expect(e.commit()).rejects.toMatchObject({ code: 'REMOVED' });
    await tick();
    const removed = store.removeSource('src_a');
    g.open();
    await refused;
    await removed;
    expect(left(b)).toEqual([]);
    expect(store.epg.horizon('src_a')).toBe(0);
    expect((await store.epg.nowNext([0], 'src_a')).title).toEqual([]);
  });

  it('a generation kept in memory (quota) goes too', async () => {
    const { b, store, write } = await storeWith();
    b.inject('putGeneration', () => Object.assign(new Error('full'), { name: 'QuotaExceededError' }), 2);
    await write(3).commit();
    expect(store.warnings).toContain('memory-only');
    await store.removeSource('src_a');
    expect(left(b)).toEqual([]);
    await write(2).commit();
    expect((await store.row('src_a', 'live', 1)).name).toBe('Channel 1');
  });
});

describe('groupOf', () => {
  it('the derived group, its first row first, then provider order; the row alone before derive and out of range', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const w = store.writer('src_a', ['live', 'movie']);
    w.live!.categories(CAT);
    w.live!.rows(['Uno HD', 'Due', 'Uno FHD', 'Uno 4K'].map((name, i) => ({ rid: i + 1, name, cats: [0], ext: 0 })));
    w.movie!.categories(CAT);
    w.movie!.rows(movies(['Toy Story 2', 'Other', 'Toy Story 3', 'Toy Story 2 (4K)']));
    await w.commit();
    expect(store.groupOf('src_a', 'live', 2)).toEqual([2]);
    await store.derive('src_a');
    expect(store.groupOf('src_a', 'live', 3)).toEqual([0, 2, 3]);
    expect(store.groupOf('src_a', 'live', 1)).toEqual([1]);
    expect(store.groupOf('src_a', 'movie', 3)).toEqual([0, 3]);
    expect(store.groupOf('src_a', 'movie', 2)).toEqual([2]);
    expect([store.groupOf('src_a', 'movie', 99), store.groupOf('src_a', 'series', 0), store.groupOf('src_b', 'movie', 0)]).toEqual([[99], [0], [0]]);
  });
});

describe('userRecord', () => {
  it('a copy of the record in memory, at the moment a change is announced', async () => {
    const b = createMemoryBackend();
    const store = createCatalogStore(b, opts);
    await store.open();
    const seen: string[][] = [];
    store.user.on(() => { seen.push(store.userRecord().favorites); });
    const a = store.user.setFavorite('src_a|live|1', true), c = store.user.setFavorite('src_a|live|2', true);
    expect(seen).toEqual([['src_a|live|1'], ['src_a|live|1', 'src_a|live|2']]);
    await Promise.all([a, c]);
    store.userRecord().favorites.push('x');
    expect(store.userRecord().favorites).toEqual(['src_a|live|1', 'src_a|live|2']);
  });
});
