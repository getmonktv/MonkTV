import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlayback, type Engine, type EngineEvent, notMedia } from '../src/gate';
import { type Channel, createSlot, fallbackHolder, type Holder, idbHolder } from '../src/web/slot';
import { type Stream, StreamError } from '../src/types';

const tick = () => new Promise((r) => setTimeout(r, 0));
const live: Stream = { url: 'http://x/live/1.ts', format: 'ts', live: true };
const vod: Stream = { url: 'http://x/movie/1.mp4', format: 'mp4', live: false };

function fakeEngine(log: string[], name = '') {
  let emit: ((e: EngineEvent) => void) | undefined;
  const e = {
    opens: [] as Stream[],
    seeks: [] as number[],
    openResult: (): Promise<void> => Promise.resolve(),
    closeResult: (): Promise<boolean> => Promise.resolve(true),
    emit: (ev: EngineEvent) => emit?.(ev),
    async open(s: Stream, _signal: AbortSignal, em: (e: EngineEvent) => void) {
      log.push(`${name}open`);
      e.opens.push(s);
      emit = em;
      return e.openResult();
    },
    /** As the native engine does when 'ready' and an error come in one native batch: resolves, then fails at once. */
    openThenFail(failure: { reason: 'network'; detail: string }) {
      e.open = (s: Stream, _signal: AbortSignal, em: (ev: EngineEvent) => void) => {
        e.opens.push(s);
        emit = em;
        const p = Promise.resolve();
        void p.then(() => em({ type: 'failed', failure }));
        return p;
      };
    },
    async close() {
      log.push(`${name}close`);
      const ok = await e.closeResult();
      log.push(`${name}closed`);
      return ok;
    },
    seek(t: number) {
      e.seeks.push(t);
    },
    pause() {},
    resume() {},
    selectAudio(id: string) {
      log.push(`${name}audio:${id}`);
    },
    selectText(id: string | null) {
      log.push(`${name}text:${id}`);
    },
  };
  return e satisfies Engine;
}

function fakePlatform() {
  const vis: Array<(v: boolean) => void> = [],
    net: Array<(o: boolean) => void> = [];
  const p = {
    online: true,
    visible: true,
    onVisibility: (h: (v: boolean) => void) => {
      vis.push(h);
      return () => undefined;
    },
    onNetwork: (h: (o: boolean) => void) => {
      net.push(h);
      return () => undefined;
    },
    show: (v: boolean) => {
      p.visible = v;
      vis.forEach((h) => h(v));
    },
    network: (o: boolean) => {
      p.online = o;
      net.forEach((h) => h(o));
    },
  };
  return p;
}

const resolveTo = (s: Stream, log?: string[]) =>
  vi.fn(async (_signal: AbortSignal) => {
    log?.push('resolve');
    return s;
  });

