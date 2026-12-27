// Xtream Codes: player_api.php lists, get_series_info on demand, xmltv.php for the guide. Stream URLs are built from
// the stored login; `inUse()` reads the account's count of open streams (player_api, an API call).
import { StreamError } from '@monktv/player/types';
import type { Stream } from '@monktv/player/types';
import { getJson, getJsonItems } from '../core/http';
import type { GetOptions } from '../core/http';
import { listSource, titleFields } from '../core/library';
import type { EpisodeRow, GuideLinks, LiveRow, MovieRow, Save, SeriesRow } from '../core/library';
import { formatOfExt, isSeparator } from '../core/match';
import { described, fromProbe } from '../core/media';
import type { Meter, Stage } from '../core/progress';
import type { Claim, Probed } from '../core/registry';
import { forget, kvGet, kvSet, memoRecent, saved, secretSet, setEpg } from '../core/store';
import { brand, SealTable } from '../core/url';
import { childController, isAbort, obj, serverClock, timeshiftStart } from '../core/util';
import type { J, ServerClock } from '../core/util';
import { SourceError } from '../types';
import type { Account, Candidate, InUse, MediaInfo, SavedInput, Source, SourceEntry, StreamOptions } from '../types';

interface Login {
  base: string;
  user: string;
  pass: string;
  m3u?: string;
  epg?: string;
}

const SERIES_CACHE_MS = 7 * 86_400_000;
/** Films of one title whose get_vod_info is asked, at most, and how long find() waits for all of them. */
const MAX_INFO = 6;
const INFO_TIMEOUT_MS = 4000;

const enc = encodeURIComponent;
/** Panels send "0", "", null for "absent". */
const str = (v: unknown): string | undefined => {
  const s = typeof v === 'string' || typeof v === 'number' ? String(v).trim() : '';
  return s && s !== '0' && s !== 'null' ? s : undefined;
};
const num = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return n >= 0 && Number.isSafeInteger(n) ? n : undefined;
};
const int = (v: unknown): number | undefined => num(v) || undefined;
const yearOf = (v: unknown): number | undefined => {
  const n = int(typeof v === 'string' ? v.slice(0, 4) : v);
  return n && n >= 1870 && n <= 2100 ? n : undefined;
};
const extOf = (v: unknown): string => {
  const e = (str(v) || '').toLowerCase();
  return /^[a-z0-9]{2,4}$/.test(e) ? e : 'mp4';
};

const api = (l: Login, action = '', extra = ''): string =>
  `${l.base}/player_api.php?username=${enc(l.user)}&password=${enc(l.pass)}${action ? `&action=${action}` : ''}${extra}`;

/** user_info of a bare player_api answer, or the SourceError it means. */
function account(j: unknown): J {
  const ui = obj(j).user_info;
  if (!ui || typeof ui !== 'object')
    throw new SourceError('not-a-source', 'This server did not answer as an Xtream Codes panel.');
  const u = obj(ui);
  if (num(u.auth) !== 1) throw new SourceError('auth', 'The provider rejected the username or password.');
  if (/^(expired|banned|disabled|inactive)$/i.test(str(u.status) || ''))
    throw new SourceError('expired', 'The account has expired or is disabled.');
  return u;
}

/** What the row in Settings shows about the account. */
const accountOf = (u: J): Account => {
  const a: Account = {};
  const exp = int(u.exp_date),
    max = int(u.max_connections);
  if (exp) a.expires = exp;
  if (max) a.connections = max;
  return a;
};

const clockOf = (j: unknown): ServerClock => {
  const si = obj(obj(j).server_info);
  return serverClock(si.time_now, si.timestamp_now, si.timezone, Date.now());
};

export async function probe(claim: Claim, signal: AbortSignal): Promise<Probed> {
  const login = { ...claim.data } as unknown as Login;
  const j = await getJson(api(login), { signal, force: true, timeout: 15_000 });
  const ui = account(j);
  return {
    // player_api names no provider (user_info.message is free text, often an advert).
    name: brand(login.base) || 'Xtream',
    async save(id) {
      await secretSet(id, login);
      await kvSet(id, 'clock', clockOf(j));
      await kvSet(id, 'account', accountOf(ui));
    },
  };
}

const loginOf = (id: string): Promise<Login> => saved(id, 'auth', 'This source has no login stored. Add it again.');

export async function input(id: string): Promise<SavedInput> {
  const l = await loginOf(id);
  return {
    url: l.base,
    user: l.user,
    pass: l.pass,
    whole: l.m3u ?? `${l.base}/get.php?username=${enc(l.user)}&password=${enc(l.pass)}&type=m3u_plus&output=ts`,
  };
}

// ── list rows ──

type Norm<R> = (o: J, group: string | undefined) => R | undefined;

