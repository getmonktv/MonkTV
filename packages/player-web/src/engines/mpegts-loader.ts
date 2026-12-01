// A fetch + ReadableStream loader for mpegts.js, passed as `config.customLoader` (typed in mpegts.d.ts: "Should
// implement `BaseLoader` interface") and built on the BaseLoader / LoaderStatus / LoaderErrors that mpegts.js exports.
//
// Why: mpegts.js 1.8.2's FetchStreamLoader.abort() skips AbortController.abort() on Chrome while it is buffering
// (src/io/fetch-stream-loader.js:174-185) and only cancels the reader when the next chunk arrives (:209-214). After
// unload()/destroy() the HTTP connection therefore stays open until the provider sends more data (on a stalled source:
// indefinitely), and a channel change opens the next stream while the previous one is still connected, which an IPTV
// panel with max_connections = 1 counts as two (ARVIO #849). Chrome, Tizen and webOS all take that branch.
// This loader always aborts the fetch, synchronously, on abort()/destroy(); everything else mirrors FetchStreamLoader
// (seek handler config, headers, redirect report, Content-Length, early-EOF detection).

/** The parts of the mpegts.js namespace this loader needs (all exported by mpegts.js 1.8). */
export interface MpegtsLoaderNs {
  BaseLoader: new (typeName: string) => BaseLoaderLike;
  LoaderStatus: { kIdle: number; kConnecting: number; kBuffering: number; kError: number; kComplete: number };
  LoaderErrors: { EXCEPTION: string; HTTP_STATUS_CODE_INVALID: string; EARLY_EOF: string };
}

interface BaseLoaderLike {
  _status: number;
  _needStash: boolean;
  destroy(): void;
  isWorking(): boolean;
  onContentLengthKnown: ((n: number) => void) | null;
  onURLRedirect: ((url: string) => void) | null;
  onDataArrival: ((chunk: ArrayBuffer, byteStart: number, receivedLength: number) => void) | null;
  onError: ((type: string, info: { code: number; msg: string }) => void) | null;
  onComplete: ((from: number, to: number) => void) | null;
}

interface SeekHandlerLike {
  getConfig(url: string, range: { from: number; to: number }): { url: string; headers?: Record<string, string> | object };
  removeURLParameters(url: string): string;
}
interface LoaderConfig { reuseRedirectedURL?: boolean; headers?: Record<string, string>; referrerPolicy?: ReferrerPolicy }
interface DataSourceLike { url: string; redirectedURL?: string; cors?: boolean; withCredentials?: boolean; referrerPolicy?: ReferrerPolicy }

/** True when the host has what the loader needs (fetch with streaming bodies and AbortController). */
export function canUseAbortingLoader(lib: Partial<MpegtsLoaderNs> | undefined): lib is MpegtsLoaderNs {
  return !!lib && typeof lib.BaseLoader === 'function' && !!lib.LoaderStatus && !!lib.LoaderErrors
    && typeof fetch === 'function' && typeof ReadableStream !== 'undefined' && typeof AbortController !== 'undefined' && typeof Headers !== 'undefined';
}