describe('gate', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('closes and confirms, takes the slot, resolves, then opens', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform(), {
      take: async () => {
        log.push('take');
        return true;
      },
      release: () => undefined,
      onTaken: () => undefined,
    });
    expect(await pb.open(resolveTo(live, log))).toEqual({ ok: true });
    expect(log).toEqual(['close', 'closed', 'take', 'resolve', 'open']);
    expect(pb.state().status).toBe('buffering');
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    expect(pb.state()).toMatchObject({ status: 'playing', live: true });
  });

  it('newest call wins: the older open is superseded and never opens', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    let signalA: AbortSignal | undefined;
    const a = pb.open((s) => {
      signalA = s;
      return new Promise<Stream>(() => undefined);
    });
    await tick();
    const b = pb.open(resolveTo(vod));
    expect(await a).toEqual({ ok: false, superseded: true });
    expect(signalA?.aborted).toBe(true);
    expect(await b).toEqual({ ok: true });
    expect(eng.opens).toEqual([vod]);
  });

  it('close() supersedes a pending open and leaves the player idle', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    let finish: () => void = () => undefined;
    eng.openResult = () =>
      new Promise<void>((r) => {
        finish = r;
      });
    const pb = createPlayback(eng, fakePlatform());
    const a = pb.open(resolveTo(live));
    await tick();
    await pb.close();
    finish();
    expect(await a).toEqual({ ok: false, superseded: true });
    expect(pb.state().status).toBe('idle');
    expect(log.slice(-2)).toEqual(['close', 'closed']);
  });

  it('a refusal is reported once and never retried', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    eng.openResult = () => Promise.reject(new StreamError('refused', 'HTTP 458: account full', 458));
    const pb = createPlayback(eng, fakePlatform());
    const r = await pb.open(resolveTo(live));
    expect(r).toEqual({ ok: false, failure: { reason: 'refused', detail: 'HTTP 458: account full', status: 458 } });
    await tick();
    expect(eng.opens.length).toBe(1);
    expect(pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'refused', status: 458 } });
  });

  it('keeps StreamError reasons from resolve and hides other errors', async () => {
    const pb = createPlayback(fakeEngine([]), fakePlatform());
    expect(
      await pb.open(async () => {
        throw new StreamError('not-found', 'No such episode', 404);
      }),
    ).toEqual({ ok: false, failure: { reason: 'not-found', detail: 'No such episode', status: 404 } });
    const r = await pb.open(async () => {
      throw new Error('GET http://user:secret@panel/live/1.ts failed');
    });
    expect(r).toEqual({ ok: false, failure: { reason: 'network', detail: 'The stream could not be opened' } });
  });

  it('fails as offline without calling resolve', async () => {
    const p = fakePlatform();
    p.online = false;
    const resolve = resolveTo(live);
    const r = await createPlayback(fakeEngine([]), p).open(resolve);
    expect(r).toMatchObject({ ok: false, failure: { reason: 'offline' } });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('closes when hidden; an open while hidden waits until visible', async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const pb = createPlayback(fakeEngine(log), p);
    await pb.open(resolveTo(live));
    p.show(false);
    await tick();
    expect(pb.state().status).toBe('idle');
    expect(log.slice(-2)).toEqual(['close', 'closed']);
    const resolve = resolveTo(live);
    const r = pb.open(resolve);
    await tick();
    expect(resolve).not.toHaveBeenCalled();
    p.show(true);
    expect(await r).toEqual({ ok: true });
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('an app that starts hidden does not play until shown', async () => {
    const p = fakePlatform();
    p.visible = false;
    const pb = createPlayback(fakeEngine([]), p);
    const resolve = resolveTo(live);
    const r = pb.open(resolve);
    await tick();
    expect(resolve).not.toHaveBeenCalled();
    p.show(true);
    expect(await r).toEqual({ ok: true });
  });

  it('a failure the engine reports right after it resolved ends the open and closes the engine', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    eng.openThenFail({ reason: 'network', detail: 'The live stream ended' });
    const pb = createPlayback(eng, fakePlatform());
    expect(await pb.open(resolveTo(live))).toMatchObject({ ok: false, failure: { reason: 'network' } });
    expect(pb.state().status).toBe('failed');
    expect(log.slice(-2)).toEqual(['close', 'closed']);
  });

  it('a live drop reported before the offline event still reopens once back online', async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    await pb.open(resolve);
    eng.emit({ type: 'failed', failure: { reason: 'network', detail: 'The connection failed' } });
    p.network(false);
    expect(pb.state().failure?.reason).toBe('offline');
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('a live drop while offline reopens once after offline → online, through resolve', async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    await pb.open(resolve);
    p.network(false);
    eng.emit({ type: 'failed', failure: { reason: 'network', detail: 'The live stream ended' } });
    expect(pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'offline' } });
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(pb.state().status).toBe('buffering');
    p.network(false);
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('a drop while online ends as network and is not reopened', async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    await pb.open(resolve);
    eng.emit({ type: 'failed', failure: { reason: 'network', detail: 'The live stream ended' } });
    expect(pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
    p.network(true); // an online event without an offline one is no change
    await tick();
    await pb.close(); // and after a close nothing reopens
    p.network(false);
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('coalesces seeks: only the newest target follows the one in flight', async () => {
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { duration: 100 } });
    pb.seek(10);
    pb.seek(20);
    pb.seek(30);
    expect(eng.seeks).toEqual([10]);
    expect(pb.state().position).toBe(30);
    eng.emit({ type: 'state', patch: { position: 1 } }); // the old position, until the seek lands
    expect(pb.state().position).toBe(30);
    eng.emit({ type: 'seeked' });
    expect(eng.seeks).toEqual([10, 30]);
    eng.emit({ type: 'seeked' });
    eng.emit({ type: 'state', patch: { position: 30.2 } });
    expect(pb.state().position).toBe(30.2);
  });

  it('sends no seek for a live stream or one of unknown length', async () => {
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(live));
    pb.seek(10);
    await pb.open(resolveTo(vod));
    pb.seek(10);
    expect(eng.seeks).toEqual([]);
    eng.emit({ type: 'state', patch: { duration: 100 } });
    pb.seek(10);
    expect(eng.seeks).toEqual([10]);
  });

  it('applies language preferences to the first tracks, never after a manual choice', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    pb.setPreferences({ audio: ['it-IT', 'en'], text: 'off' });
    await pb.open(resolveTo(vod));
    eng.emit({
      type: 'state',
      patch: {
        audio: [
          { id: '0', label: 'English', language: 'eng' },
          { id: '1', label: 'Italiano', language: 'ita' },
        ],
        audioId: '0',
        text: [{ id: '0', label: 'EN', language: 'en' }],
      },
    });
    expect(log).toContain('audio:1');
    expect(log).toContain('text:null');
    pb.selectAudio('0');
    eng.emit({
      type: 'state',
      patch: {
        audio: [
          { id: '0', label: 'English', language: 'eng' },
          { id: '1', label: 'Italiano', language: 'ita' },
        ],
      },
    });
    expect(log.filter((l) => l === 'audio:1').length).toBe(1);
  });
});

