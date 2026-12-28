// The Samsung engine against a fake webapis.avplay that keeps Samsung's state table (AVPlay API reference): a call in
// a state that does not allow it, or any call while a seekTo runs, throws and is recorded as a test failure.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPlayback, type EngineEvent } from '../src/gate';
import { type AvListener, type AvPlay, avFailure, avTracks, createAvplayEngine, display } from '../src/tizen/index';
import type { Stream } from '../src/types';

type S = ReturnType<AvPlay['getState']>;
const ANY: S[] = ['NONE', 'IDLE', 'READY', 'PLAYING', 'PAUSED'];

class FakeAv implements AvPlay {
  state: S = 'NONE';
  log: string[] = [];
  /** Calls AVPlay would have refused: every test expects none. */
  wrong: string[] = [];
  listener?: AvListener;
  prepared?: { ok: () => void; err: (e: { name?: string }) => void };
  seeking?: { ms: number; ok: () => void };
  duration = 0;
  /** GET_LIVE_DURATION: a live HLS stream's window, "start|end" in ms. */
  liveWindow = '';
  tracks: Array<{ index: number; type: string; extra_info: unknown }> = [];
  current: Array<{ index: number; type: string; extra_info: unknown }> = [];
  private need(call: string, ...states: S[]) {
    this.log.push(call);
    if (this.seeking || !states.includes(this.state)) {
      this.wrong.push(`${call} in ${this.seeking ? 'a seek' : this.state}`);
      throw Object.assign(new Error('InvalidStateError'), { name: 'InvalidStateError' });
    }
  }
  open(url: string) {
    this.need(`open ${url}`, 'NONE', 'IDLE');
    this.state = 'IDLE';
  }
  close() {
    this.need('close', ...ANY);
    this.state = 'NONE';
    this.listener = undefined;
    this.prepared = undefined;
  }
  stop() {
    this.need('stop', ...ANY);
    if (this.state !== 'NONE') this.state = 'IDLE';
  }
  play() {
    this.need('play', 'READY', 'PLAYING', 'PAUSED');
    this.state = 'PLAYING';
  }
  pause() {
    this.need('pause', 'PLAYING', 'PAUSED');
    this.state = 'PAUSED';
  }
  prepareAsync(ok: () => void, err: (e: { name?: string }) => void) {
    this.need('prepareAsync', 'IDLE', 'READY');
    this.prepared = { ok, err };
  }
  /** The stream's first answer arrived: READY. */
  ready() {
    const p = this.prepared;
    this.prepared = undefined;
    if (this.state === 'IDLE') this.state = 'READY';
    p?.ok();
  }
  seekTo(ms: number, ok: () => void) {
    this.need(`seekTo ${ms}`, 'IDLE', 'READY', 'PLAYING', 'PAUSED');
    this.seeking = { ms, ok };
  }
  landSeek() {
    const s = this.seeking!;
    this.seeking = undefined;
    s.ok();
  }
  getState() {
    return this.state;
  }
  getDuration() {
    this.need('getDuration', ...ANY);
    return this.duration;
  }
  setListener(l: AvListener) {
    this.need('setListener', 'IDLE');
    this.listener = l;
  }
  setDisplayRect(x: number, y: number, w: number, h: number) {
    this.need(`rect ${x},${y},${w},${h}`, 'IDLE', 'READY', 'PLAYING', 'PAUSED');
  }
  setDisplayMethod(m: string) {
    this.need(`mode ${m.replace('PLAYER_DISPLAY_MODE_', '')}`, 'IDLE', 'READY', 'PLAYING', 'PAUSED');
  }
  setStreamingProperty(t: string, v: string) {
    this.need(`property ${t}=${v}`, 'IDLE');
  }
  getStreamingProperty(t: string) {
    this.need(`get ${t}`, 'READY', 'PLAYING', 'PAUSED');
    return t === 'GET_LIVE_DURATION' ? this.liveWindow : '';
  }
  getTotalTrackInfo() {
    this.need('getTotalTrackInfo', 'PLAYING', 'PAUSED');
    return this.tracks;
  }
  getCurrentStreamInfo() {
    this.need('getCurrentStreamInfo', 'READY', 'PLAYING', 'PAUSED');
    return this.current;
  }
  setSelectTrack(type: 'AUDIO' | 'TEXT', i: number) {
    if (type === 'AUDIO') this.need(`select AUDIO ${i}`, 'PLAYING');
    else this.need(`select TEXT ${i}`, 'PLAYING', 'PAUSED');
  }
  setSilentSubtitle(on: boolean) {
    this.need(`silent ${on}`, 'IDLE', 'READY', 'PLAYING', 'PAUSED');
  }
  setSubtitlePosition(ms: number) {
    this.need(`subtitle delay ${ms}`, 'PLAYING', 'PAUSED');
  }
}

