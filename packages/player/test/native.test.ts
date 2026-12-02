// @vitest-environment jsdom
import { createElement, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createPlayback } from '../src/gate';
import { createNativeEngine, type NativeEvent, type NativeVideo, type VideoProps } from '../src/native/engine';
import { failure as androidFailure } from '../src/native/video.android';
import { failure as iosFailure, video as ios } from '../src/native/video.ios';
import { type Stream, StreamError } from '../src/types';

/** The iOS native view: its last props, and its ref methods as mocks. */
const mpv = vi.hoisted(() => ({
  props: undefined as
    | undefined
    | { onState(e: { nativeEvent: { state: string } }): void; onTracks(e: { nativeEvent: { json: string } }): void },
  ref: {
    setPaused: vi.fn(async () => undefined),
    seek: vi.fn(async () => undefined),
    select: vi.fn(async () => undefined),
    addSubtitle: vi.fn(async () => undefined),
    stop: vi.fn(async () => true),
  },
}));
vi.mock('expo', async () => {
  const { forwardRef, useImperativeHandle } = await import('react');
  const MpvView = forwardRef((props: NonNullable<typeof mpv.props>, ref) => {
    mpv.props = props;
    useImperativeHandle(ref, () => mpv.ref);
    return null;
  });
  return { requireNativeModule: () => ({}), requireNativeView: () => MpvView };
});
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
    allow: (live) => log.push(live ? 'allow' : 'allow vod'),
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

  it('tells the native side whether the source is live (a film reuses its redirect, a channel never does)', async () => {
    const t = await setup();
    void t.playback.open(async () => ({ url: 'http://x/movie/1.mkv', format: 'mkv', live: false }));
    await tick();
    await tick();
    expect(t.log[0]).toBe('allow vod');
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

describe('iOS subtitle files', () => {
  const SRT = '1\n00:00:00,000 --> 00:00:02,000\nCiao\n';
  const film: Stream = {
    url: 'http://x/movie/1.mp4',
    format: 'mp4',
    live: false,
    subtitles: [
      { url: 'http://subs/missing.srt', label: 'English', language: 'en', format: 'srt' },
      { url: 'http://subs/it.srt', label: 'Italiano', language: 'it', format: 'srt' },
    ],
  };
  const settle = async () => {
    for (let i = 0; i < 5; i++) await tick();
  };

  it('lists them, fetches one only when picked, adds it to mpv once and selects it by its mpv id after', async () => {
    const fetches: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => {
        fetches.push(url);
        return /it\.srt$/.test(url) ? new Response(SRT) : new Response('', { status: 404 });
      }),
    );
    try {
      const { engine, VideoSurface } = createNativeEngine(ios);
      createRoot(document.createElement('div')).render(createElement(VideoSurface));
      await tick();
      const pb = createPlayback(engine, platform);
      const r = pb.open(async () => film);
      await settle();
      mpv.props!.onState({ nativeEvent: { state: 'playing' } });
      expect(await r).toEqual({ ok: true });
      expect(pb.state().text.map((t) => t.id)).toEqual(['x0', 'x1']);
      expect(fetches).toEqual([]);

      pb.selectText('x1');
      await settle();
      expect(fetches).toEqual(['http://subs/it.srt']);
      expect(mpv.ref.addSubtitle.mock.calls).toEqual([[`WEBVTT\n\n${SRT.replace(/,/g, '.')}`, 'x1', 'Italiano', 'it']]);

      // mpv lists the file it read: shown once, under x1, and known by mpv's id from now on.
      mpv.props!.onTracks({
        nativeEvent: {
          json: JSON.stringify([
            { id: 1, type: 'audio', selected: true },
            { id: 3, type: 'sub', title: 'Embedded', lang: 'fr' },
            { id: 7, type: 'sub', title: 'Italiano', external: true, 'external-filename': '/tmp/subtitles-1/x1.vtt' },
          ]),
        },
      });
      expect(pb.state().text.map((t) => t.id)).toEqual(['3', 'x0', 'x1']);

      pb.selectText('x0'); // a 404: no text, nothing thrown, the choice stays
      await settle();
      expect(fetches).toEqual(['http://subs/it.srt', 'http://subs/missing.srt']);
      pb.selectText('x1');
      await settle();
      expect(mpv.ref.select).toHaveBeenLastCalledWith('sid', '7');
      expect(mpv.ref.addSubtitle).toHaveBeenCalledTimes(1);
      expect(fetches.length).toBe(2);
      pb.selectText('3');
      await settle();
      expect(mpv.ref.select).toHaveBeenLastCalledWith('sid', '3');
    } finally {
      vi.unstubAllGlobals();
    }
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
    // An HLS variant whose sound is a playlist of its own: refused before mpv reads anything (no probe).
    expect(iosFailure('separateAudio')).toMatchObject({ reason: 'unsupported', detail: /separate playlist/ });
  });
});