describe('two tabs', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  function hub() {
    const all: Channel[] = [];
    return () => {
      const ch: Channel = {
        onmessage: null,
        postMessage: (m) => {
          for (const o of all) if (o !== ch) setTimeout(() => o.onmessage?.({ data: m }), 0);
        },
      };
      all.push(ch);
      return ch;
    };
  }
  const storage = (): Holder => {
    let h: string | null = null;
    return async (next, only) => {
      const prev = h;
      if (only === undefined || prev === only) h = next;
      return prev;
    };
  };

  it('the newest tab wins after the holder confirmed its close; the holder gets busy', async () => {
    const channel = hub(),
      store = storage(),
      log: string[] = [];
    const engA = fakeEngine(log, 'A:'),
      engB = fakeEngine(log, 'B:');
    const a = createPlayback(engA, fakePlatform(), createSlot(channel, store));
    const b = createPlayback(engB, fakePlatform(), createSlot(channel, store));
    expect(await a.open(resolveTo(live))).toEqual({ ok: true });
    log.length = 0;
    expect(await b.open(resolveTo(live, log))).toEqual({ ok: true });
    expect(log.indexOf('A:closed')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('A:closed')).toBeLessThan(log.indexOf('resolve'));
    expect(a.state()).toMatchObject({ status: 'failed', failure: { reason: 'busy' } });
    // And back: A takes it from B.
    expect(await a.open(resolveTo(live))).toEqual({ ok: true });
    expect(b.state().failure?.reason).toBe('busy');
  });

  it('a pending open in the losing tab ends as busy', async () => {
    const channel = hub(),
      store = storage();
    const a = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    const pendingA = a.open(() => new Promise<Stream>(() => undefined));
    await tick();
    expect(await b.open(resolveTo(live))).toEqual({ ok: true });
    expect(await pendingA).toMatchObject({ ok: false, failure: { reason: 'busy' } });
  });

  it('the new tab gets busy when the holder never confirms', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const channel = hub(),
      store = storage();
    const engA = fakeEngine([]);
    const a = createPlayback(engA, fakePlatform(), createSlot(channel, store));
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    await a.open(resolveTo(live));
    engA.closeResult = () => new Promise<boolean>(() => undefined);
    const resolve = resolveTo(live);
    const r = b.open(resolve);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(await r).toMatchObject({ ok: false, failure: { reason: 'busy' } });
    expect(resolve).not.toHaveBeenCalled();
  });

  it('takes the slot from a holder that is gone', async () => {
    const store = storage();
    await store('gone-tab');
    const channel = hub();
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const r = b.open(resolveTo(live));
    await vi.advanceTimersByTimeAsync(2000);
    expect(await r).toEqual({ ok: true });
  });

  it('two tabs that open at the same moment never both open: the later one asks the earlier one', async () => {
    // IndexedDB orders the two tabs' claims (one per test: the tabs of one origin share it).
    const channel = hub(),
      store = idbHolder(new IDBFactory()),
      log: string[] = [];
    let open = 0,
      most = 0;
    const counted = (name: string) => {
      const e = fakeEngine(log, name);
      const inner = e.open;
      let mine = false;
      e.open = async (s, sig, em) => {
        if (!mine) {
          mine = true;
          most = Math.max(most, ++open);
        }
        return inner(s, sig, em);
      };
      e.close = async () => {
        if (mine) {
          mine = false;
          open--;
        }
        return true;
      };
      return e;
    };
    const a = createPlayback(counted('A:'), fakePlatform(), createSlot(channel, store));
    const b = createPlayback(counted('B:'), fakePlatform(), createSlot(channel, store));
    await Promise.all([a.open(resolveTo(live)), b.open(resolveTo(live))]);
    await tick();
    expect(most).toBe(1);
    expect([a.state().status, b.state().status].sort()).toEqual(['buffering', 'failed']);
    expect([a.state().failure?.reason, b.state().failure?.reason]).toContain('busy');
  });

  it('IndexedDB failing (private windows): the holder moves to the fallback store, and only one tab plays', async () => {
    const channel = hub(),
      fallback = storage(),
      log: string[] = [];
    const broken: Holder = () => Promise.reject(new Error('IndexedDB is not available'));
    const engA = fakeEngine(log, 'A:'),
      engB = fakeEngine(log, 'B:');
    const a = createPlayback(engA, fakePlatform(), createSlot(channel, fallbackHolder(broken, fallback)));
    const b = createPlayback(engB, fakePlatform(), createSlot(channel, fallbackHolder(broken, fallback)));
    expect(await a.open(resolveTo(live))).toEqual({ ok: true });
    log.length = 0;
    expect(await b.open(resolveTo(live, log))).toEqual({ ok: true });
    expect(log.indexOf('A:closed')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('A:closed')).toBeLessThan(log.indexOf('resolve'));
    expect(a.state().failure?.reason).toBe('busy');
  });

  it('no holder can be stored at all: every tab is asked, and the one that plays closes first', async () => {
    const channel = hub(),
      log: string[] = [];
    const broken: Holder = () => Promise.reject(new Error('no storage'));
    const engA = fakeEngine(log, 'A:'),
      engB = fakeEngine(log, 'B:');
    const a = createPlayback(engA, fakePlatform(), createSlot(channel, broken));
    const b = createPlayback(engB, fakePlatform(), createSlot(channel, broken));
    expect(await a.open(resolveTo(live))).toEqual({ ok: true });
    log.length = 0;
    expect(await b.open(resolveTo(live, log))).toEqual({ ok: true });
    expect(log.indexOf('A:closed')).toBeGreaterThanOrEqual(0);
    expect(log.indexOf('A:closed')).toBeLessThan(log.indexOf('resolve'));
    expect(a.state().failure?.reason).toBe('busy');
  });

  it('a tab that closed its stream is not asked: a new tab opens without waiting for it', async () => {
    const store = storage();
    const frozen: Channel = { onmessage: null, postMessage: () => undefined }; // a frozen tab never answers
    const a = createPlayback(
      fakeEngine([]),
      fakePlatform(),
      createSlot(() => frozen, store),
    );
    await a.open(resolveTo(live));
    await a.close();
    await tick();
    const b = createPlayback(
      fakeEngine([]),
      fakePlatform(),
      createSlot(() => ({ onmessage: null, postMessage: () => undefined }), store),
    );
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }); // no timer runs: a wait for the frozen tab never ends
    let done = false;
    const r = b.open(resolveTo(live)).then((x) => {
      done = true;
      return x;
    });
    for (let i = 0; i < 20 && !done; i++) await new Promise((ok) => setImmediate(ok));
    expect(done).toBe(true);
    expect(await r).toEqual({ ok: true });
  });
});

