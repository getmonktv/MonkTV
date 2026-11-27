export * from './types';
export { classifySource, extensionOf, type Classification, type SniffSignature } from './classify';
export { detectSignature } from './sniff';
export { defaultEngineOrder, selectEngine, type RankedEngine, type SelectContext } from './select';
export {
  evaluate, evaluateFormat, canPlayStatic, staticCapabilities, parseCodec, splitCodecs, probeMime, probeApiFor,
  probeRequests, runtimeName, MSE_ENGINES, type EvaluateOptions, type FormatContext, type ProbeRequest, type CodecInfo,
} from './evaluate';
export {
  ERROR_TABLE, isKnownCode, categoryOf, defaultRecovery, resolveRecovery, codeForHttpStatus, makeError, classifyError,
  type ErrorRule, type RecoveryContext,
} from './errors';
export { Store, initialState, emptyTracks } from './store';
export { Emitter } from './emitter';
export { redact, redactUrl, redactHeaders } from './redact';

export const PLUGIN_API_VERSION = 1 as const;
export const ENGINE_API_VERSION = 1 as const;
