// A trailer's stream without YouTube's player, as ARVIO's and Nuvio's previews get it: InnerTube's player API answers
// YouTube's own apps with playable URLs. The visionOS and iOS apps' answers can have an HLS master (AVPlayer and Media3
// play it as is); the Quest app's has a progressive MP4 (360p, sound included). Nothing else: separate video and audio
// tracks would need a player that merges them. Since Dec 2026 YouTube answers most apps with a bot check unless the
// request carries a guest session's visitor id (ARVIO's YouTubeExtractor.kt does the same): it is asked once, from the
// service worker's data, and kept for 6 hours.
// This breaks YouTube's terms of service. The owner chose it for the builds he installs himself (Dec 2026); store
// builds leave this file out (MONKTV_TRAILER_EMBED=1, docs/handoff.md) and play YouTube's embedded player.
// One request at a time, a client after a failed one; the stream is never probed: the player's own first request is
// its only test. Any answer without a stream is about that client (an app version YouTube retired, a bot check, a
// video restricted on that app), not a verdict on the video: the next client is asked, and when none has a stream
// YouTube's own player decides (trailer.ts).
import { lru } from '@monktv/platform';

export type Answer = { url: string; hls: boolean } | { error: typeof OTHER };

/** No stream (the only error: YouTube's player then gives the video's own codes). */
export const OTHER = -1;

interface Client {
  id: number;
  ua: string;
  client: Record<string, string | number>;
}
const CLIENTS: Client[] = [
  {
    id: 101,
    ua: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
    client: {
      clientName: 'VISIONOS',
      clientVersion: '1.02',
      deviceMake: 'Apple',
      deviceModel: 'RealityDevice17,1',
      osName: 'visionOS',
      osVersion: '26.5.23O471',
    },
  },
  {
    id: 5,
    ua: 'com.google.ios.youtube/20.10.1 (iPhone16,2; U; CPU iOS 17_4 like Mac OS X)',
    client: {
      clientName: 'IOS',
      clientVersion: '20.10.1',
      deviceMake: 'Apple',
      deviceModel: 'iPhone16,2',
      osName: 'iPhone',
      osVersion: '17.4.0.21E219',
    },
  },
  {
    id: 28,
    ua: 'com.google.android.apps.youtube.vr.oculus/1.56.21 (Linux; U; Android 12; en_US; Quest 3; Build/SQ3A.220605.009.A1) gzip',
    client: {
      clientName: 'ANDROID_VR',
      clientVersion: '1.56.21',
      deviceMake: 'Oculus',
      deviceModel: 'Quest 3',
      osName: 'Android',
      osVersion: '12',
      androidSdkVersion: 32,
    },
  },
];
const API = 'https://www.youtube.com/youtubei/v1/player?prettyPrint=false';
const SESSION = 'https://www.youtube.com/sw.js_data?hl=en';
/** A guest session lasts for hours; one that could not be had is asked again after a minute (as ARVIO). */
const SESSION_MS = 6 * 60 * 60_000;
const SESSION_RETRY_MS = 60_000;
/** Per request (the runner's 15 s limit covers the whole load). */
const REQUEST_MS = 5000;
/** The URLs last for hours; a short cache serves a title opened again. Dropped when the player fails on one. */
const KEEP_MS = 5 * 60_000;
/** After a 429 nothing is asked for a while: 1 min, doubling up to 15 min (as NuvioTV does). */
const PAUSE_MS = 60_000;
const PAUSE_MAX = 15 * 60_000;

interface Format {
  url?: string;
  mimeType?: string;
  height?: number;
}
interface PlayerAnswer {
  playabilityStatus?: { status?: string };
  streamingData?: { hlsManifestUrl?: string; formats?: Format[] };
}

/** One client's answer: the HLS master, else the best muxed MP4 up to 1080p with a plain URL (not a cipher). */
export function pick(json: unknown): Answer {
  const a = (json ?? {}) as PlayerAnswer;
  if (a.playabilityStatus?.status !== 'OK') return { error: OTHER }; // ERROR, UNPLAYABLE, LOGIN_REQUIRED, no answer
  const s = a.streamingData;
  if (s?.hlsManifestUrl) return { url: s.hlsManifestUrl, hls: true };
  let best: Format | undefined;
  for (const f of s?.formats ?? [])
    if (f.url && (f.mimeType ?? '').indexOf('video/mp4') === 0 && (f.height ?? 0) <= 1080)
      if (!best || (f.height ?? 0) > (best.height ?? 0)) best = f;
  return best ? { url: best.url!, hls: false } : { error: OTHER };
}

