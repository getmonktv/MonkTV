// Jellyfin and Emby (the server says which it is; Emby kept the older paths): one sign-in (only the token is stored,
// never the password), then a server-side search per title in the
// user's film or series libraries, verified here by provider id, else by exact title and year. Streams are the original
// file only (static=true): DVD and Blu-ray folders are left out because the server starts ffmpeg for them anyway. No
// live TV: the server's tuner would hold a second upstream connection.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle } from '@monktv/player/types';
import { platform } from '@monktv/platform';
import { getJson } from '../core/http';
import { formatOfExt, itemRule, wanted } from '../core/match';
import { best, described, fromMediaSource, fromText } from '../core/media';
import type { Claim, Probed } from '../core/registry';
import { memo, saved, secretSet } from '../core/store';
import { brand } from '../core/url';
import { obj, randomId } from '../core/util';
import type { J } from '../core/util';
import { SourceError } from '../types';
import type { Candidate, SavedInput, Source, SourceEntry, TitleQuery } from '../types';

interface Saved {
  base: string;
  token: string;
  userId: string;
  deviceId: string;
  /** The name signed in with (absent in sources added before 0.4.2). The password is never kept: the token is. */
  user?: string;
  /** An Emby server: other paths, and `api_key` in links. */
  emby?: true;
}

const VERSION = '0.8.0';
const MAX_SERIES = 3;
const enc = encodeURIComponent;
const list = (v: unknown): J[] => (Array.isArray(obj(v).Items) ? (obj(v).Items as unknown[]).map(obj) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);

/** `MediaBrowser Client="…", Device="…", DeviceId="…", Version="…"[, Token="…"]`. */
const authorization = (deviceId: string, token?: string): string =>
  `MediaBrowser Client="MonkTV", Device="${enc(platform.name)}", DeviceId="${enc(deviceId)}", Version="${VERSION}"${token ? `, Token="${enc(token)}"` : ''}`;

/** The item's own file can be sent as it is: not a disc folder (Emby says it as the container), a virtual item or a
 *  placeholder. */
const playable = (o: J): boolean =>
  o.VideoType !== 'Dvd' &&
  o.VideoType !== 'BluRay' &&
  !/^(dvd|bluray)/i.test(str(o.Container) ?? '') &&
  o.LocationType !== 'Virtual' &&
  o.IsPlaceHolder !== true;

/** The token as a link carries it. */
const keyOf = (s: Saved): string => `${s.emby ? 'api_key' : 'ApiKey'}=${enc(s.token)}`;

/** `url` with the sign-in: the header where one can be sent, else the token in the query (a simple GET needs no
 *  preflight, and a stream's requests carry no headers on web). */
const authorized = (s: Saved, url: string): { url: string; headers?: Record<string, string> } =>
  platform.webSecurity
    ? { url: `${url}${url.indexOf('?') < 0 ? '?' : '&'}${keyOf(s)}` }
    : { url, headers: { Authorization: authorization(s.deviceId, s.token) } };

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
      url: `${s.base}/Videos/${enc(item)}/${enc(msid)}/Subtitles/${num(x.Index)}/0/Stream.${format}?${keyOf(s)}`,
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
    // Anonymous: nothing of the user goes to a server that is neither.
    info = obj(await getJson(`${base}/System/Info/Public`, { signal, force: true, timeout: 15_000 }));
  } catch (e) {
    if (e instanceof SourceError && (e.reason === 'auth' || e.reason === 'not-a-source'))
      throw new SourceError('not-a-source', 'This is not a Jellyfin or Emby server.');
    throw e;
  }
  const product = str(info.ProductName);
  if (!str(info.Id) || (product && !/jellyfin/i.test(product)))
    throw new SourceError('not-a-source', 'This is not a Jellyfin or Emby server.');
  // Only Jellyfin names its product.
  const emby = !product;
  const deviceId = randomId('monktv-', 16);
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
  if (!token || !userId) throw new SourceError('not-a-source', 'The server gave no sign-in.');
  const saved: Saved = { base, token, userId, deviceId, user: claim.data.user, ...(emby ? { emby } : {}) };
  const kind = emby ? 'emby' : 'jellyfin';
  return {
    kind,
    name: str(info.ServerName) || brand(base) || (emby ? 'Emby' : 'Jellyfin'),
    save: (id) => secretSet(id, saved),
  };
}

const signInOf = (id: string): Promise<Saved> => saved(id, 'auth', 'This server has no sign-in stored. Add it again.');

