/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { makeError, resolveRecovery } from '@monktv/player-core';
import { isCrossOrigin, networkMessage } from '../src/engines/common';
import { mapHlsError, type HlsErrorLike } from '../src/engines/map-hlsjs';
import { mapShakaError, type ShakaErrorLike } from '../src/engines/map-shaka';
import { mapMpegtsError } from '../src/engines/map-mpegts';

const fx = (n: string) => JSON.parse(readFileSync(resolve(__dirname, `../../player-core/errors/fixtures/${n}.json`), 'utf8')) as Array<{ name: string; payload: any; expect: Record<string, unknown> }>;
const crossOrigin = (u: string) => !u.startsWith('http://localhost:4000');

function finish(m: { code: any; confidence: any; httpStatus?: number; retryAfterMs?: number }) {
  const e = makeError(m.code, { confidence: m.confidence, ...(m.retryAfterMs !== undefined ? { retryAfterMs: m.retryAfterMs } : {}) });
  e.recovery = resolveRecovery(e.code, { httpStatus: m.httpStatus, phase: 'startup', live: false, hasOtherEngine: true, canRefresh: true });
  return e;
}

describe('engine error fixtures', () => {
  it.each(fx('hlsjs'))('hls.js: $name', ({ payload, expect: ex }) => {
    expect(finish(mapHlsError(payload as HlsErrorLike, crossOrigin))).toMatchObject(ex);
  });
  it.each(fx('shaka'))('Shaka: $name', ({ payload, expect: ex }) => {
    expect(finish(mapShakaError(payload as ShakaErrorLike, crossOrigin))).toMatchObject(ex);
  });
  it.each(fx('mpegts'))('mpegts.js: $name', ({ payload, expect: ex }) => {
    expect(finish(mapMpegtsError(payload.type, payload.detail, payload.info, payload.url, crossOrigin))).toMatchObject(ex);
  });
});

describe('network status -> every returned field', () => {
  beforeAll(() => { vi.stubGlobal('location', { href: 'http://localhost:4000/', origin: 'http://localhost:4000' }); });
  afterAll(() => { vi.unstubAllGlobals(); });

  const CODES = { 401: 'NETWORK_UNAUTHORIZED', 403: 'NETWORK_FORBIDDEN', 404: 'NETWORK_GONE', 429: 'NETWORK_RATE_LIMITED', 458: 'NETWORK_HTTP_STATUS', 509: 'NETWORK_HTTP_STATUS' } as const;
  const blocked = (url: string) => (url.startsWith('http://localhost:4000') ? 'NETWORK_UNREACHABLE' as const : 'NETWORK_CORS' as const);
  const cases = ['http://localhost:4000/a', 'http://other.test/a'].flatMap((url) =>
    ([0, undefined, 401, 403, 404, 429, 458, 509] as const).map((status) => ({ url, status })));

  it.each(cases)('$status $url', ({ url, status }) => {
    const httpStatus = status ?? 0;
    const code = status ? CODES[status] : blocked(url);
    const confidence = status ? 'certain' : 'likely';
    const retryAfterMs = status === 429 ? 7000 : undefined;

    const hls: HlsErrorLike = {
      details: 'fragLoadError', fatal: true, url, networkDetails: { getResponseHeader: () => '7' },
      ...(status === undefined ? {} : { response: { code: status } }),
    };
    expect(mapHlsError(hls, isCrossOrigin)).toStrictEqual({
      code, confidence, message: `${networkMessage(code, httpStatus, 'hls.js')} (fragLoadError)`, httpStatus, retryAfterMs, scope: 'network',
    });

    expect(mapMpegtsError('NetworkError', 'HttpStatusCodeInvalid', status === undefined ? undefined : { code: status }, url, isCrossOrigin)).toStrictEqual({
      code, confidence, message: `${networkMessage(code, httpStatus, 'mpegts.js')} (HttpStatusCodeInvalid)`, httpStatus, scope: 'network',
    });
    // A fetch exception has no status, whatever info.code says.
    expect(mapMpegtsError('NetworkError', 'Exception', { code: status, msg: 'm' }, url, isCrossOrigin)).toStrictEqual({
      code: blocked(url), confidence: 'likely', message: `${networkMessage(blocked(url), 0, 'mpegts.js')} (Exception: m)`, httpStatus: 0, scope: 'network',
    });

    const shaka = (c: number): ShakaErrorLike => ({ severity: 2, category: 1, code: c, data: [url, status, '', { 'retry-after': '7' }] });
    expect(mapShakaError(shaka(1001), isCrossOrigin)).toStrictEqual({
      code, confidence, message: `${networkMessage(code, httpStatus, 'Shaka')} (Shaka error 1001 BAD_HTTP_STATUS)`, fatal: true, httpStatus, scope: 'network',
      ...(retryAfterMs === undefined ? {} : { retryAfterMs }),
    });
    expect(mapShakaError(shaka(1002), isCrossOrigin)).toStrictEqual({
      code: blocked(url), confidence: 'likely', message: `${networkMessage(blocked(url), 0, 'Shaka')} (Shaka error 1002 HTTP_ERROR)`, fatal: true, httpStatus: 0, scope: 'network',
    });
  });
});
