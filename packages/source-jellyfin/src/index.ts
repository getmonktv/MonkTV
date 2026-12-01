// @monktv/source-jellyfin root entry: worker side. Sign-in, paged library sync and details.
import { isHttpError, newSourceId } from '@monktv/source-core';
import type {
  AbortSignalLike, HttpResult, ItemRef, MovieDetail, ProbeResult, RowView, SeriesDetail, SourceContext, SourcePlugin, SyncSession,
} from '@monktv/source-core';
import { FG_TIMEOUT_MS, getJson, itemsOf } from './api';
import type { J } from './api';
import { jellyfinDescriptor } from './descriptor';
import type { JellyfinCfg } from './descriptor';
import { movieDetail, seriesDetail, str } from './normalize';
import { authHeader, baseOf, enc } from './resolver';
import { syncAll } from './sync';

export { jellyfinDescriptor } from './descriptor';
export type { JellyfinCfg } from './descriptor';

const EPISODES_PER_PAGE = 200;
type Failed = Extract<ProbeResult<JellyfinCfg>, { ok: false }>;

function failed(e: unknown): Failed {
  // cooldown / aborted never reached the server: source-core turns them into 'retry-later'.
  if (!isHttpError(e) || e.kind === 'cooldown' || e.kind === 'aborted') throw e;
  if (e.status === 401 || e.status === 403) return { ok: false, reason: 'auth-rejected' };
  const k = e.kind;
  return { ok: false, reason: k === 'timeout' || k === 'cors' || k === 'mixed-content' ? k : k === 'parse' ? 'not-this-protocol' : 'network' };
}

/** One request: POST /Users/AuthenticateByName, or GET /Users/Me when the configuration is already signed in. */
async function probe(cfg: JellyfinCfg, ctx: SourceContext): Promise<ProbeResult<JellyfinCfg>> {
  if (!cfg.user) {
    if (!cfg.token) return { ok: false, reason: 'auth-rejected' }; // a web link without a user name
    try {
      const me = await getJson(cfg, ctx, '/Users/Me', { signal: ctx.signal, lane: 'foreground', timeoutMs: FG_TIMEOUT_MS });
      return str(me.Id) ? { ok: true, cfg } : { ok: false, reason: 'not-this-protocol' };
    } catch (e) { return failed(e); }
  }
  const deviceId = cfg.deviceId || `tuo-${newSourceId().slice(4)}`;
  const url = `${baseOf(cfg)}/Users/AuthenticateByName`;
  let r: HttpResult;
  try {
    r = await ctx.http.for(url).get(url, {
      as: 'json', lane: 'foreground', timeoutMs: FG_TIMEOUT_MS, signal: ctx.signal,
      headers: { Authorization: authHeader({ base: cfg.base, deviceId }, ctx.target) },
      post: JSON.stringify({ Username: cfg.user, Pw: cfg.pass || '' }),
    });
  } catch (e) { return failed(e); }
  if (r.status === 401 || r.status === 403) return { ok: false, reason: 'auth-rejected' };
  if (r.status < 200 || r.status >= 300) return { ok: false, reason: r.status < 500 && r.status !== 429 ? 'not-this-protocol' : 'network' };
  const j = (r.json && typeof r.json === 'object' ? r.json : {}) as J;
  const token = str(j.AccessToken), userId = str(((j.User || {}) as J).Id);
  if (!token || !userId) return { ok: false, reason: 'not-this-protocol' };
  ctx.log.info('jellyfin: signed in');
  // The password and the user name end here: what is saved is the token, the user id and the device id.
  return { ok: true, cfg: { base: baseOf(cfg), token, userId, deviceId } };
}

function open(cfg: JellyfinCfg, ctx: SourceContext): SyncSession {
  const base = baseOf(cfg);
  return {
    sync: (kinds, sinks, opts) => syncAll(cfg, ctx, kinds, sinks, opts),
    async detail(ref: ItemRef, _row: RowView, signal: AbortSignalLike): Promise<MovieDetail | SeriesDetail> {
      if (ref.kind === 'live') throw new Error('jellyfin: there are no live rows');
      const get = (path: string): Promise<J> => getJson(cfg, ctx, path, { signal, lane: 'foreground', timeoutMs: FG_TIMEOUT_MS });
      const id = enc(String(ref.rid));
      const item = await get(`/Items/${id}`);
      if (ref.kind === 'movie') return movieDetail(ref, item, base);
      const seasons = itemsOf(await get(`/Shows/${id}/Seasons`)).items;
      const episodes: J[] = [];
      const ids = new Set<string>();
      for (;;) {
        const { items, total } = itemsOf(await get(`/Shows/${id}/Episodes?IsMissing=false&Fields=Overview&EnableUserData=false`
          + `&StartIndex=${episodes.length}&Limit=${EPISODES_PER_PAGE}`));
        const before = ids.size;
        for (const e of items) ids.add(String(e.Id));
        if (ids.size === before) break; // the end, or a server that ignores StartIndex
        episodes.push(...items);
        if (items.length < EPISODES_PER_PAGE && (total === undefined || episodes.length >= total)) break;
      }
      return seriesDetail(ref, item, seasons, episodes.filter((e) => ids.delete(String(e.Id))), base);
    },
    dispose() { /* stateless: every request is bound to its caller's signal */ },
  };
}

export const jellyfinSource: SourcePlugin<JellyfinCfg> = Object.assign({}, jellyfinDescriptor, { probe, open });
