// @vitest-environment jsdom
import { createElement, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createPlayback } from '../src/gate';
import { createNativeEngine, type NativeEvent, type NativeVideo, type VideoProps } from '../src/native/engine';
import { failure as androidFailure } from '../src/native/video.android';
import { failure as iosFailure } from '../src/native/video.ios';
import { type Stream, StreamError } from '../src/types';

vi.mock('expo', () => ({ requireNativeModule: () => ({}), requireNativeView: () => () => null }));
vi.mock('react-native-video', () => ({
  default: () => null,
  SelectedTrackType: { INDEX: 'index', DISABLED: 'disabled' },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = false;

const tick = () => new Promise((r) => setTimeout(r, 0));
const platform = { online: true, visible: true, onVisibility: () => () => undefined, onNetwork: () => () => undefined };
const ch = (n: number): Stream => ({ url: `http://x/live/${n}.ts`, format: 'ts', live: true });

/** A native view that logs its life and confirms its close only when the test says so. */
function fakeVideo() {
  const log: string[] = [];
  const views = new Map<string, { onEvent: (e: NativeEvent) => void; confirm: () => void }>();
  let manual = false;
  function Video(p: VideoProps) {
    const name = p.stream.url.slice(-4);
    useLayoutEffect(() => {
      log.push(`mount ${name}`);
      let confirm = () => undefined as void;
      views.set(name, { onEvent: p.onEvent, confirm: () => confirm() });
      p.handle({
        seek: () => undefined,
        pause: () => undefined,
        resume: () => undefined,
        stop: () => {
          log.push(`stop ${name}`);
          return manual
            ? new Promise<boolean>((r) => {
                confirm = () => {
                  log.push(`closed ${name}`);
                  r(true);
                };
              })
            : Promise.resolve(true);
        },
      });
      return () => {
        log.push(`unmount ${name}`);
      };
    }, []);
    return null;
  }
  const video: NativeVideo = {
    Video,
    allow: () => log.push('allow'),
    closeAll: () => Promise.resolve(true),
    support: () => 'yes',
  };
  return {
    video,
    log,
    views,
    manual: () => {
      manual = true;
    },
  };
}

async function setup() {
  const f = fakeVideo();
  const { engine, VideoSurface } = createNativeEngine(f.video);
  createRoot(document.createElement('div')).render(createElement(VideoSurface));
  await tick();
  return { ...f, engine, playback: createPlayback(engine, platform) };
}

describe('native engine', () => {
  it('opens after the view reports ready and unmounts only after the native close is confirmed', async () => {
    const t = await setup();
    const a = t.playback.open(async () => ch(1));
    await tick();
    t.views.get('1.ts')!.onEvent({ type: 'ready', duration: 0, position: 0, audio: [], text: [] });
    expect(await a).toEqual({ ok: true });
    t.manual();
    const closing = t.playback.close();
    await tick();
    expect(t.log.slice(-1)).toEqual(['stop 1.ts']); // still mounted while the native side closes
    t.views.get('1.ts')!.confirm();
    await closing;
    await tick();
    expect(t.log.slice(-2)).toEqual(['closed 1.ts', 'unmount 1.ts']);
  });

  it('zapping never has two views: the next mounts after the previous closed', async () => {
    const t = await setup();
    for (const n of [1, 2, 3]) {
      const r = t.playback.open(async () => ch(n));
      await tick();
      await tick();
      t.views.get(`${n}.ts`)?.onEvent({ type: 'ready', duration: 0, position: 0, audio: [], text: [] });
      expect(await r).toEqual({ ok: true });
    }
    expect(t.log).toEqual([
      'allow',
      'mount 1.ts',
      'stop 1.ts',
      'unmount 1.ts',
      'allow',
      'mount 2.ts',
      'stop 2.ts',
      'unmount 2.ts',
      'allow',
      'mount 3.ts',
    ]);
  });

  it('an error before ready ends the open with its reason; nothing retries', async () => {
    const t = await setup();
    const r = t.playback.open(async () => ch(1));
    await tick();
    t.views.get('1.ts')!.onEvent({ type: 'error', error: new StreamError('refused', 'HTTP 458', 458) });
    expect(await r).toMatchObject({ ok: false, failure: { reason: 'refused', status: 458 } });
    await tick();
    expect(t.log.filter((l) => l.indexOf('mount 1') === 0).length).toBe(1);
  });

  it('ready and an error in one native batch: the open fails and the view is closed', async () => {
    const t = await setup();
    const r = t.playback.open(async () => ch(1));
    await tick();
    const view = t.views.get('1.ts')!;
    view.onEvent({ type: 'ready', duration: 0, position: 0, audio: [], text: [] });
    view.onEvent({ type: 'error', error: new StreamError('network', 'The connection failed') });
    expect(await r).toMatchObject({ ok: false, failure: { reason: 'network' } });
    await tick();
    expect(t.playback.state().status).toBe('failed');
    expect(t.log.slice(-2)).toEqual(['stop 1.ts', 'unmount 1.ts']);
  });

  it('a live stream that ends has dropped', async () => {
    const t = await setup();
    const r = t.playback.open(async () => ch(1));
    await tick();
    t.views.get('1.ts')!.onEvent({ type: 'ready', duration: 0, position: 0, audio: [], text: [] });
    await r;
    t.views.get('1.ts')!.onEvent({ type: 'ended' });
    expect(t.playback.state()).toMatchObject({ status: 'failed', failure: { reason: 'network' } });
  });
});

describe('native failures', () => {
  // The shape react-native-video 6.19.3 sends (VideoEventEmitter.kt): the status is only in the stack trace.
  const rnv = (code: number, cause = '') => ({
    errorString: `ExoPlaybackException: ERROR_CODE_${code}`,
    errorException: 'androidx.media3.exoplayer.ExoPlaybackException: Source error',
    errorCode: `2${code}`,
    errorStackTrace: `androidx.media3.exoplayer.ExoPlaybackException: Source error\n\tat a.b(X.java:1)\nCaused by: ${cause}\n\tat c.d(Y.java:2)`,
  });
  const http = (n: number) =>
    `androidx.media3.datasource.HttpDataSource$InvalidResponseCodeException: Response code: ${n}`;

  it('Android: reads the HTTP status of a refusal and never copies the texts', () => {
    expect(androidFailure(rnv(2004, http(458)))).toMatchObject({ reason: 'refused', status: 458 });
    expect(androidFailure(rnv(2004, http(404)))).toMatchObject({ reason: 'not-found', status: 404 });
    expect(androidFailure(rnv(2004))).toMatchObject({ reason: 'refused' });
    expect(androidFailure(rnv(3002))).toMatchObject({ reason: 'refused' });
    expect(androidFailure(rnv(2001, 'java.net.ConnectException: http://user:secret@panel/live/1.ts'))).toMatchObject({
      reason: 'network',
    });
    expect(JSON.stringify(androidFailure(rnv(2001, 'http://user:secret@panel')))).not.toMatch(/secret/);
  });

  it('iOS: an unreachable server is a network failure, not a refusal', () => {
    expect(iosFailure('network')).toMatchObject({ reason: 'network' });
    expect(iosFailure('http', 458)).toMatchObject({ reason: 'refused', status: 458 });
    expect(iosFailure('http')).toMatchObject({ reason: 'refused' });
    expect(iosFailure('player')).toMatchObject({ reason: 'unsupported' });
  });
});
