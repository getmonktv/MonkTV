// A sync in a worker, against the IPTV mock: the page and the worker are two copies of this package (each its own
// memory, lane and refusals) over one IndexedDB, joined by a MessageChannel that clones as a worker's port does.
import { platform } from '@monktv/platform';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from '../src/core/http';
import { sealTable, secretSet, state } from '../src/core/store';
import { setSyncWorker, STOP_MS } from '../src/core/thread';
import type { SyncWorker } from '../src/core/thread';
import { onChannelsChanged, openSource, removeSource, SourceError, syncPlace } from '../src/index';
import type { Source, SourceEntry, SyncProgress } from '../src/index';
import { add, allChannels, P, PE, signal, startIptvMock, U } from './helpers';
import type { Mock } from './helpers';

const g = globalThis as { indexedDB?: unknown };
g.indexedDB = new IDBFactory();
vi.mock('@monktv/platform', () => import('../../platform/src/worker'));

type Worker = typeof import('../src/core/thread');
type Platform = typeof import('../../platform/src/worker');
let m: Mock;
let worker: Worker;
/** The worker copy's platform: its own connection to the same storage. */
let wp: Platform['platform'];

/** Every message, both ways, in order. */
const log: Array<{ from: 'page' | 'worker'; m: { t: string; n?: number; step?: string } }> = [];
/** Sees each message as it is sent. */
let tapped: ((m: { t: string }) => void) | undefined;
let terminated = 0;
function start(): SyncWorker {
  const { port1, port2 } = new MessageChannel();
  const tap = (p: MessagePort, from: 'page' | 'worker'): MessagePort => {
    const send = p.postMessage.bind(p);
    p.postMessage = (msg: unknown) => {
      log.push({ from, m: msg as { t: string } });
      tapped?.(msg as { t: string });
      send(msg);
    };
    return p;
  };
  worker.serveSync(tap(port1, 'worker'));
  return Object.assign(tap(port2, 'page'), {
    terminate() {
      terminated++;
      port1.close();
      port2.close();
    },
  });
}

/** Sources opened in the page before the worker copy exists: a kind's module loads once per copy. */
const src: Record<string, Source> = {};
async function made(name: string, kind: 'xtream' | 'm3u', login: object): Promise<void> {
  const entry: SourceEntry = { id: `src_${name}`, kind, name, enabled: true };
  await secretSet(entry.id, login);
  src[name] = await openSource(entry);
}

beforeAll(async () => {
  m = await startIptvMock();
  src.x = await openSource(await add({ url: m.url, user: U, pass: P }));
  src.m = await openSource(await add({ url: `${m.url}/lists/catalog.m3u` }));
  const xt = (base: string) => ({ base, user: U, pass: P });
  await made('wipe', 'xtream', xt(m.url));
  await made('broken', 'xtream', xt(m.url));
  await made('elsewhere', 'xtream', xt(m.url));
  await made('auth', 'xtream', xt(`${m.url}/x/auth=0`));
  await made('expired', 'xtream', xt(`${m.url}/x/status=Expired`));
  await made('busy', 'xtream', xt(`${m.url}/x/rate=429`));
  await made('missing', 'm3u', { url: `${m.url}/lists/missing.m3u` });
  await made('refused', 'm3u', { url: `${m.url}/x/auth=0/get.php?username=${U}&password=${PE}` });
  // Playlists with no guide link: a sync in the page loads no guide (late, it would load the worker's copy).
  await made('down', 'm3u', { url: 'http://127.0.0.1:9/lists/plain.m3u' });
  await made('plain', 'm3u', { url: `${m.url}/lists/plain.m3u` });
  vi.resetModules();
  const fresh = await import('../../platform/src/worker');
  vi.doMock('@monktv/platform', () => fresh);
  wp = fresh.platform;
  worker = await import('../src/core/thread');
});
afterAll(async () => {
  // Nothing that crossed holds a login or a request.
  const text = JSON.stringify(log);
  for (const s of [P, PE, 'p%40ss', `/${U}/`, 'username=', 'password=', 'player_api', 'get.php', 'xmltv'])
    expect(text).not.toContain(s);
  await m.close();
});
beforeEach(() => {
  setSyncWorker(start);
  m.reset();
});

