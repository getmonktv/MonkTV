// @tuo/source-m3u/resolver: UI-thread PlayResolver, pure (no network per zap) (DESIGN §2.3, §2.6).
// Locator → URL: `tpl` locators use `cfg.templates` (pairs merged back from the credential record by the app),
// `url` locators are used as stored. Extras become headers only where the transport may set them (native).
import { buildFromTemplate, extName } from '@tuo/source-core';
import type { PlayerSource } from '@tuo/player-core';
import type { PlayRequest, PlayResolver, ResolveContext, UrlTemplate } from '@tuo/source-core';
import type { M3uCfg } from './descriptor';

const pad = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** M3U catch-up `catchup-source` grammar (subset): {utc} {start} {utcend} {end} {lutc} {now} {duration} {offset}
 *  and ${start}/${end}/${timestamp}/${duration}, plus {Y} {m} {d} {H} {M} {S} in UTC. */
export function expandCatchup(src: string, startSec: number, durationSec: number, nowSec: number): string {
  const d = new Date(startSec * 1000);
  const map: Record<string, string> = {
    utc: String(startSec), start: String(startSec), timestamp: String(startSec), utcend: String(startSec + durationSec),
    end: String(startSec + durationSec), lutc: String(nowSec), now: String(nowSec), duration: String(durationSec),
    offset: String(Math.max(0, nowSec - startSec)), Y: String(d.getUTCFullYear()), m: pad(d.getUTCMonth() + 1),
    d: pad(d.getUTCDate()), H: pad(d.getUTCHours()), M: pad(d.getUTCMinutes()), S: pad(d.getUTCSeconds()),
  };
  return src.replace(/\$?\{([A-Za-z]+)\}/g, (m0, k: string) => (k in map ? map[k] as string : m0));
}

function templateUrl(tpls: readonly UrlTemplate[] | undefined, id: number, rid: number, ext: number): string | undefined {
  const t = tpls ? tpls.find((x) => x.id === id) : undefined;
  return t && t.pair ? buildFromTemplate(t, rid, ext, t.pair) : undefined;
}

export const m3uResolver: PlayResolver<M3uCfg> = {
  plugin: 'm3u',
  resolve(req: PlayRequest, ctx: ResolveContext<M3uCfg>): Promise<PlayerSource> {
    const { row, ref } = req;
    const loc = row.loc;
    let url = !loc ? undefined : loc.k === 'url' ? loc.url : templateUrl(ctx.cfg.templates, loc.tpl, loc.id, loc.ext);
    if (!url) return Promise.reject(new Error('m3u: no playable locator for this row'));
    const ex = row.extras;
    if (req.catchup) {
      const c = ex && ex.catchup;
      if (!c || (c.type !== 'default' && c.type !== 'append' && c.type !== 'shift')) {
        return Promise.reject(new Error('m3u: catch-up type not supported for this row'));
      }
      const { start, durationSec } = req.catchup;
      const now = Math.floor(Date.now() / 1000);
      const sep = url.indexOf('?') >= 0 ? '&' : '?';
      if (c.type === 'shift') url = `${url}${sep}utc=${start}&lutc=${now}`;
      else if (c.source) {
        const pair = ctx.cfg.templates && ctx.cfg.templates.find((t) => t.pair)?.pair;
        let src = expandCatchup(c.source, start, durationSec, now);
        if (pair) src = src.replace(/\{u\}/g, encodeURIComponent(pair.u)).replace(/\{p\}/g, encodeURIComponent(pair.p));
        url = c.type === 'append' ? url + src : src;
      } else return Promise.reject(new Error('m3u: catch-up source missing'));
    }
    const src: PlayerSource = {
      id: `${ref.source}|${ref.kind}|${String(ref.rid)}`, url, live: ref.kind === 'live' && !req.catchup,
      metadata: { title: row.name }, meta: { tuo: ref } as PlayerSource['meta'],
    };
    const e = extName(row.ext);
    if (e) src.hints = { filename: `${String(ref.rid)}.${e}` };
    if (row.logo) (src.metadata as { artworkUrl?: string }).artworkUrl = row.logo;
    if (ctx.target.canSetForbiddenHeaders && ex) {
      if (ex.headers) src.headers = Object.assign({}, ex.headers);
      if (ex.userAgent || ctx.cfg.userAgent) src.userAgent = (ex.userAgent || ctx.cfg.userAgent) as string;
    }
    return Promise.resolve(src);
  },
};
