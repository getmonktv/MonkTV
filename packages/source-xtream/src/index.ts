// @monktv/source-xtream root entry: worker side (DESIGN §2.3, §2.8, §3). Thin player_api.php client: one-request probe,
// bounded list sync with per-category fallback, detail, short EPG, archive table and the xmltv.php URL.
import { HttpError, clockSkewMs, isHttpError } from '@monktv/source-core';
import type {
  AbortSignalLike, AccountInfo, EpgProgram, ItemRef, MovieDetail, ProbeResult, RowView, SeriesDetail, SourceContext, SourcePlugin,
  SyncSession,
} from '@monktv/source-core';
import { xtreamDescriptor } from './descriptor';
import type { XtreamCfg } from './descriptor';
import { accountOf, movieDetail, programmesOf, seriesDetail } from './normalize';
import { syncAll } from './sync';

export { xtreamDescriptor } from './descriptor';
export type { XtreamCfg } from './descriptor';

const FG_TIMEOUT_MS = 15_000;
const enc = encodeURIComponent;
const baseOf = (cfg: XtreamCfg): string => cfg.base.replace(/\/+$/, '');

/** `{base}/player_api.php?username=…&password=…[&action=…]`, credentials always encodeURIComponent-ed (R-libs (b)). */
export function apiUrl(cfg: XtreamCfg, action: string, extra = ''): string {
  return `${baseOf(cfg)}/player_api.php?username=${enc(cfg.user)}&password=${enc(cfg.pass)}${action ? `&action=${action}` : ''}${extra}`;
}

/** Provider XMLTV URL (secret-bearing: keep in memory only; the redacting logger masks it). */
export function xmltvUrl(cfg: XtreamCfg): string {
  return `${baseOf(cfg)}/xmltv.php?username=${enc(cfg.user)}&password=${enc(cfg.pass)}`;
}

async function getJson(ctx: SourceContext, url: string, signal: AbortSignalLike): Promise<unknown> {
  const r = await ctx.http.for(url).get(url, { as: 'json', lane: 'foreground', timeoutMs: FG_TIMEOUT_MS, signal });
  if (r.status < 200 || r.status >= 300) throw new HttpError('network', `HTTP ${r.status}`, { status: r.status });
  return r.json;
}

async function probe(cfg: XtreamCfg, ctx: SourceContext): Promise<ProbeResult<XtreamCfg>> {
  let j: unknown;
  try {
    j = await getJson(ctx, apiUrl(cfg, ''), ctx.signal);
  } catch (e) {
    // cooldown / aborted never reached the provider: source-core turns them into 'retry-later'.
    if (!isHttpError(e) || e.kind === 'cooldown' || e.kind === 'aborted') throw e;
    const k = e.kind;
    return { ok: false, reason: k === 'timeout' || k === 'cors' || k === 'mixed-content' ? k : k === 'parse' ? 'not-this-protocol' : 'network' };
  }
  const a = accountOf(j);
  if (!a) return { ok: false, reason: 'not-this-protocol' };
  if (a === 'rejected') return { ok: false, reason: 'auth-rejected' };
  // An expired/banned/disabled account is ok:true with account.status, so addSource keeps the record and the account
  // screen can show exp_date (DESIGN §3); no list is downloaded for it (§2.7).
  const out: XtreamCfg = Object.assign({}, cfg);
  if (a.outputs) out.outputs = a.outputs;
  if (a.serverTz) out.serverTz = a.serverTz;
  if (a.serverOffsetMin !== undefined) out.serverOffsetMin = a.serverOffsetMin;
  if (a.serverNow) out.skewMs = clockSkewMs(a.serverNow, ctx.now());
  ctx.log.info('xtream: probe ok', { status: a.status, maxConnections: a.maxConnections });
  return { ok: true, cfg: out, account: a };
}

function open(cfg: XtreamCfg, ctx: SourceContext): SyncSession {
  const url = (action: string, extra?: string): string => apiUrl(cfg, action, extra);
  const progs = async (action: string, ref: ItemRef, ch: string, signal: AbortSignalLike, archived: boolean): Promise<EpgProgram[]> =>
    programmesOf(await getJson(ctx, url(action, `&stream_id=${enc(String(ref.rid))}`), signal), ch, archived);
  return {
    async account(signal: AbortSignalLike): Promise<AccountInfo> {
      const a = accountOf(await getJson(ctx, url(''), signal));
      if (!a || a === 'rejected') throw new HttpError('parse', a ? 'credentials rejected' : 'not a player_api answer');
      return a;
    },
    sync: (kinds, sinks, opts) => syncAll({ url, ctx }, kinds, sinks, opts),
    async detail(ref: ItemRef, _row: RowView, signal: AbortSignalLike): Promise<MovieDetail | SeriesDetail> {
      const id = enc(String(ref.rid));
      if (ref.kind === 'movie') return movieDetail(ref, await getJson(ctx, url('get_vod_info', `&vod_id=${id}`), signal));
      if (ref.kind === 'series') return seriesDetail(ref, await getJson(ctx, url('get_series_info', `&series_id=${id}`), signal));
      throw new Error('xtream: no detail for live rows');
    },
    epg: {
      xmltvUrls: () => [cfg.epgUrl || xmltvUrl(cfg)],
      // Never for rows without an epg id: the panel answers nothing useful (R-data §7).
      shortEpg: (ref, row, signal) => (row.epgId ? progs('get_short_epg', ref, row.epgId, signal, false) : Promise.resolve([])),
      archive: (ref, row, signal) => progs('get_simple_data_table', ref, row.epgId || String(ref.rid), signal, true),
    },
    dispose() { /* stateless: every request is bound to its caller's signal */ },
  };
}

export const xtreamSource: SourcePlugin<XtreamCfg> = Object.assign({}, xtreamDescriptor, { probe, open });
