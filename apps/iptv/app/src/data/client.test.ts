/// <reference types="node" />
// DataClient (DESIGN §2.7): worker boot and fallback, user writes to a real data host over both kinds of
// port, storage warnings, and which hot sections it asks for.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import { createCatalogStore, migrateUser, sectionFromExport, SNAPSHOT_FORMAT, type HotExport } from '@monktv/catalog-store';
import { createMemoryBackend, type MemoryBackend } from '@monktv/catalog-store/memory';
import type { ItemKey, MediaKind, SourceRecord } from '@monktv/source-core';
import { bootDataPort, createDataClient, PING_TIMEOUT_MS } from './client';
import { createRpcClient, localPortPair, serveRpc, type HostImpl, type PortLike } from './rpc';
import { createDataHost } from './worker-main';

const closers: (() => void)[] = [];
afterEach(() => { closers.splice(0).forEach((f) => f()); });

/** Structured clone as across a Worker boundary (MessageChannel), or values by reference (the no-worker fallback). */
const PORTS: Record<string, () => [PortLike, PortLike]> = {
  'local pair': localPortPair,
  MessageChannel: () => {
    const ch = new MessageChannel();
    closers.push(() => { ch.port1.close(); ch.port2.close(); });
    return [ch.port1, ch.port2].map((p) => {
      const port: PortLike = { onmessage: null, postMessage: (m, tr) => p.postMessage(m, tr as never) };
      p.on('message', (data: unknown) => port.onmessage?.({ data }));
      return port;
    }) as [PortLike, PortLike];
  },
};

function memPrefs() { const m = new Map<string, string>(); return { get: (k: string) => m.get(k), set: (k: string, v: string) => { m.set(k, v); } }; }

