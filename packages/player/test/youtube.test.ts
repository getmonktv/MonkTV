// The trailer stream extraction (src/native/youtube.ts) against hand-written answers shaped like InnerTube's
// youtubei/v1/player ones (trimmed: real answers carry many more keys). Nothing here reaches YouTube.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const HLS = 'https://manifest.googlevideo.com/api/manifest/hls_variant/expire/1/id/x/file/index.m3u8';
const MP4 = 'https://rr1---sn-x.googlevideo.com/videoplayback?expire=1&itag=18&mime=video%2Fmp4';

/** The iOS app's answer: an HLS master, adaptive formats, no muxed ones. */
const IOS_OK = {
  responseContext: { visitorData: 'x' },
  playabilityStatus: { status: 'OK', playableInEmbed: true },
  streamingData: {
    expiresInSeconds: '21540',
    adaptiveFormats: [
      {
        itag: 137,
        url: 'https://rr1---sn-x.googlevideo.com/videoplayback?itag=137',
        mimeType: 'video/mp4; codecs="avc1.640028"',
        height: 1080,
      },
    ],
    hlsManifestUrl: HLS,
  },
  videoDetails: { videoId: 'aaaaaaaaaaa', title: 'Trailer' },
};
/** The Quest app's answer: one muxed MP4 (itag 18), a ciphered one, adaptive formats. */
const VR_OK = {
  playabilityStatus: { status: 'OK' },
  streamingData: {
    formats: [
      { itag: 18, url: MP4, mimeType: 'video/mp4; codecs="avc1.42001E, mp4a.40.2"', qualityLabel: '360p', height: 360 },
      {
        itag: 22,
        signatureCipher: 's=x&sp=sig&url=https%3A%2F%2Fx',
        mimeType: 'video/mp4; codecs="avc1.64001F, mp4a.40.2"',
        height: 720,
      },
      { itag: 43, url: 'https://x/webm', mimeType: 'video/webm; codecs="vp8.0, vorbis"', height: 360 },
    ],
    adaptiveFormats: [{ itag: 140, url: 'https://x/m4a', mimeType: 'audio/mp4; codecs="mp4a.40.2"' }],
  },
};
const status = (s: string, reason = '') => ({ playabilityStatus: { status: s, reason } });

const load = async () => {
  vi.resetModules();
  return import('../src/native/youtube');
};

/** The service worker's data, trimmed to the guest session's visitor id. */
const SW = `)]}'\n[["data",null,[[[null,null,null,null,null,null,null,null,null,null,null,null,null,"VID"]],"key"]]]`;

/** A fetch that answers the player requests in order and records them (`calls`), and whether one started before the
 *  last ended. The guest session's requests are answered with `sw` (a status: that HTTP error) and recorded apart. */
function fakeFetch(answers: Array<{ status?: number; json?: unknown } | 'throw' | 'hang'>, sw: string | number = SW) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const sessions: string[] = [];
  let open = 0;
  let overlapped = false;
  const fetch = vi.fn((url: string, init: RequestInit) => {
    if (url.includes('sw.js_data')) {
      sessions.push(url);
      const s = typeof sw === 'number' ? sw : 200;
      return Promise.resolve({ ok: s === 200, status: s, text: async () => sw } as unknown as Response);
    }
    calls.push({ url, init });
    if (open) overlapped = true;
    open++;
    const a = answers.shift();
    const done = <T>(v: T) => {
      open--;
      return v;
    };
    if (a === 'throw') return Promise.reject(new TypeError('Network request failed')).finally(() => open--);
    if (a === 'hang' || !a)
      return new Promise<Response>((_, ko) =>
        init.signal?.addEventListener('abort', () => ko(done(new DOMException('Aborted', 'AbortError')))),
      );
    const s = a.status ?? 200;
    return Promise.resolve(
      done({ ok: s >= 200 && s < 300, status: s, json: async () => a.json } as unknown as Response),
    );
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls, sessions, overlapped: () => overlapped };
}
/** A signal nobody aborts. */
const live = () => new AbortController().signal;
const body = (c: { init: RequestInit }) => JSON.parse(String(c.init.body)) as Record<string, any>;
const header = (c: { init: RequestInit }, k: string) => (c.init.headers as Record<string, string>)[k];

describe('pick', () => {
  it('the HLS master first', async () => {
    const { pick } = await load();
    expect(pick(IOS_OK)).toEqual({ url: HLS, hls: true });
  });
  it('else the best muxed MP4 with a plain URL', async () => {
    const { pick } = await load();
    expect(pick(VR_OK)).toEqual({ url: MP4, hls: false });
  });
  it('no stream, whatever the status: -1 (about that app, not a verdict on the video)', async () => {
    const { pick, OTHER } = await load();
    expect(pick(status('ERROR', 'Video unavailable'))).toEqual({ error: OTHER });
    expect(pick(status('UNPLAYABLE', 'The following content is not available on this app.'))).toEqual({ error: OTHER });
    expect(pick(status('LOGIN_REQUIRED', 'Sign in to confirm you’re not a bot'))).toEqual({ error: OTHER });
    expect(pick({ playabilityStatus: { status: 'OK' }, streamingData: { adaptiveFormats: [] } })).toEqual({
      error: OTHER,
    });
    expect(pick(null)).toEqual({ error: OTHER });
    expect(pick('<html>')).toEqual({ error: OTHER });
  });
});

