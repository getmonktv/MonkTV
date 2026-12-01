import { describe, expect, it } from 'vitest';
import { redact, redactUrl } from '../src/redact';
import { Store } from '../src/store';

describe('redact', () => {
  it('masks sensitive query params only', () => {
    expect(redactUrl('https://a/x.m3u8?token=abc&q=1&Signature=zz&api_key=k#t')).toBe('https://a/x.m3u8?token=***&q=1&Signature=***&api_key=***#t');
    expect(redactUrl('https://a/x.m3u8')).toBe('https://a/x.m3u8');
  });
  it('masks the portal identity parameters, by exact name only', () => {
    expect(redactUrl('http://p/play/live.php?mac=00%3A1A&stream=7&play_token=t&extension=ts')).toBe('http://p/play/live.php?mac=***&stream=7&play_token=***&extension=ts');
    expect(redactUrl('http://p/portal.php?action=do_auth&login=me&password=pw&MAC=00:1A')).toBe('http://p/portal.php?action=do_auth&login=***&password=***&MAC=***');
    expect(redactUrl('http://p/x?%6Dac=00&mac')).toBe('http://p/x?%6Dac=***&mac');
    expect(redactUrl('http://p/x?machine=1&macro=2&loginless=3&hmac_alg=4')).toBe('http://p/x?machine=1&macro=2&loginless=3&hmac_alg=4');
    expect(redact({ message: 'failed http://p/portal.php?login=me&mac=00 now' })).toEqual({ message: 'failed http://p/portal.php?login=***&mac=*** now' });
  });
  it('masks headers and nested URLs and messages', () => {
    const r = redact({ source: { url: 'https://a/v?auth=s', headers: { Authorization: 'Bearer x' } }, message: 'failed https://a/v?session=1 now', n: 1 });
    expect(r).toEqual({ source: { url: 'https://a/v?auth=***', headers: { Authorization: '***' } }, message: 'failed https://a/v?session=*** now', n: 1 });
  });
  it('licenseHeaders masked', () => {
    expect(redact({ licenseHeaders: { 'X-Token': 'secret' } })).toEqual({ licenseHeaders: { 'X-Token': '***' } });
  });
});

describe('store', () => {
  it('keeps identity when nothing changes', () => {
    const s = new Store(250, () => 0);
    const a = s.getState();
    expect(s.set({ status: 'idle' })).toBe(false);
    expect(s.getState()).toBe(a);
    s.set({ status: 'loading' });
    expect(s.getState()).not.toBe(a);
  });
  it('throttles time updates', () => {
    let t = 0;
    const s = new Store(250, () => t);
    t = 1000;
    expect(s.setTime(1, 10)).toBe(true);
    t = 1100;
    expect(s.setTime(2, 10)).toBe(false);
    t = 1300;
    expect(s.setTime(3, 10)).toBe(true);
  });
  it('load token discards stale', () => {
    const s = new Store();
    const a = s.nextToken();
    const b = s.nextToken();
    expect(s.isCurrent(a)).toBe(false);
    expect(s.isCurrent(b)).toBe(true);
  });
  it('subscribe notifies', () => {
    const s = new Store();
    let n = 0;
    const off = s.subscribe(() => n++);
    s.set({ volume: 0.5 });
    off();
    s.set({ volume: 0.2 });
    expect(n).toBe(1);
  });
});