describe('a stalled stream', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const setup = async (s: Stream) => {
    vi.useFakeTimers();
    const log: string[] = [];
    const eng = fakeEngine(log);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(s);
    expect(await pb.open(resolve)).toEqual({ ok: true });
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    eng.emit({ type: 'state', patch: { status: 'buffering' } });
    log.length = 0;
    return { eng, p, pb, log, resolve };
  };

  it('live: 20 s of buffering ends as network, closed once and not reopened', async () => {
    const t = await setup(live);
    await vi.advanceTimersByTimeAsync(19_999);
    expect(t.pb.state().status).toBe('buffering');
    await vi.advanceTimersByTimeAsync(1);
    expect(t.pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.log).toEqual(['close', 'closed']);
    expect(t.resolve).toHaveBeenCalledTimes(1);
  });

  it('live: playing again at 19 s disarms it; the next stall counts from its own start', async () => {
    const t = await setup(live);
    await vi.advanceTimersByTimeAsync(19_000);
    t.eng.emit({ type: 'state', patch: { status: 'playing' } });
    await vi.advanceTimersByTimeAsync(5_000);
    t.eng.emit({ type: 'state', patch: { status: 'buffering' } });
    await vi.advanceTimersByTimeAsync(19_000);
    expect(t.pb.state().status).toBe('buffering');
    t.eng.emit({ type: 'state', patch: { position: 3 } }); // other patches do not restart it
    await vi.advanceTimersByTimeAsync(1_000);
    expect(t.pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
    expect(t.log).toEqual(['close', 'closed']);
  });

  it('VOD: a slow film keeps buffering', async () => {
    const t = await setup(vod);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(t.pb.state().status).toBe('buffering');
    expect(t.log).toEqual([]);
  });

  it('hidden while buffering: idle, no failure', async () => {
    const t = await setup(live);
    await vi.advanceTimersByTimeAsync(10_000);
    t.p.show(false);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(t.pb.state().status).toBe('idle');
    expect(t.pb.state().failure).toBeUndefined();
  });

  it('a new open while buffering starts from nothing', async () => {
    const t = await setup(live);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await t.pb.open(resolveTo(live))).toEqual({ ok: true }); // buffering again, newly armed
    await vi.advanceTimersByTimeAsync(15_000);
    expect(t.pb.state().status).toBe('buffering');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(t.pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
  });
});

