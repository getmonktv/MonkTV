// @vitest-environment jsdom
// The player with its real surface over a fake react-native-video that opens and closes "connections" the way the
// Android one does (fake-video.ts). The rule: never two sources in the tree, never two streams open.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, StrictMode } from 'react';
import { act, cleanup, render } from '@testing-library/react';
import type { Player, PlayerError, PlayerSource, SessionEndReason } from '@monktv/player-core';
import { caps } from '@monktv/player-core/caps/android';
import { createSurface } from '../src/create-surface';
import { ViewHost, type ViewProps } from '../src/host';
import { createNativePlayer, type NativePlayerOptions } from '../src/player';
import { fails, fakeVideo, ready, UNSET } from './fake-video';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const run = (ms = 100) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const src = (name: string, extra: Partial<PlayerSource> = {}): PlayerSource => ({ id: name, url: `http://iptv.example/${name}.mp4`, ...extra });
const live = (name: string, extra: Partial<PlayerSource> = {}): PlayerSource => ({ id: name, url: `http://iptv.example/live/user/secret/${name}.ts`, live: true, ...extra });

function outcome(p: Promise<unknown>): { value: string } {
  const r = { value: 'pending' };
  p.then(() => { r.value = 'ok'; }, (e: PlayerError) => { r.value = e.code; });
  return r;
}

function setup(options: NativePlayerOptions = {}, o: { mount?: boolean; strict?: boolean } = {}) {
  const { w, Video } = fakeVideo();
  const Surface = createSurface(Video);
  const player = createNativePlayer({ caps, logLevel: 'silent', muted: true, ...options });
  const el = (key = 's') => {
    const s = createElement(Surface, { player, key });
    return o.strict ? createElement(StrictMode, null, s) : s;
  };
  const tree = render(o.mount === false ? null : el());
  const statuses: string[] = [], errors: PlayerError[] = [], warnings: PlayerError[] = [], ends: SessionEndReason[] = [], times: number[] = [];
  player.on('statusChange', (e) => statuses.push(e.status));
  player.on('error', (e) => errors.push(e));
  player.on('warning', (e) => warnings.push(e));
  player.on('sessionEnd', (e) => ends.push(e.reason));
  player.on('timeUpdate', (e) => times.push(e.currentTime));
  /** Loads `s` until it plays. */
  const play = async (s: PlayerSource, r: Parameters<typeof ready>[1] = {}) => {
    const l = outcome(player.load(s));
    await run();
    act(() => ready(w.last(), r));
    await run(0);
    expect(l.value).toBe('ok');
    return w.last();
  };
  return { w, player, tree, el, Surface, play, statuses, errors, warnings, ends, times };
}

