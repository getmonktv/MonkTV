// M3U playlist: one download per sync, parsed while it streams. Streams are built from the stored rows, with no request.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream } from '@monktv/player/types';
import { get, statusError } from '../core/http';
import { listSource, rowByKey } from '../core/library';
import type { GuideLinks, LiveRow, Save } from '../core/library';
import { formatOfExt } from '../core/match';
import type { Meter, Stage } from '../core/progress';
import type { Claim, Probed } from '../core/registry';
import { forget, memo, secretGet, secretSet } from '../core/store';
import { brand, parseUrl, parseXtreamPath, unseal } from '../core/url';
import { SourceError } from '../types';
import type { Programme, Source, SourceEntry } from '../types';
import { fetchPlaylist } from './parse';

interface Saved {
  url: string;
  epg?: string;
}

const PROBE_BYTES = 65536;
/** Tags of an HLS playlist: a single stream, which a sync would open again and again. */
const HLS_RE = /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|VERSION|PLAYLIST-TYPE|KEY|MAP|INDEPENDENT-SEGMENTS)\b/;

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const saved: Saved = { url: claim.data.url! };
  if (claim.data.epg) saved.epg = claim.data.epg;
  const res = await get(saved.url, { signal, force: true, timeout: 15_000 });
  if (!res.ok) throw statusError(res.status);
  // A video after all (the user said it was a playlist): closed at its head, before any of the body is read.
  if (/^(video\/|audio\/(?!(x-)?mpegurl))/i.test(res.header('content-type') || '')) {
    res.body.cancel();
    throw new SourceError('not-a-source', 'This link is a single video stream, not a list of channels.');
  }
  const dec = new TextDecoder('utf-8');
  let head = '',
    n = 0;
  try {
    // The header and the first entry are enough; never more than 64 KiB.
    while (n < PROBE_BYTES) {
      const c = await res.body.read();
      if (!c) break;
      n += c.length;
      head += dec.decode(c, { stream: true });
      const lines = head.replace(/^﻿?\s+/, '').split(/\r?\n/);
      if (lines.length > 2 || (lines.length > 1 && !/^#EXTM3U/i.test(lines[0] ?? ''))) break;
    }
  } finally {
    res.body.cancel();
  }
  if (HLS_RE.test(head))
    throw new SourceError('not-a-source', 'This link is a single video stream, not a list of channels.');
  if (!/^﻿?\s*#EXT(M3U|INF)/i.test(head)) throw new SourceError('not-a-source', 'This link is not an M3U playlist.');
  // The playlist's own name, else its host's brand: never the host, which sits next to the credentials.
  const own = /^#PLAYLIST:[ \t]*([^\r\n]*?)[ \t]*$/im.exec(head)?.[1]?.slice(0, 60).trim();
  const u = parseUrl(saved.url);
  return { name: own || (u && brand(u.host)) || 'Playlist', save: (id) => secretSet(id, saved) };
}

/** Shares of a sync's stages: one download holds every list. */
const PLAN: readonly Stage[] = [
  ['playlist', false, 50],
  ['live', true, 6],
  ['movies', true, 6],
  ['series', true, 4],
  ['guide', false, 26],
  ['guide', true, 8],
];

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** catchup-source placeholders: {utc} {start} {utcend} {end} {lutc} {now} {duration} {offset}, ${...} forms, and
 *  {Y} {m} {d} {H} {M} {S} in UTC. */
export function expandCatchup(src: string, start: number, duration: number, now: number): string {
  const d = new Date(start * 1000);
  const v: Record<string, string> = {
    utc: String(start),
    start: String(start),
    timestamp: String(start),
    utcend: String(start + duration),
    end: String(start + duration),
    lutc: String(now),
    now: String(now),
    duration: String(duration),
    offset: String(Math.max(0, now - start)),
    Y: String(d.getUTCFullYear()),
    m: pad(d.getUTCMonth() + 1),
    d: pad(d.getUTCDate()),
    H: pad(d.getUTCHours()),
    M: pad(d.getUTCMinutes()),
    S: pad(d.getUTCSeconds()),
  };
  return src.replace(/\$?\{([A-Za-z]+)\}/g, (m0, k: string) => v[k] ?? m0);
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const saved = async (): Promise<Saved> => {
    const s = await memo(id, 'saved', () => secretGet<Saved>(id));
    if (!s) throw new SourceError('not-a-source', 'This source has no playlist stored. Add it again.');
    return s;
  };
  const values = (): Promise<string[]> => memo(id, 'vals', async () => (await secretGet<string[]>(id, 'vals')) ?? []);

  async function lists(signal: AbortSignal, m: Meter, save: Save): Promise<GuideLinks> {
    const s = await saved();
    // Seeded with the earlier values, so references in rows stored before stay valid.
    const table = new Map<string, number>();
    (await values()).forEach((v, i) => table.set(v, i));
    m.stage('playlist', false);
    const p = await fetchPlaylist(s.url, signal, id, table, m);
    await secretSet(id, Array.from(table.keys()), 'vals');
    forget(id, 'vals');
    await save('live', p.live);
    await save('movies', p.movies);
    await save('series', p.series);
    const own = p.epg.length > 0;
    return s.epg ? { urls: [s.epg], from: 'user', own } : { urls: p.epg, from: 'playlist', own };
  }

  async function stream(key: string, _signal: AbortSignal, catchup?: Programme): Promise<Stream> {
    const row = await rowByKey(id, key);
    if (!row || !row.url) throw new StreamError('not-found', 'This item is no longer in the playlist.');
    const vals = await values();
    let url = unseal(row.url, vals);
    let format: Format = row.format ?? 'other';
    const live = 'id' in row;
    if (live && catchup) {
      const c = (row as LiveRow).catchup;
      if (!c) throw new StreamError('not-found', 'This channel has no catch-up.');
      const now = Math.floor(Date.now() / 1000);
      if (c.type === 'shift') url += `${url.indexOf('?') >= 0 ? '&' : '?'}utc=${catchup.start}&lutc=${now}`;
      else {
        const src = expandCatchup(unseal(c.source || '', vals), catchup.start, catchup.end - catchup.start, now);
        url = c.type === 'append' ? url + src : src;
      }
      const ext = (/\.([a-z0-9]{2,4})(?:[?#]|$)/i.exec(url) || [])[1];
      if (ext) format = formatOfExt(ext);
    } else if (live) {
      // A panel link serves both formats: MPEG-TS where this device plays it, since HLS sessions stay counted.
      const x = parseXtreamPath(url);
      if (x && x.kind === 'live' && x.ext === 'm3u8') {
        const { support } = await import('@monktv/player');
        if (support('ts') === 'yes') {
          url = url.replace(/\.m3u8$/i, '.ts');
          format = 'ts';
        }
      }
    }
    const s: Stream = { url, format, live: live && !catchup };
    if (row.headers) {
      const h: Record<string, string> = {};
      for (const k of Object.keys(row.headers)) h[k] = unseal(row.headers[k]!, vals);
      s.headers = h;
    }
    return s;
  }

  async function setGuide(url: string): Promise<void> {
    const s = Object.assign({}, await saved());
    if (url) s.epg = url;
    else delete s.epg;
    await secretSet(id, s);
    forget(id, 'saved');
  }

  return listSource(entry, { plan: PLAN, lists, stream, setGuide, limited: true });
}