const liveRow: Norm<LiveRow> = (o, group) => {
  const sid = int(o.stream_id);
  const name = String(o.name ?? '').trim();
  if (!sid || isSeparator(name)) return undefined;
  const r: LiveRow = { id: String(sid), name };
  const n = int(o.num),
    logo = str(o.stream_icon),
    epg = str(o.epg_channel_id);
  if (n) r.number = n;
  if (logo) r.logo = logo;
  if (group) r.group = group;
  if (epg) r.epg = epg.toLowerCase();
  if (num(o.tv_archive) === 1 && int(o.tv_archive_duration)) r.catchupDays = int(o.tv_archive_duration);
  if (num(o.is_adult) === 1) r.adult = true;
  return r;
};

const movieRow: Norm<MovieRow> = (o) => {
  const sid = int(o.stream_id);
  if (!sid) return undefined;
  const name = String(o.name ?? '').trim(),
    ext = extOf(o.container_extension);
  return { key: `m:${sid}.${ext}`, name, format: formatOfExt(ext), ...titleFields(name, yearOf(o.year), int(o.tmdb)) };
};

const seriesRow: Norm<SeriesRow> = (o) => {
  const sid = int(o.series_id);
  if (!sid) return undefined;
  const name = String(o.name ?? '').trim();
  const r: SeriesRow = {
    key: `s:${sid}`,
    name,
    ...titleFields(name, yearOf(o.year) || yearOf(o.releaseDate) || yearOf(o.release_date), int(o.tmdb)),
  };
  const stamp = str(o.last_modified);
  if (stamp) r.stamp = stamp;
  return r;
};

/**
 * One list (categories first, for group names). A bulk list that fails or breaks off (512, timeouts on huge panels) is
 * fetched again one category at a time; a panel that ignores category_id ends that early. A list that did not arrive
 * that way either fails, so the one stored before stays: only categories the panel itself cannot give are left out.
 */
async function list<R extends { key?: string; id?: string }>(
  l: Login,
  actions: [string, string],
  norm: Norm<R>,
  base: GetOptions,
  m: Meter,
): Promise<R[]> {
  // The list's bytes are counted, not its categories'.
  const o: GetOptions = { ...base, onBytes: (n, size) => m.bytes(n, size) };
  const cats = new Map<string, string>();
  try {
    const c = await getJson(api(l, actions[0]), base);
    if (Array.isArray(c))
      for (const v of c) {
        const k = str(obj(v).category_id);
        if (k) cats.set(k, String(obj(v).category_name ?? ''));
      }
  } catch (e) {
    if (isAbort(e)) throw e;
  }
  const rows: R[] = [],
    seen = new Set<string>();
  const add = (v: unknown, cat?: string): void => {
    const x = obj(v);
    const r = norm(x, cats.get(str(x.category_id) || cat || ''));
    const k = r && (r.key || r.id);
    if (r && k && !seen.has(k)) {
      seen.add(k);
      m.count(rows.push(r));
    }
  };
  let complete = false;
  try {
    complete = await getJsonItems(api(l, actions[1]), o, (v) => add(v));
  } catch (e) {
    if (isAbort(e) || (e instanceof SourceError && e.reason === 'auth')) throw e;
  }
  if (!complete) {
    let fails = 0,
      whole = false,
      missing = false;
    const ids = Array.from(cats.keys());
    const all = ids.length;
    for (let i = 0; i < ids.length; i++) {
      const cid = ids[i]!;
      m.part(Math.min(i, all - 1), all);
      let got = 0,
        foreign = 0,
        ok = false;
      try {
        ok = await getJsonItems(api(l, actions[1], `&category_id=${enc(cid)}`), o, (v) => {
          got++;
          const c = str(obj(v).category_id);
          if (c && c !== cid) foreign++;
          add(v, cid);
        });
      } catch (e) {
        if (isAbort(e)) throw e;
      }
      if (got > 5 && foreign * 2 > got) {
        // Every category in each answer: this one alone counts.
        whole = ok;
        break;
      }
      if (ok) whole = true;
      if (i < all) {
        fails = ok ? 0 : fails + 1;
        if (fails >= 3) break;
        if (!ok) ids.push(cid); // once more, after the others
      } else if (!ok) missing = true;
    }
    // Still missing: the panel's own fault if it answers anything else, a dropped connection if not.
    if (missing) await getJson(api(l, actions[0]), base);
    if (!rows.length || !whole || fails >= 3)
      throw new SourceError('unreachable', 'The provider did not send its lists.');
  }
  return rows;
}

/** Keeps, in place, the playlist rows `keep` accepts, as Xtream's own: without URL and headers (set to undefined, not
 *  deleted: an object keeps its shape, and storage drops them). */
