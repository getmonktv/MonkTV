// Torrents from Stremio add-ons, played through the user's own TorrServer (a program on this device or one at home
// that turns a torrent into an http video). Off until the user gives its address.
import { StreamError } from '@monktv/player/types';
import type { Stream } from '@monktv/player/types';
import { get, readAll } from '../core/http';
import { formatOfExt } from '../core/match';
import { obj } from '../core/util';
import { SourceError } from '../types';
import type { J } from '../core/util';

/** The TorrServer address the app set ('' when torrents are off). */
let address = '';

/** The user's TorrServer: `http://192.168.1.10:8090`, or a bare host. '' turns torrents off. */
export function setTorrServer(value: string): void {
  const v = value.trim().replace(/\/+$/, '');
  address = !v ? '' : /^https?:\/\//i.test(v) ? v : `http://${v}`;
}

export const torrentsOn = (): boolean => address !== '';

/** What a torrent row points to: the link TorrServer takes, and which file of it plays. */
export interface Torrent {
  link: string;
  /** The add-on's file index (fileIdx), when it names one. */
  file?: number;
}

const HASH_RE = /^(?:urn:btih:|btih:)?([0-9a-f]{40}|[a-z2-7]{32})$/i;
const VIDEO_RE = /\.(mkv|mp4|m4v|avi|mov|wmv|ts|m2ts|webm|mpg|mpeg|flv)$/i;
const NOT_THE_FILM_RE = /\b(sample|trailer|preview)\b/i;

/** The torrent a stream row offers: an infoHash, a magnet or bare hash in its url, or a .torrent file's link. */
export function torrentOf(o: J): Torrent | undefined {
  const file = typeof o.fileIdx === 'number' && o.fileIdx >= 0 ? o.fileIdx : undefined;
  const url = typeof o.url === 'string' ? o.url.trim() : '';
  if (/^magnet:\?/i.test(url)) return { link: url, ...(file !== undefined ? { file } : {}) };
  if (/^https?:\/\/[^\s]+\.torrent(?:[?#]|$)/i.test(url)) return { link: url, ...(file !== undefined ? { file } : {}) };
  const hash = HASH_RE.exec(typeof o.infoHash === 'string' ? o.infoHash : url)?.[1];
  if (!hash) return undefined;
  const hints = obj(o.behaviorHints);
  const name = typeof hints.filename === 'string' ? hints.filename : 'video';
  const trackers = (Array.isArray(o.sources) ? o.sources : [])
    .filter((s): s is string => typeof s === 'string')
    .map((s) => s.replace(/^tracker:/, ''))
    .filter((s) => /^(https?|udp):\/\//i.test(s));
  const link =
    `magnet:?xt=urn:btih:${hash}&dn=${encodeURIComponent(name)}` +
    trackers.map((t) => `&tr=${encodeURIComponent(t)}`).join('');
  return { link, ...(file !== undefined ? { file } : {}) };
}

/** The files of TorrServer's m3u answer, in order. */
function filesOf(m3u: string): Array<{ name: string; url: string }> {
  const out: Array<{ name: string; url: string }> = [];
  let name = '';
  for (const line of m3u.split(/\r?\n/)) {
    const l = line.trim();
    if (l.startsWith('#EXTINF')) name = l.slice(l.indexOf(',') + 1).trim();
    else if (/^https?:\/\//i.test(l)) {
      out.push({ name, url: l });
      name = '';
    }
  }
  return out;
}

/** The file to play: the one the add-on named, else the first video that is not a sample. */
function pick(files: Array<{ name: string; url: string }>, wanted?: number) {
  if (files.length <= 1) return files[0];
  if (wanted !== undefined) {
    // TorrServer numbers a torrent's files from 1 in each link (`index=`); its list holds only the videos.
    const named = files.find((f) => new RegExp(`[?&]index=${wanted + 1}(&|$)`).test(f.url));
    if (named) return named;
  }
  return files.find((f) => VIDEO_RE.test(f.name) && !NOT_THE_FILM_RE.test(f.name)) ?? files[0];
}

/** Whether TorrServer answers at all (its /echo), to tell "not running" from "nobody shares it". */
async function answers(signal: AbortSignal): Promise<boolean> {
  try {
    const res = await get(`${address}/echo`, { signal, force: true, timeout: 3_000 });
    res.body.cancel();
    return res.status < 500;
  } catch {
    return false;
  }
}

/** The video TorrServer makes of `t`. It waits for the torrent's list of files, which takes peers: up to a minute. */
export async function playTorrent(t: Torrent, signal: AbortSignal): Promise<Stream> {
  if (!address) throw new StreamError('torrserver', 'No TorrServer is set: torrents are off.');
  let m3u: string;
  try {
    const res = await get(`${address}/stream?m3u&link=${encodeURIComponent(t.link)}`, {
      signal,
      force: true,
      timeout: 60_000,
    });
    if (!res.ok) throw new Error(`TorrServer answered ${res.status}`);
    m3u = new TextDecoder('utf-8').decode(await readAll(res.body));
  } catch (e) {
    if (signal.aborted) throw e;
    // An https page cannot reach an http TorrServer: the app says why, as for any http stream there.
    if (e instanceof SourceError && e.reason === 'blocked-here')
      throw new StreamError('unsupported', 'An https page cannot reach an http TorrServer', undefined, 'insecure');
    if (!(await answers(signal))) throw new StreamError('torrserver', 'TorrServer did not answer at its address.');
    throw new StreamError('no-peers', 'Nobody shares this torrent right now.');
  }
  const file = pick(filesOf(m3u), t.file);
  if (!file) throw new StreamError('no-peers', 'The torrent has no file to play.');
  const ext = /\.([a-z0-9]{2,4})$/i.exec(file.name)?.[1];
  const format = formatOfExt(ext);
  return { url: file.url, format: format === 'other' ? 'mkv' : format, live: false };
}
