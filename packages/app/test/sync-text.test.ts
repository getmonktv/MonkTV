// A sync's progress in words: how far, then a list's count, or bytes for the guide.
import { describe, expect, it } from 'vitest';
import type { SyncProgress } from '@monktv/sources';
import { syncText, syncWords } from '../src/ui/syncText';

const p = (o: Partial<SyncProgress>): SyncProgress => ({
  list: 'live',
  saving: false,
  count: 0,
  bytes: 0,
  ratio: 0,
  ...o,
});
const it_ = (x: SyncProgress): string => syncText(x, syncWords.it, 'it');
const en = (x: SyncProgress): string => syncText(x, syncWords.en, 'en');

describe('syncText', () => {
  it('counts what a list has found or stored', () => {
    expect(it_(p({ count: 120345, bytes: 9e6, ratio: 0.184 }))).toBe('18% · Canali 120.345');
    expect(en(p({ list: 'movies', saving: true, count: 120345, total: 300000, ratio: 0.4 }))).toBe(
      '40% · Movies 120,345',
    );
    expect(it_(p({ list: 'series', count: 900, total: 2000, ratio: 0.5 }))).toBe('50% · Serie 900');
  });

  it('says bytes before the first item and for the guide', () => {
    expect(en(p({ bytes: 4.2 * 1048576, ratio: 0.1 }))).toBe('10% · Channels 4.2 MB');
    expect(it_(p({ list: 'guide', bytes: 45 * 1048576, count: 120000, ratio: 0.62 }))).toBe('62% · Guida 45 MB');
    expect(it_(p({ list: 'guide', bytes: 45 * 1048576, size: 120 * 1048576, ratio: 0.7 }))).toBe('70% · Guida 45 MB');
    expect(en(p({ list: 'playlist', bytes: 500 * 1024, ratio: 0.01 }))).toBe('1% · Playlist 500 KB');
  });

  it('says only the share where numbers mean nothing, and 100 % only at the end', () => {
    expect(en(p({ list: 'account', ratio: 0.02 }))).toBe('2% · Connecting');
    expect(it_(p({ list: 'guide', saving: true, count: 10, total: 40, ratio: 0.999 }))).toBe('99% · Guida');
    expect(en(p({ list: 'guide', saving: true, ratio: 1 }))).toBe('100% · Guide');
  });
});