/** The visitor id in the service worker's data (`)]}'` then JSON: [0][2][0][0][13]). */
export function visitor(text: string): string | undefined {
  try {
    const v = [0, 2, 0, 0, 13].reduce<unknown>(
      (a, i) => (Array.isArray(a) ? a[i] : undefined),
      JSON.parse(text.replace(/^\s*\)\]\}'/, '')),
    );
    return typeof v === 'string' && v ? v : undefined;
  } catch {
    return undefined;
  }
}

/** The last videos resolved: Back to a title or the next preview of it. */
const kept = lru<string, { answer: Answer; at: number }>(20);
let session: { id: string | undefined; at: number } | undefined;
let pausedUntil = 0;
let pause = 0;

/** Drops a URL the player could not play. */
export function forget(id: string): void {
  kept.delete(id);
}

/** The stream of YouTube video `id`, asking each client in turn. Never throws. Once `signal` aborts, the request in
 *  flight is cancelled, no other is made, and nothing is kept (neither the answer nor a 429's pause). */
export async function resolve(
  id: string,
  fetch: typeof globalThis.fetch,
  signal: AbortSignal,
  now = Date.now(),
): Promise<Answer> {
  const k = kept.get(id);
  if (k && now - k.at < KEEP_MS) return k.answer;
  if (k) kept.delete(id); // expired
  if (now < pausedUntil) return { error: OTHER };
  if (!session || now - session.at >= (session.id ? SESSION_MS : SESSION_RETRY_MS)) {
    const v = await guest(fetch, signal);
    if (signal.aborted) return { error: OTHER };
    session = { id: v, at: now };
  }
  for (const c of CLIENTS) {
    if (signal.aborted) break;
    const got = await ask(c, id, session.id, fetch, signal);
    if (signal.aborted) break;
    if (got === 429) {
      pause = Math.min(pause ? pause * 2 : PAUSE_MS, PAUSE_MAX);
      pausedUntil = now + pause;
      break;
    }
    if ('url' in got) {
      pause = 0;
      kept.set(id, { answer: got, at: now });
      return got;
    }
  }
  return { error: OTHER };
}

/** One request with the 5 s limit, cancelled with `signal`; undefined on any failure. */
async function request<T>(
  fetch: typeof globalThis.fetch,
  signal: AbortSignal,
  url: string,
  init: RequestInit,
  read: (r: Response) => Promise<T>,
): Promise<T | undefined> {
  const abort = new AbortController();
  const t = setTimeout(() => abort.abort(), REQUEST_MS);
  const cancel = () => abort.abort();
  signal.addEventListener('abort', cancel);
  try {
    return await read(await fetch(url, { ...init, signal: abort.signal }));
  } catch {
    return undefined;
  } finally {
    clearTimeout(t);
    signal.removeEventListener('abort', cancel);
  }
}

const guest = (fetch: typeof globalThis.fetch, signal: AbortSignal) =>
  request(fetch, signal, SESSION, { headers: { 'User-Agent': CLIENTS[0]!.ua } }, async (r) =>
    r.ok ? visitor(await r.text()) : undefined,
  );

async function ask(
  c: Client,
  id: string,
  visitorId: string | undefined,
  fetch: typeof globalThis.fetch,
  signal: AbortSignal,
): Promise<Answer | 429> {
  const got = await request(
    fetch,
    signal,
    API,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': c.ua,
        'X-YouTube-Client-Name': String(c.id),
        'X-YouTube-Client-Version': String(c.client.clientVersion),
        Origin: 'https://www.youtube.com',
        ...(visitorId ? { 'X-Goog-Visitor-Id': visitorId } : {}),
      },
      body: JSON.stringify({
        videoId: id,
        contentCheckOk: true,
        racyCheckOk: true,
        context: {
          client: {
            ...c.client,
            hl: 'en',
            gl: 'US',
            userAgent: c.ua,
            ...(visitorId ? { visitorData: visitorId } : {}),
          },
        },
      }),
    },
    async (r): Promise<Answer | 429> => (r.status === 429 ? 429 : r.ok ? pick(await r.json()) : { error: OTHER }),
  );
  return got ?? { error: OTHER };
}
