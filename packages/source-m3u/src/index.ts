// @monktv/source-m3u root entry: worker side (DESIGN §2.3, §2.7, §2.8).
import { isHttpError } from '@monktv/source-core';
import type { ProbeResult, SourceContext, SourcePlugin, SyncSession } from '@monktv/source-core';
import { m3uDescriptor } from './descriptor';
import type { M3uCfg } from './descriptor';
import { createSession, openPlaylist } from './sync';

export { m3uDescriptor } from './descriptor';
export type { M3uCfg } from './descriptor';
export { MAX_LINE } from './ingest';

/** The probe reads at most this many bytes, then cancels the body. */
export const PROBE_MAX_BYTES = 65536;

const HEAD_RE = /^\uFEFF?\s*#EXT(M3U|INF)/;
const HLS_RE = /#EXT-X-(TARGETDURATION|STREAM-INF|MEDIA-SEQUENCE|VERSION|PLAYLIST-TYPE)\b/;

/** Whether the start of a body looks like an M3U playlist (#EXTM3U, or a header-less list starting with #EXTINF). */
export function looksLikeM3u(head: string): boolean {
  return HEAD_RE.test(head);
}

async function probe(cfg: M3uCfg, ctx: SourceContext): Promise<ProbeResult<M3uCfg>> {
  if (typeof cfg.text === 'string') return looksLikeM3u(cfg.text.slice(0, 1024)) ? { ok: true, cfg } : { ok: false, reason: 'not-this-protocol' };
  if (!cfg.url) return { ok: false, reason: 'not-this-protocol' };
  try {
    // maxBytes is enforced here, not by the router: its maxBytes rejects any body whose Content-Length is larger,
    // and every real playlist is larger than 64 KiB.
    const res = await openPlaylist(cfg, ctx, ctx.signal);
    const body = res.body;
    if (res.status < 200 || res.status >= 300 || !body) {
      if (body) body.cancel().catch(() => undefined);
      return { ok: false, reason: res.status === 401 || res.status === 403 ? 'auth-rejected' : 'network' };
    }
    const dec = new TextDecoder('utf-8');
    let head = '', n = 0;
    try {
      while (n < PROBE_MAX_BYTES) {
        const c = await body.read();
        if (c.done || !c.value) break;
        n += c.value.length;
        head += dec.decode(c.value, { stream: true });
        // Two lines are enough: the header, then #EXTINF (a channel list) or an #EXT-X- tag (an HLS stream playlist).
        const lines = head.replace(/^\uFEFF?\s+/, '').split(/\r?\n/);
        if (lines.length > 2 || (lines.length > 1 && !/^#EXTM3U/i.test(lines[0] ?? ''))) break;
      }
    } finally { body.cancel().catch(() => undefined); }
    // An HLS playlist (a stream, not a channel list) passes the #EXTM3U check: reject it, or every sync would fetch it
    // again and a panel would count each fetch as a session.
    if (HLS_RE.test(head)) return { ok: false, reason: 'not-this-protocol' };
    return looksLikeM3u(head) ? { ok: true, cfg } : { ok: false, reason: 'not-this-protocol' };
  } catch (e) {
    if (isHttpError(e)) {
      if (e.kind === 'cooldown' || e.kind === 'aborted') throw e;
      if (e.kind === 'cors' || e.kind === 'timeout' || e.kind === 'mixed-content') return { ok: false, reason: e.kind };
    }
    return { ok: false, reason: 'network' };
  }
}

export const m3uSource: SourcePlugin<M3uCfg> = {
  ...m3uDescriptor,
  probe,
  open(cfg: M3uCfg, ctx: SourceContext): SyncSession { return createSession(cfg, ctx); },
};