/** Serves a host that has no plugins and no network on `port`. */
function serveHost(port: PortLike, openBackend: () => Promise<MemoryBackend>): void {
  createDataHost({
    plugins: { target: { id: 'web', liveFormats: ['ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' }, loadSource: () => Promise.reject(new Error('none')) },
    descriptors: [], inBuild: new Set(), openBackend, memoryBackend: () => createMemoryBackend(),
    fetch: () => Promise.reject(new Error('no network')), loadEpgAddon: () => Promise.reject(new Error('none')), thread: 'ui',
  }).serve(port);
}

describe('bootDataPort', () => {
  afterEach(() => { vi.useRealTimers(); });
  const pong = (port: PortLike, thread: 'worker' | 'ui'): void => { serveRpc(port, { ping: () => ({ pong: true, thread }) } as unknown as HostImpl); };
  /** A worker port, what answers its messages, and how often it was terminated. */
  function worker() {
    const [ui, side] = localPortPair();
    const w = Object.assign(ui, { ended: 0, terminate() { w.ended++; } });
    return { w, side };
  }
  const inThread = () => { const [ui, side] = localPortPair(); pong(side, 'ui'); return Promise.resolve(ui); };

  it('uses a worker that answers ping', async () => {
    const { w, side } = worker();
    pong(side, 'worker');
    const b = await bootDataPort({ makeWorker: () => w, inThread: () => Promise.reject(new Error('not needed')) });
    expect(b.thread).toBe('worker');
    expect(await b.rpc.call('ping')).toEqual({ pong: true, thread: 'worker' });
    expect(w.ended).toBe(0);
  });

  it('runs the host on this thread when the worker cannot be made, or refuses ping', async () => {
    const thrown = await bootDataPort({ makeWorker: () => { throw new Error('file://'); }, inThread });
    expect([thrown.thread, await thrown.rpc.call('ping')]).toEqual(['ui', { pong: true, thread: 'ui' }]);
    const { w, side } = worker();
    serveRpc(side, {} as HostImpl);
    expect((await bootDataPort({ makeWorker: () => w, inThread })).thread).toBe('ui');
    expect(w.ended).toBe(1);
  });

  it('a silent worker is terminated once after 3 s; its late answer changes nothing', async () => {
    vi.useFakeTimers();
    const { w, side } = worker();
    const asked: { id: number }[] = [];
    side.onmessage = (ev) => { asked.push(ev.data as { id: number }); };
    let booted: Awaited<ReturnType<typeof bootDataPort>> | undefined;
    void bootDataPort({ makeWorker: () => w, inThread }).then((b) => { booted = b; });
    await vi.advanceTimersByTimeAsync(PING_TIMEOUT_MS - 1);
    expect([w.ended, booted]).toEqual([0, undefined]);
    await vi.advanceTimersByTimeAsync(1);
    expect([w.ended, booted!.thread]).toEqual([1, 'ui']);
    side.postMessage({ t: 'res', id: asked[0]!.id, ok: false, e: { name: 'Error', message: 'late' } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(w.ended).toBe(1);
    expect(await booted!.rpc.call('ping')).toEqual({ pong: true, thread: 'ui' });
  });
});

describe('storage warnings of init', () => {
  const warnings = async (openBackend: () => Promise<MemoryBackend>) => {
    const [ui, side] = localPortPair();
    serveHost(side, openBackend);
    const data = createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
    await data.ready;
    return data.warnings();
  };
  it('memory fallback, discarded snapshot, or none', async () => {
    const stale = createMemoryBackend();
    stale.plantManifest({ format: (SNAPSHOT_FORMAT + 1) as never, source: 'src_old', gen: 1, rev: 0, builtAt: 0, sections: {} });
    expect(await warnings(() => Promise.reject(new Error('no indexedDB')))).toEqual(['memory-only']);
    expect(await warnings(() => Promise.resolve(stale))).toEqual(['resync']);
    expect(await warnings(() => Promise.resolve(stale))).toEqual([]);
  });
});

it('init() is rejected when the saved sources cannot be read', async () => {
  const b = createMemoryBackend();
  b.kv.get = (k) => (k === 'app:sources' ? Promise.reject(new Error('read')) : Promise.resolve(undefined));
  const [ui, side] = localPortPair();
  serveHost(side, () => Promise.resolve(b));
  await expect(createRpcClient(ui).call('init', {})).rejects.toThrow('read');
});

describe.each(Object.keys(PORTS))('user state over %s', (kind) => {
  const backend = createMemoryBackend();
  /** A client on a new host over the same storage, and the number of `user` calls it sent. */
  async function open() {
    const [ui, side] = PORTS[kind]!();
    serveHost(side, () => Promise.resolve(backend));
    const post = ui.postMessage;
    const sent = { user: 0 };
    ui.postMessage = (msg, tr) => { if ((msg as { m: string }).m === 'user') sent.user++; post(msg, tr); };
    const data = createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
    await data.ready;
    return { user: data.user, sent };
  }
  const LIVE = 'src_a|live|1' as ItemKey, FILM = 'src_a|movie|2' as ItemKey;

  it('every write is saved, shown at once, and sends its own copy of the values', async () => {
    const { user, sent } = await open();
    sent.user = 0;
    let seen = '';
    let notified = 0;
    user.on(() => { notified++; seen = JSON.stringify([user.favorites(), user.history(), user.progress(FILM), user.isWatched(LIVE), user.groups('src_a')]); });
    const now = (): string => { const s = seen; seen = ''; return s; };

    const fav = user.setFavorite(LIVE, true);
    expect(now()).toContain(LIVE);                                         // before any answer
    await fav;
    await user.setFavorite(LIVE, true);                                    // unchanged: still sent
    expect(sent.user).toBe(2);
    const hist = user.pushHistory(FILM);
    expect(now()).toContain(`["${FILM}"]`);
    await hist;
    const p = { pos: 10, dur: 1000, at: 5 };
    const prog = user.setProgress(FILM, p);
    p.pos = 99;
    expect(now()).toContain('{"pos":10,"dur":1000,"at":5}');
    await prog;
    const keys: ItemKey[] = [LIVE];
    const watched = user.setWatched(keys, true);
    keys.push(FILM);
    expect(now()).toContain('true');
    await watched;
    const prefs = { hidden: ['h'], renamed: { a: 'b' } as Record<string, string>, order: ['o'], locked: ['l'] };
    const groups = user.setGroups('src_a', prefs);
    prefs.hidden.push('x'); prefs.renamed.c = 'd'; prefs.order.push('x'); prefs.locked.push('x');
    const saved = { hidden: ['h'], renamed: { a: 'b' }, locked: ['l'], order: ['o'] };
    expect(now()).toContain(JSON.stringify(saved));
    await groups;
    const match = user.setEpgMatch('src_a', 7, 'uno.it');
    expect(user.epgMatch('src_a', 7)).toBeUndefined();                     // waits for the answer
    await match;
    expect(user.epgMatch('src_a', 7)).toBe('uno.it');
    expect(user.epgMatch('src_a', '7')).toBe('uno.it');
    await user.pin.set('1234');
    expect(user.pin.isSet()).toBe(true);
    expect([await user.pin.verify('1234'), await user.pin.verify('0000')]).toEqual([true, false]);
    expect(sent.user).toBe(8);
    expect(notified).toBe(15);                                             // each write: at once, and when the worker made the change

    const again = (await open()).user;                                     // what was really saved
    expect([again.favorites(), again.history(), again.progress(FILM)]).toEqual([[LIVE], [FILM], { pos: 10, dur: 1000, at: 5 }]);
    expect([again.isWatched(LIVE), again.isWatched(FILM)]).toEqual([true, false]);
    expect(again.groups('src_a')).toEqual(saved);
    expect([again.epgMatch('src_a', 7), again.pin.isSet()]).toEqual(['uno.it', true]);
  });

  it('false, undefined and clear remove what was saved', async () => {
    const { user } = await open();
    expect([user.isFavorite(LIVE), user.isWatched(LIVE), user.epgMatch('src_a', 7), user.pin.isSet()]).toEqual([true, true, 'uno.it', true]);
    await user.setFavorite(LIVE, false);
    await user.setWatched([LIVE], false);
    await user.setEpgMatch('src_a', 7, undefined);
    await user.pin.clear();
    for (const u of [user, (await open()).user]) {
      expect([u.isFavorite(LIVE), u.isWatched(LIVE), u.epgMatch('src_a', 7), u.pin.isSet()]).toEqual([false, false, undefined, false]);
    }
    expect((backend.kvMap.get('user') as { epg: unknown }).epg).toEqual({ src_a: {} });
  });
});

describe.each(Object.keys(PORTS))('the order of user writes and records over %s', (kind) => {
  const A = 'src_a|live|1' as ItemKey, B = 'src_a|live|2' as ItemKey;
  const tick = (ms = 10): Promise<void> => new Promise((r) => { setTimeout(r, ms); });
  async function open(b = createMemoryBackend()) {
    const [ui, side] = PORTS[kind]!();
    serveHost(side, () => Promise.resolve(b));
    const rpc = createRpcClient(ui);
    const data = createDataClient({ boot: Promise.resolve({ rpc, thread: 'ui' }), prefs: memPrefs() });
    await data.ready;
    return { b, rpc, user: data.user };
  }

  it('a write never shows the old value again, also while it is being saved', async () => {
    const { b, user } = await open();
    const set = b.kv.set;
    b.kv.set = async (k, v) => { await tick(); return set(k, v); };
    const seen: boolean[] = [];
    user.on(() => { seen.push(user.isFavorite(A)); });
    await user.setFavorite(A, true);
    await tick();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(false);
  });

  it('two quick writes never undo each other', async () => {
    const { b, user } = await open();
    const set = b.kv.set;
    b.kv.set = async (k, v) => { await tick(); return set(k, v); };
    const seen: string[] = [];
    const first = user.setFavorite(A, true);
    const second = user.setFavorite(B, true);
    const third = user.setFavorite(A, false);
    user.on(() => { seen.push(user.favorites().join()); });
    await Promise.all([first, second, third]);
    await tick();
    expect(Array.from(new Set(seen))).toEqual([B]);
    expect((b.kvMap.get('user') as { favorites: string[] }).favorites).toEqual([B]);
  });

  it('a change the worker made is shown, and kept with the pending writes', async () => {
    const { b, rpc, user } = await open();
    const set = b.kv.set;
    b.kv.set = async (k, v) => { await tick(); return set(k, v); };
    const mine = user.setFavorite(A, true);
    await rpc.call('user', { op: 'setFavorite', a: [B, true] });          // not through this client's user state
    expect([user.isFavorite(A), user.isFavorite(B)]).toEqual([true, true]);
    await mine;
    await rpc.call('user', { op: 'setFavorite', a: [B, false] });
    expect([user.isFavorite(A), user.isFavorite(B)]).toEqual([true, false]);
  });

  it('a write that cannot be saved stays shown, is refused, and is saved with the next one', async () => {
    const { b, user } = await open();
    await user.setGroups('src_a', { hidden: [], renamed: {}, locked: [] });
    b.inject('kvSet', new Error('disk full'));
    await expect(user.setGroups('src_a', { hidden: [], renamed: {}, locked: ['x'] })).rejects.toThrow('disk full');
    expect(user.groups('src_a').locked).toEqual(['x']);
    await user.setFavorite(A, true);
    expect(user.groups('src_a').locked).toEqual(['x']);
    expect((b.kvMap.get('user') as { groups: { src_a: { locked: string[] } } }).groups.src_a.locked).toEqual(['x']);
  });
});

it('user records that arrive out of order: the older one is ignored; a pending write is made again on a newer one', async () => {
  const [ui, side] = localPortPair();
  const A = 'src_a|live|1' as ItemKey, B = 'src_a|live|2' as ItemKey;
  const snap = (n: number, ...favorites: ItemKey[]) => ({ n, rec: Object.assign(migrateUser({}), { favorites }) });
  let answer: ((v: ReturnType<typeof snap>) => void) | undefined;
  const emit = serveRpc(side, {
    init: () => ({ sources: [], warnings: [] }),
    user: (op: { op: string }) => (op.op === 'get' ? snap(3, A) : new Promise((r) => { answer = r; })),
  } as unknown as HostImpl);
  const data = createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
  await data.ready;
  const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 1); });
  emit('user', snap(2));
  await tick();
  expect(data.user.favorites()).toEqual([A]);
  const write = data.user.setFavorite(B, true);
  emit('user', snap(5, A));
  await tick();
  expect(data.user.favorites()).toEqual([A, B]);
  emit('user', snap(7, B));
  await tick();
  answer!(snap(6, A, B));
  await write;
  expect(data.user.favorites()).toEqual([B]);
});