describe('visitor', () => {
  it("the guest session's visitor id, or nothing", async () => {
    const { visitor } = await load();
    expect(visitor(SW)).toBe('VID');
    expect(visitor(")]}'\n[]")).toBeUndefined();
    expect(visitor('<html>')).toBeUndefined();
  });
});

describe('resolve', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('a guest session first, then the visionOS app with its visitor id: one POST to the player API', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: IOS_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 0)).toEqual({ url: HLS, hls: true });
    expect(f.sessions).toEqual(['https://www.youtube.com/sw.js_data?hl=en']);
    expect(f.calls).toHaveLength(1);
    const c = f.calls[0]!;
    expect(c.url).toBe('https://www.youtube.com/youtubei/v1/player?prettyPrint=false');
    expect(c.init.method).toBe('POST');
    expect(header(c, 'X-YouTube-Client-Name')).toBe('101');
    expect(header(c, 'X-Goog-Visitor-Id')).toBe('VID');
    expect(body(c)).toMatchObject({
      videoId: 'aaaaaaaaaaa',
      context: { client: { clientName: 'VISIONOS', visitorData: 'VID' } },
    });
  });

  it('the session is kept 6 hours; one that failed is asked again after a minute, the apps asked without it', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: IOS_OK }, { json: IOS_OK }], 503);
    await resolve('aaaaaaaaaaa', f.fetch, live(), 0);
    expect(header(f.calls[0]!, 'X-Goog-Visitor-Id')).toBeUndefined();
    expect(body(f.calls[0]!).context.client.visitorData).toBeUndefined();
    await resolve('bbbbbbbbbbb', f.fetch, live(), 60_000);
    expect(f.sessions).toHaveLength(2);
    const g = fakeFetch([{ json: IOS_OK }, { json: IOS_OK }, { json: IOS_OK }]);
    const { resolve: again } = await load();
    await again('aaaaaaaaaaa', g.fetch, live(), 0);
    await again('bbbbbbbbbbb', g.fetch, live(), 6 * 3_600_000 - 1);
    expect(g.sessions).toHaveLength(1);
    await again('ccccccccccc', g.fetch, live(), 6 * 3_600_000);
    expect(g.sessions).toHaveLength(2);
  });

  it('no stream from the visionOS app: the iOS app, then the Quest app, each after the last answered', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: status('LOGIN_REQUIRED') }, { json: status('OK') }, { json: VR_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 0)).toEqual({ url: MP4, hls: false });
    expect(f.calls.map((c) => body(c).context.client.clientName)).toEqual(['VISIONOS', 'IOS', 'ANDROID_VR']);
    expect(f.overlapped()).toBe(false);
  });

  it('an HTTP error, a network error or a silent server: the next client', async () => {
    const { resolve, OTHER } = await load();
    const f = fakeFetch([{ status: 500 }, 'throw', { status: 403 }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 0)).toEqual({ error: OTHER });
    const g = fakeFetch(['hang', { json: VR_OK }]);
    const got = resolve('bbbbbbbbbbb', g.fetch, live(), 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await got).toEqual({ url: MP4, hls: false });
    expect(g.calls).toHaveLength(2);
    expect(g.overlapped()).toBe(false);
  });

  it('UNPLAYABLE or ERROR from an app: the next is still asked', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: status('UNPLAYABLE') }, { json: status('ERROR') }, { json: VR_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 0)).toEqual({ url: MP4, hls: false });
    expect(f.calls.map((c) => body(c).context.client.clientName)).toEqual(['VISIONOS', 'IOS', 'ANDROID_VR']);
  });

  it('aborted: the request in flight is cancelled, no other client is asked, nothing is kept', async () => {
    const { resolve, OTHER } = await load();
    const f = fakeFetch(['hang', { json: VR_OK }, { json: IOS_OK }]);
    const ctl = new AbortController();
    const got = resolve('aaaaaaaaaaa', f.fetch, ctl.signal, 0);
    await vi.advanceTimersByTimeAsync(100);
    ctl.abort();
    expect(await got).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(1);
    expect(f.calls[0]!.init.signal!.aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.calls).toHaveLength(1);
    // Nothing was kept: the next resolve asks again.
    await resolve('aaaaaaaaaaa', f.fetch, live(), 0);
    expect(f.calls).toHaveLength(2);
  });

  it('aborted while a 429 comes back: no pause', async () => {
    const { resolve } = await load();
    const ctl = new AbortController();
    const f = fakeFetch([{ status: 429 }, { json: IOS_OK }]);
    // Aborted once the player API was asked, before its 429 is read.
    const fetch = ((url: string, init: RequestInit) => {
      const r = f.fetch(url, init);
      if (!url.includes('sw.js_data')) ctl.abort();
      return r;
    }) as typeof globalThis.fetch;
    await resolve('aaaaaaaaaaa', fetch, ctl.signal, 0);
    expect(f.calls).toHaveLength(1);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 1)).toEqual({ url: HLS, hls: true });
  });

  it('kept 5 minutes, dropped when the player fails on it', async () => {
    const { resolve, forget } = await load();
    const f = fakeFetch([{ json: IOS_OK }, { json: IOS_OK }, { json: IOS_OK }]);
    await resolve('aaaaaaaaaaa', f.fetch, live(), 0);
    await resolve('aaaaaaaaaaa', f.fetch, live(), 299_999);
    expect(f.calls).toHaveLength(1);
    await resolve('aaaaaaaaaaa', f.fetch, live(), 300_000);
    expect(f.calls).toHaveLength(2);
    forget('aaaaaaaaaaa');
    await resolve('aaaaaaaaaaa', f.fetch, live(), 300_001);
    expect(f.calls).toHaveLength(3);
  });

  it('429: nothing asked for 1 min, then 2 min after another', async () => {
    const { resolve, OTHER } = await load();
    const f = fakeFetch([{ status: 429 }, { status: 429 }, { json: IOS_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 0)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(1); // not the next client either
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 59_999)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(1);
    await resolve('aaaaaaaaaaa', f.fetch, live(), 60_000);
    expect(f.calls).toHaveLength(2);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 60_000 + 119_999)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(2);
    expect(await resolve('aaaaaaaaaaa', f.fetch, live(), 180_000)).toEqual({ url: HLS, hls: true });
  });
});