const failed = (p: Promise<unknown>): Promise<unknown> =>
  p.then(
    () => 'ok',
    (e: unknown) => e,
  );
const since = (n: number) => log.slice(n).map((l) => l.m);

/** A film of the mock's catalog whose title is plain words. */
function film(): { q: { type: 'movie'; titles: string[]; year: number }; key: string } {
  const cat = m.fixture().catalog;
  let j = 0;
  while (!/^[A-Za-z ]+$/.test(String(cat.vodRow!(j, 0).title))) j++;
  const r = cat.vodRow!(j, 0);
  return {
    q: { type: 'movie', titles: [String(r.title)], year: Number(r.year) },
    key: `m:${r.stream_id}.${r.container_extension}`,
  };
}

describe('a sync in a worker', () => {
  it('stores the lists and the guide, and the page reads them as each is stored', async () => {
    const x = src.x!;
    const changed: string[] = [];
    const off = onChannelsChanged((id) => changed.push(id));
    const seen: SyncProgress[] = [];
    const ended = terminated;
    await x.sync!(signal(), (p) => seen.push(p));
    off();
    expect(syncPlace()).toBe('worker');
    expect(terminated).toBe(ended + 1);
    expect(changed).toEqual([x.entry.id]);
    expect(seen[seen.length - 1]!.ratio).toBe(1);
    expect((await allChannels(x)).length).toBeGreaterThan(250);
    expect((await x.guideStatus!())!.guide!.matched).toBeGreaterThan(0);
    expect(await x.guide!(signal())).toBeDefined();
    const f = film();
    expect((await x.find(f.q, signal())).map((c) => c.key)).toContain(f.key);
  });

  it("the page drops its memory of the old lists before the worker's downloads", async () => {
    const x = src.x!;
    const id = x.entry.id;
    await allChannels(x);
    await x.guide!(signal());
    const held = (): string[] => ['live', 'guideObject'].filter((k) => state(id).cache.has(k));
    expect(held()).toEqual(['live', 'guideObject']);
    let atFirst: string[] | undefined;
    tapped = (m) => {
      if (m.t === 'take') atFirst ??= held();
    };
    await x.sync!(signal());
    tapped = undefined;
    expect(atFirst).toEqual([]);
  });

  it("a playlist's links: the page reads the credentials the worker stored before each list", async () => {
    const s = src.m!;
    const id = s.entry.id;
    await sealTable(id);
    const kept: boolean[] = [];
    const off = onChannelsChanged(() => kept.push(state(id).cache.has('vals')));
    await s.sync!(signal());
    off();
    expect(kept).toEqual([false]);
    const panel = (await allChannels(s)).find((c) => /^\d+$/.test(c.id))!;
    expect((await s.stream(panel.id, signal(), { ts: true })).url).toContain(`/${U}/${PE}/`);
  });

  it('one request per server across the page and the worker', async () => {
    const x = src.x!;
    const { q } = film();
    const sync = x.sync!(signal());
    // Play's count of streams in use, forced, and a search, while the worker downloads.
    for (let i = 0; i < 3; i++) {
      await x.inUse!(signal());
      await x.find(q, signal());
    }
    await sync;
    expect(m.stats().apiByAction.auth).toBe(4);
    expect(m.stats().max.api).toBe(1);
  });

  it('an abort ends once the worker freed every request', async () => {
    const from = log.length;
    const ac = new AbortController();
    const sync = failed(src.x!.sync!(ac.signal));
    await vi.waitFor(() => expect(since(from).some((l) => l.t === 'step')).toBe(true));
    ac.abort();
    expect(await sync).toMatchObject({ name: 'AbortError' });
    const msgs = since(from);
    const end = msgs.findIndex((l) => l.t === 'end');
    expect(msgs[end]).toMatchObject({ abort: true });
    for (const [i, l] of msgs.entries()) {
      const freed = msgs.findIndex((f, j) => j > i && f.t === 'free' && f.n === l.n);
      if (l.t === 'go') expect(freed > i && freed < end).toBe(true);
    }
    expect(msgs.slice(end + 1).some((l) => l.t === 'step' || l.t === 'free')).toBe(false);
    await vi.waitFor(() => expect(m.stats().inFlight.api).toBe(0), { timeout: 1000 });
  });

  it('a worker that does not stop is terminated after STOP_MS, and its request freed', async () => {
    const origin = new URL(m.url).origin;
    let killed = false;
    setSyncWorker(() => {
      const w: SyncWorker = {
        onmessage: null,
        postMessage(msg) {
          if ((msg as { t: string }).t !== 'start') return;
          answer({ t: 'ready', shared: true });
          answer({ t: 'take', n: 1, scope: '', origin, force: false });
        },
        terminate: () => void (killed = true),
      };
      const answer = (data: unknown): void => void setTimeout(() => w.onmessage?.({ data } as MessageEvent));
      return w;
    });
    const ac = new AbortController();
    const sync = failed(src.x!.sync!(ac.signal));
    await new Promise((r) => setTimeout(r, 50));
    const t0 = Date.now();
    ac.abort();
    expect(await sync).toMatchObject({ name: 'AbortError' });
    expect(Date.now() - t0).toBeGreaterThanOrEqual(STOP_MS - 20);
    expect(killed).toBe(true);
    // The server is free: a request the user waits for goes at once.
    const res = await get(`${m.url}/__stats`, { signal: signal(), force: true, timeout: 500 });
    res.body.cancel();
    expect(syncPlace()).toBe('worker');
  });

  it("a refusal the worker met keeps the page's requests away until the source is removed", async () => {
    const s = src.refused!;
    expect(await failed(s.sync!(signal()))).toMatchObject({ reason: 'auth' });
    m.reset();
    const asked = () => get(`${m.url}/__stats`, { signal: signal(), scope: s.entry.id });
    expect(await failed(asked())).toMatchObject({ reason: 'auth' });
    expect(m.stats().requests).toEqual([]);
    await removeSource(s.entry.id);
    (await asked()).body.cancel();
  });

  it('a source removed during its sync leaves nothing stored', async () => {
    const s = src.wipe!;
    const id = s.entry.id;
    const from = log.length;
    const sync = failed(s.sync!(signal()));
    await vi.waitFor(() => expect(since(from).some((l) => l.t === 'step')).toBe(true));
    const shift = failed(s.setGuideShift!(60));
    await removeSource(id);
    expect(await sync).toMatchObject({ name: 'AbortError' });
    await shift;
    const keys = await stored();
    expect(keys.filter((k) => k.startsWith(`src:${id}:`) || k.startsWith(`source:${id}`))).toEqual([]);
  });

  it("a server's refusal arrives as the SourceError it is", async () => {
    for (const [name, reason] of [
      ['auth', 'auth'],
      ['expired', 'expired'],
      ['busy', 'unreachable'],
      ['missing', 'not-a-source'],
    ] as const) {
      const e = await failed(src[name]!.sync!(signal()));
      expect(e).toBeInstanceOf(SourceError);
      expect(e).toMatchObject({ reason });
    }
    expect(syncPlace()).toBe('worker');
  });

  it('a store too full for the proof of storage moves syncs to the page, before any request', async () => {
    await platform.kv.del('sources:sync');
    const set = platform.kv.set;
    const full = Object.assign(new Error('full'), { name: 'QuotaExceededError' });
    platform.kv.set = (k, v) => (k === 'sources:sync' ? Promise.reject(full) : set(k, v));
    const started = terminated;
    try {
      expect(await failed(src.x!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
    } finally {
      platform.kv.set = set;
    }
    expect(syncPlace()).toBe('page');
    expect(terminated).toBe(started);
    expect(m.stats().requests).toEqual([]);
  });

  // Node has no location, so these run as on a file:// page, where a browser says `blocked-here` of a server that is
  // down and of one the worker may not reach.
  describe('a request no server answered', () => {
    it("makes that source's next sync a trial, and a server that is down stays the server's", async () => {
      const id = src.down!.entry.id;
      const before = terminated;
      // The page runs nothing now: the app starts the trial under the page's rules, only while nothing plays.
      expect(await failed(src.down!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
      expect(terminated).toBe(before + 1);
      expect(syncPlace(id)).toBe('page');
      expect(syncPlace()).toBe('worker');
      // The trial: the worker reaches nothing again, and the page right after it meets the outage too, so it is the
      // server's failure and the worker stays.
      expect(await failed(src.down!.sync!(signal()))).toMatchObject({ reason: 'blocked-here' });
      expect(terminated).toBe(before + 2);
      expect(syncPlace(id)).toBe('worker');
      expect(syncPlace()).toBe('worker');
    });

    it('a trial whose worker reaches the server keeps syncs in the worker', async () => {
      const id = src.plain!.entry.id;
      const fetch = wp.fetch;
      wp.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
      try {
        expect(await failed(src.plain!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
      } finally {
        wp.fetch = fetch;
      }
      expect(m.stats().requests).toEqual([]);
      expect(syncPlace(id)).toBe('page');
      // A trial stopped (a video opens) says nothing: the next sync is still the trial.
      const ac = new AbortController();
      ac.abort();
      expect(await failed(src.plain!.sync!(ac.signal))).toMatchObject({ name: 'AbortError' });
      expect(syncPlace(id)).toBe('page');
      // The server was down a while: the trial's worker gets the list, and the page tries nothing.
      const before = terminated;
      await src.plain!.sync!(signal());
      expect(terminated).toBe(before + 1);
      expect(syncPlace(id)).toBe('worker');
      expect(syncPlace()).toBe('worker');
      expect((await allChannels(src.plain!)).length).toBeGreaterThan(0);
    });

    it('moves syncs to the page when the page gets further right after the worker reached nothing again', async () => {
      const id = src.plain!.entry.id;
      const fetch = wp.fetch;
      wp.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
      try {
        expect(await failed(src.plain!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
        expect(syncPlace(id)).toBe('page');
        const before = terminated;
        await src.plain!.sync!(signal());
        expect(terminated).toBe(before + 1);
      } finally {
        wp.fetch = fetch;
      }
      expect(syncPlace()).toBe('page');
      expect((await allChannels(src.plain!)).length).toBeGreaterThan(0);
    });

    it("after one did is the server's, and the page asks nothing", async () => {
      const message = 'The server could not be reached, or it does not allow this app (CORS).';
      setSyncWorker(() => {
        const w: SyncWorker = {
          onmessage: null,
          postMessage(msg) {
            if ((msg as { t: string }).t !== 'start') return;
            answer({ t: 'ready', shared: true });
            answer({ t: 'end', answered: true, reason: 'blocked-here', message });
          },
        };
        const answer = (data: unknown): void => void setTimeout(() => w.onmessage?.({ data } as MessageEvent));
        return w;
      });
      expect(await failed(src.plain!.sync!(signal()))).toMatchObject({ reason: 'blocked-here', message });
      expect(syncPlace()).toBe('worker');
      expect(m.stats().requests).toEqual([]);
    });
  });

  it('a worker that fails on its own moves syncs to the page', async () => {
    const set = wp.kv.set;
    wp.kv.set = () => Promise.reject(new TypeError('no'));
    try {
      expect(await failed(src.broken!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
    } finally {
      wp.kv.set = set;
    }
    expect(syncPlace()).toBe('page');
    // One whose storage is not the page's says so before it syncs anything.
    setSyncWorker(start);
    m.reset();
    const read = wp.kv.get;
    wp.kv.get = () => Promise.resolve(undefined);
    try {
      expect(await failed(src.elsewhere!.sync!(signal()))).toMatchObject({ name: 'AbortError' });
    } finally {
      wp.kv.get = read;
    }
    expect(syncPlace()).toBe('page');
    expect(m.stats().requests).toEqual([]);
  });
});

/** Every key in storage, kv and secrets. */
async function stored(): Promise<string[]> {
  const db = await new Promise<IDBDatabase>((ok) => {
    const r = (g.indexedDB as IDBFactory).open('monktv');
    r.onsuccess = () => ok(r.result);
  });
  const keys = (s: string) =>
    new Promise<string[]>((ok) => {
      const q = db.transaction(s).objectStore(s).getAllKeys();
      q.onsuccess = () => ok(q.result as string[]);
    });
  const out = [...(await keys('kv')), ...(await keys('secrets'))];
  db.close();
  return out;
}