describe('user writes before the stored record is loaded', () => {
  const LIVE = 'src_a|live|1' as ItemKey, SEEN = 'src_a|live|2' as ItemKey;
  /** A stored record with a favourite, progress and a PIN. */
  async function stored(): Promise<MemoryBackend> {
    const b = createMemoryBackend();
    const [ui, side] = localPortPair();
    serveHost(side, () => Promise.resolve(b));
    const rpc = createRpcClient(ui);
    await rpc.call('init', {});
    await rpc.call('user', { op: 'setFavorite', a: [LIVE, true] });
    await rpc.call('user', { op: 'setProgress', a: [LIVE, { pos: 1, dur: 2, at: 3 }] });
    await rpc.call('user', { op: 'pinSet', pin: '1234' });
    return b;
  }
  /** A new host whose first read of the user record waits for `first`; `asked` resolves when the host asks for it. */
  function slow(b: MemoryBackend, first: () => Promise<unknown>) {
    const get = b.kv.get;
    let n = 0;
    let mark = (): void => undefined;
    const asked = new Promise<void>((r) => { mark = r; });
    b.kv.get = (k) => { if (k !== 'user' || n++) return get(k); mark(); return first().then(() => get(k)); };
    const [ui, side] = localPortPair();
    serveHost(side, () => Promise.resolve(b));
    return { rpc: createRpcClient(ui), asked };
  }

  it('wait for it: favourite, progress and PIN stay, the history item is added, the order is kept', async () => {
    const b = await stored();
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const { rpc, asked } = slow(b, () => gate);
    const init = rpc.call('init', {});
    await asked;
    const writes = [
      rpc.call('user', { op: 'pushHistory', a: [LIVE] }), rpc.call('user', { op: 'pushHistory', a: [SEEN] }),
      rpc.call('user', { op: 'setFavorite', a: [SEEN, true] }), rpc.call('user', { op: 'setFavorite', a: [SEEN, false] }),
    ];
    await new Promise((r) => setTimeout(r, 10));
    release();
    await init;
    await Promise.all(writes);
    const rec = b.kvMap.get('user') as ReturnType<typeof migrateUser>;
    expect([rec.favorites, rec.history, rec.progress]).toEqual([[LIVE], [SEEN, LIVE], { [LIVE]: { pos: 1, dur: 2, at: 3 } }]);
    expect([await rpc.call('pinVerify', '1234'), await rpc.call('pinVerify', '0000')]).toEqual([true, false]);
  });

  it('a PIN check waits for it too: a wrong PIN never passes early', async () => {
    const b = await stored();
    let release = (): void => undefined;
    const gate = new Promise<void>((r) => { release = r; });
    const { rpc, asked } = slow(b, () => gate);
    const init = rpc.call('init', {});
    await asked;
    const wrong = rpc.call('pinVerify', '0000'), right = rpc.call('pinVerify', '1234');
    await new Promise((r) => setTimeout(r, 10));
    release();
    await init;
    expect([await wrong, await right]).toEqual([false, true]);
  });

  it('a failed load rejects them, then and later, and nothing is overwritten', async () => {
    const b = await stored();
    const before = JSON.stringify(b.kvMap.get('user'));
    let fail = (): void => undefined;
    const { rpc, asked } = slow(b, () => new Promise((_r, j) => { fail = () => j(new Error('read failed')); }));
    const init = rpc.call('init', {});
    init.catch(() => undefined);
    await asked;
    const early = rpc.call('user', { op: 'pushHistory', a: [SEEN] });
    early.catch(() => undefined);
    const pin = rpc.call('user', { op: 'pinClear' });
    pin.catch(() => undefined);
    await new Promise((r) => setTimeout(r, 10));
    fail();
    await expect(init).rejects.toThrow('read failed');
    await expect(early).rejects.toThrow('read failed');
    await expect(pin).rejects.toThrow('read failed');
    await expect(rpc.call('user', { op: 'setFavorite', a: [SEEN, true] })).rejects.toThrow('read failed');
    expect(JSON.stringify(b.kvMap.get('user'))).toBe(before);
  });

  it('a start that fails in another step does not leave them waiting', async () => {
    const b = await stored();
    b.inject('manifests', new Error('no manifests'));
    const [ui, side] = localPortPair();
    serveHost(side, () => Promise.resolve(b));
    const rpc = createRpcClient(ui);
    await expect(rpc.call('init', {})).rejects.toThrow('no manifests');
    const u = await rpc.call('user', { op: 'pushHistory', a: [SEEN] });
    expect([u.rec.favorites, u.rec.history]).toEqual([[LIVE], [SEEN]]);
  });
});