describe('hls.js', () => {
  it('still has the error controller seam strictErrors overrides (recheck after every update)', async () => {
    const Hls = (await import('hls.js')).default;
    expect(typeof (Hls.DefaultConfig.errorController.prototype as unknown as { onError?: unknown }).onError).toBe(
      'function',
    );
  });
});

describe('notMedia', () => {
  const ts = new Uint8Array(400);
  ts[0] = 0x47;
  ts[188] = 0x47;
  it('accepts media and refuses pages, placeholders and empty answers', () => {
    expect(notMedia('ts', 'video/mp2t', ts)).toBeUndefined();
    expect(notMedia('ts', 'application/octet-stream', ts)).toBeUndefined();
    expect(notMedia('ts', 'text/html; charset=utf-8', ts)).toMatch(/text\/html/);
    expect(notMedia('ts', 'video/mp4', ts)).toMatch(/another video/);
    expect(notMedia('ts', null, new TextEncoder().encode('  <html><body>Max connections</body></html>'))).toMatch(
      /page/,
    );
    expect(notMedia('ts', null, new Uint8Array(400).fill(1))).toMatch(/MPEG-TS/);
    expect(notMedia('ts', null, new Uint8Array(0))).toMatch(/nothing/);
    expect(notMedia('hls', 'text/plain', undefined)).toBeUndefined();
  });
});

describe('Node entry', () => {
  it('is the default export: opens nothing, plays nothing, starts nothing at import', async () => {
    const m = await import('@monktv/player');
    expect(m.support('hls')).toBe('no');
    expect(await m.playback.open(async () => live)).toMatchObject({ ok: false, failure: { reason: 'unsupported' } });
  });
});
