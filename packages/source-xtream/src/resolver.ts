// @tuo/source-xtream/resolver: UI-thread PlayResolver, pure: no network per zap (DESIGN §2.3, §2.6).
// Play URLs are built from the credential record at play time (credentials path-encoded, ARVIO
// IptvPlaybackUrlResolver.kt:18-33); scheme, port and sub-path of the typed base are kept.
import type { PlayerSource, SourceMeta } from '@tuo/player-core';
import { LESSON_TTL, extName, formatTimeshiftStart, serverLocalParts } from '@tuo/source-core';
import type { PlayRequest, PlayResolver, ResolveContext } from '@tuo/source-core';
import type { XtreamCfg } from './descriptor';

type Fmt = 'm3u8' | 'ts';
const enc = encodeURIComponent;
const vodExt = (ext: number | undefined): string => (ext && extName(ext)) || 'mp4';

/**
 * Live format: a stored lesson (`nohls:` / `nots:`, 7 d) > user preference > ts when this device may hold one stream on
 * the account (`ctx.connectionLimit` ≤ 1: a panel keeps counting an HLS session for seconds after the player stopped, so
 * a zap would hold two, DESIGN §2.4) > detection hint > target order. Only formats the target lists are chosen.
 * `cfg.outputs` (allowed_output_formats) is a tie-break used only when the target states no order, and never a gate:
 * panels misreport it. `alternate` swaps to the other format once; the lesson is stored by `played()` only when that
 * swap actually played (§2.6).
 */
export function liveFormat(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): Fmt {
  return pickLive(req, ctx).f;
}

function pickLive(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): { f: Fmt; swapped: boolean } {
  const { cfg, lessons } = ctx;
  const allowed: readonly Fmt[] = ctx.target.liveFormats.length ? ctx.target.liveFormats : [];
  const ok = (f: string | undefined): f is Fmt => (f === 'm3u8' || f === 'ts') && (!allowed.length || allowed.indexOf(f) >= 0);
  const k = `${req.ref.source}:${req.ref.rid}`;
  const pref = cfg.formatPreference;
  const outs = cfg.outputs || [];
  const tie = outs.filter(ok)[0];
  const single = ctx.connectionLimit !== undefined && ctx.connectionLimit <= 1 && !req.catchup;
  let f: Fmt = lessons.get(`nohls:${k}`) && ok('ts') ? 'ts'
    : lessons.get(`nots:${k}`) && ok('m3u8') ? 'm3u8'
      : ok(pref) ? pref : single && ok('ts') ? 'ts' : ok(cfg.formatHint) ? cfg.formatHint : allowed[0] || tie || 'm3u8';
  let swapped = false;
  if (req.alternate && !req.catchup) {
    const other: Fmt = f === 'm3u8' ? 'ts' : 'm3u8';
    if (ok(other)) { f = other; swapped = true; }
  }
  return { f, swapped };
}

/**
 * Catch-up URL. Shape 0 `/timeshift/{u}/{p}/{durMin}/{YYYY-MM-DD:HH-MM}/{id}.{ext}`, then the timeshift.php variants
 * (1 `/streaming/timeshift.php`, 2 `/timeshift.php`). The start is rendered in server-local time (IANA zone, else the
 * fixed offset). `alternate` advances to the next shape and remembers it per source for 30 d.
 */
function catchupUrl(req: PlayRequest, ctx: ResolveContext<XtreamCfg>, base: string, u: string, p: string, ext: Fmt): string {
  const { cfg, lessons } = ctx;
  const c = req.catchup as NonNullable<PlayRequest['catchup']>;
  // The catch-up window is judged on the server clock (device clock + skew; TVs without NTP).
  if (c.start * 1000 > Date.now() + (cfg.skewMs || 0)) throw new Error('xtream: catch-up start is in the future');
  const dur = Math.max(1, Math.ceil(c.durationSec / 60));
  const t = formatTimeshiftStart(serverLocalParts(c.start, { tz: cfg.serverTz, offsetMin: cfg.serverOffsetMin || 0 }));
  const lk = `tshape:${req.ref.source}`;
  let shape = Number(lessons.get(lk)) || 0;
  if (req.alternate) {
    if (++shape > 2) { lessons.set(lk, '', 0); throw new Error('xtream: no further catch-up URL shape'); }
    lessons.set(lk, String(shape), LESSON_TTL.catchupShape);
  }
  const id = req.ref.rid;
  return shape
    ? `${base}${shape === 1 ? '/streaming' : ''}/timeshift.php?username=${u}&password=${p}&stream=${id}&start=${t}&duration=${dur}`
    : `${base}/timeshift/${u}/${p}/${dur}/${t}/${id}.${ext}`;
}

function build(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): PlayerSource {
  const { cfg } = ctx;
  const { ref, row } = req;
  const base = cfg.base.replace(/\/+$/, '');
  const u = enc(cfg.user), p = enc(cfg.pass);
  let id = `${ref.source}|${ref.kind}|${ref.rid}`;
  let url: string, file: string, live = false;
  if (ref.kind === 'live') {
    const ext = liveFormat(req, ctx);
    file = `${ref.rid}.${ext}`;
    if (req.catchup) url = catchupUrl(req, ctx, base, u, p, ext);
    else { url = `${base}/live/${u}/${p}/${file}`; live = true; }
  } else if (ref.kind === 'movie') {
    file = `${ref.rid}.${vodExt(row.containerExt || row.ext)}`;
    url = `${base}/movie/${u}/${p}/${file}`;
  } else {
    const e = req.episode;
    if (!e) throw new Error('xtream: a series play request needs an episode');
    file = `${e.rid}.${vodExt(e.ext)}`;
    url = `${base}/series/${u}/${p}/${file}`;
    id += `|e|${e.rid}`;
  }
  const src: PlayerSource = {
    id, url, live, hints: { filename: file }, metadata: { title: row.name },
    meta: { tuo: ref } as SourceMeta,
    // No `refresh`: Xtream URLs are static, so a refresh would hand the same URL back and the player would reopen it at
    // once after a 401/403/404 (an extra connection on a panel that just refused, ARVIO #866 point 1).
  };
  if (row.logo && src.metadata) src.metadata.artworkUrl = row.logo;
  return src;
}

export const xtreamResolver: PlayResolver<XtreamCfg> = {
  plugin: 'xtream',
  resolve(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): Promise<PlayerSource> {
    try { return Promise.resolve(build(req, ctx)); } catch (e) { return Promise.reject(e); }
  },
  played(req: PlayRequest, ctx: ResolveContext<XtreamCfg>): void {
    // The format swap worked: remember it for this channel (7 d) and drop the opposite lesson.
    if (req.ref.kind !== 'live' || req.catchup || !req.alternate) return;
    const { f, swapped } = pickLive(req, ctx);
    if (!swapped) return;
    const k = `${req.ref.source}:${req.ref.rid}`;
    ctx.lessons.set(`${f === 'ts' ? 'nohls' : 'nots'}:${k}`, '1', LESSON_TTL.formatSwap);
    ctx.lessons.set(`${f === 'ts' ? 'nots' : 'nohls'}:${k}`, '', 0);
  },
};