describe('the app drives it as the web player', () => {
  it('has the members the controller uses', () => {
    const p: Pick<Player, 'attach' | 'load' | 'stop' | 'play' | 'pause' | 'seek' | 'getState' | 'on' | 'canPlay' | 'selectAudioTrack' | 'selectTextTrack'> = createNativePlayer();
    expect(p.getState().status).toBe('idle');
  });
  it('loading, ready, playing: the load resolves at ready, although Android reports playing before it', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    expect(t.statuses).toEqual(['loading', 'ready', 'playing']);
    expect(t.player.getState()).toMatchObject({ engine: 'media3', duration: 100, seekable: [{ start: 0, end: 100 }], videoSize: { width: 1920, height: 1080 }, muted: true });
    act(() => { n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); n.props.onBuffer!({ isBuffering: true }); });
    expect(t.player.getState().status).toBe('buffering');
    act(() => { n.props.onPlaybackStateChanged!({ isPlaying: true, isSeeking: false }); n.props.onReadyForDisplay!(); n.props.onBuffer!({ isBuffering: false }); });
    expect(t.player.getState().status).toBe('playing');
  });
  it('the native player is created muted, never retries by itself, and draws nothing of its own', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    expect(n.first).toMatchObject({
      muted: true, minLoadRetryCount: 0, disableDisconnectError: true, controls: false, controlsStyles: { hideLiveBadge: true }, focusable: false,
      playInBackground: false, showNotificationControls: false,
    });
    expect(n.first.source).not.toHaveProperty('minLoadRetryCount'); // a 0 there is lost
    expect(n.first).not.toHaveProperty('volume'); // setting it unmutes the player
  });
  it('pause and play: the prop and the command, also after the system paused the player', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    act(() => t.player.pause());
    expect([n.props.paused, n.commands]).toEqual([true, ['pause']]);
    act(() => n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }));
    expect(t.player.getState().status).toBe('paused');
    await act(() => t.player.play());
    act(() => n.props.onPlaybackStateChanged!({ isPlaying: true, isSeeking: false }));
    expect([n.props.paused, t.player.getState().status]).toEqual([false, 'playing']);
    // Audio focus lost: not playing, ready, not buffering. The prop already is false, so only the command resumes.
    act(() => { n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); n.props.onReadyForDisplay!(); });
    expect(t.player.getState().status).toBe('paused');
    n.commands.length = 0;
    await act(() => t.player.play());
    expect(n.commands).toEqual(['resume']);
  });
  it('pause while buffering is paused at once, and play shows the buffering again', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    act(() => { n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); n.props.onBuffer!({ isBuffering: true }); });
    act(() => t.player.pause());
    expect(t.player.getState().status).toBe('paused');
    await act(() => t.player.play());
    expect(t.player.getState().status).toBe('buffering');
  });
  it('a pause before the native player exists is sent when it does', async () => {
    const t = setup();
    void t.player.load(src('a')).catch(() => undefined);
    await run(0);
    act(() => t.player.pause());
    expect(t.w.last().commands).toEqual([]);
    await run();
    expect([t.w.last().commands, t.w.last().props.paused]).toEqual([['pause'], true]);
  });
  it('autoplay: false is created paused and stays ready', async () => {
    const t = setup({ autoplay: false });
    const n = await t.play(src('a'), { playing: false });
    expect([n.first.paused, t.player.getState().status]).toEqual([true, 'ready']);
  });
  it('a film that ends keeps its view until the next stop', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    act(() => { n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); n.props.onEnd!(); });
    expect([t.statuses[t.statuses.length - 1], t.ends, t.w.mounted.size]).toEqual(['ended', ['ended'], 1]);
    const before = t.player.getState();
    act(() => { n.props.onProgress!({ currentTime: 3, playableDuration: 9, seekableDuration: 100 } as never); n.props.onBuffer!({ isBuffering: true }); fails(n, 2001, 'ERROR_CODE_X'); });
    await run();
    expect([t.player.getState(), t.errors, t.w.mounted.size]).toEqual([before, [], 1]);
    const stop = outcome(t.player.stop());
    await run();
    expect([stop.value, t.w.mounted.size, t.player.getState().status, t.ends]).toEqual(['ok', 0, 'idle', ['ended']]);
  });
});

/** The Android module, in the same log as the views. Each close ends when the test says so. */
function fakeConnections(log: () => string[]) {
  const ends: Array<{ resolve: (ok: boolean) => void; reject: (e: Error) => void }> = [];
  return {
    ends,
    allow: () => { log().push('allow'); },
    close: () => { log().push('cancel'); return new Promise<boolean>((resolve, reject) => { ends.push({ resolve, reject }); }); },
  };
}

describe('with the app\'s hold on the network', () => {
  function connected(options: NativePlayerOptions = {}) {
    let log: string[] = [];
    const c = fakeConnections(() => log);
    const t = setup({ ...options, connections: c });
    log = t.w.log;
    return { ...t, c };
  }

  it('b opens only once the requests of a are cancelled, and then at once: no event of the native player is awaited', async () => {
    const t = connected();
    t.w.idleMs = 1e6;
    await t.play(src('a'));
    void t.player.load(src('b')).catch(() => undefined);
    await run(5000);
    expect(t.w.log).toEqual(['allow', 'mount a', 'open a', 'clear a', 'cancel']);
    t.c.ends[0]!.resolve(true);
    await run(0); // no time passes
    expect(t.w.log).toEqual(['allow', 'mount a', 'open a', 'clear a', 'cancel', 'unmount a', 'allow', 'mount b']);
    expect([t.w.maxMounted, t.w.maxCreated]).toEqual([1, 1]);
  });
  it('a source that is still opening is cancelled too, without waiting for onLoadStart', async () => {
    const t = connected();
    t.w.initMs = 1e6;
    void t.player.load(src('a')).catch(() => undefined);
    await run();
    const stop = outcome(t.player.stop());
    await run(0);
    t.c.ends[0]!.resolve(true);
    await run(0);
    expect(stop.value).toBe('ok');
    expect(t.w.log).toEqual(['allow', 'mount a', 'cancel', 'unmount a']);
  });
  it('a second stop, and a load after it, wait for the close in progress', async () => {
    const t = connected();
    await t.play(src('a'));
    const first = outcome(t.player.stop()), second = outcome(t.player.stop());
    void t.player.load(src('b')).catch(() => undefined);
    await run(5000);
    expect([first.value, second.value]).toEqual(['pending', 'pending']);
    expect(t.w.log).not.toContain('mount b');
    expect(t.c.ends).toHaveLength(1);
    t.c.ends[0]!.resolve(true);
    await run(0);
    expect([first.value, second.value]).toEqual(['ok', 'ok']);
    expect(t.w.log).toContain('mount b');
  });
  for (const how of ['not in time', 'an error'] as const) {
    it(`requests that could not be cancelled (${how}): the close waits for the native player's answer`, async () => {
      const t = connected({ releaseTimeoutMs: 1000 });
      t.w.idleMs = 500;
      await t.play(src('a'));
      void t.player.load(src('b')).catch(() => undefined);
      await run(0);
      if (how === 'an error') t.c.ends[0]!.reject(new Error('no module')); else t.c.ends[0]!.resolve(false);
      await run(490);
      expect(t.w.log).not.toContain('unmount a');
      await run(50);
      expect(t.w.log.slice(-4)).toEqual(['unmount a', 'allow', 'mount b', 'open b']);
    });
  }
  it('a surface that goes away cancels the requests before anything else can be opened', async () => {
    const t = connected();
    await t.play(src('a'));
    act(() => { t.tree.rerender(null as never); });
    await run(0);
    expect(t.w.log).toContain('cancel');
    expect(t.w.log.filter((l) => l === 'allow')).toHaveLength(1);
  });
});

