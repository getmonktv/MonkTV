// @vitest-environment jsdom
import { createElement, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createPlayback } from '../src/gate';
import { createNativeEngine, type NativeEvent, type NativeVideo, type VideoProps } from '../src/native/engine';
import { failure as androidFailure, subtitleStyle as androidSubs } from '../src/native/video.android';
import { failure as iosFailure } from '../src/mpv';
import { command as pipCommand } from '../src/native/pip';
import { video as ios } from '../src/native/video.ios';
import { DEFAULT_SUBTITLE_STYLE, type Stream, StreamError } from '../src/types';

/** The iOS native view: its last props, and its ref methods as mocks. */
const mpv = vi.hoisted(() => ({
  props: undefined as
    | undefined
    | {
        onState(e: { nativeEvent: { state: string } }): void;
        onTracks(e: { nativeEvent: { json: string } }): void;
        onDuration(e: { nativeEvent: { seconds: number } }): void;
        source: { options: Record<string, string> };
        fit: string;
      },
  ref: {
    setPaused: vi.fn(async () => undefined),
    seek: vi.fn(async () => undefined),
    select: vi.fn(async () => undefined),
    addSubtitle: vi.fn(async () => undefined),
    option: vi.fn(async () => undefined),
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
  const module = {
    addListener: () => ({ remove: () => undefined }),
    floating: () => false,
    setPip: async () => false,
    update: () => undefined,
  };
  return {
    requireNativeModule: () => module,
    requireOptionalNativeModule: () => null,
    requireNativeView: () => MpvView,
  };
});
vi.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 844, height: 390 }) },
  PixelRatio: { getPixelSizeForLayoutSize: (n: number) => n * 3 },
}));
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
    controls: ios.controls,
    headers: true,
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

async function setup(headers = true) {
  const f = fakeVideo();
  const { engine, VideoSurface } = createNativeEngine({ ...f.video, headers });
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

  it('a view that cannot send request headers refuses a stream that needs them before it mounts (Vega)', async () => {
    const t = await setup(false);
    const r = await t.playback.open(async () => ({ ...ch(1), headers: { 'User-Agent': 'x' } }));
    expect(r).toMatchObject({ ok: false, failure: { reason: 'unsupported' } });
    expect(t.log).toEqual([]);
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

  it('says which audio and subtitle play once picked (the panels check them)', async () => {
    const t = await setup();
    const r = t.playback.open(async () => ({ url: 'http://x/movie/1.mkv', format: 'mkv', live: false }));
    await tick();
    const text = [{ id: '3', label: '', language: 'en' }];
    const audio = [
      { id: '1', label: '' },
      { id: '2', label: '' },
    ];
    t.views.get('.mkv')!.onEvent({ type: 'ready', duration: 60, position: 0, audio, text });
    await r;
    t.playback.selectText('3');
    t.playback.selectAudio('2');
    expect(t.playback.state()).toMatchObject({ textId: '3', audioId: '2' });
    t.playback.selectText(null);
    expect(t.playback.state().textId).toBeNull();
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

describe('iOS adjustments and subtitle look', () => {
  it('starts mpv with them, then sends only what changed', async () => {
    mpv.ref.option.mockClear();
    const { engine, VideoSurface } = createNativeEngine(ios);
    const root = createRoot(document.createElement('div'));
    root.render(createElement(VideoSurface, { fit: 'cover' }));
    await tick();
    const pb = createPlayback(engine, platform);
    pb.setPreferences({ audio: [], text: 'off', subtitles: { ...DEFAULT_SUBTITLE_STYLE, size: 150 } });
    const r = pb.open(async () => ({ url: 'http://x/movie/2.mkv', format: 'mkv', live: false }));
    for (let i = 0; i < 5; i++) await tick();
    expect(mpv.props!.fit).toBe('cover');
    expect(mpv.props!.source.options).toMatchObject({ speed: '1', 'sub-scale': '1.5', 'sub-pos': '100' });
    mpv.props!.onDuration({ nativeEvent: { seconds: 600 } });
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    expect(await r).toEqual({ ok: true });
    pb.adjust({ speed: 1.5, audioDelay: -0.2 });
    pb.setPreferences({ audio: [], text: 'off', subtitles: { ...DEFAULT_SUBTITLE_STYLE, size: 150, position: 10 } });
    for (let i = 0; i < 3; i++) await tick();
    expect(mpv.ref.option.mock.calls).toEqual([
      ['speed', '1.5'],
      ['audio-delay', '-0.2'],
      ['sub-pos', '90'],
    ]);
    root.unmount();
  });
});

describe('Android subtitle size and place', () => {
  const tv = { width: 960, height: 540 };
  const look = (size: number, position = 0) => ({ ...DEFAULT_SUBTITLE_STYLE, size, position });

  it('one unit at every size: the size grows step by step from 100 %, whatever the fit', () => {
    const sizes = [50, 90, 100, 110, 200].map((n) => androidSubs(look(n), tv, 'contain')!.fontSize!);
    expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    expect(sizes[2]).toBe(29); // 5.33 % of the box's height, as Media3's own default
    expect(androidSubs(look(110), tv, 'cover', { width: 1920, height: 1080 })!.fontSize).toBe(sizes[3]);
  });

  it('Zoom: the cues stay inside what is shown', () => {
    const phone = { width: 844, height: 390 }; // 2.16:1
    const film = { width: 1920, height: 1080 }; // 16:9: grows taller than the screen
    const fit = androidSubs(look(100), phone, 'contain', film)!;
    const zoom = androidSubs(look(100), phone, 'cover', film)!;
    expect(fit.paddingBottom).toBe(0);
    expect(zoom.paddingBottom).toBeGreaterThan(0);
    expect((zoom.paddingBottom! / 3) * 2).toBeCloseTo(844 / (16 / 9) - 390, 0); // half of what is cut (3 px per dp here)
    const wide = androidSubs(look(100, 10), tv, 'cover', { width: 2390, height: 1000 })!; // 2.39:1: wider
    expect(wide.paddingLeft).toBeGreaterThan(0);
    expect(wide.paddingBottom).toBe(54 * 3); // the place only: nothing cut at the bottom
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

describe('picture in picture on phones (native/pip.ts)', () => {
  it("maps the window's buttons to the gate's commands and ignores the rest", () => {
    expect(pipCommand({ kind: 'play' })).toBe('play');
    expect(pipCommand({ kind: 'next' })).toBe('next');
    expect(pipCommand({ kind: 'skip', by: -10 })).toEqual({ skip: -10 });
    expect(pipCommand({ kind: 'skip', by: 0 })).toBeUndefined();
    expect(pipCommand({ kind: 'skip' })).toBeUndefined();
    expect(pipCommand({ kind: 'eject' })).toBeUndefined();
  });
});
