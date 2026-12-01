// @monktv/source-stalker root entry: the Ministra/Stalker portal client, for native builds only (its headers are forbidden
// in a browser, and portals send no CORS headers).
import { isHttpError } from '@monktv/source-core';
import type {
  AbortSignalLike, AccountInfo, ItemRef, MovieDetail, ProbeResult, RowView, SeriesDetail, SourceContext, SourcePlugin, SyncSession,
} from '@monktv/source-core';
import { stalkerDescriptor } from './descriptor';
import type { StalkerCfg } from './descriptor';
import { expiryOf, programmesOf } from './normalize';
import { holdPortal, isStalkerError, portalOf, signIn } from './portal';
import { seriesDetail } from './series';
import { syncAll } from './sync';

export { stalkerDescriptor } from './descriptor';
export type { StalkerCfg } from './descriptor';
export { StalkerError } from './portal';
export type { StalkerErrorCode } from './portal';

function accountOf(status: string, ...answers: readonly unknown[]): AccountInfo {
  const expiresAt = expiryOf(...answers);
  return expiresAt === undefined ? { status } : { status, expiresAt };
}

/** Discovery and one sign-in, within `capabilities.probeRequests`. */
async function probe(cfg: StalkerCfg, ctx: SourceContext): Promise<ProbeResult<StalkerCfg>> {
  if (!ctx.target.canSetForbiddenHeaders || ctx.target.corsApplies) return { ok: false, reason: 'transport-unsupported' };
  try {
    const s = await signIn({ http: ctx.http, signal: ctx.signal }, cfg);
    const out: StalkerCfg = Object.assign({}, cfg, { endpoint: s.endpoint, macInQuery: s.macInQuery });
    if (!s.macInQuery) delete out.macInQuery;
    portalOf(out).adopt(s); // the first sync goes on with this token
    ctx.log.info('stalker: signed in');
    return { ok: true, cfg: out, account: accountOf('active', s.profile) };
  } catch (e) {
    if (isStalkerError(e)) {
      switch (e.code) {
        case 'STALKER_MOVED': return e.origin === undefined ? { ok: false, reason: 'moved' } : { ok: false, reason: 'moved', origin: e.origin };
        case 'STALKER_DEVICE_REJECTED': return { ok: false, reason: 'device-rejected' };
        case 'STALKER_AUTH_REJECTED': case 'STALKER_LOGIN_REQUIRED': return { ok: false, reason: 'auth-rejected' };
        // An answer about a real account: the source is kept, with what discovery found, and nothing is synced.
        case 'STALKER_ACCOUNT_BLOCKED': return { ok: true, cfg: Object.assign({}, cfg, e.found), account: { status: 'disabled' } };
        default: return { ok: false, reason: 'not-this-protocol' };
      }
    }
    // cooldown and aborted are not answers of the portal: source-core turns them into 'retry-later'.
    if (!isHttpError(e) || e.kind === 'cooldown' || e.kind === 'aborted') throw e;
    return { ok: false, reason: e.kind === 'timeout' ? 'timeout' : e.kind === 'too-large' ? 'not-this-protocol' : 'network' };
  }
}

function open(cfg: StalkerCfg, ctx: SourceContext): SyncSession {
  const { portal, release } = holdPortal(cfg);
  return {
    async account(signal: AbortSignalLike): Promise<AccountInfo> {
      const net = { http: ctx.http, signal };
      try {
        const s = await portal.session(net);
        // Best effort: the profile often has no date.
        const main = await portal.call(net, { type: 'account_info', action: 'get_main_info' }, { renew: false })
          .catch((e: unknown) => { if (signal.aborted) throw e; return undefined; });
        return accountOf('active', main, s.profile);
      } catch (e) {
        if (isStalkerError(e, 'STALKER_ACCOUNT_BLOCKED')) return { status: 'disabled' };
        throw e;
      }
    },
    sync: (kinds, sinks, opts) => syncAll(portal, cfg, ctx, kinds, sinks, opts),
    async detail(ref: ItemRef, _row: RowView, signal: AbortSignalLike): Promise<MovieDetail | SeriesDetail> {
      // No documented call describes one film: the list row is all there is.
      if (ref.kind !== 'series') return { ref };
      const net = { http: ctx.http, signal };
      const { endpoint } = await portal.session(net);
      return seriesDetail(ref, (params) => portal.call(net, params), { cfg, endpoint });
    },
    epg: {
      xmltvUrls: () => [],
      shortEpg: async (ref, row, signal) => programmesOf(
        await portal.call({ http: ctx.http, signal }, { type: 'itv', action: 'get_short_epg', ch_id: String(ref.rid), size: 8 }),
        row.epgId || String(ref.rid)),
    },
    dispose: release,
  };
}

export const stalkerSource: SourcePlugin<StalkerCfg> = Object.assign({}, stalkerDescriptor, { probe, open });
