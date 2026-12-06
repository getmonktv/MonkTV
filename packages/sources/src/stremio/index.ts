// Stremio add-ons, as ARVIO takes them: any manifest, by what it offers. `stream`: /stream/{type}/{imdb[:season:episode]}.json
// for the title being opened (only http(s) streams: no torrents, YouTube or external apps); `subtitles`: the files for
// it, offered to the player next to any source's video; `catalog`: lists of IMDb titles (Home rows). A manifest that
// needs a configuration is kept switched off. Built-in add-ons (BUILTIN) have no stored link: the app always lists
// them, the user can switch them off but not remove them. The manifest URL can hold the user's keys: it lives in the secret store,
// requests use no cache and no Referer, and keys are built from the stream's name, never from its URL. Answers are kept
// for the last RECENT titles per add-on; stream() asks again, because links can carry tokens that expire.
import { lru } from '@monktv/platform';
import type { Lru } from '@monktv/platform/types';
import { StreamError } from '@monktv/player/types';
import type { Format, Stream, Subtitle } from '@monktv/player/types';
import { getJson } from '../core/http';
import { formatOfExt } from '../core/match';
import type { Claim, Probed } from '../core/registry';
import { forget, memo, secretGet, secretSet } from '../core/store';
import { fnv1a } from '../core/url';
import { SourceError } from '../types';
import type { AddonCatalog, Candidate, CatalogItem, Offers, Source, SourceEntry, TitleQuery } from '../types';

/** Titles whose streams or subtitles an add-on keeps answered: Back to a title or the player's list shows them at once. */
const RECENT = 10;
const recent = new Map<string, Lru<string, true>>();
/** `memo` of a title's answer, the add-on's oldest one forgotten past RECENT. */
function memoRecent<T>(id: string, key: string, load: () => Promise<T>): Promise<T> {
  let r = recent.get(id);
  if (!r) recent.set(id, (r = lru(RECENT, { drop: (k) => forget(id, k) })));
  r.set(key, true);
  return memo(id, key, load);
}

/** Where a resource is answered: its types, and the id prefixes it knows. */
interface Res {
  types: string[];
  prefixes?: string[];
}
/** `types` and `prefixes` are the stream resource's (types [] when the add-on has none). */
interface Saved extends Res {
  url: string;
  adult?: boolean;
  subs?: Res;
  /** Its catalogs that need nothing but a page number: type and id as the add-on names them. */
  catalogs?: Array<{ type: 'movie' | 'series'; id: string; name: string }>;
  /** It must be configured before it works (behaviorHints.configurationRequired). */
  setup?: boolean;
  /** It has a configure page (behaviorHints.configurable). */
  configurable?: boolean;
}

/** The add-ons every device has (ARVIO's defaultAddons): no link stored, never removed. */
const BUILTIN: Record<string, Saved> = {
  'builtin-opensubtitles': {
    url: 'https://opensubtitles-v3.strem.io/manifest.json',
    types: [],
    subs: { types: ['movie', 'series'], prefixes: ['tt'] },
  },
};

interface Found {
  c: Candidate;
  s: Stream;
}
type J = Record<string, unknown>;

/** What an add-on gives: video when its stream resource takes films or series (ARVIO's filter). */
function offersOf(s: Saved): Offers {
  const o: Offers = { video: s.types.some((t) => t === 'movie' || t === 'series') };
  if (s.types.indexOf('movie') >= 0) o.films = true;
  if (s.types.indexOf('series') >= 0) o.series = true;
  if (s.subs && s.subs.types.length) o.subtitles = true;
  if (s.catalogs?.length) o.rows = s.catalogs.length;
  if (s.setup) o.setup = true;
  if (s.setup || s.configurable) o.configurable = true;
  return o;
}

const MAX_STREAMS = 300;
const MAX_SUBTITLES = 200;
const MAX_CATALOGS = 20;
const MAX_ITEMS = 100;
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const strings = (v: unknown): string[] | undefined =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && !!x) : undefined;

/** Where a resource is answered: its own types and prefixes (object form) or the manifest's (short form). */
function resource(m: J, name: string): Res | undefined {
  for (const r of Array.isArray(m.resources) ? m.resources : []) {
    const o = obj(r);
    if (r !== name && o.name !== name) continue;
    const prefixes = strings(r === name ? m.idPrefixes : o.idPrefixes);
    const out: Res = { types: strings(r === name ? m.types : o.types) ?? [] };
    if (prefixes && prefixes.length) out.prefixes = prefixes;
    return out;
  }
  return undefined;
}

