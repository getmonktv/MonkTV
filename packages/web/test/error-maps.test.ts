/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { makeError, resolveRecovery } from '@tuo/player-core';
import { mapHlsError, type HlsErrorLike } from '../src/engines/map-hlsjs';
import { mapShakaError, type ShakaErrorLike } from '../src/engines/map-shaka';
import { mapMpegtsError } from '../src/engines/map-mpegts';

const fx = (n: string) => JSON.parse(readFileSync(resolve(__dirname, `../../core/errors/fixtures/${n}.json`), 'utf8')) as Array<{ name: string; payload: any; expect: Record<string, unknown> }>;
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
