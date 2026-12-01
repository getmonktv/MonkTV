// @monktv/player-subs-ass: optional ASS/SSA renderer (Q4) built on JASSUB, used unmodified through its documented
// options. The worker and WASM files ship as separate, replaceable files: the app passes their URLs
// (workerUrl / wasmUrl / modernWasmUrl), they are never inlined. JASSUB is LGPL-2.1-or-later: see THIRD_PARTY_NOTICES.
// Not referenced by the tizen/webos presets: ASS on TV stays disabled until device-tested.
import type { AbortSignalLike, MediaElementLike, SubtitleInput, SubtitleRenderer, TextTrack } from '@monktv/player-core';

export interface AssRendererOptions {
  /** URL of jassub/dist/worker/worker.js, served as a separate file (e.g. Vite: import workerUrl from 'jassub/dist/worker/worker.js?url'). */
  workerUrl: string;
  /** URL of jassub/dist/wasm/jassub-worker.wasm. */
  wasmUrl: string;
  /** URL of jassub/dist/wasm/jassub-worker-modern.wasm (SIMD). */
  modernWasmUrl?: string;
  fonts?: string[];
  availableFonts?: Record<string, string>;
  defaultFont?: string;
}

/** Feature detection only: JASSUB renders into an OffscreenCanvas from a worker running WebAssembly. */
export function assRendererAvailable(): boolean {
  return typeof OffscreenCanvas === 'function'
    && typeof WebAssembly === 'object'
    && typeof Worker === 'function'
    && typeof HTMLCanvasElement !== 'undefined'
    && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;
}

let nextId = 0;

/**
 * SubtitleRenderer for createPlayer({ subtitleRenderers: [assRenderer({...})] }).
 * Without OffscreenCanvas/WebAssembly isAvailable() is false and the player falls back to the engine's text path.
 */
export function assRenderer(opts: AssRendererOptions): SubtitleRenderer {
  return {
    id: 'jassub',
    formats: ['ass', 'ssa'],
    isAvailable: assRendererAvailable,
    async attach(video: MediaElementLike, sub: SubtitleInput, _ctx: { signal: AbortSignalLike }) {
      const { default: JASSUB } = await import('jassub');
      const content = 'content' in sub ? (typeof sub.content === 'string' ? sub.content : await sub.content.text()) : undefined;
      const instance = new JASSUB({
        video: video as HTMLVideoElement,
        ...(content !== undefined ? { subContent: content } : { subUrl: (sub as { url: string }).url }),
        workerUrl: opts.workerUrl,
        wasmUrl: opts.wasmUrl,
        ...(opts.modernWasmUrl ? { modernWasmUrl: opts.modernWasmUrl } : {}),
        ...(opts.fonts ? { fonts: opts.fonts } : {}),
        ...(opts.availableFonts ? { availableFonts: opts.availableFonts } : {}),
        ...(opts.defaultFont ? { defaultFont: opts.defaultFont } : {}),
      } as ConstructorParameters<typeof JASSUB>[0]);
      await instance.ready;
      const track: TextTrack = {
        id: `ass:${++nextId}`, origin: 'sidecar', format: sub.format, supported: true,
        language: sub.language, label: sub.label, forced: sub.forced, default: sub.default,
      };
      return {
        track,
        setOffset: (s: number) => { instance.timeOffset = s; },
        destroy: () => { void instance.destroy(); },
      };
    },
  };
}