it('the app\'s own secrets are kept in the secrets store across hosts, under their own prefix, and never in the kv store', async () => {
  const b = createMemoryBackend();
  const open = () => {
    const [ui, side] = PORTS.MessageChannel!();
    serveHost(side, () => Promise.resolve(b));
    return createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
  };
  await open().setUiSecret('meta:tmdb:apiKey', '0123456789');              // sent before init has answered: it waits
  expect(Array.from(b.secretMap)).toEqual([['ui:meta:tmdb:apiKey', '0123456789']]);
  expect(JSON.stringify(Array.from(b.kvMap))).not.toContain('0123456789');
  const next = open();
  expect(await next.uiSecrets(['meta:tmdb:apiKey', 'meta:x:y'])).toEqual({ 'meta:tmdb:apiKey': '0123456789' });
  expect((await next.diagnostics()).join()).not.toContain('0123456789');
  await next.setUiSecret('meta:tmdb:apiKey');
  expect(b.secretMap.size).toBe(0);
});

it('matchTitles and search wait for the user record, so a locked category is never shown; `unlocked` reaches the store', async () => {
  const b = createMemoryBackend();
  const store = createCatalogStore(b, { deviceClass: 'desktop', now: () => 0 });
  await store.open();
  const w = store.writer('src_a', ['movie']);
  w.movie!.categories([{ rid: 'a', name: 'Film', order: 0 }, { rid: 'b', name: 'Altri', order: 1 }]);
  await w.movie!.rows([{ rid: 1, name: 'Matrix (1999)', cats: [0], tmdb: 603, ext: 4 }, { rid: 2, name: 'Matrix (1999)', cats: [1], tmdb: 603, ext: 4 }]);
  await w.commit();
  await store.user.setGroups('src_a', { hidden: [], renamed: {}, locked: ['b'] });
  const get = b.kv.get;
  let release = (): void => undefined;
  let mark = (): void => undefined;
  const gate = new Promise<void>((r) => { release = r; }), asked = new Promise<void>((r) => { mark = r; });
  b.kv.get = (k) => { if (k !== 'user') return get(k); mark(); return gate.then(() => get(k)); };
  const [ui, side] = PORTS.MessageChannel!();
  serveHost(side, () => Promise.resolve(b));
  const data = createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
  await asked;
  await new Promise((r) => setTimeout(r, 10));                             // the rows are loaded by now
  const early = data.matchTitles([{ tmdb: 603, titles: ['Matrix'], year: 1999 }]);
  const earlySearch = data.search('matrix', { kinds: ['movie'], limit: 10 });
  await new Promise((r) => setTimeout(r, 10));                             // the call has reached the host
  release();
  expect(await early).toEqual([[{ source: 'src_a', idx: 0, sure: true }]]);
  expect((await earlySearch).hits.map((h) => h.idx)).toEqual([0]);
  const unlocked = { unlocked: true };
  expect((await data.matchTitles([{ tmdb: 603, titles: ['Matrix'], year: 1999 }], unlocked))[0]!.map((x) => x.idx)).toEqual([0, 1]);
  expect((await data.search('matrix', { kinds: ['movie'], limit: 10, ...unlocked })).hits.map((h) => h.idx).sort()).toEqual([0, 1]);
  expect(await data.matchTitles([{ titles: ['Matrix'], year: 1999 }])).toEqual([[]]);
  expect(await data.matchTitles([{ titles: ['Matrix'], year: 1999 }], { deep: true })).toEqual([[{ source: 'src_a', idx: 0, sure: true }]]);
});

