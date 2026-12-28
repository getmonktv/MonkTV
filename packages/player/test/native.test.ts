// @vitest-environment jsdom
import { createElement, useLayoutEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { createPlayback } from '../src/gate';
import { createNativeEngine, type NativeEvent, type NativeVideo, type VideoProps } from '../src/native/engine';
import { failure as androidFailure, subtitleStyle as androidSubs } from '../src/native/video.android';
import { failure as iosFailure } from '../src/mpv';
import { command as pipCommand } from '../src/native/pip';
import { engineFor, video as ios } from '../src/native/video.ios';
import { DEFAULT_SUBTITLE_STYLE, type Stream, StreamError } from '../src/types';

/** The iOS native views (mpv's and AVPlayer's): the last props, which one they went to, and the ref methods as mocks. */
const mpv = vi.hoisted(() => ({
  view: '' as string,
  mounts: [] as string[],
  props: undefined as
    | undefined
    | {
        onState(e: { nativeEvent: { state: string } }): void;
        onFailure(e: { nativeEvent: { kind: string; status?: number } }): void;
        onTracks(e: { nativeEvent: { json: string } }): void;
        onDuration(e: { nativeEvent: { seconds: number } }): void;
        onText(e: { nativeEvent: { line: number; text: string } }): void;
        onCache?(e: { nativeEvent: { json: string } }): void;
        onTime(e: { nativeEvent: { seconds: number } }): void;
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
  const { forwardRef, useImperativeHandle, useLayoutEffect } = await import('react');
  const view = (name: string) =>
    forwardRef((props: NonNullable<typeof mpv.props>, ref) => {
      mpv.props = props;
      mpv.view = name;
      useImperativeHandle(ref, () => mpv.ref);
      useLayoutEffect(() => {
        mpv.mounts.push(name);
      }, []);
      return null;
    });
  const views: Record<string, unknown> = { MpvPlayer: view('mpv'), AvPlayerView: view('av') };
  const module = {
    addListener: () => ({ remove: () => undefined }),
    floating: () => false,
    setPip: async () => false,
    update: () => undefined,
  };
  return {
    requireNativeModule: () => module,
    requireOptionalNativeModule: () => null,
    requireNativeView: (module: string, name?: string) => views[name ?? module],
  };
});
vi.mock('react-native', () => ({
  Dimensions: { get: () => ({ width: 844, height: 390 }) },
  PixelRatio: { getPixelSizeForLayoutSize: (n: number) => n * 3 },
  StyleSheet: { absoluteFill: {} },
  View: 'View',
  Text: 'Text',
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

  it("the picture's size is the open stream's: the next one starts without it", async () => {
    const t = await setup();
    for (const n of [1, 2]) {
      const r = t.playback.open(async () => ch(n));
      await tick();
      await tick();
      expect(t.playback.state().size).toBeUndefined();
      const view = t.views.get(`${n}.ts`)!;
      view.onEvent({ type: 'size', size: { width: 1280, height: 720 } });
      view.onEvent({ type: 'ready', duration: 0, position: 0, audio: [], text: [] });
      await r;
      expect(t.playback.state().size).toEqual({ width: 1280, height: 720 });
    }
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

describe('iOS subtitle files under mpv', () => {
  const SRT = '1\n00:00:00,000 --> 00:00:02,000\nCiao\n';
  const film: Stream = {
    url: 'http://x/movie/1.mkv',
    format: 'mkv',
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

      pb.selectText('x0'); // a 404: the old line goes, nothing thrown, the choice stays
      await settle();
      expect(fetches).toEqual(['http://subs/it.srt', 'http://subs/missing.srt']);
      expect(mpv.ref.select).toHaveBeenLastCalledWith('sid', 'no');
      pb.selectText('x0'); // picked again: fetched again
      await settle();
      expect(fetches.length).toBe(3);
      pb.selectText('x1');
      await settle();
      expect(mpv.ref.select).toHaveBeenLastCalledWith('sid', '7');
      expect(mpv.ref.addSubtitle).toHaveBeenCalledTimes(1);
      expect(fetches.length).toBe(3);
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
    const host = document.createElement('div');
    const root = createRoot(host);
    root.render(createElement(VideoSurface, { fit: 'cover' }));
    await tick();
    const pb = createPlayback(engine, platform);
    pb.setPreferences({ audio: [], text: 'off', subtitles: { ...DEFAULT_SUBTITLE_STYLE, size: 150 } });
    const r = pb.open(async () => ({ url: 'http://x/movie/2.mkv', format: 'mkv', live: false }));
    for (let i = 0; i < 5; i++) await tick();
    expect(mpv.props!.fit).toBe('cover');
    // The app draws the lines: mpv draws none of them.
    expect(mpv.props!.source.options).toMatchObject({
      speed: '1',
      'sub-scale': '1.5',
      'sub-pos': '100',
      'sub-visibility': 'no',
      'secondary-sub-visibility': 'no',
    });
    mpv.props!.onDuration({ nativeEvent: { seconds: 600 } });
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    expect(await r).toEqual({ ok: true });
    pb.adjust({ speed: 1.5, audioDelay: -0.2 });
    pb.setPreferences({ audio: [], text: 'off', subtitles: { ...DEFAULT_SUBTITLE_STYLE, size: 150, position: 10 } });
    for (let i = 0; i < 3; i++) await tick();
    // mpv plays an MKV: its audio delay goes through (AVPlayer's streams have none: video.ios.ts).
    expect(mpv.ref.option.mock.calls).toEqual([
      ['speed', '1.5'],
      ['audio-delay', '-0.2'],
      ['sub-pos', '90'], // for what mpv still draws (an image subtitle, the floating picture's line)
    ]);
    expect(pb.state().controls).toBeUndefined();
    // mpv hands over each line's text; the app draws the second above the first, and clears a line that goes.
    mpv.props!.onText({ nativeEvent: { line: 0, text: 'Ciao' } });
    mpv.props!.onText({ nativeEvent: { line: 1, text: 'Hello' } });
    await tick();
    expect(host.textContent).toContain('HelloCiao');
    mpv.props!.onText({ nativeEvent: { line: 1, text: '' } });
    await tick();
    expect(host.textContent).not.toContain('Hello');
    root.unmount();
  });
});

describe('iOS engine: AVPlayer, mpv for the rest', () => {
  const s = (format: Stream['format'], more: Partial<Stream> = {}): Stream => ({
    url: 'http://x/a',
    format,
    live: false,
    ...more,
  });

  it('picks it from the stream alone, before anything opens', () => {
    expect(engineFor(s('mp4'))).toBe('av');
    // AVFoundation fetches HLS segments itself: their end after a close could not be confirmed.
    expect(engineFor(s('hls'))).toBe('mpv');
    expect(engineFor(s('hls', { live: true }))).toBe('mpv');
    expect(engineFor(s('hls', { unlimited: true }))).toBe('av'); // YouTube counts no connections
    expect(engineFor(s('ts', { live: true }))).toBe('mpv'); // AVPlayer cannot play an endless TS
    expect(engineFor(s('mkv'))).toBe('mpv');
    expect(engineFor(s('other'))).toBe('mpv');
    expect(engineFor(s('mp4', { headers: { Referer: 'x' } }))).toBe('av'); // every request of a file is ours
    expect(engineFor(s('mp4', { codecs: { audio: 'TrueHD Atmos' } }))).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { audio: 'Atmos' } }))).toBe('av'); // E-AC-3's
    expect(engineFor(s('mp4', { codecs: { video: 'HEVC', audio: 'EAC3' } }))).toBe('av');
    expect(engineFor(s('mp4', { codecs: { video: 'VP9' } }))).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { video: 'MPEG2' } }))).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { audio: 'DTS-HD MA' } }))).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { audio: 'TrueHD' } }))).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { video: 'AV1' } }), false)).toBe('mpv');
    expect(engineFor(s('mp4', { codecs: { video: 'AV1' } }), true)).toBe('av');
  });

  async function play(stream: Stream) {
    mpv.mounts = [];
    const { engine, VideoSurface } = createNativeEngine(ios);
    const root = createRoot(document.createElement('div'));
    root.render(createElement(VideoSurface));
    await tick();
    const pb = createPlayback(engine, platform);
    const r = pb.open(async () => stream);
    for (let i = 0; i < 5; i++) await tick();
    return { pb, r, root };
  }
  const film: Stream = { url: 'http://x/movie/9.mp4', format: 'mp4', live: false, startAt: 30 };

  it("AVPlayer's view closed its source and says so: mpv's view plays the same stream in the same open", async () => {
    const { pb, r, root } = await play(film);
    expect(mpv.view).toBe('av');
    mpv.props!.onFailure({ nativeEvent: { kind: 'fallback' } });
    for (let i = 0; i < 3; i++) await tick();
    expect(mpv.mounts).toEqual(['av', 'mpv']);
    expect(mpv.props!.source).toMatchObject({ uri: film.url, format: 'mp4', start: 30 });
    expect(pb.state().status).toBe('opening'); // not an error: the open still waits
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    expect(await r).toEqual({ ok: true });
    expect(pb.state().controls).toBeUndefined(); // mpv plays it: the audio delay is there
    root.unmount();
  });

  it("AVPlayer's streams show no audio delay", async () => {
    const { pb, r, root } = await play(film);
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    expect(await r).toEqual({ ok: true });
    expect(pb.state().controls?.audioDelay).toBe(false);
    pb.adjust({ audioDelay: 1 });
    expect(pb.state().adjustments.audioDelay).toBe(0);
    root.unmount();
  });

  it('a fallback that comes after the gate asked to stop is dropped: mpv never mounts the old stream', async () => {
    const { pb, r, root } = await play(film);
    let stopped!: (ok: boolean) => void;
    mpv.ref.stop.mockImplementationOnce(() => new Promise<boolean>((done) => (stopped = done)));
    const closing = pb.close();
    await tick();
    // AVPlayer's view was already stopping for its own fallback: both callers are answered, the fallback first.
    mpv.props!.onFailure({ nativeEvent: { kind: 'fallback' } });
    for (let i = 0; i < 3; i++) await tick();
    expect(mpv.mounts).toEqual(['av']);
    stopped(true);
    await closing;
    expect(await r).toMatchObject({ ok: false });
    root.unmount();
  });

  it('an open that replaces the one in its fallback waits for the stop, and one view is left', async () => {
    const { pb, r, root } = await play(film);
    mpv.ref.stop.mockClear();
    mpv.props!.onFailure({ nativeEvent: { kind: 'fallback' } });
    const next: Stream = { url: 'http://x/movie/10.mp4', format: 'mp4', live: false };
    const r2 = pb.open(async () => next);
    expect(await r).toMatchObject({ ok: false, superseded: true });
    for (let i = 0; i < 6; i++) await tick();
    expect(mpv.ref.stop).toHaveBeenCalled(); // the view of the first stream, mpv's by then, was stopped first
    expect(mpv.view).toBe('av');
    expect(mpv.props!.source).toMatchObject({ uri: next.url });
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    expect(await r2).toEqual({ ok: true });
    root.unmount();
  });

  it('a refusal is never a fallback: it ends the open and mpv never mounts', async () => {
    for (const kind of ['http', 'notMedia', 'stillOpen', 'network']) {
      const { r, root } = await play(film);
      mpv.props!.onFailure({ nativeEvent: { kind, status: kind === 'http' ? 403 : undefined } });
      expect(await r).toMatchObject({ ok: false });
      await tick();
      expect(mpv.mounts).toEqual(['av']);
      root.unmount();
    }
  });

  it('a live channel under mpv keeps what it played and goes back inside it, never asking the server again', async () => {
    const { pb, r, root } = await play({ url: 'http://x/live/7.ts', format: 'ts', live: true });
    expect(mpv.props!.source.options).toMatchObject({ 'force-seekable': 'yes', 'demuxer-max-back-bytes': '128MiB' });
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    await r;
    mpv.props!.onCache!({ nativeEvent: { json: JSON.stringify({ 'seekable-ranges': [{ start: 2, end: 95 }] }) } });
    mpv.props!.onTime({ nativeEvent: { seconds: 90 } });
    expect(pb.state()).toMatchObject({ position: 90, back: 88, ahead: 5 });
    pb.seek(30);
    for (let i = 0; i < 3; i++) await tick();
    expect(mpv.ref.seek).toHaveBeenLastCalledWith(30);
    root.unmount();
  });

  it("lists AVPlayer's own tracks and the subtitle files, which the app reads: the view only turns its own off", async () => {
    const withSubs: Stream = {
      ...film,
      subtitles: [{ url: 'http://subs/it.srt', label: 'Italiano', language: 'it', format: 'srt' }],
    };
    const { pb, r, root } = await play(withSubs);
    mpv.props!.onState({ nativeEvent: { state: 'playing' } });
    await r;
    mpv.props!.onTracks({
      nativeEvent: {
        json: JSON.stringify([
          { id: 'a0', type: 'audio', title: '', lang: 'en', codec: 'eac3', selected: true },
          { id: 'a1', type: 'audio', title: 'Commentary', lang: 'en', 'visual-impaired': true },
          { id: 't0', type: 'sub', title: '', lang: 'fr', forced: true },
        ]),
      },
    });
    expect(pb.state().audio).toEqual([
      { id: 'a0', label: '', language: 'en', codec: 'eac3' },
      { id: 'a1', label: 'Commentary', language: 'en', commentary: true },
    ]);
    expect(pb.state().audioId).toBe('a0');
    expect(pb.state().text.map((t) => t.id)).toEqual(['t0', 'x0']);
    mpv.ref.select.mockClear();
    pb.selectText('x0');
    for (let i = 0; i < 3; i++) await tick();
    expect(mpv.ref.select).toHaveBeenLastCalledWith('sid', 'no');
    expect(mpv.ref.addSubtitle).not.toHaveBeenCalled();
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
    expect(androidFailure(rnv(2003))).toMatchObject({ reason: 'refused' });
    // Unreadable bytes may be a refusal or a format the device does not know: never "your account is in use" alone.
    expect(androidFailure(rnv(3002))).toMatchObject({ reason: 'unknown' });
    expect(androidFailure(rnv(3003))).toMatchObject({ reason: 'unknown' });
    expect(androidFailure(rnv(2001, 'java.net.ConnectException: http://user:secret@panel/live/1.ts'))).toMatchObject({
      reason: 'network',
    });
    expect(JSON.stringify(androidFailure(rnv(2001, 'http://user:secret@panel')))).not.toMatch(/secret/);
  });

  it('Android: a decoder that fails says which format (MonkTV patch: mimeType)', () => {
    expect(androidFailure({ ...rnv(4001), mimeType: 'video/mpeg2' })).toMatchObject({
      reason: 'unsupported',
      codec: 'video/mpeg2',
    });
    expect(androidFailure({ ...rnv(4003), mimeType: 'audio/ac4' })).toMatchObject({ codec: 'audio/ac4' });
    expect(androidFailure(rnv(4001))).toMatchObject({ reason: 'unsupported' });
    expect(androidFailure(rnv(4001)).codec).toBeUndefined();
    // Not a decoder's: a format no extractor reads names nothing.
    expect(androidFailure({ ...rnv(3003), mimeType: 'video/avc' }).codec).toBeUndefined();
  });

  it('iOS: an unreachable server is a network failure, not a refusal', () => {
    expect(iosFailure('network')).toMatchObject({ reason: 'network' });
    expect(iosFailure('http', 458)).toMatchObject({ reason: 'refused', status: 458 });
    expect(iosFailure('http')).toMatchObject({ reason: 'refused' });
    expect(iosFailure('player')).toMatchObject({ reason: 'unsupported' });
    expect(iosFailure('notMedia')).toMatchObject({ reason: 'refused' });
    expect(iosFailure('media')).toMatchObject({ reason: 'unknown' });
    // A link of unknown format that answered with a DASH manifest: said, never tried.
    expect(iosFailure('dash')).toMatchObject({ reason: 'unsupported', detail: /DASH/ });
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
    expect(pipCommand({ kind: 'seek', by: 1000 })).toEqual({ to: 1000 });
    expect(pipCommand({ kind: 'seek', by: 0 })).toEqual({ to: 0 });
    expect(pipCommand({ kind: 'seek', by: -1 })).toBeUndefined();
    expect(pipCommand({ kind: 'seek', by: NaN })).toBeUndefined();
    expect(pipCommand({ kind: 'eject' })).toBeUndefined();
  });
});
