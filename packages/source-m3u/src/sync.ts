// SyncSession of the M3U plugin: one GET, streamed through TextDecoder#decode(u8, {stream:true}) (Chrome 68: no
// TextDecoderStream) into the single-pass ingest; sink operations are awaited between reads (backpressure).
import { HttpError } from '@tuo/source-core';
import type {
  AbortSignalLike, ByteReaderLike, CatalogSinks, HttpResult, MediaKind, SourceContext, SyncOptions, SyncReport, SyncSession,
} from '@tuo/source-core';
import type { M3uCfg } from './descriptor';
import { createIngest } from './ingest';
import type { Ingest, SinkOp } from './ingest';

const TEXT_SLICE = 65536;
const PAUSE_POLL_MS = 50;

const abortError = (): HttpError => new HttpError('aborted', 'sync aborted');

/** Resolves when `paused()` turns false; rejects on abort. Polls (the contract has no resume event). */
export function whilePaused(paused: () => boolean, signal: AbortSignalLike): Promise<void> {
  if (signal.aborted) return Promise.reject(abortError());
  if (!paused()) return Promise.resolve();
  return new Promise((resolve, reject) => {
    let h: ReturnType<typeof setTimeout> | undefined;
    const onAbort = (): void => { if (h !== undefined) clearTimeout(h); reject(abortError()); };
    const tick = (): void => {
      if (signal.aborted) return;
      if (!paused()) { signal.removeEventListener('abort', onAbort); resolve(); return; }
      h = setTimeout(tick, PAUSE_POLL_MS);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    tick();
  });
}

/** Request headers for the playlist: a User-Agent only where the transport may set it (native). */
export function requestHeaders(cfg: M3uCfg, ctx: SourceContext): Record<string, string> | undefined {
  return cfg.userAgent && ctx.target.canSetForbiddenHeaders ? { 'User-Agent': cfg.userAgent } : undefined;
}

export function openPlaylist(cfg: M3uCfg, ctx: SourceContext, signal: AbortSignalLike): Promise<HttpResult> {
  const url = cfg.url as string;
  const o: Parameters<ReturnType<SourceContext['http']['for']>['get']>[1] = { as: 'bytes', lane: 'background', signal };
  const headers = requestHeaders(cfg, ctx);
  if (headers) o.headers = headers;
  return ctx.http.for(url).get(url, o);
}

async function apply(op: SinkOp, sinks: CatalogSinks): Promise<void> {
  if (op.t === 'eps') { if (sinks.episodes) await sinks.episodes.episodes(op.series, op.rows); return; }
  const sink = sinks[op.kind] as { categories(c: unknown): void; rows(b: unknown, e?: unknown): void | Promise<void> } | undefined;
  if (!sink) return;
  if (op.t === 'cats') sink.categories(op.cats);
  else await (op.extras ? sink.rows(op.rows, op.extras) : sink.rows(op.rows));
}

export function createSession(cfg: M3uCfg, ctx: SourceContext): SyncSession {
  let xmltv: string[] = cfg.epgUrl ? [cfg.epgUrl] : [];
  let disposed = false;
  return {
    epg: { xmltvUrls: () => xmltv.slice() },
    dispose(): void { disposed = true; },
    async sync(kinds: readonly MediaKind[], sinks: CatalogSinks, opts: SyncOptions): Promise<SyncReport[]> {
      if (disposed) throw new Error('m3u: session disposed');
      const t0 = ctx.now();
      const signal = opts.signal;
      const use: CatalogSinks = {};
      for (const k of kinds) if (sinks[k]) (use as Record<string, unknown>)[k] = sinks[k];
      if (sinks.episodes && kinds.indexOf('series') >= 0) use.episodes = sinks.episodes;
      const ing: Ingest = createIngest(use, opts.limits, cfg.url);
      const drain = async (): Promise<void> => {
        for (const op of ing.take()) {
          if (signal.aborted) throw abortError();
          await apply(op, use);
        }
        if (signal.aborted) throw abortError();
      };

      if (typeof cfg.text === 'string') {
        const text = cfg.text;
        for (let i = 0; i < text.length; i += TEXT_SLICE) {
          await whilePaused(opts.paused, signal);
          ing.text(text.slice(i, i + TEXT_SLICE));
          await drain();
        }
      } else {
        if (!cfg.url) throw new Error('m3u: no playlist url or text');
        await whilePaused(opts.paused, signal);
        const res = await openPlaylist(cfg, ctx, signal);
        if (res.status < 200 || res.status >= 300 || !res.body) {
          if (res.body) res.body.cancel().catch(() => undefined);
          throw new HttpError('network', `playlist answered HTTP ${res.status}`, { status: res.status });
        }
        await pump(res.body, ing, drain, opts, signal);
      }
      ing.end();
      await drain();
      xmltv = cfg.epgUrl ? [cfg.epgUrl] : ing.epgUrls();
      const s = ing.stats;
      ctx.log.info('m3u: sync done', { entries: s.entries, episodes: s.episodes, episodesSkipped: s.episodesSkipped, longLines: s.longLines,
        missingUrl: s.missingUrl, noExtinf: s.noExtinf, noSink: s.noSink, ms: ctx.now() - t0 });
      return ing.reports(kinds, ctx.now() - t0);
    },
  };
}

async function pump(reader: ByteReaderLike, ing: Ingest, drain: () => Promise<void>, opts: SyncOptions, signal: AbortSignalLike): Promise<void> {
  const dec = new TextDecoder('utf-8');
  let onAbort: (() => void) | undefined;
  const aborted = new Promise<never>((_r, reject) => {
    onAbort = (): void => { reject(abortError()); reader.cancel().catch(() => undefined); };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  aborted.catch(() => undefined);
  let done = false;
  try {
    for (;;) {
      if (signal.aborted) throw abortError();
      if (opts.paused()) await whilePaused(opts.paused, signal);
      const c = await Promise.race([reader.read(), aborted]);
      if (c.done) { done = true; break; }
      if (c.value) ing.text(dec.decode(c.value, { stream: true }));
      await drain();
    }
    ing.text(dec.decode());
  } finally {
    if (onAbort) signal.removeEventListener('abort', onAbort);
    if (!done) reader.cancel().catch(() => undefined);
  }
}