describe('one stream at a time', () => {
  it('load(b) clears a, waits for its idle, takes it out of the tree, and only then mounts b', async () => {
    const t = setup();
    t.w.idleMs = 200;
    await t.play(src('a'));
    const b = outcome(t.player.load(src('b')));
    await run(150);
    expect(t.w.log).toEqual(['mount a', 'open a', 'clear a']);
    expect(t.w.mounted.size).toBe(1);
    await run(100);
    expect(t.w.log).toEqual(['mount a', 'open a', 'clear a', 'idle a', 'unmount a', 'mount b', 'open b']);
    act(() => ready(t.w.last()));
    await run(0);
    expect([b.value, t.w.maxOpen, t.w.maxMounted, t.w.maxCreated, t.ends]).toEqual(['ok', 1, 1, 1, ['replaced']]);
    expect(t.w.views.map((v) => v.props.source!.uri)).toEqual([src('a').url, src('b').url]); // a view never changes its source
  });
  it('stop() resolves after the native player reported idle and the component left the tree', async () => {
    const t = setup();
    t.w.idleMs = 200;
    await t.play(src('a'));
    const stop = outcome(t.player.stop());
    await run(199);
    expect([stop.value, t.player.getState().status, t.w.mounted.size]).toEqual(['pending', 'playing', 1]);
    await run(10);
    expect([stop.value, t.player.getState().status, t.w.mounted.size, t.ends]).toEqual(['ok', 'idle', 0, ['stopped']]);
  });
  it('in the background the stream is closed although React Native runs no unmount', async () => {
    const t = setup();
    await t.play(live('a'));
    t.w.background = true;
    const stop = outcome(t.player.stop());
    await run();
    expect([stop.value, t.w.names()]).toEqual(['ok', []]);
  });
  it('stop() during the opening waits for onLoadStart: a source cleared before it would be opened after all', async () => {
    const t = setup();
    t.w.initMs = 50;
    t.w.background = true; // the unmount alone would not save it
    const a = outcome(t.player.load(src('a')));
    await run(10);
    const stop = outcome(t.player.stop());
    await run(30);
    expect([t.w.log, stop.value]).toEqual([['mount a'], 'pending']);
    await run(100);
    expect(t.w.log).toEqual(['mount a', 'open a', 'clear a', 'idle a', 'unmount a']);
    expect([a.value, stop.value, t.w.names()]).toEqual(['ABORTED', 'ok', []]);
  });
  it('a load stopped before its view is mounted never opens', async () => {
    const t = setup();
    const a = outcome(t.player.load(src('a')));
    const stop = outcome(t.player.stop());
    await run();
    expect([a.value, stop.value, t.w.log]).toEqual(['ABORTED', 'ok', []]);
  });
  it('a listener that stops the player at loading: nothing opens', async () => {
    const t = setup();
    t.player.on('statusChange', ({ status }) => { if (status === 'loading') void t.player.stop(); });
    const a = outcome(t.player.load(src('a')));
    await run();
    expect([a.value, t.w.log, t.player.getState().status]).toEqual(['ABORTED', [], 'idle']);
  });
  it('rapid a, b, c: only the last opens', async () => {
    const t = setup();
    const r = ['a', 'b', 'c'].map((n) => outcome(t.player.load(src(n))));
    await run();
    act(() => ready(t.w.last()));
    await run(0);
    expect([r.map((x) => x.value), t.w.log]).toEqual([['ABORTED', 'ABORTED', 'ok'], ['mount c', 'open c']]);
    expect(t.errors).toEqual([]);
  });
  for (const gap of [0, 1, 7, 12]) {
    it(`a plays, then b, c and d ${gap} ms apart: never two mounted or open`, async () => {
      const t = setup();
      t.w.idleMs = 10;
      await t.play(src('a'));
      const r: Array<{ value: string }> = [];
      for (const n of ['b', 'c', 'd']) { r.push(outcome(t.player.load(src(n)))); await run(gap); }
      await run();
      act(() => ready(t.w.last()));
      await run(0);
      expect(r.map((x) => x.value)).toEqual(['ABORTED', 'ABORTED', 'ok']);
      expect([t.w.maxMounted, t.w.maxCreated, t.w.maxOpen, t.w.names(), t.player.getState().source?.id]).toEqual([1, 1, 1, ['d'], 'd']);
    });
  }
  it('stop() and load(b) in one tick: b plays and is not reset to idle', async () => {
    const t = setup();
    await t.play(src('a'));
    const stop = outcome(t.player.stop());
    const b = outcome(t.player.load(src('b')));
    await run();
    act(() => ready(t.w.last()));
    await run(0);
    expect([stop.value, b.value, t.player.getState().status, t.w.maxOpen]).toEqual(['ok', 'ok', 'playing', 1]);
  });
  it('a close is over only once React took the component out, however late that is: the next source cannot share its commit', async () => {
    const host = new ViewHost(1000, () => undefined);
    const surface = {}, props = {} as ViewProps;
    host.claim(surface);
    const view = host.open(props, () => undefined);
    const left = host.mounted(view, { setSource: () => undefined } as never);
    view.event({ type: 'loadStart' });
    const close = outcome(host.close(view));
    view.event({ type: 'idle' });
    await run(60_000);
    expect([host.rendered(surface), close.value]).toEqual([null, 'pending']);
    left();
    await run(0);
    expect(close.value).toBe('ok');
  });
  it('opening a second source while one is there is refused', () => {
    const host = new ViewHost(1000, () => undefined);
    host.open({} as ViewProps, () => undefined);
    expect(() => host.open({} as ViewProps, () => undefined)).toThrow('still open');
  });
  it('a native player that never answers is unmounted after the time limit, and b waits for that', async () => {
    const t = setup({ releaseTimeoutMs: 1000 });
    t.w.idleMs = 1e6;
    await t.play(src('a'));
    void t.player.load(src('b')).catch(() => undefined);
    await run(990);
    expect(t.w.log).not.toContain('unmount a');
    await run(50);
    expect(t.w.log).toEqual(['mount a', 'open a', 'clear a', 'unmount a', 'mount b', 'open b']);
    expect([t.w.maxMounted, t.w.maxCreated]).toEqual([1, 1]);
  });
  it('the idle of a new player does not count as the answer to a clear', async () => {
    const t = setup();
    t.w.idleMs = 200;
    const n = await t.play(src('a'));
    n.props.onIdle!(); // a stray one before the close
    const stop = outcome(t.player.stop());
    await run(100);
    expect(stop.value).toBe('pending');
  });
  it('late events of a closed source never reach the next one', async () => {
    const t = setup();
    const a = await t.play(src('a'));
    await t.play(src('b'));
    const before = t.player.getState();
    act(() => {
      ready(a, { duration: 7, currentTime: 3, audio: [{ index: 0, language: 'it' }] });
      a.props.onProgress!({ currentTime: 55, playableDuration: 60, seekableDuration: 7 } as never);
      a.props.onSeek!({ currentTime: 9, seekTime: 9 } as never);
      a.props.onEnd!();
      fails(a, 2004, 'ERROR_CODE_IO_BAD_HTTP_STATUS', ['x.y: Response code: 403']);
    });
    await run();
    expect(t.player.getState()).toBe(before);
    expect([t.errors, t.w.names()]).toEqual([[], ['b']]);
  });
  it('nor events that arrive while it is being closed', async () => {
    const t = setup();
    t.w.idleMs = 50;
    const a = await t.play(src('a'));
    const stop = outcome(t.player.stop());
    act(() => { a.props.onEnd!(); fails(a, 2001, 'ERROR_CODE_IO_NETWORK_CONNECTION_FAILED'); });
    await run();
    expect([stop.value, t.errors, t.player.getState().status, t.ends]).toEqual(['ok', [], 'idle', ['stopped']]);
  });
  it('an aborted load closes its source, and the stop after it waits for that close', async () => {
    const t = setup();
    t.w.idleMs = 200;
    const ctrl = new AbortController();
    const a = outcome(t.player.load(src('a'), { signal: ctrl.signal }));
    await run();
    ctrl.abort();
    const stop = outcome(t.player.stop());
    await run(100);
    expect([stop.value, t.w.names()]).toEqual(['pending', []]);
    await run(150);
    expect([a.value, stop.value, t.w.mounted.size]).toEqual(['ABORTED', 'ok', 0]);
  });
  it('a listener that stops the player at ready leaves nothing open', async () => {
    const t = setup();
    t.player.on('statusChange', ({ status }) => { if (status === 'ready') void t.player.stop(); });
    const a = outcome(t.player.load(src('a')));
    await run();
    act(() => ready(t.w.last()));
    await run();
    expect([a.value, t.w.names(), t.player.getState().status, t.statuses]).toEqual(['ABORTED', [], 'idle', ['loading', 'ready', 'idle']]);
  });
  it('destroy() closes the source; nothing loads after it', async () => {
    const t = setup();
    await t.play(src('a'));
    const d = [outcome(t.player.destroy()), outcome(t.player.destroy())];
    await run();
    expect([d.map((x) => x.value), t.w.names(), t.w.mounted.size, t.ends, t.player.getState().status]).toEqual([['ok', 'ok'], [], 0, ['destroyed'], 'destroyed']);
    const b = outcome(t.player.load(src('b')));
    await run();
    expect([b.value, t.w.views.length]).toEqual(['ABORTED', 1]);
  });
});