const tick = () => new Promise((r) => setTimeout(r, 0));
const live: Stream = { url: 'http://u:p@x/live/1.ts', format: 'ts', live: true };
const film: Stream = { url: 'http://u:p@x/movie/1.mkv', format: 'mkv', live: false };

let fakes: FakeAv[] = [];
function setup() {
  const av = new FakeAv();
  fakes.push(av);
  const engine = createAvplayEngine(av);
  engine.attach({});
  const events: EngineEvent[] = [];
  const open = (s: Stream, ac = new AbortController()) => engine.open(s, ac.signal, (e) => events.push(e));
  return { av, engine, events, open };
}
/** Opened and playing. */
async function playing(s: Stream = film) {
  const t = setup();
  const p = t.open(s);
  t.av.ready();
  await p;
  return t;
}

afterEach(() => {
  for (const f of fakes) expect(f.wrong).toEqual([]);
  fakes = [];
  vi.unstubAllGlobals();
});

describe('AVPlay engine', () => {
  it('opens in IDLE, plays at READY and reads tracks and length while it plays', async () => {
    const t = setup();
    t.av.duration = 5_400_000;
    const p = t.open(film);
    expect(t.av.log).toEqual([
      `open ${film.url}`,
      'setListener',
      'mode LETTER_BOX',
      'rect 0,0,1,1',
      'silent true',
      'prepareAsync',
    ]);
    t.av.ready();
    await p;
    expect(t.av.state).toBe('PLAYING');
    expect(t.events).toContainEqual({
      type: 'state',
      patch: { status: 'playing', duration: 5400 },
    });
  });

  it('closes with stop then close, valid in every state, and confirms NONE', async () => {
    const idle = setup();
    expect(await idle.engine.close()).toBe(true);
    const t = await playing();
    t.av.log = [];
    expect(await t.engine.close()).toBe(true);
    expect(t.av.log).toEqual(['stop', 'close']);
    expect(t.av.state).toBe('NONE');
  });

  it('an abort during prepare closes at once, rejects, and drops the late callbacks', async () => {
    const t = setup();
    const ac = new AbortController();
    const p = t.open(film, ac);
    const prepared = t.av.prepared!;
    const listener = t.av.listener!;
    ac.abort();
    await expect(p).rejects.toMatchObject({ detail: 'Aborted' });
    expect(t.av.state).toBe('NONE');
    t.av.log = [];
    prepared.ok();
    listener.onerror('PLAYER_ERROR_CONNECTION_FAILED');
    await tick();
    expect(t.av.log).toEqual([]);
    expect(t.events).toEqual([]);
  });

  it('the first failure wins, and onerrormsg that follows onerror at once still says more', async () => {
    const t = setup();
    const p = t.open(film);
    const l = t.av.listener!;
    l.onerror('PLAYER_ERROR_NOT_SUPPORTED_FORMAT');
    l.onerrormsg('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', JSON.stringify({ codec: 'dts', demux: 'matroskademux' }));
    l.onerrormsg('PLAYER_ERROR_CONNECTION_FAILED', '{}');
    await expect(p).rejects.toMatchObject({ reason: 'unsupported', detail: 'This TV cannot decode this file (dts)' });
    expect(t.av.state).toBe('NONE');
  });

  it('a failure after READY is reported once, the player already closed', async () => {
    const t = await playing(live);
    t.av.listener!.onerrormsg('PLAYER_ERROR_CONNECTION_FAILED', '{"connect_error":"7"}');
    t.av.listener?.onerror('PLAYER_ERROR_CONNECTION_FAILED');
    await tick();
    expect(t.events.filter((e) => e.type === 'failed')).toEqual([
      { type: 'failed', error: expect.objectContaining({ reason: 'network' }) },
    ]);
    expect(t.av.state).toBe('NONE');
  });

  it('coalesces seeks and calls nothing else until AVPlay answers', async () => {
    const t = await playing();
    t.engine.seek(10);
    t.engine.seek(20);
    t.engine.seek(30);
    t.engine.pause();
    t.engine.selectAudio('1');
    t.av.landSeek();
    expect(t.av.seeking?.ms).toBe(30_000);
    expect(t.events.filter((e) => e.type === 'seeked')).toEqual([]);
    t.av.landSeek();
    expect(t.events.filter((e) => e.type === 'seeked')).toHaveLength(1);
    expect(t.av.log.filter((c) => /seekTo|pause|select/.test(c))).toEqual(['seekTo 10000', 'seekTo 30000', 'pause']);
    // Paused, the sound switches when it plays again.
    t.engine.resume();
    expect(t.av.log.filter((c) => /^(play|select)/.test(c)).slice(-2)).toEqual(['play', 'select AUDIO 1']);
  });

  it('a close during a seek waits for its answer, then stops and closes', async () => {
    const t = await playing();
    t.engine.seek(100);
    t.engine.pause();
    let closed: boolean | undefined;
    void t.engine.close().then((ok) => (closed = ok));
    await tick();
    expect(closed).toBeUndefined();
    expect(t.av.state).toBe('PLAYING');
    t.av.log = [];
    t.av.landSeek();
    await tick();
    expect(closed).toBe(true);
    expect(t.av.log).toEqual(['stop', 'close']);
    expect(t.av.state).toBe('NONE');
  });

  it('a seek that never answers: the close stops AVPlay anyway after a while, and says whether it closed', async () => {
    vi.useFakeTimers();
    try {
      const t = await playing();
      t.engine.seek(100);
      const closed = t.engine.close();
      t.av.seeking = undefined; // the set dropped the seek without answering
      await vi.advanceTimersByTimeAsync(5000);
      expect(await closed).toBe(true);
      expect(t.av.state).toBe('NONE');
    } finally {
      vi.useRealTimers();
    }
  });

  it('a resumed film closed during its start seek closes once the seek answered', async () => {
    const t = setup();
    const p = t.open({ ...film, startAt: 60 });
    t.av.ready();
    await p;
    const closed = t.engine.close();
    t.av.landSeek();
    expect(await closed).toBe(true);
    expect(t.av.log).not.toContain('play');
    expect(t.av.state).toBe('NONE');
  });

  it('track reads and the plane wait for a running seek', async () => {
    const t = await playing();
    t.engine.seek(10);
    t.av.log = [];
    t.av.listener!.onevent('PLAYER_MSG_BITRATE_CHANGE', '');
    t.engine.place({ left: 0, top: 0, width: 1280, height: 720 }, 'fill', 1280);
    t.engine.place({ left: 0, top: 0, width: 640, height: 360 }, 'fill', 1280);
    expect(t.av.log).toEqual([]);
    t.av.landSeek();
    expect(t.av.log).toEqual(['getTotalTrackInfo', 'getCurrentStreamInfo', 'mode FULL_SCREEN', 'rect 0,0,960,540']);
  });

  it("a live HLS stream's window gives what lies behind and ahead, and seeks stay in it", async () => {
    const av = new FakeAv();
    fakes.push(av);
    const engine = createAvplayEngine(av);
    engine.attach({});
    const pb = createPlayback(engine, {
      online: true,
      visible: true,
      onVisibility: () => () => undefined,
      onNetwork: () => () => undefined,
    });
    const opened = pb.open(async () => ({ url: 'http://x/live/1.m3u8', format: 'hls', live: true }));
    await tick();
    av.ready();
    expect(await opened).toEqual({ ok: true });
    av.liveWindow = '10000|70000';
    av.listener!.oncurrentplaytime(60_000);
    expect(pb.state()).toMatchObject({ back: 50, ahead: 10 });
    av.listener!.oncurrentplaytime(60_200);
    expect(pb.state()).toMatchObject({ back: 50, ahead: 9.5 });
    pb.seek(0);
    expect(av.seeking!.ms).toBe(10_200);
    av.landSeek();
    pb.seek(1000);
    expect(av.seeking!.ms).toBe(69_700);
    av.landSeek();
    expect(av.log.filter((c) => c.startsWith('seekTo'))).toEqual(['seekTo 10200', 'seekTo 69700']);
  });

  it('a live TS stream has no window and no seek', async () => {
    const t = await playing(live);
    t.av.liveWindow = '10000|70000';
    t.av.listener!.oncurrentplaytime(60_000);
    expect(t.events.some((e) => e.type === 'state' && 'back' in e.patch)).toBe(false);
    expect(t.av.log.some((c) => c.startsWith('get GET_LIVE_DURATION'))).toBe(false);
  });

  it('starts a film where it was before playing it', async () => {
    const t = setup();
    const p = t.open({ ...film, startAt: 60 });
    t.av.ready();
    await p;
    expect(t.av.state).toBe('READY');
    t.av.landSeek();
    expect(t.av.state).toBe('PLAYING');
    expect(t.av.log.filter((c) => /seekTo|play/.test(c))).toEqual(['seekTo 60000', 'play']);
  });

  it('sends only User-Agent and Cookie, and refuses other headers before opening anything', async () => {
    const t = setup();
    await expect(t.open({ ...film, headers: { Referer: 'r' } })).rejects.toMatchObject({ reason: 'unsupported' });
    expect(t.av.log).toEqual([]);
    void t.open({ ...film, headers: { 'User-Agent': 'ua', cookie: 'c=1' } });
    expect(t.av.log).toContain('property USER_AGENT=ua');
    expect(t.av.log).toContain('property COOKIE=c=1');
  });

  it('without webapis.avplay every open fails as unsupported', async () => {
    const engine = createAvplayEngine(undefined);
    await expect(engine.open(film, new AbortController().signal, () => undefined)).rejects.toMatchObject({
      reason: 'unsupported',
    });
    expect(await engine.close()).toBe(true);
  });

  it('places the plane on a 1920-wide screen, 1×1 when hidden, and maps the fit', async () => {
    const t = await playing();
    t.av.log = [];
    t.engine.place({ left: 100, top: 50, width: 640, height: 360 }, 'contain', 1280);
    t.engine.place({ left: 100, top: 50, width: 640, height: 360 }, 'contain', 1280);
    t.engine.place({ left: 0, top: 0, width: 1280, height: 720 }, 'fill', 1280);
    t.engine.place(null, 'fill', 1280);
    expect(t.av.log).toEqual([
      'mode LETTER_BOX',
      'rect 150,75,960,540',
      'mode FULL_SCREEN',
      'rect 0,0,1920,1080',
      'mode LETTER_BOX',
      'rect 0,0,1,1',
    ]);
  });

  it('cover: a rect of the picture around the box, else letterboxed at the screen edges', () => {
    expect(display([100, 100, 800, 450], 'cover', 2)).toEqual({
      rect: [50, 100, 900, 450],
      mode: 'PLAYER_DISPLAY_MODE_FULL_SCREEN',
    });
    expect(display([0, 0, 1920, 1080], 'cover', 16 / 9)).toEqual({
      rect: [0, 0, 1920, 1080],
      mode: 'PLAYER_DISPLAY_MODE_FULL_SCREEN',
    });
    expect(display([0, 0, 1920, 1080], 'cover', 2.39)).toEqual({
      rect: [0, 0, 1920, 1080],
      mode: 'PLAYER_DISPLAY_MODE_LETTER_BOX',
    });
  });

  it('lists the tracks from extra_info, then the files next to the video', async () => {
    expect(
      avTracks([
        { index: 0, type: 'VIDEO', extra_info: '{"Width":"1920"}' },
        { index: 1, type: 'AUDIO', extra_info: '{"language":"ita","channels":"6","fourCC":"ac-3"}' },
        { index: 2, type: 'AUDIO', extra_info: 'not json' },
        { index: 3, type: 'TEXT', extra_info: { track_lang: 'eng' } },
      ]),
    ).toEqual({
      audio: [
        { id: '1', label: '', language: 'ita', channels: 6, codec: 'ac-3' },
        { id: '2', label: '' },
      ],
      text: [{ id: '3', label: '', language: 'eng' }],
    });
    const t = setup();
    t.av.tracks = [{ index: 1, type: 'AUDIO', extra_info: '{"language":"ita"}' }];
    t.av.current = [
      { index: 0, type: 'VIDEO', extra_info: '{"Width":"1920","Height":"800"}' },
      { index: 1, type: 'AUDIO', extra_info: '{}' },
    ];
    const p = t.open({ ...film, subtitles: [{ url: 'http://s/a.srt', label: 'A', language: 'en', format: 'srt' }] });
    t.av.ready();
    await p;
    expect(t.events).toContainEqual({
      type: 'state',
      patch: {
        size: { width: 1920, height: 800 },
        audio: [{ id: '1', label: '', language: 'ita' }],
        text: [{ id: 'x0', label: 'A', language: 'en', from: '' }],
        audioId: '1',
        textId: null,
      },
    });
  });

  it("draws a file's cues at the picture's time plus the text delay, and the stream's own text", async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('1\n00:00:01,000 --> 00:00:03,000\nCiao\n')),
    );
    const t = await playing({
      ...film,
      subtitles: [{ url: 'http://s/a.srt', label: '', format: 'srt' }],
    });
    const shown: string[] = [];
    t.engine.subtitles((l) => shown.push(l.first));
    t.engine.selectText('x0');
    await tick();
    await tick();
    const l = t.av.listener!;
    l.oncurrentplaytime(1500);
    t.engine.adjust({ speed: 1, textDelay: 1, audioDelay: 0 });
    l.oncurrentplaytime(1600);
    l.oncurrentplaytime(2100);
    expect(shown).toEqual(['', 'Ciao', '', 'Ciao']);
    expect(t.av.log).toContain('subtitle delay 1000');
    // The stream's own track: AVPlay sends its text, shown until the next one.
    t.engine.selectText('3');
    expect(t.av.log.slice(-2)).toEqual(['select TEXT 3', 'silent false']);
    l.onsubtitlechange('2000', 'Hello<br>there', '0', []);
    expect(shown[shown.length - 1]).toBe('Hello\nthere');
    // An image subtitle's data is not text: the line goes empty instead of showing it as letters.
    l.onsubtitlechange('2000', '\u0089PNG\r\n', '1', []);
    expect(shown[shown.length - 1]).toBe('');
    t.engine.selectText(null);
    expect(shown[shown.length - 1]).toBe('');
    expect(t.av.log[t.av.log.length - 1]).toBe('silent true');
  });

  it('behind the gate: the next stream opens only after the last one closed', async () => {
    const av = new FakeAv();
    fakes.push(av);
    const engine = createAvplayEngine(av);
    engine.attach({});
    const pb = createPlayback(engine, {
      online: true,
      visible: true,
      onVisibility: () => () => undefined,
      onNetwork: () => () => undefined,
    });
    const first = pb.open(async () => live);
    await tick();
    av.ready();
    expect(await first).toEqual({ ok: true });
    av.log = [];
    const second = pb.open(async () => film);
    await tick();
    await tick();
    av.ready();
    expect(await second).toEqual({ ok: true });
    expect(av.log.slice(0, 3)).toEqual(['stop', 'close', `open ${film.url}`]);
    expect(av.log.indexOf(`open ${film.url}`)).toBeGreaterThan(av.log.indexOf('close'));
  });

  it('behind the gate: a zap during a seek opens the next stream only after the seek answered and AVPlay closed', async () => {
    const av = new FakeAv();
    fakes.push(av);
    av.duration = 5_400_000;
    const engine = createAvplayEngine(av);
    engine.attach({});
    const pb = createPlayback(engine, {
      online: true,
      visible: true,
      onVisibility: () => () => undefined,
      onNetwork: () => () => undefined,
    });
    const first = pb.open(async () => film);
    await tick();
    av.ready();
    expect(await first).toEqual({ ok: true });
    pb.seek(100);
    expect(av.seeking?.ms).toBe(100_000);
    av.log = [];
    const second = pb.open(async () => live);
    await tick();
    await tick();
    expect(av.log).toEqual([]);
    av.landSeek();
    await tick();
    await tick();
    av.ready();
    expect(await second).toEqual({ ok: true });
    expect(av.log.slice(0, 3)).toEqual(['stop', 'close', `open ${live.url}`]);
  });
});

