// @monktv/source-core root entry: contract types plus the shared helpers. Zero runtime dependencies besides the
// @monktv/player-core peer (redactUrl/redactHeaders); never touches host globals at import time. The streaming JSON
// parser lives in './json-stream' and is never referenced from here.
export * from './types';
export { detectInput } from './detect';
export type { DetectOptions } from './detect';
export { cleanTitle, foldAscii, normalizeChannelName, isSeparatorName, variantKey, jaroWinkler, tokenDice, titlesAgree } from './names';
export {
  parseUrl, parseQuery, queryValue, decodeBase64Utf8, decodeLegacyBase64Url, normalizeHost, splitTriplet, prepareInput,
  withDefaultScheme, parseXtreamStreamPath,
} from './input';
export type { UrlParts, Triplet, PreparedInput, XtreamStreamPath, XtreamStreamKind } from './input';
export {
  SECRET_PARAM_RE, TEMPLATE_PATTERNS, extFromString, extName, stripCredentials, hasCredentials, isSecretPrefix, buildFromTemplate,
  patternOf, templateOf, locatorUrl,
} from './url';
export { fnv1a32, ridFromM3uEntry, ridFromSeriesName } from './rid';
export type { M3uEntryIds } from './rid';
export { createHttpRouter, classifyFinalUrl, hostKeyOf, HttpError, isHttpError, DEFAULT_POLICY } from './http';
export type { HttpErrorKind, HttpRouterOptions, HttpRouterExt, RouterPolicy } from './http';
export { accountIdentity } from './account';
export { createAccountMeter, createConnectionGuard, LeaseSupersededError, MeterAbortError, NoSpareSlotError } from './guard';
export type { AccountMeter, ApiLane, LeasePurpose } from './guard';
export {
  addSource, resolveSourceRecord, loadActiveCfg, noteLiveSync, reprobeSourceRecord, wipeSourceSecrets, newSourceId, splitCfg,
  isInactiveStatus, REPROBE_INTERVAL_MS,
} from './record';
export type { LiveSyncOutcome, ReprobeResult } from './record';
export { readJsonBounded, INGEST_LIMITS, ingestLimitsFor, JsonBoundedError } from './json';
export type { ReadJsonBoundedOptions, ReadJsonBoundedResult, JsonStreamModule, JsonBoundedErrorKind } from './json';
export { serverLocalParts, supportsTimeZone, clockSkewMs, formatTimeshiftStart, serverOffsetMin } from './time';
export type { LocalParts } from './time';
export { createRedactingLogger, maskSecrets, redactForLog } from './log';
export { createLessonStore, createMemoryKv, LESSON_TTL } from './lessons';
export type { KvSyncLike } from './lessons';
