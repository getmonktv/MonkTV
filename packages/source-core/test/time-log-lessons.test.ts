import { describe, expect, it } from 'vitest';
import {
  clockSkewMs, createLessonStore, createMemoryKv, createRedactingLogger, formatTimeshiftStart, LESSON_TTL, maskSecrets, serverLocalParts,
  serverOffsetMin, supportsTimeZone,
} from '../src/index';

const at = (iso: string): number => Date.parse(iso) / 1000;
const fmt = (epoch: number, o: { tz?: string; offsetMin: number }): string => formatTimeshiftStart(serverLocalParts(epoch, o));

describe('server-local time (§2.6)', () => {
  it('Europe/Rome DST end 2026-10-25 (03:00 CEST → 02:00 CET)', () => {
    const tz = 'Europe/Rome';
    expect(fmt(at('2026-10-24T23:30:00Z'), { tz, offsetMin: 60 })).toBe('2026-10-25:01-30'); // CEST +2
    expect(fmt(at('2026-10-25T00:30:00Z'), { tz, offsetMin: 60 })).toBe('2026-10-25:02-30'); // first 02:30 (CEST)
    expect(fmt(at('2026-10-25T01:30:00Z'), { tz, offsetMin: 60 })).toBe('2026-10-25:02-30'); // second 02:30 (CET)
    expect(fmt(at('2026-10-25T02:30:00Z'), { tz, offsetMin: 120 })).toBe('2026-10-25:03-30'); // CET +1, the stale offset is ignored
  });
  it('Europe/Rome DST start 2027-03-28 (02:00 CET → 03:00 CEST)', () => {
    const tz = 'Europe/Rome';
    expect(fmt(at('2027-03-28T00:59:00Z'), { tz, offsetMin: 60 })).toBe('2027-03-28:01-59');
    expect(fmt(at('2027-03-28T01:00:00Z'), { tz, offsetMin: 60 })).toBe('2027-03-28:03-00');
    expect(fmt(at('2027-03-27T23:00:00Z'), { tz, offsetMin: 60 })).toBe('2027-03-28:00-00'); // midnight is 00, never 24
  });
  it('fixed-offset fallback: no zone, or a zone the runtime rejects', () => {
    expect(supportsTimeZone('Europe/Rome')).toBe(true);
    expect(supportsTimeZone('Not/AZone')).toBe(false);
    expect(fmt(at('2026-10-25T01:30:00Z'), { offsetMin: 60 })).toBe('2026-10-25:02-30');
    expect(fmt(at('2026-10-25T01:30:00Z'), { tz: 'Not/AZone', offsetMin: -300 })).toBe('2026-10-24:20-30');
    expect(serverLocalParts(at('2026-01-02T03:04:05Z'), { offsetMin: 0 })).toEqual({ year: 2026, month: 1, day: 2, hour: 3, minute: 4, second: 5 });
  });
  it('server offset from time_now vs timestamp_now, and clock skew', () => {
    const ts = at('2026-11-28T13:00:07Z');
    expect(serverOffsetMin('2026-11-28 14:00:00', ts)).toBe(60);
    expect(serverOffsetMin('2026-11-28 08:00:00', ts)).toBe(-300);
    expect(serverOffsetMin('garbage', ts)).toBeUndefined();
    expect(clockSkewMs(1_800_000_000, 1_800_000_000_000 - 90_000)).toBe(90_000);
    expect(clockSkewMs(1_800_000_000, 1_800_000_000_000)).toBe(0);
  });
});

describe('createRedactingLogger', () => {
  it('masks every secret (raw and percent-encoded) and sensitive query values', () => {
    const lines: unknown[][] = [];
    const sink = { debug: (...a: unknown[]) => lines.push(a), info: (...a: unknown[]) => lines.push(a), warn: (...a: unknown[]) => lines.push(a), error: (...a: unknown[]) => lines.push(a) };
    let secrets = ['p@ss/1', 'u1'];
    const log = createRedactingLogger(sink, () => secrets);
    log.info('GET https://panel.example.test/live/u1/p%40ss%2F1/1.ts?token=abc', { url: 'https://panel.example.test/get.php?username=u1&password=p@ss/1', headers: { Cookie: 'c' }, n: 1 });
    log.error(new Error('failed for p@ss/1'));
    secrets = ['rotated'];
    log.warn('rotated secret');
    const json = JSON.stringify(lines);
    expect(json).not.toContain('p@ss/1');
    expect(json).not.toContain('p%40ss%2F1');
    expect(json).not.toContain('/u1/');
    expect(json).not.toContain('abc');
    expect(json).not.toContain('"c"');
    expect(lines[0]![0]).toBe('GET https://panel.example.test/live/***/***/1.ts?token=***');
    expect(lines[1]![0]).toMatchObject({ name: 'Error', message: 'failed for ***' });
    expect(lines[2]![0]).toBe('*** secret');
    expect(maskSecrets('a-b-c', ['', 'b'])).toBe('a-***-c');
  });
});

describe('createLessonStore', () => {
  it('TTL: set, get, expire', () => {
    let now = 1000;
    const kv = createMemoryKv();
    const ls = createLessonStore(kv, () => now);
    ls.set('nohls:src_a:12', '1', LESSON_TTL.formatSwap);
    expect(ls.get('nohls:src_a:12')).toBe('1');
    ls.set('shape:src_a', 'timeshift.php|x', 100);
    expect(ls.get('shape:src_a')).toBe('timeshift.php|x');
    now += 101;
    expect(ls.get('shape:src_a')).toBeUndefined();
    expect(kv.size()).toBe(1);
    now += LESSON_TTL.formatSwap;
    expect(ls.get('nohls:src_a:12')).toBeUndefined();
    expect(ls.get('missing')).toBeUndefined();
    ls.set('k', 'v', 0);
    expect(ls.get('k')).toBeUndefined();
  });
});