export function abortingFetchLoader(lib: MpegtsLoaderNs): new (seekHandler: SeekHandlerLike, config: LoaderConfig) => BaseLoaderLike {
  const S = lib.LoaderStatus;
  const E = lib.LoaderErrors;
  class AbortingFetchLoader extends lib.BaseLoader {
    private ac: AbortController | null = null;
    private contentLength: number | null = null;
    private received = 0;
    private range = { from: 0, to: -1 };
    constructor(private seekHandler: SeekHandlerLike, private config: LoaderConfig) {
      super('fetch-stream-loader');
      this._needStash = true;
    }

    destroy(): void {
      if (this.isWorking()) this.abort();
      super.destroy();
    }

    open(dataSource: DataSourceLike, range: { from: number; to: number }): void {
      this.range = range;
      this.received = 0;
      this.contentLength = null;
      const sourceUrl = this.config.reuseRedirectedURL && dataSource.redirectedURL ? dataSource.redirectedURL : dataSource.url;
      const seek = this.seekHandler.getConfig(sourceUrl, range);
      const headers = new Headers();
      const sh = seek.headers as Record<string, string> | undefined;
      if (sh && typeof sh === 'object') for (const k of Object.keys(sh)) headers.append(k, sh[k]!);
      const ch = this.config.headers;
      if (ch && typeof ch === 'object') for (const k of Object.keys(ch)) headers.append(k, ch[k]!);
      const ac = new AbortController();
      this.ac = ac;
      const init: RequestInit = {
        method: 'GET', headers, mode: dataSource.cors === false ? 'same-origin' : 'cors', cache: 'default',
        referrerPolicy: dataSource.referrerPolicy ?? 'no-referrer-when-downgrade', signal: ac.signal,
      };
      if (dataSource.withCredentials) init.credentials = 'include';
      this._status = S.kConnecting;
      fetch(seek.url, init).then((res) => {
        if (ac.signal.aborted || !res.ok || !res.body) {
          res.body?.cancel().catch(() => undefined);
          if (ac.signal.aborted) { this._status = S.kIdle; return undefined; }
          this._status = S.kError;
          this.onError?.(E.HTTP_STATUS_CODE_INVALID, { code: res.status, msg: res.statusText });
          return undefined;
        }
        if (res.url && res.url !== seek.url && this.onURLRedirect) this.onURLRedirect(this.seekHandler.removeURLParameters(res.url));
        const len = res.headers.get('Content-Length');
        if (len !== null) {
          this.contentLength = parseInt(len, 10);
          if (this.contentLength && this.onContentLengthKnown) this.onContentLengthKnown(this.contentLength);
        }
        return this.pump(res.body.getReader(), ac);
      }).catch((e: unknown) => {
        if (ac.signal.aborted) return;
        this._status = S.kError;
        this.onError?.(E.EXCEPTION, { code: -1, msg: String((e as Error)?.message ?? e) });
      });
    }

    /** Always aborts the fetch (the connection closes now, not on the next chunk). */
    abort(): void {
      const ac = this.ac;
      if (ac && !ac.signal.aborted) { try { ac.abort(); } catch { /* already settled */ } }
    }

    private async pump(reader: ReadableStreamDefaultReader<Uint8Array>, ac: AbortController): Promise<void> {
      for (;;) {
        let r: ReadableStreamReadResult<Uint8Array>;
        try {
          r = await reader.read();
        } catch (e) {
          if (ac.signal.aborted) { this._status = S.kComplete; return; }
          this._status = S.kError;
          const err = e as { code?: number; message?: string };
          const early = (err.code === 19 || err.message === 'network error') && (this.contentLength === null || this.received < this.contentLength);
          this.onError?.(early ? E.EARLY_EOF : E.EXCEPTION, early ? { code: err.code ?? -1, msg: 'Fetch stream meet Early-EOF' } : { code: err.code ?? -1, msg: String(err.message ?? e) });
          return;
        }
        if (ac.signal.aborted) { this._status = S.kComplete; reader.cancel().catch(() => undefined); return; }
        if (r.done) {
          if (this.contentLength !== null && this.received < this.contentLength) {
            this._status = S.kError;
            this.onError?.(E.EARLY_EOF, { code: -1, msg: 'Fetch stream meet Early-EOF' });
          } else {
            this._status = S.kComplete;
            this.onComplete?.(this.range.from, this.range.from + this.received - 1);
          }
          return;
        }
        this._status = S.kBuffering;
        const v = r.value;
        const chunk = v.byteOffset === 0 && v.byteLength === v.buffer.byteLength ? v.buffer as ArrayBuffer : v.slice().buffer as ArrayBuffer;
        const start = this.range.from + this.received;
        this.received += chunk.byteLength;
        this.onDataArrival?.(chunk, start, this.received);
      }
    }
  }
  return AbortingFetchLoader as unknown as new (seekHandler: SeekHandlerLike, config: LoaderConfig) => BaseLoaderLike;
}