describe('the surface', () => {
  it('nothing opens without it; a load waits for it', async () => {
    const t = setup({}, { mount: false });
    const a = outcome(t.player.load(src('a')));
    await run();
    expect([t.w.log, t.player.getState().status]).toEqual([[], 'loading']);
    t.tree.rerender(t.el());
    await run();
    act(() => ready(t.w.last()));
    await run(0);
    expect([a.value, t.w.log]).toEqual(['ok', ['mount a', 'open a']]);
  });
  it('without it the load fails after the startup time, and a surface mounted later opens nothing', async () => {
    const t = setup({ startupTimeoutMs: 1000 }, { mount: false });
    const a = outcome(t.player.load(src('a')));
    await run(1100);
    expect([a.value, t.errors.map((e) => e.code)]).toEqual(['STARTUP_TIMEOUT', ['STARTUP_TIMEOUT']]);
    t.tree.rerender(t.el());
    await run();
    expect(t.w.log).toEqual([]);
  });
  for (const background of [false, true]) {
    it(`unmounted while it plays (${background ? 'background' : 'foreground'}): the source is closed, the session ends, and mounting it again opens nothing`, async () => {
      const t = setup();
      await t.play(src('a'));
      t.w.background = background;
      t.tree.rerender(createElement('b'));
      expect(t.w.names()).toEqual([]); // at once
      await run();
      expect([t.player.getState().status, t.errors.map((e) => e.code), t.ends]).toEqual(['error', ['ABORTED'], ['error']]);
      t.w.background = false;
      t.tree.rerender(t.el());
      await run();
      expect(t.w.views.length).toBe(1);
      await t.play(src('b'));
      expect([t.w.names(), t.w.maxOpen]).toEqual([['b'], 1]);
    });
  }
  it('replaced by another one in the same commit: it does not reopen the source', async () => {
    const t = setup();
    await t.play(src('a'));
    t.tree.rerender(t.el('other'));
    await run();
    expect([t.w.views.length, t.w.names(), t.errors.map((e) => e.code)]).toEqual([1, [], ['ABORTED']]);
  });
  it('unmounted during a stop: the stop still resolves', async () => {
    const t = setup();
    t.w.idleMs = 1e6;
    await t.play(src('a'));
    const stop = outcome(t.player.stop());
    await run(10);
    t.tree.unmount();
    await run(10);
    expect([stop.value, t.player.getState().status]).toEqual(['ok', 'idle']);
  });
  it("works under StrictMode, which runs the effects twice", async () => {
    const t = setup({}, { strict: true });
    const l = outcome(t.player.load(src('a')));
    await run();
    act(() => ready(t.w.last()));
    await run(0);
    expect([l.value, t.player.getState().status, t.errors]).toEqual(['ok', 'playing', []]);
    const stop = outcome(t.player.stop());
    await run();
    expect([stop.value, t.w.mounted.size]).toEqual(['ok', 0]);
  });
  it('a second surface of the same player shows nothing', async () => {
    const t = setup();
    t.tree.rerender(createElement('div', null, t.el('s'), t.el('two')));
    await t.play(src('a'));
    expect([t.w.views.length, t.tree.getAllByTestId('video').length]).toEqual([1, 1]);
  });
});

