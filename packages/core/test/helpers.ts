import { caps as WEB } from '../src/caps/web';
const WEB_CAPABILITIES = WEB.table as Capabilities['static'] extends never ? never : Record<string, Capabilities['static']>;
import { evaluateFormat } from '../src/evaluate';
import type { Capabilities, DecoderProbe, EngineAdapter, EngineId, PlatformId, SourceKind } from '../src/types';

export function caps(platform: PlatformId, web: Partial<Capabilities['runtime']['web']> = {}, answers: Record<string, DecoderProbe> = {}): Capabilities {
  return {
    platform,
    static: WEB_CAPABILITIES[platform]!,
    runtime: {
      platform,
      web: { mse: true, managedMediaSource: false, eme: true, nativeHls: '', secureContext: true, pageOrigin: 'http://localhost:4000', pageProtocol: 'http:', ...web },
      answers,
      drm: {},
      probedAt: 0,
    },
  };
}

const KINDS: Record<EngineId, SourceKind[]> = { 'html-video': ['progressive', 'hls'], hlsjs: ['hls'], shaka: ['dash', 'hls'], mpegts: ['mpegts-live', 'flv-live', 'progressive'], media3: [], mpv: [] };
const RF: Record<EngineId, boolean> = { 'html-video': false, hlsjs: true, shaka: true, mpegts: false, media3: false, mpv: false };

export function fakeEngine(id: EngineId): EngineAdapter {
  return {
    id, kinds: KINDS[id], supportsRequestFilter: RF[id], isAvailable: () => true,
    evaluate: (s, k, c, ct) => evaluateFormat(id, s, k, c, { container: ct }),
    create: () => Promise.reject(new Error('not in unit tests')),
  };
}
export const ALL = (['html-video', 'hlsjs', 'shaka', 'mpegts'] as EngineId[]).map(fakeEngine);
export const yes = (via: DecoderProbe['via'] = 'MediaSource.isTypeSupported'): DecoderProbe => ({ supported: true, via });
export const no = (via: DecoderProbe['via'] = 'MediaSource.isTypeSupported'): DecoderProbe => ({ supported: false, via });