function asXtream<R extends { url?: string; headers?: Record<string, string> }>(
  rows: R[],
  keep: (r: R) => boolean,
): R[] {
  let n = 0;
  for (const r of rows)
    if (keep(r)) {
      r.url = r.headers = undefined;
      rows[n++] = r;
    }
  rows.length = n;
  return rows;
}

/** Shares of a sync's stages: the lists download and parse in one go, storing them is quicker; a big guide is the
 *  longest. */
const PLAN: readonly Stage[] = [
  ['account', false, 2],
  ['live', false, 16],
  ['live', true, 6],
  ['movies', false, 14],
  ['movies', true, 6],
  ['series', false, 8],
  ['series', true, 4],
  ['guide', false, 34],
  ['guide', true, 10],
];

const XT_ID = /^(?:[me]:)?\d+(?:#\d+)?(?:\.[a-z0-9]+)?$/i;

export function open(entry: SourceEntry): Source {
  const id = entry.id;
  const login = (): Promise<Login> => loginOf(id);

  /** player_api's bare answer (an API call, never a stream): checks the account and refreshes the clock and the
   *  account row. */
  async function refresh(l: Login, o: GetOptions): Promise<J> {
    const j = await getJson(api(l), o);
    const ui = account(j);
    // A copy for the source's page and catch-up: storage that refuses it (full) keeps the last one and stops nothing,
    // not even a Play's count of streams in use.
    await kvSet(id, 'account', accountOf(ui)).catch(() => undefined);
    await kvSet(id, 'clock', clockOf(j)).catch(() => undefined);
    return ui;
  }

  async function lists(signal: AbortSignal, m: Meter, save: Save): Promise<GuideLinks> {
    const l = await login();
    const o: GetOptions = { signal, scope: id, timeout: 30_000 };
    const epg: GuideLinks = l.epg
      ? { urls: [l.epg], from: 'user', own: true }
      : { urls: [`${l.base}/xmltv.php?username=${enc(l.user)}&password=${enc(l.pass)}`], from: 'panel', own: true };
    try {
      m.stage('account', false);
      await refresh(l, o);
      m.stage('live', false);
      await save('live', await list(l, ['get_live_categories', 'get_live_streams'], liveRow, o, m));
      m.stage('movies', false);
      await save('movies', await list(l, ['get_vod_categories', 'get_vod_streams'], movieRow, o, m));
      m.stage('series', false);
      await save('series', await list(l, ['get_series_categories', 'get_series'], seriesRow, o, m));
      return epg;
    } catch (e) {
      // Only an API that failed falls back: not a write, an abort or a refused account.
      if (isAbort(e) || !l.m3u || !(e instanceof SourceError) || e.reason === 'auth' || e.reason === 'expired') throw e;
      // The account's playlist carries the same stream ids, so channels and keys stay the same.
      const { fetchPlaylist } = await import('../m3u/parse');
      m.stage('playlist', false);
      const p = await fetchPlaylist(l.m3u, signal, id, new SealTable(), m);
      await save(
        'live',
        asXtream(p.live, (r) => {
          r.catchup = undefined;
          return XT_ID.test(r.id);
        }),
      );
      await save(
        'movies',
        asXtream(p.movies, (r) => XT_ID.test(r.key)),
      );
      for (const s of p.series) s.episodes = asXtream(s.episodes || [], (e) => XT_ID.test(e.key));
      await save('series', p.series);
      return l.epg || !p.epg.length ? epg : { urls: p.epg, from: 'panel', own: true };
    }
  }

  function episodes(row: SeriesRow, signal: AbortSignal): Promise<EpisodeRow[]> {
    const sid = row.key.slice(2);
    return memoRecent(id, `si:${sid}`, signal, async () => {
      const cached = await kvGet<{ stamp?: string; at: number; eps: EpisodeRow[]; v?: number }>(id, `si:${sid}`);
      // v 2: the episodes carry their info.
      if (
        cached &&
        cached.v === 2 &&
        cached.eps.length &&
        cached.stamp === row.stamp &&
        (row.stamp || Date.now() - cached.at < SERIES_CACHE_MS)
      )
        return cached.eps;
      const l = await login();
      const j = obj(await getJson(api(l, 'get_series_info', `&series_id=${enc(sid)}`), { signal, scope: id }));
      const eps: EpisodeRow[] = [];
      // Seasons 0, 1, 2… come as a list of lists: PHP writes an array numbered from 0 so.
      const groups: J = Array.isArray(j.episodes) ? { ...j.episodes } : obj(j.episodes);
      for (const season of Object.keys(groups)) {
        const g = groups[season];
        if (!Array.isArray(g)) continue;
        for (const v of g) {
          const o = obj(v),
            eid = int(o.id),
            ext = extOf(o.container_extension);
          if (!eid) continue;
          const s = int(o.season) || int(season) || 0,
            e = int(o.episode_num) || 0;
          const ep: EpisodeRow = {
            key: `e:${eid}.${ext}`,
            name: str(o.title) || `${row.name} S${s}E${e}`,
            format: formatOfExt(ext),
            season: s,
            episode: e,
          };
          const info = fromProbe(o.info);
          if (Object.keys(info).length) ep.info = info;
          eps.push(ep);
        }
      }
      // None is asked again at the next Play, not kept until the provider changes the series.
      if (!eps.length) {
        forget(id, `si:${sid}`);
        return eps;
      }
      const value: { stamp?: string; at: number; eps: EpisodeRow[]; v: number } = { at: Date.now(), eps, v: 2 };
      if (row.stamp) value.stamp = row.stamp;
      await kvSet(id, `si:${sid}`, value);
      return eps;
    });
  }

  /** get_vod_info of the films found (metadata, never a stream), kept for the last titles: resolution, codecs, HDR,
   *  audio and bitrate as the panel's ffprobe saw them. A film that does not answer in time keeps what its name says. */
  async function describe(films: Candidate[], signal: AbortSignal): Promise<void> {
    const ids = films
      .slice(0, MAX_INFO)
      .map((c) => /^m:(\d+)/.exec(c.key)?.[1])
      .filter((x): x is string => !!x);
    if (!ids.length) return;
    const l = await login();
    const infos = await memoRecent(id, `vi:${ids.join(',')}`, signal, async () => {
      // One limit for them all: a server answers one request at a time, so limits of their own would add up.
      const { controller, done } = childController(signal);
      const timer = setTimeout(() => controller.abort(), INFO_TIMEOUT_MS);
      const ask = async (vid: string): Promise<[string, MediaInfo]> => {
        try {
          const j = await getJson(api(l, 'get_vod_info', `&vod_id=${enc(vid)}`), {
            signal: controller.signal,
            scope: id,
          });
          return [vid, fromProbe(obj(j).info)];
        } catch (e) {
          if (signal.aborted) throw e;
          return [vid, {}];
        }
      };
      try {
        return await Promise.all(ids.map(ask));
      } finally {
        clearTimeout(timer);
        done();
      }
    });
    const by = new Map(infos);
    for (const c of films) described(c, by.get(/^m:(\d+)/.exec(c.key)?.[1] ?? ''));
  }

  /** player_api's count of open streams. */
  async function inUse(signal: AbortSignal): Promise<InUse | undefined> {
    // The user pressed Play: an earlier refusal during a sync does not stop this one request.
    const ui = await refresh(await login(), { signal, scope: id, force: true, timeout: 10_000 });
    const max = int(ui.max_connections);
    return max ? { active: num(ui.active_cons) || 0, max } : undefined;
  }

  async function stream(key: string, _signal: AbortSignal, { catchup, ts }: StreamOptions = {}): Promise<Stream> {
    const m = /^(?:([me]):)?(\d+)(?:#\d+)?(?:\.([a-z0-9]{1,5}))?$/i.exec(key);
    if (!m) throw new StreamError('not-found', 'This item is not in this source.');
    const l = await login();
    const path = `${enc(l.user)}/${enc(l.pass)}`;
    if (m[1]) {
      const ext = (m[3] || 'mp4').toLowerCase();
      return {
        url: `${l.base}/${m[1] === 'm' ? 'movie' : 'series'}/${path}/${m[2]}.${ext}`,
        format: formatOfExt(ext),
        live: false,
      };
    }
    // MPEG-TS where this device plays it: a panel keeps counting an HLS session for seconds after the player stops.
    const ext = ts ? 'ts' : 'm3u8';
    if (!catchup) return { url: `${l.base}/live/${path}/${m[2]}.${ext}`, format: ts ? 'ts' : 'hls', live: true };
    const clock = (await kvGet<ServerClock>(id, 'clock')) ?? { offsetMin: 0, skewMs: 0 };
    if (catchup.start * 1000 > Date.now() + clock.skewMs)
      throw new StreamError('not-found', 'This programme has not started yet.');
    const minutes = Math.max(1, Math.ceil((catchup.end - catchup.start) / 60));
    return {
      url: `${l.base}/timeshift/${path}/${minutes}/${timeshiftStart(catchup.start, clock)}/${m[2]}.${ext}`,
      format: ts ? 'ts' : 'hls',
      live: false,
    };
  }

  return listSource(entry, {
    plan: PLAN,
    lists,
    stream,
    episodes,
    describe,
    setGuide: async (url) => setEpg(id, await login(), url),
    account: () => kvGet<Account>(id, 'account'),
    inUse,
  });
}
