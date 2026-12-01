import { describe, expect, it } from 'vitest';
import { categoryOf, classifyError, ERROR_TABLE, isKnownCode, makeError, resolveRecovery } from '../src/errors';

describe('error table', () => {
  it('every code has a category, recovery and confidence', () => {
    for (const [code, rule] of Object.entries(ERROR_TABLE)) {
      expect(rule.category, code).toBeTruthy();
      expect(rule.recovery, code).toBeTruthy();
      expect(['certain', 'likely']).toContain(rule.defaultConfidence);
    }
  });
  it('required mappings', () => {
    expect(ERROR_TABLE.NETWORK_CORS).toEqual({ category: 'network-blocked', recovery: 'other-source', defaultConfidence: 'likely' });
    expect(ERROR_TABLE.NETWORK_MIXED_CONTENT).toEqual({ category: 'network-blocked', recovery: 'other-source', defaultConfidence: 'certain' });
    expect(ERROR_TABLE.NETWORK_UNAUTHORIZED.category).toBe('auth');
    expect(ERROR_TABLE.NETWORK_GONE).toMatchObject({ category: 'source-gone', recovery: 'refresh-source' });
    expect(ERROR_TABLE.NETWORK_RATE_LIMITED).toMatchObject({ category: 'rate-limit', recovery: 'retry-same' });
    expect(ERROR_TABLE.SOURCE_NOT_MEDIA).toMatchObject({ category: 'not-media', recovery: 'other-source' });
    expect(ERROR_TABLE.DRM_LICENSE_REQUEST_FAILED.recovery).toBe('retry-same');
    expect(ERROR_TABLE.DRM_ROBUSTNESS.recovery).toBe('none');
    expect(ERROR_TABLE.MEDIA_CORRUPT).toMatchObject({ category: 'media', recovery: 'other-engine' });
    expect(ERROR_TABLE.UNKNOWN).toMatchObject({ category: 'unknown', recovery: 'other-source', defaultConfidence: 'likely' });
    expect(ERROR_TABLE.ABORTED).toMatchObject({ category: 'aborted', recovery: 'none' });
  });
  it('runtime recovery refinements', () => {
    expect(resolveRecovery('UNSUPPORTED_CODEC', { hasOtherEngine: true })).toBe('other-engine');
    expect(resolveRecovery('UNSUPPORTED_CODEC', { hasOtherEngine: false })).toBe('other-source');
    expect(resolveRecovery('STALL_TIMEOUT', { live: true, phase: 'playback' })).toBe('retry-same');
    expect(resolveRecovery('NETWORK_TIMEOUT', { live: false, phase: 'startup' })).toBe('other-source');
    expect(resolveRecovery('NETWORK_HTTP_STATUS', { httpStatus: 503 })).toBe('retry-same');
    expect(resolveRecovery('NETWORK_HTTP_STATUS', { httpStatus: 400 })).toBe('other-source');
    expect(resolveRecovery('NETWORK_GONE', { canRefresh: false })).toBe('other-source');
  });
  it('open set helpers', () => {
    expect(isKnownCode('NETWORK_CORS')).toBe(true);
    expect(isKnownCode('FUTURE_CODE')).toBe(false);
    expect(categoryOf('FUTURE_CODE')).toBe('unknown');
  });
  it('makeError / classifyError', () => {
    const e = makeError('NETWORK_CORS', { message: 'x', phase: 'startup' });
    expect(e).toMatchObject({ category: 'network-blocked', recovery: 'other-source', confidence: 'likely', fatal: true, everPlayed: false });
    expect(classifyError(e)).toEqual(e);
    expect(classifyError(new Error('boom'))).toMatchObject({ code: 'UNKNOWN', confidence: 'likely' });
    expect(classifyError({ name: 'AbortError' }).code).toBe('ABORTED');
  });
  it('makeError: a missing field gets its default, in this order; a given one wins, even undefined; an unknown code uses the UNKNOWN rule', () => {
    const e = makeError('NETWORK_CORS', { params: { a: 1 } });
    expect(e).toStrictEqual({
      code: 'NETWORK_CORS', message: 'NETWORK_CORS', fatal: true, category: 'network-blocked', recovery: 'other-source',
      phase: 'startup', everPlayed: false, confidence: 'likely', params: { a: 1 },
    });
    expect(Object.keys(e)).toEqual(['code', 'message', 'fatal', 'category', 'recovery', 'phase', 'everPlayed', 'confidence', 'params']);
    const given = { message: 'm', fatal: false, category: 'media', recovery: 'none', phase: 'playback', everPlayed: true, confidence: 'certain' } as const;
    expect(makeError('NETWORK_CORS', given)).toStrictEqual({ code: 'NETWORK_CORS', ...given });
    const unset = { message: undefined, fatal: undefined, category: undefined, recovery: undefined, phase: undefined, everPlayed: undefined, confidence: undefined };
    expect(makeError('NETWORK_CORS', unset)).toStrictEqual({ code: 'NETWORK_CORS', ...unset });
    expect(makeError('FUTURE_CODE' as never)).toStrictEqual({ ...makeError('UNKNOWN'), code: 'FUTURE_CODE', message: 'FUTURE_CODE' });
  });
});