describe('AVPlay failures', () => {
  const header = (status: string, type = 'video/mp2t') =>
    JSON.stringify({
      url: 'http://user:secret@panel/live/user/secret/1.ts',
      http_request_header: 'GET /live/user/secret/1.ts\r\nCookie: s=secret',
      http_response_header: `HTTP/1.1 ${status}\r\nContent-Type: ${type}\r\nLocation: http://edge/secret`,
    });
  it.each([
    ['PLAYER_ERROR_CONNECTION_FAILED', header('403 Forbidden'), 'refused', 403],
    ['PLAYER_ERROR_CONNECTION_FAILED', header('458 Limit'), 'refused', 458],
    ['PLAYER_ERROR_CONNECTION_FAILED', header('404 Not Found'), 'not-found', 404],
    ['PLAYER_ERROR_CONNECTION_FAILED', header('503 Busy'), 'network', 503],
    ['PLAYER_ERROR_NOT_SUPPORTED_FORMAT', header('200 OK', 'text/html; charset=utf-8'), 'refused', undefined],
    // No codec named: a page that is not a video and a format the TV cannot read look alike.
    ['PLAYER_ERROR_NOT_SUPPORTED_FORMAT', header('200 OK'), 'unknown', undefined],
    ['PLAYER_ERROR_NOT_SUPPORTED_FILE', '{"url":"http://u:secret@x"}', 'unknown', undefined],
    ['PLAYER_ERROR_NOT_SUPPORTED_FILE', undefined, 'unknown', undefined],
    ['NotSupportedError', undefined, 'unknown', undefined],
    ['PLAYER_ERROR_NOT_SUPPORTED_FORMAT', '{"codec":"http://u:secret@x","demux":"avidemux"}', 'unsupported', undefined],
    ['PLAYER_ERROR_NO_SUCH_FILE', undefined, 'not-found', undefined],
    ['PLAYER_ERROR_INVALID_URI', undefined, 'unsupported', undefined],
    ['PLAYER_ERROR_CONNECTION_FAILED', undefined, 'refused', undefined],
    ['PLAYER_ERROR_CONNECTION_FAILED', '{"connect_error":"28"}', 'network', undefined],
    ['PLAYER_ERROR_GENEREIC', undefined, 'network', undefined],
  ])('%s %s → %s', (error, msg, reason, status) => {
    const e = avFailure(error, 'ts', msg);
    expect(e.reason).toBe(reason);
    expect(e.status).toBe(status);
    expect(e.detail).not.toMatch(/secret|http:|panel|edge/);
  });

  it('only the last answer of a redirect chain counts', () => {
    const chain = (...answers: string[]) => JSON.stringify({ http_response_header: answers.join('\r\n\r\n') });
    const moved = 'HTTP/1.1 302 Found\r\nContent-Type: text/html\r\nLocation: http://edge/secret';
    expect(avFailure('PLAYER_ERROR_CONNECTION_FAILED', 'ts', chain(moved, 'HTTP/1.1 404 Not Found'))).toMatchObject({
      reason: 'not-found',
    });
    expect(avFailure('PLAYER_ERROR_CONNECTION_FAILED', 'ts', chain(moved, 'HTTP/1.1 503 Busy'))).toMatchObject({
      reason: 'network',
    });
    const ok = JSON.parse(chain(moved, 'HTTP/1.1 200 OK\r\nContent-Type: video/x-matroska'));
    expect(avFailure('PLAYER_ERROR_NOT_SUPPORTED_FORMAT', 'mkv', JSON.stringify({ ...ok, codec: 'dts' })).reason).toBe(
      'unsupported',
    );
  });

  it('an HTTP status from onevent counts when the JSON has none', () => {
    expect(avFailure('PLAYER_ERROR_CONNECTION_FAILED', 'ts', undefined, 401)).toMatchObject({
      reason: 'refused',
      status: 401,
    });
  });

  it('offline when the device lost its network', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(avFailure('PLAYER_ERROR_CONNECTION_FAILED', 'hls').reason).toBe('offline');
  });
});
