import { IDBFactory } from 'fake-indexeddb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  answerKind,
  behindLive,
  createPlayback,
  type Engine,
  type EngineEvent,
  notMedia,
  type SystemCommand,
  type SystemNow,
  videoVolume,
} from '../src/gate';
import { deviceVolume } from '../src/native/volume';
import { type Channel, createSlot, fallbackHolder, type Holder, idbHolder } from '../src/web/slot';
import {
  type Adjustments,
  type Controls,
  DEFAULT_SUBTITLE_STYLE,
  NO_ADJUSTMENTS,
  type Stream,
  StreamError,
  type SubtitleStyle,
  type Track,
} from '../src/types';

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
    openThenFail(failure: StreamError) {
      e.open = (s: Stream, _signal: AbortSignal, em: (ev: EngineEvent) => void) => {
        e.opens.push(s);
        emit = em;
        const p = Promise.resolve();
        void p.then(() => em({ type: 'failed', error: failure }));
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
    selectText2(id: string | null) {
      log.push(`${name}text2:${id}`);
    },
    volume: {
      kind: 'device' as const,
      get: () => Promise.resolve(0.5),
      set(v: number) {
        log.push(`${name}volume:${v}`);
      },
      watch: () => () => undefined,
    },
    /** Nothing to change unless a test says so. */
    controls: {
      speed: false,
      textDelay: false,
      audioDelay: false,
    } as Controls,
    adjusts: [] as Adjustments[],
    styles: [] as SubtitleStyle[],
    adjust(a: Adjustments) {
      e.adjusts.push(a);
    },
    style(st: SubtitleStyle) {
      e.styles.push(st);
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
      borrow: async () => true,
    });
    expect(await pb.open(resolveTo(live, log))).toEqual({ ok: true });
    expect(log).toEqual(['close', 'closed', 'take', 'resolve', 'open']);
    expect(pb.state().status).toBe('buffering');
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    expect(pb.state()).toMatchObject({ status: 'playing', live: true });
  });

  it('a saved file opens with no network, takes no slot and stays open when the network goes', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const p = fakePlatform();
    p.online = false;
    const slot = { take: async () => log.push('take') > 0, release: () => undefined, onTaken: () => undefined };
    const pb = createPlayback(eng, p, { ...slot, borrow: async () => true });
    expect(await pb.open(resolveTo(vod, log), undefined, true)).toEqual({ ok: true });
    expect(log).toEqual(['close', 'closed', 'resolve', 'open']);
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    p.network(true);
    p.network(false);
    expect(pb.state().status).toBe('playing');
    // Any other needs the network.
    expect(await pb.open(resolveTo(vod))).toMatchObject({ ok: false, failure: { reason: 'offline' } });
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
    // The format the device could not decode goes with the failure, for the screen to name.
    const codec = await pb.open(async () => {
      throw new StreamError('unsupported', 'No decoder', undefined, undefined, 'video/mpeg2');
    });
    expect(codec).toEqual({
      ok: false,
      failure: { reason: 'unsupported', detail: 'No decoder', codec: 'video/mpeg2' },
    });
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

  it('a film hidden while it plays opens again where it was once the app shows, after the close confirmed', async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(vod, log);
    await pb.open(resolve);
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 42 } });
    log.length = 0;
    p.show(false);
    p.show(true); // a quick round trip: shown again before the close confirmed
    expect(pb.state().status).toBe('opening');
    await vi.waitFor(() => expect(eng.opens.length).toBe(2));
    expect(eng.opens[1]).toMatchObject({ url: vod.url, startAt: 42 });
    expect(log).toEqual(['close', 'closed', 'close', 'closed', 'resolve', 'open']);
    expect(pb.state().status).toBe('buffering');
  });

  it('a live channel hidden opens again live; paused stays paused; nothing opens again after a close', async () => {
    const p = fakePlatform();
    const paused: string[] = [];
    const eng = Object.assign(fakeEngine([]), { pause: () => paused.push('pause') });
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo({ ...live, startAt: 7 }));
    eng.emit({ type: 'state', patch: { status: 'paused', position: 99 } });
    p.show(false);
    await tick();
    expect(pb.state().status).toBe('idle');
    p.show(true);
    await vi.waitFor(() => expect(pb.state().status).toBe('buffering'));
    expect(eng.opens[1]).toMatchObject({ url: live.url, startAt: 7 }); // as resolve gives it: no position of ours
    expect(paused).toEqual(['pause']);
    // Closed by the app (Back) while hidden: it stays closed.
    p.show(false);
    await pb.close();
    p.show(true);
    await tick();
    expect(eng.opens.length).toBe(2);
    expect(pb.state().status).toBe('idle');
  });

  it('a paused film hidden again while it reopens is still paused', async () => {
    const p = fakePlatform();
    const paused: string[] = [];
    const eng = Object.assign(fakeEngine([]), { pause: () => paused.push('pause') });
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'paused', duration: 600, position: 42 } });
    p.show(false);
    eng.openResult = () => new Promise<void>(() => undefined); // it is still opening when the app is hidden again
    p.show(true);
    await vi.waitFor(() => expect(eng.opens.length).toBe(2));
    p.show(false);
    eng.openResult = () => Promise.resolve();
    p.show(true);
    await vi.waitFor(() => expect(pb.state().status).toBe('buffering'));
    expect(eng.opens[2]).toMatchObject({ startAt: 42 });
    expect(paused).toEqual(['pause']);
  });

  it("hidden while opening: it opens again once shown, through the caller's reopen when given", async () => {
    const p = fakePlatform();
    const eng = fakeEngine([]);
    let release!: () => void;
    eng.openResult = () => new Promise<void>((r) => (release = r));
    const pb = createPlayback(eng, p);
    const reopen = vi.fn((at: number | undefined) => {
      eng.openResult = () => Promise.resolve();
      void pb.open(resolveTo({ ...vod, ...(at ? { startAt: at } : {}) }));
    });
    const first = pb.open(resolveTo(vod), reopen);
    await vi.waitFor(() => expect(eng.opens.length).toBe(1));
    p.show(false);
    expect(await first).toEqual({ ok: false, superseded: true });
    release();
    p.show(true);
    expect(reopen).toHaveBeenCalledWith(undefined);
    await vi.waitFor(() => expect(pb.state().status).toBe('buffering'));
    expect(eng.opens.length).toBe(2);
  });

  it('hidden after a failure or an end: nothing opens again', async () => {
    const p = fakePlatform();
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'failed', error: new StreamError('network', 'x') });
    p.show(false);
    p.show(true);
    await tick();
    expect(eng.opens.length).toBe(1);
  });

  /** An engine with a picture-in-picture window the test opens and closes (as the user or the system does). */
  function floatingEngine(log: string[]) {
    let floats = false;
    let watcher: ((on: boolean) => void) | undefined;
    const change = (on: boolean) => {
      floats = on;
      log.push(on ? 'float' : 'land');
      watcher?.(on);
    };
    const eng = Object.assign(fakeEngine(log), {
      pip: {
        set: (on: boolean) => {
          change(on);
          return Promise.resolve(on);
        },
        floating: () => floats,
        watch: (h: (on: boolean) => void) => {
          watcher = h;
        },
      },
    });
    return { eng, change };
  }

  it('picture in picture: hidden, the floating stream plays on; it closes when its window closes', async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const { eng, change } = floatingEngine(log);
    const pb = createPlayback(eng, p);
    expect(await pb.pip(true)).toBe(false); // nothing plays: nothing floats
    await pb.open(resolveTo(live));
    expect(await pb.pip(true)).toBe(true);
    expect(pb.state().pip).toBe(true);
    const before = log.length; // the open's own close of what came before
    p.show(false);
    await tick();
    expect(pb.state().status).not.toBe('idle');
    expect(log.slice(before)).not.toContain('close');
    change(false); // the user closes the small window while the app stays hidden
    await tick();
    expect(pb.state()).toMatchObject({ status: 'idle', pip: false });
    expect(log.slice(-2)).toEqual(['close', 'closed']);
    // Back to the app (a browser's "back to tab" closes the window first): it opens again.
    p.show(true);
    await vi.waitFor(() => expect(eng.opens.length).toBe(2));
  });

  it('picture in picture: a title closed with its window while hidden opens again where it was', async () => {
    const p = fakePlatform();
    const { eng, change } = floatingEngine([]);
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 42 } });
    await pb.pip(true);
    p.show(false);
    change(false);
    await tick();
    expect(pb.state().status).toBe('idle');
    p.show(true);
    await vi.waitFor(() => expect(eng.opens[1]).toMatchObject({ url: vod.url, startAt: 42 }));
  });

  it('picture in picture: a request the system refuses can be asked again', async () => {
    const { eng } = floatingEngine([]);
    let refuse = true;
    const set = eng.pip.set;
    eng.pip.set = (on: boolean) => (refuse ? Promise.resolve(false) : set(on));
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(live));
    expect(await pb.pip(true)).toBe(false);
    refuse = false;
    expect(await pb.pip(true)).toBe(true);
  });

  it('picture in picture: a browser that floats by itself (no event before hidden) keeps the stream too', async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const { eng } = floatingEngine(log);
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(live));
    eng.pip.floating = () => true;
    p.show(false);
    await tick();
    expect(pb.state().status).not.toBe('idle');
  });

  it('picture in picture: close() brings the picture back first; a new open keeps it floating', async () => {
    const log: string[] = [];
    const { eng } = floatingEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(live));
    await pb.pip(true);
    await pb.open(resolveTo(live)); // a zap from the small window
    expect(pb.state().pip).toBe(true);
    expect(log.filter((l) => l === 'land')).toEqual([]);
    await pb.close();
    expect(log.slice(-3)).toEqual(['land', 'close', 'closed']);
    expect(pb.state().pip).toBe(false);
  });

  /** A phone's window: the system floats it by itself, draws its own buttons and says when the user came back from it. */
  function phoneEngine(log: string[]) {
    let floats = false;
    let watcher: ((on: boolean, restored?: boolean) => void) | undefined;
    let press: ((c: SystemCommand) => void) | undefined;
    const updates: SystemNow[] = [];
    const change = (on: boolean, restored?: boolean) => {
      floats = on;
      log.push(on ? 'float' : restored ? 'restore' : 'land');
      watcher?.(on, restored);
    };
    const eng = Object.assign(fakeEngine(log), {
      pip: {
        set: (on: boolean) => {
          change(on, !on);
          return Promise.resolve(on);
        },
        floating: () => floats,
        watch: (h: (on: boolean, restored?: boolean) => void) => {
          watcher = h;
        },
      },
      system: {
        update: (now: SystemNow) => updates.push(now),
        command: (h: (c: SystemCommand) => void) => {
          press = h;
        },
      },
    });
    return { eng, change, updates, press: (c: SystemCommand) => press?.(c) };
  }

  it('picture in picture on a phone: it may float by itself only while a stream plays; the window knows its buttons', async () => {
    const { eng, updates } = phoneEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    expect(updates[updates.length - 1]?.auto ?? false).toBe(false);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 10 } });
    expect(updates[updates.length - 1]).toMatchObject({ auto: true, paused: false, seekable: true, next: false });
    // What plays goes with it (the lock screen, Control Center): only while a stream is open, at the speed it plays.
    expect(updates[updates.length - 1]).toMatchObject({ title: '', position: 10, duration: 600, rate: 1 });
    pb.setNowPlaying({ title: 'Film', subtitle: 'S1 E2', artwork: 'http://img/p.jpg', next: () => undefined });
    expect(updates[updates.length - 1]).toMatchObject({
      next: true,
      previous: false,
      title: 'Film',
      subtitle: 'S1 E2',
      artwork: 'http://img/p.jpg',
    });
    eng.emit({ type: 'state', patch: { status: 'paused' } });
    expect(updates[updates.length - 1]).toMatchObject({ auto: false, paused: true });
    await pb.close();
    expect(updates[updates.length - 1]).toMatchObject({ auto: false, seekable: false });
    // A live channel: no 10 s buttons.
    await pb.open(resolveTo(live));
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    expect(updates[updates.length - 1]).toMatchObject({ auto: true, seekable: false });
  });

  it('picture in picture on a phone: floating by itself when the app hides keeps the one stream; coming back from the window keeps it too', async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const { eng, change } = phoneEngine(log);
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 10 } });
    const before = log.length;
    change(true); // the system floats it as the user leaves the app
    p.show(false);
    await tick();
    expect(pb.state()).toMatchObject({ status: 'playing', pip: true });
    change(false, true); // the user taps the window to come back: it stops floating before the app shows
    await tick();
    p.show(true);
    await tick();
    expect(log.slice(before)).toEqual(['float', 'restore']);
    expect(eng.opens.length).toBe(1);
    expect(pb.state()).toMatchObject({ status: 'playing', pip: false });
  });

  it("picture in picture on a phone: the window's close button closes the stream", async () => {
    const log: string[] = [];
    const p = fakePlatform();
    const { eng, change } = phoneEngine(log);
    const pb = createPlayback(eng, p);
    await pb.open(resolveTo(live));
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    change(true);
    p.show(false);
    change(false);
    await tick();
    expect(pb.state().status).toBe('idle');
    expect(log.slice(-2)).toEqual(['close', 'closed']);
  });

  it("picture in picture on a phone: the window's buttons play, pause, skip 10 s over a title and play the next episode", async () => {
    const { eng, press } = phoneEngine([]);
    const paused: string[] = [];
    eng.pause = () => paused.push('pause');
    eng.resume = () => paused.push('resume');
    const pb = createPlayback(eng, fakePlatform());
    const next = vi.fn();
    pb.setNowPlaying({ next });
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 100 } });
    press('pause');
    press('play');
    press({ skip: -10 });
    await tick();
    eng.emit({ type: 'seeked' });
    press({ skip: 10 });
    press('next');
    expect(paused).toEqual(['pause', 'resume']);
    expect(eng.seeks).toEqual([90, 100]);
    expect(next).toHaveBeenCalledOnce();
  });

  it("the system's bar dragged to a time seeks there, however long the title played since the system was told", async () => {
    const { eng, press } = phoneEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 600, position: 100 } });
    // Five minutes on, with nothing sent to the system meanwhile.
    eng.emit({ type: 'state', patch: { position: 400 } });
    press({ to: 500 });
    await tick();
    eng.emit({ type: 'seeked' });
    press({ to: 9999 });
    expect(eng.seeks).toEqual([500, 600]);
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
    eng.openThenFail(new StreamError('network', 'The live stream ended'));
    const pb = createPlayback(eng, fakePlatform());
    expect(await pb.open(resolveTo(live))).toMatchObject({ ok: false, failure: { reason: 'network' } });
    expect(pb.state().status).toBe('failed');
    expect(log.slice(-2)).toEqual(['close', 'closed']);
    // All it says goes on: the format a decoder could not play too.
    eng.openThenFail(new StreamError('unsupported', 'No decoder', undefined, undefined, 'video/avc'));
    expect(await pb.open(resolveTo(live))).toMatchObject({ ok: false, failure: { codec: 'video/avc' } });
  });

  it('a live drop reported before the offline event still reopens once back online', async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    await pb.open(resolve);
    eng.emit({ type: 'failed', error: new StreamError('network', 'The connection failed') });
    p.network(false);
    expect(pb.state().failure?.reason).toBe('offline');
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it("a live drop while offline reopens once after offline → online, through the caller's reopen", async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    // The caller's reopen opens again at once, with its own checks, and keeps itself for the next time.
    const reopen = vi.fn((_at: number | undefined) => void pb.open(resolve, reopen));
    await pb.open(resolve, reopen);
    p.network(false);
    eng.emit({ type: 'failed', error: new StreamError('network', 'The live stream ended') });
    expect(pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'offline' } });
    p.network(true);
    await tick();
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(reopen).toHaveBeenCalledWith(undefined);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(pb.state().status).toBe('buffering');
    p.network(false);
    p.network(true);
    await tick();
    expect(reopen).toHaveBeenCalledTimes(1);
    expect(resolve).toHaveBeenCalledTimes(2);
  });

  it('a live stream that ends has dropped; a film that ends has ended', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(live));
    eng.emit({ type: 'state', patch: { status: 'ended' } });
    expect(pb.state()).toMatchObject({
      status: 'failed',
      failure: { reason: 'network', detail: 'The live stream ended' },
    });
    await tick();
    expect(log.slice(-2)).toEqual(['close', 'closed']);
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'ended' } });
    expect(pb.state().status).toBe('ended');
  });

  it('a drop while online ends as network and is not reopened', async () => {
    const eng = fakeEngine([]);
    const p = fakePlatform();
    const pb = createPlayback(eng, p);
    const resolve = resolveTo(live);
    await pb.open(resolve);
    eng.emit({ type: 'failed', error: new StreamError('network', 'The live stream ended') });
    expect(pb.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
    p.network(true); // an online event without an offline one is no change
    await tick();
    await pb.close(); // and after a close nothing reopens
    p.network(false);
    p.network(true);
    await tick();
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it("a file's length is the one it played with: one that moves while it plays was a guess, and is none", async () => {
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(vod));
    // Before the first picture an engine may still correct it.
    eng.emit({ type: 'state', patch: { duration: 30 } });
    eng.emit({ type: 'state', patch: { status: 'playing', duration: 2700, position: 600 } });
    eng.emit({ type: 'state', patch: { duration: 2701.5 } }); // the last frame past the declared end
    expect(pb.state().duration).toBe(2701.5);
    // How far it has been read, growing as it plays: no length for this stream from then on.
    eng.emit({ type: 'state', patch: { duration: 2710, position: 605 } });
    expect(pb.state().duration).toBe(0);
    eng.emit({ type: 'state', patch: { duration: 2700 } });
    expect(pb.state().duration).toBe(0);
    // The next open starts afresh; a length that is not a number of seconds is none.
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { status: 'playing', duration: -9.2e15 } });
    expect(pb.state().duration).toBe(0);
    eng.emit({ type: 'state', patch: { duration: 1800 } });
    expect(pb.state().duration).toBe(1800);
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

  it('clamps the volume and sends it to the engine', () => {
    const log: string[] = [];
    const pb = createPlayback(fakeEngine(log), fakePlatform());
    pb.volume!.set(1.4);
    pb.volume!.set(-1);
    pb.volume!.set(Number.NaN);
    expect(log.filter((l) => l.startsWith('volume'))).toEqual(['volume:1', 'volume:0', 'volume:0']);
    expect(pb.volume!.kind).toBe('device');
  });

  it("keeps the video's own volume across opens where the engine has no device volume", async () => {
    const applied: number[] = [];
    const v = videoVolume((x) => applied.push(x));
    v.set(0.4);
    expect(await v.get()).toBe(0.4);
    expect(v.level).toBe(0.4);
    expect(v.kind).toBe('video');
    expect(applied).toEqual([0.4]);
  });

  it("phones' device volume: the native module's level, set as given, followed until unwatched", async () => {
    let level = 0.3;
    const handlers = new Set<(e: { level: number }) => void>();
    const v = deviceVolume({
      get: () => level,
      set: (x) => {
        level = x;
      },
      addListener: (_e, h) => {
        handlers.add(h);
        return { remove: () => handlers.delete(h) };
      },
    });
    const pb = createPlayback({ ...fakeEngine([]), volume: v }, fakePlatform());
    expect(pb.volume!.kind).toBe('device');
    expect(await pb.volume!.get()).toBe(0.3);
    pb.volume!.set(0.8);
    expect(level).toBe(0.8);
    const heard: number[] = [];
    const off = pb.volume!.watch((x) => heard.push(x));
    handlers.forEach((h) => h({ level: 0.5 })); // a hardware button
    off();
    expect(handlers.size).toBe(0);
    expect(heard).toEqual([0.5]);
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

  it('never picks an audio track the device cannot decode: the next language, else the engine keeps its own', async () => {
    const at = async (audio: Track[]) => {
      const log: string[] = [];
      const eng = fakeEngine(log);
      const pb = createPlayback(eng, fakePlatform());
      pb.setPreferences({ audio: ['ro', 'en'], text: 'off' });
      await pb.open(resolveTo(vod));
      eng.emit({ type: 'state', patch: { audio, audioId: '0' } });
      return log.filter((l) => l.startsWith('audio:'));
    };
    const ac4 = { id: '0', label: '', language: 'ron', codec: 'ac4', playable: false as const };
    expect(await at([ac4, { id: '1', label: '', language: 'eng', codec: 'mp4a-latm' }])).toEqual(['audio:1']);
    expect(
      await at([
        { id: '0', label: '', language: 'deu' },
        { ...ac4, id: '1' },
      ]),
    ).toEqual([]);
  });

  it('refuses a pick of an audio track the device cannot decode', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(vod));
    const audio: Track[] = [
      { id: '0', label: '' },
      { id: '1', label: '', codec: 'ac4', playable: false },
    ];
    eng.emit({ type: 'state', patch: { audio, audioId: '0' } });
    pb.selectAudio('1');
    pb.selectAudio('0');
    expect(log.filter((l) => l.startsWith('audio:'))).toEqual(['audio:0']);
  });

  it("picks the subtitle language's first track as listed (the best timed file), a forced one only when alone", async () => {
    const at = async (text: Track[]) => {
      const log: string[] = [];
      const eng = fakeEngine(log);
      const pb = createPlayback(eng, fakePlatform());
      pb.setPreferences({ audio: ['en'], text: ['it', 'en'] });
      await pb.open(resolveTo(vod));
      eng.emit({ type: 'state', patch: { text } });
      return log.filter((l) => l.startsWith('text:'));
    };
    const file: Track[] = [
      { id: '0', label: 'FORCED', language: 'ita' },
      { id: '1', label: 'English', language: 'eng' },
    ];
    // The file's Italian is only forced: the first Italian file next to it, the one timed to the source.
    expect(
      await at(
        file.concat(
          { id: 'x0', label: '', language: 'ita', from: 'OS', matches: true },
          { id: 'x1', label: '', language: 'ita', from: 'OS' },
        ),
      ),
    ).toEqual(['text:x0']);
    expect(await at(file)).toEqual(['text:0']);
    expect(await at([{ id: '2', label: '', language: 'it', forced: true }, ...file.slice(1)])).toEqual(['text:2']);
  });

  it('shows the second language as a second line where the engine can, and drops it with the first', async () => {
    const log: string[] = [];
    const eng = fakeEngine(log);
    eng.controls = { ...eng.controls, secondText: 'one-own' };
    const pb = createPlayback(eng, fakePlatform());
    pb.setPreferences({ audio: ['en'], text: ['it', 'en'], both: true });
    await pb.open(resolveTo(vod));
    const own: Track[] = [
      { id: '0', label: '', language: 'ita' },
      { id: '1', label: '', language: 'eng' },
    ];
    // Two of the video's own: 'one-own' cannot show both.
    eng.emit({ type: 'state', patch: { text: own } });
    expect(log.filter((l) => l.startsWith('text'))).toEqual(['text:0']);
    pb.selectText2('1');
    expect(pb.state().text2Id).toBeUndefined();
    // A file in English: it goes on the second line.
    log.length = 0;
    await pb.open(resolveTo(vod));
    eng.emit({ type: 'state', patch: { text: own.concat({ id: 'x0', label: '', language: 'en', from: 'OS' }) } });
    eng.emit({ type: 'state', patch: { textId: '0' } });
    expect(log.filter((l) => l.startsWith('text'))).toEqual(['text:0', 'text2:x0']);
    expect(pb.state().text2Id).toBe('x0');
    pb.selectText(null);
    expect(pb.state().text2Id).toBeNull();
    expect(log.slice(-2)).toEqual(['text2:null', 'text:null']);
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

describe('lend (a trailer)', () => {
  const guest = (log: string[], name = 'stop') =>
    vi.fn(async () => {
      log.push(name);
      await tick();
      log.push(`${name}ped`);
    });

  it('resolves undefined while opening or playing, and while a close is not confirmed yet', async () => {
    const eng = fakeEngine([]);
    let finish: (ok: boolean) => void = () => undefined;
    const pb = createPlayback(eng, fakePlatform());
    let opened: () => void = () => undefined;
    eng.openResult = () => new Promise<void>((r) => (opened = r));
    const opening = pb.open(resolveTo(vod));
    await tick();
    expect(await pb.lend(guest([]))).toBeUndefined(); // opening
    opened();
    await opening;
    expect(await pb.lend(guest([]))).toBeUndefined(); // playing
    eng.closeResult = () => new Promise<boolean>((r) => (finish = r));
    const closing = pb.close();
    let answered = false;
    const lent = pb.lend(guest([])).then((x) => {
      answered = true;
      return x;
    });
    await tick();
    expect(answered).toBe(false); // the close is not confirmed yet
    finish(true);
    await closing;
    expect(await lent).toBeTypeOf('function'); // lent once the close was confirmed
  });

  it('a close that fails to confirm lends nothing', async () => {
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(resolveTo(vod));
    eng.closeResult = async () => false;
    await pb.close();
    expect(await pb.lend(guest([]))).toBeUndefined();
  });

  it('open stops the trailer and waits for it before the close, the slot and resolve', async () => {
    const log: string[] = [];
    const pb = createPlayback(fakeEngine(log), fakePlatform(), {
      take: async () => {
        log.push('take');
        return true;
      },
      release: () => log.push('release'),
      onTaken: () => undefined,
      borrow: async () => {
        log.push('borrow');
        return true;
      },
    });
    const stop = guest(log);
    const back = await pb.lend(stop);
    expect(back).toBeTypeOf('function');
    expect(await pb.open(resolveTo(vod, log))).toEqual({ ok: true });
    expect(log).toEqual(['borrow', 'stop', 'stopped', 'close', 'closed', 'take', 'resolve', 'open']);
    back!(); // the trailer gives it back after it was stopped: nothing happens
    expect(log.indexOf('release')).toBe(-1);
  });

  it('a second open while the trailer is stopping also waits for its stop', async () => {
    const log: string[] = [];
    const pb = createPlayback(fakeEngine(log), fakePlatform());
    let stopped: () => void = () => undefined;
    await pb.lend(async () => {
      log.push('stop');
      await new Promise<void>((r) => (stopped = r));
      log.push('stopped');
    });
    const first = pb.open(resolveTo(vod, log));
    await tick();
    const second = pb.open(resolveTo(vod, log));
    await tick();
    expect(log).toEqual(['stop']); // nothing closes, resolves or opens while the trailer plays
    stopped();
    expect(await first).toEqual({ ok: false, superseded: true });
    expect(await second).toEqual({ ok: true });
    expect(log).toEqual(['stop', 'stopped', 'close', 'closed', 'resolve', 'open']);
  });

  it('a second lend stops the first guest; giving back is idempotent and releases the slot only when idle', async () => {
    const log: string[] = [];
    const pb = createPlayback(fakeEngine(log), fakePlatform(), {
      take: async () => true,
      release: () => log.push('release'),
      onTaken: () => undefined,
      borrow: async () => true,
    });
    const first = await pb.lend(guest(log, 'a'));
    const second = await pb.lend(guest(log, 'b'));
    expect(log).toEqual(['a', 'aped']);
    first!();
    expect(log).toEqual(['a', 'aped']); // the first one is no guest any more
    second!();
    second!();
    expect(log).toEqual(['a', 'aped', 'release']);
  });

  it('hidden: the guest is stopped and the slot released; close() leaves a guest alone', async () => {
    const log: string[] = [];
    const platform = fakePlatform();
    const pb = createPlayback(fakeEngine(log), platform, {
      take: async () => true,
      release: () => log.push('release'),
      onTaken: () => undefined,
      borrow: async () => true,
    });
    const stop = guest(log);
    await pb.lend(stop);
    await pb.close();
    expect(stop).not.toHaveBeenCalled();
    log.length = 0;
    platform.show(false);
    await tick();
    await tick();
    expect(log).toEqual(['stop', 'stopped', 'release']);
    expect(await pb.lend(guest([]))).toBeUndefined(); // nothing is lent while hidden
  });

  /** Tabs of one browser: every message reaches the others, later. */
  const tabs = (posted: unknown[] = []) => {
    const all: Channel[] = [];
    return () => {
      const ch: Channel = {
        onmessage: null,
        postMessage: (m) => {
          posted.push((m as { type: string }).type);
          for (const o of all) if (o !== ch) setTimeout(() => o.onmessage?.({ data: m }), 0);
        },
      };
      all.push(ch);
      return ch;
    };
  };
  const memory = (): Holder => {
    let h: string | null = null;
    return async (next, only) => {
      const prev = h;
      if (only === undefined || prev === only) h = next;
      return prev;
    };
  };

  it('borrow fails while another tab holds a stream: that tab is only asked whether it is there', async () => {
    const posted: unknown[] = [];
    const channel = tabs(posted);
    const store = memory();
    const a = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(channel, store));
    expect(await a.open(resolveTo(live))).toEqual({ ok: true });
    expect(await b.lend(guest([]))).toBeUndefined();
    expect(posted).toEqual(['ping', 'ack']);
    expect(a.state().status).toBe('buffering'); // still playing
  });

  it('a holder that is gone (a reload, a crash) does not block trailers: after one unanswered ask it is replaced', async () => {
    const store = memory();
    await store('gone-tab');
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(tabs(), store));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const lent = b.lend(guest([]));
      await vi.advanceTimersByTimeAsync(1000);
      expect(await lent).toBeTypeOf('function');
    } finally {
      vi.useRealTimers();
    }
    const now = await store(null, 'nobody'); // reads the holder, changes nothing
    expect(now).toBeTruthy();
    expect(now).not.toBe('gone-tab'); // this tab is the holder now
  });

  it('no holder can be stored: no trailer, since nothing tells whether another tab plays', async () => {
    const broken: Holder = () => Promise.reject(new Error('unavailable'));
    const b = createPlayback(fakeEngine([]), fakePlatform(), createSlot(tabs(), broken));
    expect(await b.lend(guest([]))).toBeUndefined();
  });

  for (const kind of ['IndexedDB', 'localStorage fallback'] as const)
    it(`another tab's open stops our trailer before its resolve (${kind})`, async () => {
      const broken: Holder = () => Promise.reject(new Error('unavailable'));
      const store = kind === 'IndexedDB' ? idbHolder(new IDBFactory()) : fallbackHolder(broken, memory());
      const channel = tabs();
      const log: string[] = [];
      const a = createPlayback(fakeEngine(log, 'A:'), fakePlatform(), createSlot(channel, store));
      const b = createPlayback(fakeEngine(log, 'B:'), fakePlatform(), createSlot(channel, store));
      expect(await a.lend(guest(log, 'A:trailer'))).toBeTypeOf('function');
      expect(await b.open(resolveTo(live, log))).toEqual({ ok: true });
      expect(log.indexOf('A:trailerped')).toBeGreaterThanOrEqual(0);
      expect(log.indexOf('A:trailerped')).toBeLessThan(log.indexOf('resolve'));
      expect(a.state().status).toBe('idle'); // nothing of A's played: no 'busy'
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

describe('live: behind the edge, pause and seeks inside what it holds', () => {
  afterEach(() => {
    vi.useRealTimers();
  });
  const setup = async () => {
    vi.useFakeTimers();
    const log: string[] = [];
    const eng = fakeEngine(log);
    const pb = createPlayback(eng, fakePlatform());
    expect(await pb.open(resolveTo(live))).toEqual({ ok: true });
    eng.emit({ type: 'state', patch: { status: 'playing', position: 100 } });
    return { eng, pb };
  };

  it('behindLive: the wall clock against the picture, 0 and a new anchor once caught up', () => {
    const a = { wall: 0, position: 10 };
    expect(behindLive(a, 5000, 15)).toEqual({ behind: 0, anchor: { wall: 5000, position: 15 } });
    expect(behindLive(a, 30_000, 20).behind).toBe(20);
    expect(behindLive(a, 30_000, 20).anchor).toBe(a);
    expect(behindLive(a, 30_000, 45)).toEqual({ behind: 0, anchor: { wall: 30_000, position: 45 } });
  });

  it('paused: behind grows each second with no event; playing on keeps it; a jump forward catches up', async () => {
    const { eng, pb } = await setup();
    await vi.advanceTimersByTimeAsync(5000);
    eng.emit({ type: 'state', patch: { position: 105 } });
    expect(pb.state().behind).toBe(0);
    eng.emit({ type: 'state', patch: { status: 'paused' } });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(pb.state().behind).toBe(30);
    eng.emit({ type: 'state', patch: { status: 'playing' } });
    await vi.advanceTimersByTimeAsync(10_000);
    eng.emit({ type: 'state', patch: { position: 115 } });
    expect(pb.state().behind).toBe(30); // plays on from where it stopped
    eng.emit({ type: 'state', patch: { position: 150 } });
    expect(pb.state().behind).toBe(0);
    await pb.close();
    expect(pb.state().behind).toBe(0);
  });

  it('a seek only inside back and ahead, clamped there; nothing when the stream holds nothing', async () => {
    const { eng, pb } = await setup();
    pb.seek(90);
    expect(eng.seeks).toEqual([]);
    eng.emit({ type: 'state', patch: { back: 20, ahead: 4 } });
    pb.seek(50);
    expect(eng.seeks).toEqual([80]);
    expect(pb.state()).toMatchObject({ position: 80, back: 0, ahead: 24, behind: 20 });
    eng.emit({ type: 'state', patch: { position: 100, back: 20, ahead: 4 } }); // the old position until it lands
    expect(pb.state().position).toBe(80);
    eng.emit({ type: 'seeked' });
    pb.seek(1000);
    expect(eng.seeks).toEqual([80, 104]);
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

describe('adjustments and subtitle style', () => {
  const all: Controls = {
    speed: true,
    textDelay: true,
    audioDelay: false,
  };
  const ready = (eng: ReturnType<typeof fakeEngine>) => {
    eng.openResult = () => Promise.resolve();
    eng.controls = all;
    return eng;
  };

  it('adjusts only an open stream, clamps, keeps what the engine cannot do at none, and starts each open from none', async () => {
    const eng = ready(fakeEngine([]));
    const pb = createPlayback(eng, fakePlatform());
    pb.adjust({ speed: 2 });
    expect(eng.adjusts).toEqual([]); // nothing open
    expect(await pb.open(async () => vod)).toEqual({ ok: true });
    eng.emit({ type: 'state', patch: { duration: 100 } });
    pb.adjust({ speed: 3, textDelay: 0.25, audioDelay: 1 });
    expect(pb.state().adjustments).toEqual({ speed: 2, textDelay: 0.25, audioDelay: 0 });
    expect(eng.adjusts).toEqual([{ speed: 2, textDelay: 0.25, audioDelay: 0 }]);
    pb.adjust({ speed: 2 }); // no change: nothing sent
    expect(eng.adjusts.length).toBe(1);
    expect(await pb.open(async () => vod)).toEqual({ ok: true });
    expect(pb.state().adjustments).toEqual(NO_ADJUSTMENTS);
    expect(eng.opens).toHaveLength(2); // an adjustment never reopens
  });

  it("follows what the open stream's engine reports it can change, over the build's", async () => {
    const eng = ready(fakeEngine([]));
    eng.controls = { ...all, audioDelay: true };
    const pb = createPlayback(eng, fakePlatform());
    expect(await pb.open(async () => vod)).toEqual({ ok: true });
    eng.emit({ type: 'state', patch: { controls: all } }); // this one (AVPlayer) has no audio delay
    pb.adjust({ audioDelay: 1 });
    expect(pb.state().adjustments.audioDelay).toBe(0);
    expect(await pb.open(async () => vod)).toEqual({ ok: true }); // the next (mpv) has the build's
    expect(pb.state().controls).toBeUndefined();
    pb.adjust({ audioDelay: 1 });
    expect(pb.state().adjustments.audioDelay).toBe(1);
  });

  it('keeps live streams and files of unknown length at normal speed', async () => {
    const eng = ready(fakeEngine([]));
    const pb = createPlayback(eng, fakePlatform());
    await pb.open(async () => live);
    pb.adjust({ speed: 1.5, textDelay: -1 });
    expect(pb.state().adjustments).toEqual({ speed: 1, textDelay: -1, audioDelay: 0 });
    await pb.open(async () => vod);
    pb.adjust({ speed: 2 });
    expect(pb.state().adjustments).toEqual(NO_ADJUSTMENTS);
  });

  it('gives the engine the default style at once, then every changed style', () => {
    const eng = fakeEngine([]);
    const pb = createPlayback(eng, fakePlatform());
    expect(eng.styles).toEqual([DEFAULT_SUBTITLE_STYLE]);
    const big = { ...DEFAULT_SUBTITLE_STYLE, size: 150 };
    pb.setPreferences({ audio: [], text: 'off', subtitles: big });
    pb.setPreferences({ audio: ['it'], text: 'off', subtitles: { ...big } });
    expect(eng.styles).toEqual([DEFAULT_SUBTITLE_STYLE, big]);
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

describe('answerKind', () => {
  const text = (t: string) => new TextEncoder().encode(t);
  it('tells a playlist, a manifest and media apart from the first answer', () => {
    expect(answerKind('application/vnd.apple.mpegurl', new Uint8Array(0))).toBe('hls');
    expect(answerKind('text/plain', text('\uFEFF\n#EXTM3U\n#EXT-X-VERSION:3'))).toBe('hls'); // a byte order mark
    expect(answerKind('application/dash+xml', new Uint8Array(0))).toBe('dash');
    expect(answerKind(null, text('<?xml version="1.0"?>\n<MPD xmlns="urn:mpeg:dash:schema:mpd:2011">'))).toBe('dash');
    expect(answerKind('video/x-flv', text('FLV\x01\x05'))).toBe('flv');
    const ts = new Uint8Array(400);
    ts[0] = 0x47;
    ts[188] = 0x47;
    expect(answerKind('application/octet-stream', ts)).toBe('ts');
    expect(answerKind('text/html', text('<html><body>Max connections</body></html>'))).toBe('media');
    expect(answerKind(null, new Uint8Array(400).fill(1))).toBe('media');
  });
});

describe('Node entry', () => {
  it('is the default export: opens nothing, plays nothing, starts nothing at import', async () => {
    const m = await import('@monktv/player');
    expect(m.support('hls')).toBe('no');
    expect(await m.playback.open(async () => live)).toMatchObject({ ok: false, failure: { reason: 'unsupported' } });
  });
});