describe('times', () => {
  it('raw TS live: TIME_UNSET is never a time, a duration, a seek target, a saved position or a drop', async () => {
    const t = setup();
    const n = await t.play(live('a'), { duration: UNSET, currentTime: UNSET });
    act(() => n.props.onProgress!({ currentTime: UNSET, playableDuration: UNSET, seekableDuration: UNSET, currentPlaybackTime: UNSET } as never));
    act(() => n.props.onSeek!({ currentTime: UNSET, seekTime: UNSET } as never));
    await run(60_000);
    expect(t.player.getState()).toMatchObject({ status: 'playing', currentTime: 0, duration: Infinity, seekable: [], buffered: [], live: true });
    expect([t.times, t.errors]).toEqual([[], []]);
    n.commands.length = 0;
    await act(async () => { await t.player.seek(UNSET); await t.player.seek(NaN); await t.player.seek(Infinity); await t.player.seek(30); });
    expect(n.commands).toEqual([]);
    expect(t.warnings.map((e) => e.params?.feature)).toEqual(['seek']); // only the real one; Media3 would reopen the stream
    const ends: number[] = [];
    t.player.on('sessionEnd', (e) => ends.push(e.position));
    const stop = outcome(t.player.stop());
    await run();
    expect([stop.value, ends]).toEqual(['ok', [0]]);
  });
  it('a real position is asked for where onProgress has none', async () => {
    const t = setup();
    let at = 10;
    t.w.position = async () => at++;
    await t.play(live('a'), { duration: UNSET, currentTime: UNSET });
    await run(3100);
    expect(t.times).toEqual([10, 11, 12]);
    expect(t.player.getState()).toMatchObject({ currentTime: 12, duration: Infinity });
  });
  it('a file without a known duration: NaN, and it cannot be seeked', async () => {
    const t = setup();
    const n = await t.play(src('a'), { duration: UNSET });
    expect([t.player.getState().duration, t.player.getState().seekable]).toEqual([NaN, []]);
    act(() => n.props.onProgress!({ currentTime: 4, playableDuration: 9, seekableDuration: 50 } as never));
    expect(t.player.getState()).toMatchObject({ duration: 50, currentTime: 4, buffered: [{ start: 4, end: 9 }] });
  });
  it('a live window is seekable and has no end', async () => {
    const t = setup();
    const n = await t.play(live('a'), { duration: 30 });
    expect(t.player.getState()).toMatchObject({ duration: Infinity, seekable: [{ start: 0, end: 30 }] });
    await act(() => t.player.seek(45));
    expect(n.commands).toEqual(['seek 30']);
  });
  it('live: a position that stops, or long buffering, is a stall; a pause is not', async () => {
    const t = setup({ stallTimeoutMs: 5000 });
    let at = 1;
    t.w.position = async () => at;
    const n = await t.play(live('a'), { duration: UNSET });
    for (let i = 0; i < 10; i++) { at++; await run(1000); }
    expect(t.errors).toEqual([]);
    act(() => { t.player.pause(); n.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); });
    await run(20_000);
    expect(t.errors).toEqual([]);
    await act(() => t.player.play());
    act(() => n.props.onPlaybackStateChanged!({ isPlaying: true, isSeeking: false }));
    await run(7000);
    expect(t.errors.map((e) => [e.code, e.phase, e.recovery])).toEqual([['STALL_TIMEOUT', 'playback', 'retry-same']]);
    expect(t.w.names()).toEqual([]);

    t.w.position = async () => { throw new Error('no player'); };
    const b = await t.play(live('b'), { duration: UNSET });
    act(() => { b.props.onPlaybackStateChanged!({ isPlaying: false, isSeeking: false }); b.props.onBuffer!({ isBuffering: true }); });
    await run(7000);
    expect(t.errors.map((e) => e.code)).toEqual(['STALL_TIMEOUT', 'STALL_TIMEOUT']);
  });
  it('a position that is never answered is no stall either', async () => {
    const t = setup({ stallTimeoutMs: 3000 });
    t.w.position = async () => 5;
    await t.play(live('a'), { duration: UNSET });
    await run(1000);
    t.w.position = () => new Promise(() => undefined);
    await run(20_000);
    expect(t.errors).toEqual([]);
  });
  it('startPosition goes to the native source in whole milliseconds, never for live', async () => {
    const t = setup();
    expect((await t.play(src('a', { startPosition: 61.2345 }))).first.source!.startPosition).toBe(61235);
    expect((await t.play(src('b', { startPosition: UNSET }))).first.source).not.toHaveProperty('startPosition');
    expect((await t.play(live('c', { startPosition: 60 }))).first.source).not.toHaveProperty('startPosition');
  });
  it('the last seek before ready is applied once ready, inside the file', async () => {
    const t = setup();
    const l = outcome(t.player.load(src('a')));
    await act(() => t.player.seek(10));
    await run();
    await act(() => t.player.seek(20));
    await act(() => t.player.seek(500));
    expect(t.w.last().commands).toEqual([]);
    act(() => ready(t.w.last()));
    await run(0);
    expect([l.value, t.w.last().commands]).toEqual(['ok', ['seek 100']]);
    const seeked: number[] = [];
    t.player.on('seeked', (e) => seeked.push(e.currentTime));
    act(() => t.w.last().props.onSeek!({ currentTime: 99.5, seekTime: 100 } as never));
    expect(seeked).toEqual([99.5]);
  });
});