/** The catalogs a row can show: a film or series list that needs no genre or search, only (at most) a page. */
function catalogsOf(m: J): Saved['catalogs'] {
  const out: NonNullable<Saved['catalogs']> = [];
  for (const v of Array.isArray(m.catalogs) ? m.catalogs : []) {
    const c = obj(v);
    const type = c.type === 'movie' || c.type === 'series' ? c.type : undefined;
    const id = text(c.id),
      name = text(c.name);
    const required = (Array.isArray(c.extra) ? c.extra : []).some(
      (e) => obj(e).isRequired === true && obj(e).name !== 'skip',
    );
    if (!type || !id || !name || required || (strings(c.extraRequired) ?? []).length) continue;
    out.push({ type, id, name: name.slice(0, 80) });
    if (out.length >= MAX_CATALOGS) break;
  }
  return out.length ? out : undefined;
}

/** The add-on's base URL for `path` (its query, which may hold the user's keys, kept). */
function at(url: string, path: string): string {
  const u = url.replace(/[?#].*$/, '');
  return `${u.slice(0, -'/manifest.json'.length)}/${path}${url.slice(u.length)}`;
}

/** The id an add-on answers for a film or an episode (IMDb only), if its resource takes it. */
function videoId(q: TitleQuery, r: Res | undefined): string | undefined {
  const imdb = q.imdb && /^tt\d{1,15}$/.test(q.imdb) ? q.imdb : undefined;
  if (!imdb || !r) return undefined;
  const vid =
    q.type === 'movie'
      ? imdb
      : typeof q.season === 'number' && q.episode
        ? `${imdb}:${q.season}:${q.episode}`
        : undefined;
  if (!vid || r.types.indexOf(q.type) < 0 || (r.prefixes && !r.prefixes.some((p) => vid.indexOf(p) === 0)))
    return undefined;
  return vid;
}

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const url = claim.data.url!;
  const m = obj(await getJson(url, { signal, force: true, private: true, timeout: 15_000 }));
  const name = text(m.name);
  if (!text(m.id) || !name || !Array.isArray(m.resources))
    throw new SourceError('not-a-source', 'This link is not a Stremio add-on manifest.');
  const saved: Saved = Object.assign({ url }, resource(m, 'stream') ?? { types: [] });
  const subs = resource(m, 'subtitles');
  if (subs) saved.subs = subs;
  const catalogs = resource(m, 'catalog') && catalogsOf(m);
  if (catalogs) saved.catalogs = catalogs;
  const hints = obj(m.behaviorHints);
  // An add-on for adults says so in its manifest: its streams stay hidden with the adult content.
  if (hints.adult === true) saved.adult = true;
  if (hints.configurationRequired === true) saved.setup = true;
  if (hints.configurable === true) saved.configurable = true;
  return {
    name: name.slice(0, 80),
    // One that must be configured first is kept switched off (ARVIO): the link its configure page gives replaces it.
    ...(saved.setup ? { enabled: false } : {}),
    offers: offersOf(saved),
    save: (id) => secretSet(id, saved),
  };
}

// Display chips: one per group, languages all, size last.
const CHIPS: Array<[RegExp, string, string]> = [
  [/\b(2160p|4k|uhd)\b/i, '4K', 'q'],
  [/\b1080p\b/i, '1080p', 'q'],
  [/\b720p\b/i, '720p', 'q'],
  [/\b480p\b/i, '480p', 'q'],
  [/\b(dolby ?vision|dovi|dv)\b/i, 'DV', 'dv'],
  [/\bhdr10(\+|plus)/i, 'HDR10+', 'hdr'],
  [/\bhdr(10)?\b/i, 'HDR', 'hdr'],
  [/\b(hevc|[hx]\.?265)\b/i, 'HEVC', 'v'],
  [/\b(avc|[hx]\.?264)\b/i, 'H264', 'v'],
  [/\bav1\b/i, 'AV1', 'v'],
  [/\batmos\b/i, 'ATMOS', 'a'],
  [/\btrue-?hd\b/i, 'TRUEHD', 'a'],
  [/\bdts/i, 'DTS', 'a'],
  [/\b(e-?ac-?3|ddp|dd\+)/i, 'EAC3', 'a'],
  [/\b(ac-?3|dd5\.?1)\b/i, 'AC3', 'a'],
  [/\baac\b/i, 'AAC', 'a'],
  [/\b(ita|italian)\b|🇮🇹/i, 'ITA', ''],
  [/\b(eng|english)\b|🇬🇧|🇺🇸/i, 'ENG', ''],
  [/\b(fre|french|vff)\b|🇫🇷/i, 'FRE', ''],
  [/\b(ger|german)\b|🇩🇪/i, 'GER', ''],
  [/\b(spa|spanish)\b|🇪🇸/i, 'SPA', ''],
  [/\bmulti\b/i, 'MULTI', ''],
];

export function chips(all: string, bytes?: number): string[] {
  const out: string[] = [],
    groups: string[] = [];
  for (const [re, tag, g] of CHIPS) {
    if ((g && groups.indexOf(g) >= 0) || !re.test(all)) continue;
    if (g) groups.push(g);
    out.push(tag);
  }
  const m = /(\d+(?:[.,]\d+)?)\s?(GB|GiB|MB|MiB)\b/i.exec(all);
  if (bytes) out.push(bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`);
  else if (m) out.push(`${m[1]!.replace(',', '.')} ${m[2]!.charAt(0).toUpperCase()}B`);
  return out;
}

/** Request headers an add-on asks for (proxyHeaders.request); false when one cannot be sent as it is. */
function headersOf(v: unknown): Record<string, string> | undefined | false {
  const o = obj(v),
    names = Object.keys(o);
  if (!names.length) return undefined;
  const out: Record<string, string> = {};
  for (const n of names) {
    const x = o[n];
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(n) || typeof x !== 'string' || /[\u0000\r\n]/.test(x)) return false;
    out[n] = x;
  }
  return out;
}

/** The add-on's subtitle files: http(s) only, SubRip unless the name says WebVTT (Stremio's own default). */
export function subtitlesOf(v: unknown): Subtitle[] {
  const out: Subtitle[] = [];
  for (const x of Array.isArray(v) ? v.slice(0, MAX_SUBTITLES) : []) {
    const o = obj(x);
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (!/^https?:\/\/[^/?#\s]/i.test(url) || /[\s\u0000-\u001f\u007f\\]/.test(url)) continue;
    const lang = text(o.lang);
    // No label of its own: the app names the language.
    const sub: Subtitle = {
      url,
      label: (text(o.label) || '').slice(0, 60),
      format: /\.vtt$/i.test(url.replace(/[?#].*$/, '')) ? 'vtt' : 'srt',
    };
    if (lang) sub.language = lang;
    out.push(sub);
  }
  return out;
}

const extOf = (s: string | undefined): string => (/\.([a-z0-9]{2,4})$/i.exec(s || '') || [])[1] || '';

/** The http(s) streams of one answer, in the add-on's order. */
export function parseStreams(json: unknown, prefix: string): Found[] {
  const list = obj(json).streams;
  const out: Found[] = [];
  const seen = new Map<string, number>();
  for (const v of Array.isArray(list) ? list.slice(0, MAX_STREAMS) : []) {
    const o = obj(v),
      h = obj(o.behaviorHints);
    const url = typeof o.url === 'string' ? o.url.trim() : '';
    if (!/^https?:\/\/[^/?#\s]/i.test(url) || /[\s\u0000-\u001f\u007f\\]/.test(url)) continue;
    const headers = headersOf(obj(obj(h.proxyHeaders).request));
    if (headers === false) continue;
    const name = text(o.name),
      desc = text(o.description) || text(o.title),
      file = text(h.filename);
    // Descriptions often carry seeders or speeds that change: a file name or a hash names the release better.
    const id = `${name || ''}\n${file || text(o.infoHash) || text(h.videoHash) || desc || ''}`;
    const n = (seen.get(id) ?? 0) + 1;
    seen.set(id, n);
    let format: Format = formatOfExt(extOf(file) || extOf(url.replace(/[?#].*$/, '')));
    // Web-ready means mp4 with H.264/AAC (or HLS, which has its own extension).
    if (format === 'other' && h.notWebReady !== true) format = 'mp4';
    const firstLine = (desc || '').split('\n')[0]!.trim();
    const c: Candidate = {
      key: `${prefix}/${fnv1a(id).toString(36)}${n > 1 ? `#${n}` : ''}`,
      label: firstLine || file || name || 'Stream',
      format,
      sure: true,
    };
    const size = typeof h.videoSize === 'number' && h.videoSize > 0 ? h.videoSize : undefined;
    const tags = chips(`${name || ''} ${desc || ''} ${file || ''}`, size);
    if (tags.length) c.tags = tags;
    const group = text(h.bingeGroup);
    if (group) c.group = group;
    const s: Stream = { url, format, live: false };
    if (headers) s.headers = headers;
    const subs = subtitlesOf(o.subtitles);
    if (subs.length) s.subtitles = subs;
    out.push({ c, s });
  }
  return out;
}

/** A catalog page's titles that the public catalogs know (IMDb ids), in the add-on's order. */
export function itemsOf(json: unknown, type: 'movie' | 'series'): CatalogItem[] {
  const out: CatalogItem[] = [];
  for (const v of Array.isArray(obj(json).metas) ? (obj(json).metas as unknown[]).slice(0, MAX_ITEMS) : []) {
    const o = obj(v);
    const imdb = text(o.imdb_id) ?? text(o.id);
    const name = text(o.name);
    if (!imdb || !/^tt\d{1,15}$/.test(imdb) || !name) continue;
    const item: CatalogItem = { imdb, type, name: name.slice(0, 200) };
    const poster = text(o.poster);
    if (poster && /^https?:\/\//i.test(poster)) item.poster = poster;
    const year = /\b(19|20)\d{2}\b/.exec(text(o.releaseInfo) ?? String(o.year ?? ''));
    if (year) item.year = Number(year[0]);
    out.push(item);
  }
  return out;
}

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const saved = async (): Promise<Saved> => {
    const s = BUILTIN[id] ?? (await memo(id, 'saved', () => secretGet<Saved>(id)));
    if (!s) throw new SourceError('not-a-source', 'This add-on has no link stored. Add it again.');
    return s;
  };

  /** One fresh /stream request. */
  async function ask(type: string, vid: string, signal: AbortSignal): Promise<Found[]> {
    const s = await saved();
    const url = at(s.url, `stream/${type}/${encodeURIComponent(vid)}.json`);
    return parseStreams(await getJson(url, { signal, scope: id, private: true, timeout: 15_000 }), `${type}/${vid}`);
  }

  return {
    entry,
    async adult() {
      return (await saved()).adult === true;
    },
    async offers() {
      return offersOf(await saved());
    },
    async update(signal: AbortSignal) {
      const s = await saved();
      if (BUILTIN[id]) return offersOf(s);
      const p = await probe({ kind: 'stremio', score: 0, data: { url: s.url } }, signal);
      await p.save(id);
      forget(id);
      return p.offers!;
    },
    async configure() {
      const s = await saved();
      // Stremio's convention: the configure page sits next to the manifest (its query kept).
      return s.setup || s.configurable ? at(s.url, 'configure') : undefined;
    },
    async find(q: TitleQuery, signal) {
      const vid = videoId(q, await saved());
      if (!vid) return [];
      return (await memoRecent(id, `q:${q.type}/${vid}`, () => ask(q.type, vid, signal))).map((f) => f.c);
    },
    async subtitles(q: TitleQuery, signal: AbortSignal) {
      const s = await saved();
      const vid = videoId(q, s.subs);
      if (!vid) return [];
      const url = at(s.url, `subtitles/${q.type}/${encodeURIComponent(vid)}.json`);
      return memoRecent(id, `s:${q.type}/${vid}`, async () =>
        subtitlesOf(obj(await getJson(url, { signal, scope: id, private: true, timeout: 15_000 })).subtitles),
      );
    },
    async catalogs(): Promise<AddonCatalog[]> {
      return ((await saved()).catalogs ?? []).map((c) => ({ key: `${c.type}/${c.id}`, name: c.name, type: c.type }));
    },
    async catalog(key: string, skip: number, signal: AbortSignal): Promise<CatalogItem[]> {
      const s = await saved();
      const c = (s.catalogs ?? []).find((x) => `${x.type}/${x.id}` === key);
      if (!c) return [];
      const page = skip > 0 ? `/skip=${skip}` : '';
      const url = at(s.url, `catalog/${c.type}/${encodeURIComponent(c.id)}${page}.json`);
      return itemsOf(await getJson(url, { signal, scope: id, private: true, timeout: 15_000 }), c.type);
    },
    async stream(key, signal) {
      const m = /^(movie|series)\/([^/]+)\//.exec(key);
      if (!m) throw new StreamError('not-found', 'This stream is not from this add-on.');
      const list = await ask(m[1]!, m[2]!, signal);
      forget(id, `q:${m[1]}/${m[2]}`);
      void memoRecent(id, `q:${m[1]}/${m[2]}`, () => Promise.resolve(list));
      const hit = list.filter((f) => f.c.key === key)[0];
      if (!hit) throw new StreamError('not-found', 'The add-on no longer offers this stream.');
      return hit.s;
    },
  };
}
