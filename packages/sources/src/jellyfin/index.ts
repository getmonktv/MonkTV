// Jellyfin: one sign-in (only the token is stored, never the password), then a server-side search per title in the
// user's film or series libraries, verified here by provider id, else by exact title and year. Streams are the original
// file only (static=true): DVD and Blu-ray folders are left out because the server starts ffmpeg for them anyway. No
// live TV: the server's tuner would hold a second upstream connection.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle } from '@monktv/player/types';
import { platform } from '@monktv/platform';
import { getJson } from '../core/http';
import type { GetOptions } from '../core/http';
import { comparable, formatOfExt, matchRule, wanted } from '../core/match';
import type { Claim, Probed } from '../core/registry';
import { memo, secretGet, secretSet } from '../core/store';
import { brand, parseUrl } from '../core/url';
import { SourceError } from '../types';
import type { Candidate, Source, SourceEntry, TitleQuery } from '../types';

interface Saved {
  base: string;
  token: string;
  userId: string;
  deviceId: string;
}
type J = Record<string, unknown>;

const VERSION = '0.1.0';
const MAX_SERIES = 3;
const enc = encodeURIComponent;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const list = (v: unknown): J[] => (Array.isArray(obj(v).Items) ? (obj(v).Items as unknown[]).map(obj) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);

/** `MediaBrowser Client="…", Device="…", DeviceId="…", Version="…"[, Token="…"]`. */
const authorization = (deviceId: string, token?: string): string =>
  `MediaBrowser Client="MonkTV", Device="${enc(platform.name)}", DeviceId="${enc(deviceId)}", Version="${VERSION}"${token ? `, Token="${enc(token)}"` : ''}`;

/** The item's own file can be sent as it is: not a disc folder, a virtual item or a placeholder. */
const playable = (o: J): boolean =>
  o.VideoType !== 'Dvd' && o.VideoType !== 'BluRay' && o.LocationType !== 'Virtual' && o.IsPlaceHolder !== true;

/** One container name, or FFmpeg's ISO media family ("mov,mp4,m4a,3gp,3g2,mj2"), which players open as MP4. */
const formatOf = (o: J): Format => {
  const c = (str(o.Container) || '').toLowerCase();
  if (c.indexOf(',') < 0) return formatOfExt(c);
  return c.split(',').indexOf('mp4') >= 0 ? 'mp4' : 'other';
};

/** The external text subtitle files of a media source. Embedded ones are left out: the engines list them already, and
 *  extracting them starts ffmpeg on the server. The URL carries the token (a subtitle request has no headers): it is a
 *  secret like an add-on's URL, fetched with credentials omitted and never logged. */
