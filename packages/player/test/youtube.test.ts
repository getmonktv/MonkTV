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

/** A fetch that answers in order and records each request, and whether one started before the last ended. */
function fakeFetch(answers: Array<{ status?: number; json?: unknown } | 'throw' | 'hang'>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  let open = 0;
  let overlapped = false;
  const fetch = vi.fn((url: string, init: RequestInit) => {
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
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls, overlapped: () => overlapped };
}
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
  it('the video gone or blocked: YouTube player codes; anything else: -1', async () => {
    const { pick, GONE, BLOCKED, OTHER } = await load();
    expect(pick(status('ERROR', 'Video unavailable'))).toEqual({ error: GONE });
    expect(pick(status('UNPLAYABLE'))).toEqual({ error: BLOCKED });
    expect(pick(status('LOGIN_REQUIRED', 'Sign in to confirm you’re not a bot'))).toEqual({ error: OTHER });
    expect(pick({ playabilityStatus: { status: 'OK' }, streamingData: { adaptiveFormats: [] } })).toEqual({
      error: OTHER,
    });
    expect(pick(null)).toEqual({ error: OTHER });
    expect(pick('<html>')).toEqual({ error: OTHER });
  });
});

describe('resolve', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('asks the iOS app first: one POST to the player API, nothing else', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: IOS_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 0)).toEqual({ url: HLS, hls: true });
    expect(f.calls).toHaveLength(1);
    const c = f.calls[0]!;
    expect(c.url).toBe('https://www.youtube.com/youtubei/v1/player?prettyPrint=false');
    expect(c.init.method).toBe('POST');
    expect(header(c, 'X-YouTube-Client-Name')).toBe('5');
    expect(body(c)).toMatchObject({ videoId: 'aaaaaaaaaaa', context: { client: { clientName: 'IOS' } } });
  });

  it('no stream from the iOS app: the Quest app next, after the first answered', async () => {
    const { resolve } = await load();
    const f = fakeFetch([{ json: status('LOGIN_REQUIRED') }, { json: VR_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 0)).toEqual({ url: MP4, hls: false });
    expect(f.calls.map((c) => body(c).context.client.clientName)).toEqual(['IOS', 'ANDROID_VR']);
    expect(f.overlapped()).toBe(false);
  });

  it('an HTTP error, a network error or a silent server: the next client', async () => {
    const { resolve, OTHER } = await load();
    const f = fakeFetch([{ status: 500 }, 'throw']);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 0)).toEqual({ error: OTHER });
    const g = fakeFetch(['hang', { json: VR_OK }]);
    const got = resolve('bbbbbbbbbbb', g.fetch, 0);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await got).toEqual({ url: MP4, hls: false });
    expect(g.calls).toHaveLength(2);
    expect(g.overlapped()).toBe(false);
  });

  it('a removed video: no other client is asked', async () => {
    const { resolve, GONE } = await load();
    const f = fakeFetch([{ json: status('ERROR') }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 0)).toEqual({ error: GONE });
    expect(f.calls).toHaveLength(1);
  });

  it('kept 5 minutes, dropped when the player fails on it', async () => {
    const { resolve, forget } = await load();
    const f = fakeFetch([{ json: IOS_OK }, { json: IOS_OK }, { json: IOS_OK }]);
    await resolve('aaaaaaaaaaa', f.fetch, 0);
    await resolve('aaaaaaaaaaa', f.fetch, 299_999);
    expect(f.calls).toHaveLength(1);
    await resolve('aaaaaaaaaaa', f.fetch, 300_000);
    expect(f.calls).toHaveLength(2);
    forget('aaaaaaaaaaa');
    await resolve('aaaaaaaaaaa', f.fetch, 300_001);
    expect(f.calls).toHaveLength(3);
  });

  it('429: nothing asked for 1 min, then 2 min after another', async () => {
    const { resolve, OTHER } = await load();
    const f = fakeFetch([{ status: 429 }, { status: 429 }, { json: IOS_OK }]);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 0)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(1); // not the next client either
    expect(await resolve('aaaaaaaaaaa', f.fetch, 59_999)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(1);
    await resolve('aaaaaaaaaaa', f.fetch, 60_000);
    expect(f.calls).toHaveLength(2);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 60_000 + 119_999)).toEqual({ error: OTHER });
    expect(f.calls).toHaveLength(2);
    expect(await resolve('aaaaaaaaaaa', f.fetch, 180_000)).toEqual({ url: HLS, hls: true });
  });
});