it('the groups (and their locks) are known before the host answers: hot rows are read first at a start', async () => {
  const prefs = memPrefs(), b = createMemoryBackend();
  const start = (host: boolean) => {
    const [ui, side] = localPortPair();
    if (host) serveHost(side, () => Promise.resolve(b));
    return createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' as const }), prefs });
  };
  const first = start(true);
  expect(first.user.groups('src_a').locked).toEqual([]);
  await first.ready;
  const groups = { hidden: ['h'], renamed: { r: 'R' }, locked: ['b'], order: ['b', 'h'] };
  await first.user.setGroups('src_a', groups);
  expect(start(false).user.groups('src_a')).toEqual(groups);              // the host never answers
  const again = start(true);
  await again.ready;
  expect(again.user.groups('src_a')).toEqual(groups);
  await again.user.setGroups('src_a', { ...groups, locked: [] });
  expect(start(false).user.groups('src_a').locked).toEqual([]);
  prefs.set('tuo.groups', '{broken');
  expect(start(false).user.groups('src_a').locked).toEqual([]);
});

describe('hot sections', () => {
  const hot = (source: string, kind: MediaKind): HotExport => ({
    source, kind, gen: 1, rev: 0, meta: { count: 0, widths: {}, chunks: {} }, prefixes: [], columns: {}, transfer: [],
  });

  it('a hot event that comes during a load wins; nothing of a removed source is kept', async () => {
    const [ui, side] = localPortPair();
    let answer = (): void => undefined;
    const emit = serveRpc(side, {
      init: () => ({ sources: ['src_a', 'src_b'].map((id) => ({ id }) as SourceRecord), active: 'src_a', warnings: [] }),
      user: () => ({ n: 0, rec: migrateUser({}) }),
      hot: (source: string, k: MediaKind) => (k === 'live' ? new Promise((r) => { answer = () => r(hot(source, k)); }) : undefined),
    } as unknown as HostImpl);
    const data = createDataClient({ boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs: memPrefs() });
    const tick = (): Promise<void> => new Promise((r) => { setTimeout(r, 1); });
    await tick();
    emit('hot', { ...hot('src_a', 'live'), gen: 9 });
    await tick();
    const newer = data.section('src_a', 'live');
    answer();
    await data.ready;
    expect((newer as { gen?: number }).gen).toBe(9);
    expect(data.section('src_a', 'live')).toBe(newer);

    emit('account', { source: 'src_a', account: { info: { status: 'active' }, checkedAt: 1 } });
    await tick();
    expect(data.account('src_a')!.checkedAt).toBe(1);
    emit('sources', { list: [{ id: 'src_b' } as SourceRecord], active: 'src_b' });
    emit('hot', hot('src_a', 'live'));
    emit('account', { source: 'src_a', account: { info: { status: 'active' }, checkedAt: 2 } });
    emit('status', { source: 'src_a', phase: 'live' });
    const told: (string | undefined)[] = [];
    data.sync.on((s) => { told.push(s.source); });
    await tick();
    expect([data.section('src_a', 'live'), data.account('src_a')]).toEqual([undefined, undefined]);
    expect(told).toEqual(['src_b']);
  });

  it('startup and a source switch ask only for the missing kinds, one after the other', async () => {
    const [ui, side] = localPortPair();
    const log: string[] = [];
    let busy = false;
    const impl: Partial<HostImpl> = {
      init: () => { log.push('init'); return { sources: ['src_a', 'src_b'].map((id) => ({ id }) as SourceRecord), active: 'src_a', warnings: [] }; },
      user: () => { log.push('user'); return { n: 0, rec: migrateUser({}) }; },
      setActive: (id) => { log.push(`setActive ${id}`); },
      hot: (async (source: string, kind: MediaKind) => {
        log.push(`${busy ? 'too early: ' : ''}${source} ${kind}`);
        busy = true;
        await new Promise((r) => setTimeout(r, 1));
        busy = false;
        return source === 'src_b' && kind === 'series' ? undefined : hot(source, kind);
      }) as never,
    };
    serveRpc(side, impl as HostImpl);
    const prefs = memPrefs();
    prefs.set('tuo.active', 'src_a');
    const data = createDataClient({
      boot: Promise.resolve({ rpc: createRpcClient(ui), thread: 'ui' }), prefs,
      readHot: async (source, kind) => (kind === 'movie' ? sectionFromExport(hot(source, kind)) : undefined),
    });
    const changes: string[] = [];
    data.sync.on((s) => { changes.push(`${s.source} ${['live', 'movie', 'series'].filter((k) => data.section(s.source!, k as MediaKind)).join()}`); });
    await data.ready;
    expect(log.splice(0)).toEqual(['init', 'user', 'src_a live', 'src_a series']);
    expect(changes.splice(0)).toEqual(['src_a movie', 'src_a live,movie,series']);
    expect(JSON.parse(prefs.get('tuo.sources')!)).toEqual([{ id: 'src_a' }, { id: 'src_b' }]);

    const switchTo = async (id: string): Promise<void> => {
      data.setActiveSource(id);
      expect([data.activeSource(), prefs.get('tuo.active'), changes.length]).toEqual([id, id, 1]);   // at once
      while (changes.length < 2) await new Promise((r) => setTimeout(r, 1));
    };
    await switchTo('src_b');
    expect(log.splice(0)).toEqual(['setActive src_b', 'src_b live', 'src_b movie', 'src_b series']);
    expect(changes.splice(0)).toEqual(['src_b ', 'src_b live,movie']);
    await switchTo('src_a');
    expect(log.splice(0)).toEqual(['setActive src_a']);
    expect(changes.splice(0)).toEqual(['src_a live,movie,series', 'src_a live,movie,series']);
    await switchTo('src_b');
    expect(log.splice(0)).toEqual(['setActive src_b', 'src_b series']);
  });
});