const fetchFor = vi.hoisted(() => ({ fetch: undefined as unknown as typeof globalThis.fetch }));
const clips = vi.hoisted(() => [] as Array<{ url: string; closed: boolean; done(): void }>);
vi.mock('@monktv/platform', async () => ({
  lru: (await import('../../platform/src/lru')).lru,
  platform: { fetch: (...a: Parameters<typeof fetch>) => fetchFor.fetch(...a) },
}));
vi.mock('../src/native/clip', () => ({
  clip: (src: { url: string }) => {
    let done = () => undefined as void;
    const c = { url: src.url, closed: false, done: () => done() };
    clips.push(c);
    return {
      play: () => undefined,
      mute: () => undefined,
      close: () =>
        new Promise<void>((ok) => {
          done = ok;
          c.closed = true;
        }),
    };
  },
}));

describe('direct driver (native/direct.ts)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    clips.length = 0;
  });
  afterEach(() => vi.useRealTimers());
  const driver = async () => {
    vi.resetModules();
    const { directDriver } = await import('../src/native/direct');
    const events: string[] = [];
    return {
      d: directDriver(
        (e) => events.push(e.type),
        () => undefined,
      ),
      events,
    };
  };

  it('destroy cancels the stream request and resolves once it is gone; nothing is asked after', async () => {
    const f = fakeFetch(['hang', { json: VR_OK }]);
    fetchFor.fetch = f.fetch;
    const { d, events } = await driver();
    d.load('aaaaaaaaaaa', true);
    await vi.advanceTimersByTimeAsync(100);
    expect(f.calls).toHaveLength(1);
    let destroyed = false;
    const going = d.destroy().then(() => (destroyed = true));
    expect(f.calls[0]!.init.signal!.aborted).toBe(true);
    await going;
    expect(destroyed).toBe(true);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(f.calls).toHaveLength(1);
    expect(clips).toHaveLength(0);
    expect(events).toEqual([]);
  });

  it('the next id: the old player is closed and its close confirmed before the next request', async () => {
    const f = fakeFetch([{ json: IOS_OK }, { json: VR_OK }]);
    fetchFor.fetch = f.fetch;
    const { d } = await driver();
    d.load('aaaaaaaaaaa', true);
    await vi.advanceTimersByTimeAsync(10);
    expect(clips.map((c) => c.url)).toEqual([HLS]);
    d.next('bbbbbbbbbbb');
    await vi.advanceTimersByTimeAsync(10);
    expect(clips[0]!.closed).toBe(true);
    expect(f.calls).toHaveLength(1); // still closing
    clips[0]!.done();
    await vi.advanceTimersByTimeAsync(10);
    expect(f.calls).toHaveLength(2);
    expect(clips.map((c) => c.url)).toEqual([HLS, MP4]);
  });
});
