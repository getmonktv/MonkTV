// A trailer's stream without YouTube's player, as ARVIO's and Nuvio's previews get it: InnerTube's player API answers
// YouTube's own apps with playable URLs. The iOS app's answer has an HLS master (video and sound together: AVPlayer and
// Media3 play it as is); the Quest app's has a progressive MP4 (360p, sound included). Nothing else: separate video
// and audio tracks would need a player that merges them.
// This breaks YouTube's terms of service. The owner chose it for the builds he installs himself (Dec 2026); store
// builds leave this file out (MONKTV_TRAILER_EMBED=1, docs/handoff.md) and play YouTube's embedded player.
// One request at a time, a client after a failed one; the stream is never probed: the player's own first request is
// its only test. Any answer without a stream is about that client (an app version YouTube retired, a bot check, a
// video restricted on that app), not a verdict on the video: the next client is asked, and when none has a stream
// YouTube's own player decides (trailer.ts).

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

const kept = new Map<string, { answer: Answer; at: number }>();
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
  for (const c of CLIENTS) {
    if (signal.aborted) break;
    const got = await ask(c, id, fetch, signal);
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

async function ask(c: Client, id: string, fetch: typeof globalThis.fetch, signal: AbortSignal): Promise<Answer | 429> {
  const abort = new AbortController();
  const t = setTimeout(() => abort.abort(), REQUEST_MS);
  const cancel = () => abort.abort();
  signal.addEventListener('abort', cancel);
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': c.ua,
        'X-YouTube-Client-Name': String(c.id),
        'X-YouTube-Client-Version': String(c.client.clientVersion),
        Origin: 'https://www.youtube.com',
      },
      body: JSON.stringify({
        videoId: id,
        contentCheckOk: true,
        racyCheckOk: true,
        context: { client: { ...c.client, hl: 'en', gl: 'US' } },
      }),
      signal: abort.signal,
    });
    if (r.status === 429) return 429;
    if (!r.ok) return { error: OTHER };
    return pick(await r.json());
  } catch {
    return { error: OTHER };
  } finally {
    clearTimeout(t);
    signal.removeEventListener('abort', cancel);
  }
}