describe('errors', () => {
  it('the source is closed before the error is shown; the HTTP status is kept and no URL or password is', async () => {
    const t = setup();
    t.w.idleMs = 200;
    const a = outcome(t.player.load(live('a')));
    await run();
    const n = t.w.last();
    let openAtError: string[] | undefined;
    t.player.on('error', () => { openAtError = t.w.names().concat(Array.from(t.w.mounted, (m) => m.name)); });
    act(() => fails(n, 2004, 'ERROR_CODE_IO_BAD_HTTP_STATUS', ['androidx.media3.datasource.HttpDataSource$InvalidResponseCodeException: Response code: 458, http://iptv.example/live/user/secret/a.ts']));
    await run();
    expect([a.value, openAtError, t.ends]).toEqual(['NETWORK_HTTP_STATUS', [], ['error']]);
    expect(t.errors[0]).toMatchObject({
      code: 'NETWORK_HTTP_STATUS', params: { httpStatus: 458 }, phase: 'startup', everPlayed: false, fatal: true, engine: 'media3', sourceId: 'a',
      native: { domain: 'media3', code: 2004, message: 'ERROR_CODE_IO_BAD_HTTP_STATUS' },
    });
    expect(JSON.stringify(t.errors)).not.toMatch(/secret|iptv\.example/);
    expect(t.player.getState()).toMatchObject({ status: 'error', error: { code: 'NETWORK_HTTP_STATUS' } });
  });
  it('an error leaves the player idle already: the close does not wait for another idle', async () => {
    const t = setup();
    const n = await t.play(src('a'));
    t.w.idleMs = 1e6;
    act(() => fails(n, 4003, 'ERROR_CODE_DECODING_FAILED'));
    await run(0);
    expect(t.errors.map((e) => [e.code, e.phase])).toEqual([['MEDIA_CORRUPT', 'playback']]);
  });
  it('behind the live window: the library prepares again by itself, so the source is cleared and its idle awaited', async () => {
    const t = setup();
    t.w.idleMs = 100;
    const n = await t.play(live('a'), { duration: 30 });
    act(() => n.props.onError!({ error: { errorString: 'ExoPlaybackException: ERROR_CODE_BEHIND_LIVE_WINDOW', errorCode: '21002' } }));
    await run(50);
    expect([t.w.names(), t.errors]).toEqual([[], []]);
    await run(100);
    expect(t.errors.map((e) => e.code)).toEqual(['LIVE_BEHIND_WINDOW']);
  });
  it('a live stream that ends has dropped, also before it was ready', async () => {
    const t = setup();
    const n = await t.play(live('a'), { duration: UNSET });
    act(() => n.props.onEnd!());
    await run();
    expect(t.errors.map((e) => [e.code, e.phase])).toEqual([['NETWORK_UNREACHABLE', 'playback']]);
    const b = outcome(t.player.load(live('b')));
    await run();
    act(() => t.w.last().props.onEnd!());
    await run();
    expect([b.value, t.statuses.includes('ended')]).toEqual(['NETWORK_UNREACHABLE', false]);
  });
  it('a view that fails before it starts is unmounted, with nothing to clear', async () => {
    const t = setup();
    t.w.initMs = 1e6;
    const a = outcome(t.player.load({ ...src('a'), kind: 'smooth' }));
    await run(10);
    act(() => t.w.last().props.onError!({ error: { errorString: 'java.lang.IllegalStateException: Smooth Streaming is not enabled!', errorCode: '1001' } }));
    await run(10);
    expect([a.value, t.w.log]).toEqual(['UNSUPPORTED_STREAMING_PROTOCOL', ['mount a', 'unmount a']]);
  });
  it('a source it cannot play is refused without a view', async () => {
    const t = setup();
    const a = outcome(t.player.load({ url: 'rtsp://cam.example/1' }));
    await run();
    expect([a.value, t.w.log, t.errors[0]?.phase]).toEqual(['UNSUPPORTED_STREAMING_PROTOCOL', [], 'preflight']);
  });
});

