/**
 * inspect: 'manifest' — reads codecs with the selected library's own parser.
 * hls.js: new Hls(); loadSource() without attachMedia; MANIFEST_PARSED gives levels and codecs; then destroy.
 */
export async function inspectHlsManifest(url: string, opts: { timeoutMs?: number; signal?: AbortSignal; xhrSetup?: (xhr: XMLHttpRequest, url: string) => void | Promise<void> } = {}): Promise<{ codecs?: string; live?: boolean } | null> {
  const { default: Hls } = await import('hls.js');
  const hls = new Hls({ autoStartLoad: false, ...(opts.xhrSetup ? { xhrSetup: opts.xhrSetup } : {}) });
  try {
    return await new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), opts.timeoutMs ?? 8000);
      opts.signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(null); });
      hls.on(Hls.Events.MANIFEST_PARSED, (_e, data) => {
        clearTimeout(timer);
        const set = new Set<string>();
        for (const l of data.levels) {
          if (l.videoCodec) set.add(l.videoCodec);
          if (l.audioCodec) set.add(l.audioCodec);
        }
        for (const t of hls.audioTracks) if (t.audioCodec) set.add(t.audioCodec);
        resolve(set.size ? { codecs: Array.from(set).join(',') } : {});
      });
      hls.on(Hls.Events.ERROR, (_e, d) => { if (d.fatal) { clearTimeout(timer); resolve(null); } });
      hls.loadSource(url);
    });
  } finally {
    hls.destroy();
  }
}
