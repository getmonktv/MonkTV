// A Plex server: found through the user's account (account.ts), which also knows where it is now, so a server that moves
// or a phone that leaves home finds it again. Titles are searched on the server, verified here by provider id, else by
// exact title and year. Streams are the original files only: nothing is transcoded, and a film split in several files is
// left out. No live TV: the server's tuner would hold a second upstream connection.
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle } from '@monktv/player/types';
import { platform } from '@monktv/platform';
import { getJson } from '../core/http';
import { formatOfExt, itemRule, wanted } from '../core/match';
import { best, described, fromMediaSource, fromText } from '../core/media';
import type { Claim, Probed } from '../core/registry';
import { forget, memo, saved, secretSet } from '../core/store';
import { obj } from '../core/util';
import type { J } from '../core/util';
import { SourceError } from '../types';
import type { Candidate, SavedInput, Source, SourceEntry, TitleQuery } from '../types';
import { servers } from './account';

interface Saved {
  /** The account's token and the id it was given to: where the server is, asked again when it does not answer. */
  account: string;
  client: string;
  /** The server's id. */
  server: string;
  /** Where it last answered, and its token. */
  base: string;
  token: string;
}

/** How long an address may take to say it is the server. */
const ANSWER_MS = 3000;
const API_MS = 8000;
const MAX_SERIES = 3;
const enc = encodeURIComponent;
const list = (v: unknown): J[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const num = (v: unknown): number => (typeof v === 'number' && isFinite(v) ? v : 0);
const JSON_ONLY = { Accept: 'application/json' };

/** `url` with the server's token: the header where one can be sent, else the query (a stream's requests carry no headers
 *  on web, and a server answers another site's page only when its token is in the link). */
const authorized = (s: { token: string }, url: string): { url: string; headers?: Record<string, string> } =>
  platform.webSecurity
    ? { url: `${url}${url.indexOf('?') < 0 ? '?' : '&'}X-Plex-Token=${enc(s.token)}` }
    : { url, headers: { 'X-Plex-Token': s.token } };

/** `Accept` is no reason for a preflight; it asks for JSON instead of XML. */
async function container(s: { base: string; token: string }, path: string, o: Parameters<typeof getJson>[1]) {
  const { url, headers } = authorized(s, s.base + path);
  return obj(obj(await getJson(url, { ...o, preflight: true, headers: { ...JSON_ONLY, ...headers } })).MediaContainer);
}

/** Whether `base` is this server. A plain address could be anyone's on another network, so it is asked its id without
 *  the token; a secure one proves its name before anything is sent. */
async function answers(base: string, server: string, token: string, signal: AbortSignal): Promise<boolean> {
  const o = { signal, force: true, timeout: ANSWER_MS };
  try {
    const who = /^https:/i.test(base)
      ? await container({ base, token }, '/identity', o)
      : obj(obj(await getJson(`${base}/identity`, { ...o, preflight: true, headers: JSON_ONLY })).MediaContainer);
    return who.machineIdentifier === server;
  } catch (_e) {
    return false;
  }
}

/** The server as the account knows it now, at the best address that answers (all are asked at once). */
async function locate(s: Pick<Saved, 'account' | 'client' | 'server'>, signal: AbortSignal) {
  const server = (await servers(s.client, s.account, signal)).find((x) => x.id === s.server);
  if (!server) throw new SourceError('auth', 'This account no longer opens that server.');
  const asked = server.bases.map((base) => answers(base, server.id, server.token, signal));
  for (const [i, base] of server.bases.entries())
    if (await asked[i]) return { name: server.name, saved: { ...s, base, token: server.token } satisfies Saved };
  throw new SourceError('unreachable', 'The server did not answer at any of its addresses.');
}

export async function probe({ data }: Claim, signal: AbortSignal): Promise<Probed> {
  const { name, saved: found } = await locate(
    { account: data.token!, client: data.client!, server: data.server! },
    signal,
  );
  return { name, key: found.server, save: (id) => secretSet(id, found) };
}

/** Nothing to show or copy: the sign-in is on Plex's own page. */
export const input = async (_id: string): Promise<SavedInput> => ({ url: '' });

/** A version of a film or an episode that is one file. */
const wholeFile = (media: J): J | undefined => {
  const parts = list(media.Part);
  return parts.length === 1 && str(parts[0]!.key) ? parts[0] : undefined;
};

/** A version and its file, in the form of a Jellyfin media source (core/media fromMediaSource). */
function mediaSource(media: J, part: J): J {
  const streams = list(part.Stream);
  const of = (type: number): J[] => streams.filter((x) => x.streamType === type);
  const range = (v: J): string =>
    v.DOVIPresent === true ? 'dovi' : v.colorTrc === 'smpte2084' ? 'hdr10' : v.colorTrc === 'arib-std-b67' ? 'hlg' : '';
  const languages = (x: J): { Language?: string } => {
    const l = str(x.languageCode);
    return l ? { Language: l } : {};
  };
  return {
    Container: str(part.container) ?? media.container,
    Size: part.size,
    Bitrate: num(media.bitrate) * 1000,
    MediaStreams: [
      {
        Type: 'Video',
        Width: media.width,
        Height: media.height,
        Codec: media.videoCodec,
        VideoRangeType: range(obj(of(1)[0])),
      },
      ...(of(2).length
        ? of(2).map((a) => ({
            Type: 'Audio',
            Codec: a.codec,
            Profile: a.profile,
            DisplayTitle: a.extendedDisplayTitle,
            Channels: a.channels,
            IsDefault: a.default === true,
            ...languages(a),
          }))
        : [{ Type: 'Audio', Codec: media.audioCodec, Profile: media.audioProfile, Channels: media.audioChannels }]),
      ...of(3).map((x) => ({ Type: 'Subtitle', ...languages(x) })),
    ],
  };
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const signIn = (): Promise<Saved> => saved(id, 'auth', 'This server has no sign-in stored. Sign in again.');

  /** Finds the server again and keeps where it is. One search for whoever asks meanwhile, whichever of them leaves. */
  const relocate = (): Promise<Saved> =>
    memo(id, 'locate', undefined, async () => {
      try {
        const next = (await locate(await signIn(), new AbortController().signal)).saved;
        await secretSet(id, next);
        forget(id, 'saved');
        return next;
      } finally {
        forget(id, 'locate');
      }
    });

  /** The server where it was, if it still answers there: asked once per run, before anything waits for it. */
  const here = (): Promise<Saved> =>
    memo(id, 'here', undefined, async () => {
      const s = await signIn();
      return (await answers(s.base, s.server, s.token, new AbortController().signal)) ? s : relocate();
    });

  async function api(path: string, signal: AbortSignal): Promise<J> {
    const s = await here();
    const o = { signal, scope: id, timeout: API_MS };
    try {
      return await container(s, path, o);
    } catch (e) {
      if (signal.aborted || !(e instanceof SourceError) || (e.reason !== 'unreachable' && e.reason !== 'auth')) throw e;
      // The device changed network, or the server its address or token.
      forget(id, 'here');
      const next = await relocate();
      if (next.base === s.base && next.token === s.token) throw e;
      return container(next, path, { ...o, force: true });
    }
  }

  const items = async (path: string, signal: AbortSignal): Promise<J[]> => list((await api(path, signal)).Metadata);

  /** The films or series whose name the server finds for the title, with the library each is in, verified. */
  async function hits(q: TitleQuery, signal: AbortSignal): Promise<Array<{ o: J; lib: string; sure: boolean }>> {
    const libs = await memo(id, 'libraries', signal, async () =>
      list((await api('/library/sections', signal)).Directory),
    );
    const titles: string[] = [];
    for (const t of q.titles) if (t.trim() && titles.indexOf(t.trim()) < 0 && titles.length < 2) titles.push(t.trim());
    const w = wanted(q);
    const out = new Map<string, { o: J; lib: string; sure: boolean }>();
    for (const lib of libs.filter((l) => l.type === (q.type === 'movie' ? 'movie' : 'show')))
      for (const t of titles)
        for (const o of await items(
          `/library/sections/${enc(String(lib.key))}/all?title=${enc(t)}&includeGuids=1&X-Plex-Container-Start=0&X-Plex-Container-Size=100`,
          signal,
        )) {
          const key = str(o.ratingKey);
          if (!key || out.has(key)) continue;
          const guid = (service: string): string | undefined => {
            for (const g of list(o.Guid))
              if (str(g.id)?.indexOf(`${service}://`) === 0) return str(g.id)!.slice(service.length + 3);
            return undefined;
          };
          const r = itemRule(q, w, {
            tmdb: Number(guid('tmdb')) || 0,
            imdb: guid('imdb'),
            names: [str(o.title), str(o.originalTitle)],
            year: num(o.year),
          });
          if (r) out.set(key, { o, lib: String(lib.key), sure: r === 'sure' });
        }
    return Array.from(out.values());
  }

  /** Every version of these films or episodes, with what the server knows of each file (one request for all). */
  async function versions(
    found: ReadonlyArray<{ key: string; label: string; sure: boolean; group?: string }>,
    signal: AbortSignal,
  ): Promise<Candidate[]> {
    if (!found.length) return [];
    const out: Candidate[] = [];
    for (const o of await items(`/library/metadata/${found.map((f) => enc(f.key)).join(',')}`, signal)) {
      const f = found.find((x) => x.key === str(o.ratingKey));
      if (!f) continue;
      for (const media of list(o.Media)) {
        const part = wholeFile(media);
        if (!part) continue;
        const format = formatOfExt((str(part.container) ?? str(media.container) ?? '').toLowerCase());
        const c: Candidate = { key: `${f.key}-${num(media.id)}.${format}`, label: f.label, format, sure: f.sure };
        if (f.group) c.group = f.group;
        const file = str(part.file)?.split(/[\\/]/).pop() ?? '';
        out.push(described(c, fromText(file), fromMediaSource(mediaSource(media, part))));
      }
    }
    return best(out);
  }

  /** The text subtitle files beside the video. Those inside it are the player's to list. */
  function subtitlesOf(s: Saved, part: J): Subtitle[] {
    const out: Subtitle[] = [];
    for (const x of list(part.Stream)) {
      const codec = str(x.codec)?.toLowerCase();
      const format =
        codec === 'srt' || codec === 'subrip' ? 'srt' : codec === 'vtt' || codec === 'webvtt' ? 'vtt' : undefined;
      if (x.streamType !== 3 || !str(x.key) || !format) continue;
      const language = str(x.languageCode);
      out.push({
        // A subtitle request has no headers: the token is in the link, a secret like an add-on's.
        url: `${s.base}${str(x.key)}?X-Plex-Token=${enc(s.token)}`,
        label: str(x.title) ?? str(x.displayTitle) ?? '',
        format,
        ...(language ? { language } : {}),
      });
    }
    return out;
  }

  return {
    entry,
    async find(q, signal) {
      if (q.type === 'series' && (typeof q.season !== 'number' || !q.episode)) return [];
      const found = (await hits(q, signal)).sort((a, b) => Number(b.sure) - Number(a.sure));
      if (q.type === 'movie')
        return versions(
          found.map(({ o, sure }) => ({
            key: str(o.ratingKey)!,
            label: `${str(o.title)}${num(o.year) ? ` (${num(o.year)})` : ''}`,
            sure,
          })),
          signal,
        );
      const episodes: Array<{ key: string; label: string; sure: boolean; group: string }> = [];
      for (const { o, lib, sure } of found.slice(0, MAX_SERIES)) {
        const show = str(o.ratingKey)!;
        // type=4: episodes.
        const path = `/library/sections/${enc(lib)}/all?type=4&show.id=${enc(show)}&season.index=${q.season}&episode.index=${q.episode}`;
        for (const e of await items(path, signal))
          if (num(e.parentIndex) === q.season && num(e.index) === q.episode && str(e.ratingKey))
            episodes.push({
              key: str(e.ratingKey)!,
              label: `${str(o.title)} S${q.season}E${q.episode}`,
              sure,
              group: show,
            });
      }
      return versions(episodes, signal);
    },
    /** The server's films or series of those names (items, never a stream). */
    async lookup(q, signal) {
      return (await hits(q, signal)).length > 0;
    },
    /** One API call (the item, not a stream) for the version's file and the subtitle files beside it. */
    async stream(key, signal, opts) {
      const m = /^(\d{1,20})-(\d{1,20})\.(hls|ts|mp4|mkv|other)$/.exec(key);
      if (!m || opts?.catchup) throw new StreamError('not-found', 'This item is not on this server.');
      let media: J | undefined;
      try {
        const [item] = await items(`/library/metadata/${m[1]}`, signal);
        media = list(obj(item).Media).find((x) => String(x.id) === m[2]);
      } catch (e) {
        if (!(e instanceof SourceError) || e.reason !== 'not-a-source') throw e;
      }
      const part = media && wholeFile(media);
      if (!part) throw new StreamError('not-found', 'This item is no longer on this server.');
      // Where the item was just found: `api` may have moved it.
      const s = await here();
      const subtitles = subtitlesOf(s, part);
      return {
        ...authorized(s, s.base + str(part.key)!),
        format: m[3] as Format,
        live: false,
        ...(subtitles.length ? { subtitles } : {}),
      } satisfies Stream;
    },
  };
}