function subtitlesOf(s: Saved, item: string, msid: string, source: J): Subtitle[] {
  const out: Subtitle[] = [];
  for (const x of (Array.isArray(source.MediaStreams) ? source.MediaStreams : []).map(obj)) {
    if (x.Type !== 'Subtitle' || x.IsExternal !== true || x.IsTextSubtitleStream !== true) continue;
    const codec = (str(x.Codec) || '').toLowerCase();
    // SubRip as it is; anything else (vtt, ass, ssa) as WebVTT, converted by the server.
    const format: Subtitle['format'] = codec === 'srt' || codec === 'subrip' ? 'srt' : 'vtt';
    const language = str(x.Language);
    out.push({
      url: `${s.base}/Videos/${enc(item)}/${enc(msid)}/Subtitles/${num(x.Index)}/0/Stream.${format}?ApiKey=${enc(s.token)}`,
      label: str(x.DisplayTitle) || str(x.Title) || '',
      format,
      ...(language ? { language } : {}),
    });
  }
  return out;
}

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const base = claim.data.base!;
  let info: J;
  try {
    // Anonymous: nothing of the user goes to a server that is not Jellyfin.
    info = obj(await getJson(`${base}/System/Info/Public`, { signal, force: true, timeout: 15_000 }));
  } catch (e) {
    if (e instanceof SourceError && (e.reason === 'auth' || e.reason === 'not-a-source'))
      throw new SourceError('not-a-source', 'This is not a Jellyfin server.');
    throw e;
  }
  if (!str(info.Id) || (str(info.ProductName) && !/jellyfin/i.test(str(info.ProductName)!)))
    throw new SourceError('not-a-source', 'This is not a Jellyfin server.');
  let rnd = '';
  while (rnd.length < 16) rnd += Math.floor(Math.random() * 36).toString(36);
  const deviceId = `monktv-${rnd}`;
  const j = obj(
    await getJson(`${base}/Users/AuthenticateByName`, {
      signal,
      force: true,
      timeout: 15_000,
      preflight: true,
      headers: { Authorization: authorization(deviceId) },
      body: JSON.stringify({ Username: claim.data.user, Pw: claim.data.pass || '' }),
    }),
  );
  const token = str(j.AccessToken),
    userId = str(obj(j.User).Id);
  if (!token || !userId) throw new SourceError('not-a-source', 'The server did not sign in as Jellyfin does.');
  const saved: Saved = { base, token, userId, deviceId };
  const u = parseUrl(base);
  return { name: str(info.ServerName) || (u && brand(u.host)) || 'Jellyfin', save: (id) => secretSet(id, saved) };
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const saved = async (): Promise<Saved> => {
    const s = await memo(id, 'saved', () => secretGet<Saved>(id));
    if (!s) throw new SourceError('auth', 'This server has no sign-in stored. Add it again.');
    return s;
  };

  /** Authorised GET: the header where one can be sent, else ApiKey in the query (a simple GET needs no preflight). */
  async function api(path: string, signal: AbortSignal): Promise<unknown> {
    const s = await saved();
    let url = s.base + path;
    const o: GetOptions = { signal, scope: id, timeout: 15_000 };
    if (platform.webSecurity) url += `${path.indexOf('?') < 0 ? '?' : '&'}ApiKey=${enc(s.token)}`;
    else o.headers = { Authorization: authorization(s.deviceId, s.token) };
    return getJson(url, o);
  }

  /** Items of this type whose name the server finds for one of the titles, in the libraries that can hold them. */
  async function search(q: TitleQuery, signal: AbortSignal): Promise<J[]> {
    const s = await saved();
    const views = await memo(id, 'views', async () => list(await api(`/UserViews?userId=${enc(s.userId)}`, signal)));
    const want = q.type === 'movie' ? 'movies' : 'tvshows';
    const libs = views.filter((v) => {
      const t = (str(v.CollectionType) || '').toLowerCase();
      return !t || t === want || t === 'mixed';
    });
    const titles: string[] = [];
    for (const t of q.titles) if (t.trim() && titles.indexOf(t.trim()) < 0 && titles.length < 2) titles.push(t.trim());
    const found = new Map<string, J>();
    for (const lib of libs) {
      for (const t of titles) {
        const items = list(
          await api(
            `/Items?userId=${enc(s.userId)}&ParentId=${enc(String(lib.Id))}&Recursive=true` +
              `&IncludeItemTypes=${q.type === 'movie' ? 'Movie' : 'Series'}&searchTerm=${enc(t)}&Fields=ProviderIds,MediaSources` +
              '&SortBy=DateCreated,SortName&SortOrder=Ascending&EnableUserData=false&EnableImages=false&Limit=100',
            signal,
          ),
        );
        for (const o of items) {
          const k = str(o.Id);
          if (k && !found.has(k)) found.set(k, o);
        }
      }
    }
    return Array.from(found.values());
  }

  /** 'sure' on an equal provider id (unless the years are far apart), else the shared title rule. */
  function rule(q: TitleQuery, o: J): 'sure' | 'possible' | undefined {
    const w = wanted(q),
      p = obj(o.ProviderIds),
      tmdb = Number(str(p.Tmdb)) || 0,
      year = num(o.ProductionYear);
    if ((w.tmdb && tmdb === w.tmdb) || (q.imdb && str(p.Imdb) === q.imdb))
      return w.year && year && Math.abs(w.year - year) > 1 ? 'possible' : 'sure';
    return matchRule(w, { tmdb, title: comparable(str(o.Name) || '').title, year });
  }

  const candidate = (o: J, label: string, sure: boolean, group?: string): Candidate => {
    const format = formatOf(o);
    const c: Candidate = { key: `${String(o.Id)}.${format}`, label, format, sure };
    const ms = Array.isArray(o.MediaSources) ? obj(o.MediaSources[0]) : {};
    const v = (Array.isArray(ms.MediaStreams) ? ms.MediaStreams : []).map(obj).filter((x) => x.Type === 'Video')[0];
    const tags: string[] = [];
    const h = v ? num(v.Height) : 0;
    if (h) tags.push(h >= 1600 ? '4K' : h >= 900 ? '1080p' : h >= 600 ? '720p' : 'SD');
    if (v && /HDR|DOVI/i.test(String(v.VideoRangeType || v.VideoRange || ''))) tags.push('HDR');
    if (v && str(v.Codec)) tags.push(str(v.Codec)!.toUpperCase());
    if (num(ms.Size)) tags.push(`${(num(ms.Size) / 1e9).toFixed(1)} GB`);
    if (tags.length) c.tags = tags;
    if (group) c.group = group;
    return c;
  };

  return {
    entry,
    async find(q, signal) {
      if (q.type === 'series' && (typeof q.season !== 'number' || !q.episode)) return [];
      const hits: Array<{ o: J; sure: boolean }> = [];
      for (const o of await search(q, signal)) {
        const r = rule(q, o);
        if (r && (q.type === 'series' || playable(o))) hits.push({ o, sure: r === 'sure' });
      }
      hits.sort((a, b) => Number(b.sure) - Number(a.sure));
      if (q.type === 'movie')
        return hits.map((h) =>
          candidate(h.o, `${str(h.o.Name)}${num(h.o.ProductionYear) ? ` (${num(h.o.ProductionYear)})` : ''}`, h.sure),
        );
      const s = await saved();
      const out: Candidate[] = [];
      for (const h of hits.slice(0, MAX_SERIES)) {
        const sid = String(h.o.Id);
        const eps = list(
          await api(
            `/Shows/${enc(sid)}/Episodes?userId=${enc(s.userId)}&season=${q.season}&Fields=MediaSources&EnableUserData=false&EnableImages=false`,
            signal,
          ),
        );
        for (const e of eps) {
          if (num(e.ParentIndexNumber) !== q.season || num(e.IndexNumber) !== q.episode || !playable(e)) continue;
          out.push(candidate(e, `${str(h.o.Name)} S${q.season}E${q.episode}`, h.sure, sid));
        }
      }
      return out;
    },
    /** The server's films or series of those names (items, never a stream). */
    async lookup(q, signal) {
      return (await search(q, signal)).some((o) => {
        const r = rule(q, o);
        return !!r && (q.type === 'series' || playable(o));
      });
    },
    /** One API call (the item, not a stream) for its first media source and that source's subtitle files. */
    async stream(key, signal, catchup) {
      const m = /^([A-Za-z0-9-]{1,64})\.(hls|ts|mp4|mkv|other)$/.exec(key);
      if (!m || catchup) throw new StreamError('not-found', 'This item is not on this server.');
      const s = await saved();
      const item = m[1]!;
      let info: J;
      try {
        info = obj(await api(`/Items/${enc(item)}?userId=${enc(s.userId)}&Fields=MediaSources`, signal));
      } catch (e) {
        if (e instanceof SourceError && e.reason === 'auth') throw new StreamError('refused', e.message);
        if (e instanceof SourceError && e.reason === 'not-a-source')
          throw new StreamError('not-found', 'This item is no longer on this server.');
        throw e;
      }
      const first = Array.isArray(info.MediaSources) ? obj(info.MediaSources[0]) : {};
      const msid = str(first.Id) || item;
      const out: Stream = {
        url: `${s.base}/Videos/${enc(item)}/stream?static=true&mediaSourceId=${enc(msid)}`,
        format: m[2] as Format,
        live: false,
      };
      if (platform.webSecurity) out.url += `&ApiKey=${enc(s.token)}`;
      else out.headers = { Authorization: authorization(s.deviceId, s.token) };
      const subs = subtitlesOf(s, item, msid, first);
      if (subs.length) out.subtitles = subs;
      return out;
    },
  };
}
