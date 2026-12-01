import { describe, expect, it } from 'vitest';
import { SourceError } from '@monktv/sources';
import {
  accountLine,
  addErrorKey,
  addInput,
  audioChoice,
  audioPatch,
  syncDay,
  textChoice,
  textPatch,
  withCurrent,
} from './model';

describe('settings model', () => {
  it('maps addSource failures to messages', () => {
    expect(addErrorKey(new SourceError('auth', 'x'))).toBe('auth');
    expect(addErrorKey(new SourceError('blocked-here', 'x'))).toBe('blocked-here');
    expect(addErrorKey(new Error('boom'))).toBe('other');
    expect(addErrorKey(undefined)).toBe('other');
  });

  it('sends only the fields the source asked for', () => {
    const f = { url: '  http://h:1/  ', user: ' u ', pass: ' p ', mac: '', epg: '' };
    expect(addInput({ ...f, url: ' ' }, [])).toBe('empty');
    expect(addInput(f, [])).toEqual({ url: 'http://h:1/' });
    expect(addInput(f, ['user', 'pass'])).toEqual({ url: 'http://h:1/', user: 'u', pass: ' p ' });
    expect(addInput(f, ['mac'])).toBe('missing');
    expect(addInput({ ...f, epg: ' http://g/x.xml ' }, [], true)).toEqual({
      url: 'http://h:1/',
      epg: 'http://g/x.xml',
      playlist: true,
    });
  });

  it('shows the account end and the streams it allows', () => {
    const now = Date.UTC(2026, 11, 1);
    expect(accountLine(undefined, now)).toBeUndefined();
    expect(accountLine({}, now)).toBeUndefined();
    expect(accountLine({ expires: now / 1000 + 86400, connections: 1 }, now)).toEqual({
      expires: now / 1000 + 86400,
      expired: false,
      connections: 1,
    });
    expect(accountLine({ expires: now / 1000 - 1 }, now)).toEqual({ expires: now / 1000 - 1, expired: true });
  });

  it('maps language choices to settings', () => {
    expect(audioChoice({ audioLanguages: [] })).toBe('');
    expect(audioPatch('it')).toEqual({ audioLanguages: ['it'] });
    expect(audioPatch('')).toEqual({ audioLanguages: [] });
    expect(textChoice({ textLanguages: 'off' })).toBe('off');
    expect(textChoice({ textLanguages: ['en'] })).toBe('en');
    expect(textPatch('off')).toEqual({ textLanguages: 'off' });
    expect(withCurrent(['', 'en'], 'ja')).toEqual(['', 'en', 'ja']);
    expect(withCurrent(['', 'en'], 'en')).toEqual(['', 'en']);
  });

  it('tells today from another day', () => {
    const now = new Date(2026, 11, 1, 18).getTime();
    expect(syncDay(new Date(2026, 11, 1, 1).getTime(), now)).toBe('today');
    expect(syncDay(new Date(2026, 10, 30, 23).getTime(), now)).toBe('before');
  });
});
