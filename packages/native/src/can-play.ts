import { parseCodec, splitCodecs } from '@tuo/player-core';
import type { CanPlayOptions, CanPlayResult, CanPlayUnknown, CapabilityCell, CapabilitySet, CapsTable, PlaybackReason, PlaybackReasonCode, PlayerSource } from '@tuo/player-core';
import { canAddSidecar, classifyNative } from './source';

/**
 * Verdict from the caps table alone: no request and no probe. As in core's canPlayStatic() it is never 'yes': which
 * profiles, levels and sizes a decoder takes, and what HDMI passes through, is only known on the device.
 */
export function evaluateNative(source: PlayerSource, caps: CapsTable | undefined, options: CanPlayOptions = {}): CanPlayResult {
  const { kind, container, evidence: kindEvidence } = classifyNative(source);
  const set: CapabilitySet | undefined = caps?.table.android?.media3;
  const no: PlaybackReason[] = [], maybe: PlaybackReason[] = [], degraded: PlaybackReason[] = [];
  const unknowns: CanPlayUnknown[] = ['device-cell'];
  const unknown = (u: CanPlayUnknown) => { if (unknowns.indexOf(u) < 0) unknowns.push(u); };
  const reason = (code: PlaybackReasonCode, message: string, o: Partial<PlaybackReason> = {}): PlaybackReason =>
    ({ code, message, engine: 'media3', evidence: 'static', confidence: 'certain', ...o });
  /** A cell that is not 'yes': 'no' blocks, anything else is worth a word. */
  const check = (cell: CapabilityCell | undefined, code: PlaybackReasonCode, what: string, o: Partial<PlaybackReason> = {}) => {
    if (!set || cell?.level === 'yes') return;
    if (cell?.level === 'no') no.push(reason(code, `Media3 on Android does not play ${what}`, o));
    else maybe.push(reason(code, `${what} on Android depends on the device or on the build`, { ...o, confidence: 'likely' }));
  };

  if (options.engines && options.engines.indexOf('media3') < 0) no.push(reason('ENGINE_NOT_INSTALLED', 'Media3 is the only engine of this runtime'));
  if (!set) maybe.push(reason('UNKNOWN', 'No Android capability table (options.caps)', { confidence: 'likely' }));
  const protocol = /^([a-z][a-z0-9+.-]*):/i.exec(source.url)?.[1]?.toLowerCase();
  if (protocol && ['http', 'https', 'file', 'content'].indexOf(protocol) < 0) {
    no.push(reason('UNSUPPORTED_STREAMING_PROTOCOL', `${protocol}: URLs are not played by this runtime`, { scope: 'source', params: { protocol } }));
  }
  if (source.drm) no.push(reason('DRM_UNSUPPORTED_KEY_SYSTEM', 'DRM is not wired in this runtime yet', { scope: 'drm' }));
  check(set?.streaming[kind], 'UNSUPPORTED_STREAMING_PROTOCOL', `${kind} sources`, { scope: 'source', params: { kind } });
  if (container) check(set?.containers[container], 'UNSUPPORTED_CONTAINER', container.toUpperCase(), { scope: 'source', params: { container } });
  else if (kind === 'progressive') {
    unknown('container');
    maybe.push(reason('UNKNOWN', 'Container unknown: no extension, filename hint or mimeType', { confidence: 'likely', params: { missing: 'container' } }));
  }

  const codecs = splitCodecs(source.codecs).map((raw) => ({ raw, info: parseCodec(raw) }));
  if (!codecs.length) {
    unknown('codecs');
    maybe.push(reason('UNKNOWN', 'Codecs not declared', { confidence: 'likely', params: { missing: 'codecs' } }));
  }
  const audioTracks = codecs.filter((c) => c.info?.type === 'audio').length;
  for (const { raw, info } of codecs) {
    if (!info) {
      unknown('codecs');
      maybe.push(reason('UNKNOWN', `Codec '${raw}' is not recognised`, { confidence: 'likely', params: { codec: raw } }));
      continue;
    }
    const cell = (set?.codecs[info.type] as Record<string, CapabilityCell | undefined> | undefined)?.[info.id];
    const o: Partial<PlaybackReason> = { scope: info.type, params: { codec: raw } };
    // One of several audio tracks that does not play leaves the others.
    if (cell?.level === 'no' && info.type === 'audio' && audioTracks > 1) degraded.push(reason('UNSUPPORTED_CODEC', `Media3 on Android does not play ${raw}`, o));
    else check(cell, 'UNSUPPORTED_CODEC', raw, o);
  }
  for (const s of source.subtitles ?? []) {
    if (!canAddSidecar(s)) degraded.push(reason('UNSUPPORTED_SUBTITLE_FORMAT', `react-native-video adds SRT, VTT and TTML sidecars by URL only, not this ${s.format} one`, { scope: 'text', params: { format: s.format } }));
    else if (set && set.subtitles.sidecar[s.format]?.level !== 'yes') {
      degraded.push(reason('UNSUPPORTED_SUBTITLE_FORMAT', `${s.format} sidecars may not be shown on Android`, { scope: 'text', confidence: 'likely', params: { format: s.format } }));
    }
  }
  if ((options.inspect ?? 'none') === 'manifest' && kind !== 'progressive') unknown('manifest'); // nothing is ever requested

  const verdict = no.length ? 'no' : 'maybe';
  const reasons = no.concat(maybe);
  return {
    verdict, engine: no.length ? null : 'media3', kind, kindEvidence, ...(container ? { container } : {}), reasons, degraded,
    candidates: [{ engine: 'media3', verdict, reasons }], unknowns: no.length ? [] : unknowns,
  };
}
