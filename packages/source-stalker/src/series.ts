// Seasons and episodes (R-stalker §1.7). Two shapes:
//   a. season rows with the list of their episode numbers and one `cmd` → episode rid `s/<season id>/<number>`
//   b. seasons → episodes → files, one level per request               → episode rid `e/<season id>/<episode id>`
// An episode keeps no command (the contract has no place for one): the resolver reads it again at play time.
import type { Episode, ItemRef, RemoteId, Season, SeriesDetail } from '@monktv/source-core';
import { art, int, pageOf, str } from './normalize';
import type { Ctx } from './normalize';
import { StalkerError } from './portal';
import type { J, Params } from './portal';

/** `js` of one list request. */
export type Ask = (params: Params) => Promise<unknown>;
export const LIST_PAGES = 10;
const DETAIL_REQUESTS = 40;
const enc = encodeURIComponent;

/** Reads pages one at a time: until `hit`, the end, a page with nothing new, or the cap. */
export async function readList(ask: Ask, params: Params, o: { pages?: number; hit?(row: J): boolean } = {}): Promise<{ rows: J[]; hit?: J }> {
  const rows: J[] = [];
  const seen = new Set<string>();
  for (let p = 1; p <= (o.pages ?? LIST_PAGES); p++) {
    const { items, total, size } = pageOf(await ask({ ...params, p }));
    const before = rows.length;
    for (const row of items) {
      const id = str(row.id);
      if (!id || seen.has(id)) continue;
      seen.add(id);
      rows.push(row);
      if (o.hit && o.hit(row)) return { rows, hit: row };
    }
    if (rows.length === before || (total !== undefined ? rows.length >= total : size === undefined || items.length < size)) break;
  }
  return { rows };
}

function show(rid: RemoteId): { type: string; movie_id: string } {
  const s = String(rid);
  return s.slice(0, 2) === 'v:' ? { type: 'vod', movie_id: s.slice(2) } : { type: 'series', movie_id: s };
}
const seasonsOf = (rid: RemoteId): Params => {
  const s = show(rid);
  return { ...s, action: 'get_ordered_list', ...(s.type === 'vod' ? { season_id: 0, episode_id: 0 } : {}) };
};
const episodesOf = (rid: RemoteId, season: string, episode: string | number = 0): Params =>
  ({ ...show(rid), action: 'get_ordered_list', season_id: season, episode_id: episode });

/** "280:2" → 2, `season_number`, "Specials" → 0, "Season 2" → 2 (OwnTV StalkerClient.seasonNumberOf). */
function seasonNumber(o: J, i: number): number {
  const name = str(o.season_name) || str(o.name) || '';
  const n = int(o.season_number) ?? int((/:(\d+)$/.exec(str(o.id) || '') || [])[1]);
  if (n !== undefined) return n;
  return /\bspecials?\b/i.test(name) ? 0 : int((/(\d+)\s*$/.exec(name) || [])[1]) ?? i + 1;
}

export async function seriesDetail(ref: ItemRef, ask: Ask, c: Ctx): Promise<SeriesDetail> {
  let left = DETAIL_REQUESTS;
  const limited: Ask = (params) => {
    if (left-- <= 0) return Promise.resolve([]); // a show this long ends here
    return ask(params);
  };
  const { rows } = await readList(limited, seasonsOf(ref.rid));
  const seasons: Season[] = [], episodes: Episode[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!, id = str(row.id)!, n = seasonNumber(row, i);
    const before = episodes.length;
    const numbers = Array.isArray(row.series) ? row.series.map(int).filter((x): x is number => x !== undefined) : [];
    if (numbers.length) {
      for (const ep of Array.from(new Set(numbers)).sort((a, b) => a - b)) episodes.push({ rid: `s/${enc(id)}/${ep}`, season: n, ep });
    } else {
      const list = (await readList(limited, episodesOf(ref.rid, id))).rows;
      list.forEach((e, k) => {
        const ep: Episode = { rid: `e/${enc(id)}/${enc(str(e.id)!)}`, season: n, ep: int(e.series_number) ?? int(e.episode_number) ?? k + 1 };
        const title = str(e.series_name) || str(e.name), still = art(e.screenshot_uri, c);
        if (title) ep.title = title;
        if (still) ep.still = still;
        episodes.push(ep);
      });
    }
    const season: Season = { n, count: episodes.length - before };
    const name = str(row.season_name) || str(row.name);
    if (name) season.name = name;
    if (season.count) seasons.push(season);
  }
  const out: SeriesDetail = { ref, seasons, episodes };
  const plot = rows.map((r) => str(r.description)).find((d) => d);
  if (plot) out.plot = plot;
  return out;
}

/** What create_link needs for an episode: its command, and its number when the season shares one command. */
export async function episodeCmd(rid: RemoteId, episode: RemoteId, ask: Ask): Promise<{ cmd: string; series: number }> {
  const m = /^([se])\/([^/]+)\/([^/]+)$/.exec(String(episode));
  const none = (): StalkerError => new StalkerError('STALKER_NOTHING_TO_PLAY', 'the portal does not list this episode');
  if (!m) throw none();
  const season = decodeURIComponent(m[2]!), ep = decodeURIComponent(m[3]!);
  const is = (id: string) => (row: J): boolean => str(row.id) === id && !!str(row.cmd);
  if (m[1] === 's') {
    const { hit } = await readList(ask, seasonsOf(rid), { hit: is(season) });
    if (!hit) throw none();
    return { cmd: str(hit.cmd)!, series: Number(ep) };
  }
  // The files of the episode. A portal that keeps the command on the episode row lists the episodes again instead.
  const { rows, hit } = await readList(ask, episodesOf(rid, season, ep), { hit: is(ep) });
  const file = hit || rows.find((r) => !!str(r.cmd) && !int(r.is_episode) && r.series_number === undefined);
  if (!file) throw none();
  return { cmd: str(file.cmd)!, series: 0 };
}