describe('tracks', () => {
  const audio = [{ index: 0, language: 'en', title: 'English', type: 'audio/mp4a-latm', selected: true }, { index: 1, language: 'it', title: 'Italiano', type: 'audio/ac3' }];
  const text = [{ index: 0, language: 'it', title: 'Track 1', type: 'application/x-subrip' }, { index: 1, language: 'en', title: 'Mine', type: 'text/vtt' }];

  it('the first tracksChange has audio and text together, before ready (an app picks its languages on it)', async () => {
    const t = setup();
    const seen: Array<[number, number, string]> = [];
    t.player.on('tracksChange', (x) => seen.push([x.audio.length, x.text.length, t.player.getState().status]));
    await t.play(src('a'), { audio, text });
    expect(seen).toEqual([[2, 2, 'loading']]);
  });
  it('audio: selected by group index, shown when the player reports it, and kept when the list changes', async () => {
    const t = setup();
    const n = await t.play(src('a'), { audio, text });
    const [en, it_] = t.player.getState().tracks.audio;
    expect([t.player.getState().selection.audio, n.props.selectedAudioTrack]).toEqual([en!.id, undefined]);
    act(() => t.player.selectAudioTrack(it_!.id));
    expect([n.props.selectedAudioTrack, t.player.getState().selection.audio]).toEqual([{ type: 'index', value: 1 }, en!.id]);
    act(() => n.props.onAudioTracks!({ audioTracks: [{ ...audio[1]!, index: 0, selected: true }, { ...audio[0]!, index: 1, selected: false }] }));
    expect([n.props.selectedAudioTrack, t.player.getState().selection.audio]).toEqual([{ type: 'index', value: 0 }, it_!.id]);
    expect(t.w.views.length).toBe(1);
  });
  it('text: off at first, selected by title or language, off again', async () => {
    const t = setup();
    const n = await t.play(src('a'), { audio, text });
    const [a, b] = t.player.getState().tracks.text;
    expect(n.first.selectedTextTrack).toEqual({ type: 'disabled' });
    act(() => t.player.selectTextTrack(b!.id));
    expect([n.props.selectedTextTrack, t.player.getState().selection.text]).toEqual([{ type: 'title', value: 'Mine' }, b!.id]);
    act(() => t.player.selectTextTrack(a!.id));
    expect(n.props.selectedTextTrack).toEqual({ type: 'language', value: 'it' });
    act(() => t.player.selectTextTrack(null));
    expect([n.props.selectedTextTrack, t.player.getState().selection.text]).toEqual([{ type: 'disabled' }, null]);
    act(() => t.player.selectTextTrack('unknown'));
    expect(t.player.getState().selection.text).toBe(null);
  });
  it('a text track the library cannot point at is listed as not supported, and choosing it is a warning', async () => {
    const t = setup();
    const n = await t.play(src('a'), { text: [...text, { index: 2, language: 'it', title: 'Track 3', type: 'application/x-subrip' }] });
    const last = t.player.getState().tracks.text[2]!;
    expect(last).toMatchObject({ supported: false, reason: 'UNSUPPORTED_FEATURE' });
    act(() => t.player.selectTextTrack(last.id));
    expect([t.warnings.map((e) => e.code), n.props.selectedTextTrack]).toEqual([['UNSUPPORTED_FEATURE'], { type: 'disabled' }]);
  });
  it('sidecars are passed as documented; one that is not listed by the player, or cannot be passed, is a warning', async () => {
    const t = setup();
    const subtitles: PlayerSource['subtitles'] = [
      { url: 'http://subs.example/a.srt', format: 'srt', language: 'it-IT', label: 'Italiano' }, { url: 'http://subs.example/b.vtt', format: 'vtt', language: 'it', label: 'Italiano' },
      { content: 'WEBVTT', format: 'vtt' }, { url: 'http://subs.example/c.ass', format: 'ass' },
    ];
    const n = await t.play(src('a', { subtitles }), { text: [{ index: 0, language: 'it', title: 'Italiano' }] });
    expect(n.first.source!.textTracks).toEqual([
      { title: 'Italiano', language: 'it', type: 'application/x-subrip', uri: 'http://subs.example/a.srt' },
      { title: 'Italiano (2)', language: 'it', type: 'text/vtt', uri: 'http://subs.example/b.vtt' },
    ]);
    expect(t.player.getState().tracks.text.map((x) => x.origin)).toEqual(['sidecar']);
    expect(t.warnings.map((e) => e.code)).toEqual(Array(3).fill('UNSUPPORTED_SUBTITLE_FORMAT'));
    expect(t.warnings[2]!.message).toContain('1 of the 2');
  });
});