export async function input(id: string): Promise<SavedInput> {
  const { base, user } = await signInOf(id);
  return { url: base, ...(user ? { user } : {}) };
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const signIn = (): Promise<Saved> => signInOf(id);

  async function api(path: string, signal: AbortSignal): Promise<unknown> {
    const s = await signIn();
    const { url, headers } = authorized(s, s.base + path);
    return getJson(url, { signal, scope: id, timeout: 15_000, headers });
  }

  /** Items of this type whose name the server finds for one of the titles, in the libraries that can hold them. */
  async function search(q: TitleQuery, signal: AbortSignal): Promise<J[]> {
    const s = await signIn();
    const views = await memo(id, 'views', signal, async () =>
      list(await api(s.emby ? `/Users/${enc(s.userId)}/Views` : `/UserViews?userId=${enc(s.userId)}`, signal)),
    );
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
              `&IncludeItemTypes=${q.type === 'movie' ? 'Movie' : 'Series'}&searchTerm=${enc(t)}&Fields=ProviderIds,MediaSources${s.emby ? ',ProductionYear' : ''}` +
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

  /** Items that match the title (rule), a film only when its own file can be sent. */
  async function hits(q: TitleQuery, signal: AbortSignal): Promise<Array<{ o: J; sure: boolean }>> {
    const out: Array<{ o: J; sure: boolean }> = [];
    const w = wanted(q);
    for (const o of await search(q, signal)) {
      const p = obj(o.ProviderIds);
      const r = itemRule(q, w, {
        tmdb: Number(str(p.Tmdb)) || 0,
        imdb: str(p.Imdb),
        names: [str(o.Name)],
        year: num(o.ProductionYear),
      });
      if (r && (q.type === 'series' || playable(o))) out.push({ o, sure: r === 'sure' });
    }
    return out;
  }

  /** The item's first media source (the one stream() sends) says what it is; its file name fills the gaps. */
  const candidate = (o: J, label: string, sure: boolean, group?: string): Candidate => {
    const format = formatOf(o);
    const c: Candidate = { key: `${String(o.Id)}.${format}`, label, format, sure };
    if (group) c.group = group;
    const ms = Array.isArray(o.MediaSources) ? obj(o.MediaSources[0]) : {};
    return described(c, fromText(str(ms.Name) || str(ms.Path)?.split(/[\\/]/).pop() || ''), fromMediaSource(ms));
  };

  return {
    entry,
    async find(q, signal) {
      if (q.type === 'series' && (typeof q.season !== 'number' || !q.episode)) return [];
      const found = (await hits(q, signal)).sort((a, b) => Number(b.sure) - Number(a.sure));
      if (q.type === 'movie')
        return best(
          found.map((h) =>
            candidate(h.o, `${str(h.o.Name)}${num(h.o.ProductionYear) ? ` (${num(h.o.ProductionYear)})` : ''}`, h.sure),
          ),
        );
      const s = await signIn();
      const out: Candidate[] = [];
      for (const h of found.slice(0, MAX_SERIES)) {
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
      return best(out);
    },
    /** The server's films or series of those names (items, never a stream). */
    async lookup(q, signal) {
      return (await hits(q, signal)).length > 0;
    },
    /** One API call (the item, not a stream) for its first media source and that source's subtitle files. */
    async stream(key, signal, opts) {
      const m = /^([A-Za-z0-9-]{1,64})\.(hls|ts|mp4|mkv|other)$/.exec(key);
      if (!m || opts?.catchup) throw new StreamError('not-found', 'This item is not on this server.');
      const item = m[1]!;
      let s: Saved, info: J;
      try {
        s = await signIn();
        info = obj(
          await api(
            s.emby
              ? `/Users/${enc(s.userId)}/Items/${enc(item)}?Fields=MediaSources`
              : `/Items/${enc(item)}?userId=${enc(s.userId)}&Fields=MediaSources`,
            signal,
          ),
        );
      } catch (e) {
        // The item is gone; anything else as every kind says it (openSource).
        if (e instanceof SourceError && e.reason === 'not-a-source')
          throw new StreamError('not-found', 'This item is no longer on this server.');
        throw e;
      }
      const first = Array.isArray(info.MediaSources) ? obj(info.MediaSources[0]) : {};
      const msid = str(first.Id) || item;
      const out: Stream = {
        ...authorized(s, `${s.base}/Videos/${enc(item)}/stream?static=true&mediaSourceId=${enc(msid)}`),
        format: m[2] as Format,
        live: false,
      };
      const subs = subtitlesOf(s, item, msid, first);
      if (subs.length) out.subtitles = subs;
      return out;
    },
  };
}
