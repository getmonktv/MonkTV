// Requests of the Jellyfin client. The token goes in the Authorization header where one can be sent, and in the `ApiKey`
// query parameter where CORS applies (a GET without headers needs no preflight). `api_key` and the X-Emby-* headers only
// work while the server allows legacy authorization (AuthorizationContext.cs), so they are never used.
import { HttpError } from '@monktv/source-core';
import type { AbortSignalLike, SourceContext } from '@monktv/source-core';
import type { JellyfinCfg } from './descriptor';
import { authHeader, baseOf, enc } from './resolver';

export type J = Record<string, unknown>;
export const FG_TIMEOUT_MS = 15_000;

export interface GetOpts { signal: AbortSignalLike; lane: 'foreground' | 'background'; timeoutMs: number; maxBytes?: number }

/** One authorised GET (JSON). A 401 is a revoked token: the error carries `code: 'SIGN_IN_REQUIRED'` for the app. */
export async function getJson(cfg: JellyfinCfg, ctx: SourceContext, path: string, o: GetOpts): Promise<J> {
  let url = baseOf(cfg) + path;
  const token = cfg.token || '';
  const opts: Parameters<ReturnType<SourceContext['http']['for']>['get']>[1] = Object.assign({ as: 'json' as const }, o);
  if (ctx.target.corsApplies) url += `${path.indexOf('?') < 0 ? '?' : '&'}ApiKey=${enc(token)}`;
  else opts.headers = { Authorization: authHeader(cfg, ctx.target, token) };
  const r = await ctx.http.for(url).get(url, opts);
  if (r.status === 401) throw Object.assign(new HttpError('network', 'the saved sign-in is no longer valid', { status: 401 }), { code: 'SIGN_IN_REQUIRED' });
  if (r.status < 200 || r.status >= 300) throw new HttpError('network', `HTTP ${r.status}`, { status: r.status });
  if (!r.json || typeof r.json !== 'object') throw new HttpError('parse', 'unexpected answer');
  return r.json as J;
}

/** `Items` and `TotalRecordCount` of a QueryResult; anything else is not a Jellyfin answer. */
export function itemsOf(j: J): { items: J[]; total: number | undefined } {
  if (!Array.isArray(j.Items)) throw new HttpError('parse', 'the answer has no Items');
  const items = (j.Items as unknown[]).filter((x): x is J => !!x && typeof x === 'object');
  const t = j.TotalRecordCount;
  return { items, total: typeof t === 'number' && t >= 0 ? t : undefined };
}
