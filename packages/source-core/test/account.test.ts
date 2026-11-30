// Provider account identity (DESIGN §2.4, ARVIO PR #866 point 3): from the saved cfg, grouping duplicate playlists and
// redirects, splitting different accounts on one panel, never carrying a secret in clear.
import { describe, expect, it } from 'vitest';
import { accountIdentity } from '../src/account';

const X = { base: 'http://panel.example.test:8080', user: 'u1', pass: 'p@ss/1' };

describe('accountIdentity', () => {
  it('Jellyfin: host and user, never the token', () => {
    const a = accountIdentity('jellyfin', { base: 'https://Media.example.test/jf', userId: 'u1', token: 't1' });
    expect(a).toMatch(/^jellyfin:media\.example\.test:/);
    expect(accountIdentity('jellyfin', { base: 'http://media.example.test', userId: 'u1', token: 't2' })).toBe(a);
    expect(accountIdentity('jellyfin', { base: 'http://media.example.test', userId: 'u2' })).not.toBe(a);
    expect(accountIdentity('jellyfin', { base: 'http://media.example.test' })).toBeUndefined();
  });

  it('Xtream: host + user + pass; scheme, port and sub-path (toggles, /panel) do not split an account', () => {
    const a = accountIdentity('xtream', X)!;
    expect(a).toMatch(/^xtream:panel\.example\.test:[0-9a-f]{16}$/);
    expect(accountIdentity('xtream', { ...X, base: 'https://PANEL.example.test/x/redirect=cross-host' })).toBe(a);
    expect(accountIdentity('xtream', { ...X, user: 'u2' })).not.toBe(a);               // another user on the same panel
    expect(accountIdentity('xtream', { ...X, pass: 'other' })).not.toBe(a);
    expect(accountIdentity('xtream', { ...X, base: 'http://other.example.test:8080' })).not.toBe(a);
    expect(a).not.toContain('u1');
    expect(a).not.toContain('p@ss');
  });
  it('64 bits: users whose names share a 32-bit FNV-1a hash are different accounts', () => {
    // Known FNV-1a collisions; the same suffix (the password) keeps them.
    for (const [a, b] of [['declinate', 'macallums'], ['altarage', 'zinke']]) {
      const x = accountIdentity('xtream', { ...X, user: a })!, y = accountIdentity('xtream', { ...X, user: b })!;
      expect(x.slice(-16, -8)).toBe(y.slice(-16, -8));
      expect(x).not.toBe(y);
    }
  });
  it('an M3U whose entries carry the Xtream pair is that Xtream account (M3U + Xtream of one line share a budget)', () => {
    const m = { url: 'http://cdn.example.test/get.m3u', templates: [{ id: 1, pattern: '{base}/live/{u}/{p}/{id}.{ext}', base: 'http://panel.example.test:8080', secret: 'xtream-pair', pair: { u: 'u1', p: 'p@ss/1' } }] };
    expect(accountIdentity('m3u', m)).toBe(accountIdentity('xtream', X));
  });
  it('plain M3U: host + path + query; Stalker: host + portal path + MAC; a file M3U has none', () => {
    const m = accountIdentity('m3u', { url: 'http://lists.example.test/a/list.m3u?token=1' })!;
    expect(m).toMatch(/^m3u:lists\.example\.test:/);
    expect(accountIdentity('m3u', { url: 'https://lists.example.test/a/list.m3u?token=1' })).toBe(m);
    expect(accountIdentity('m3u', { url: 'http://lists.example.test/a/list.m3u?token=2' })).not.toBe(m);
    expect(accountIdentity('m3u', { text: '#EXTM3U' })).toBeUndefined();
    const s = accountIdentity('stalker', { portal: 'http://portal.example.test/stalker_portal/c/', mac: '00:1a:79:00:00:01' })!;
    expect(s).toBe(accountIdentity('stalker', { portal: 'http://portal.example.test/stalker_portal/c', mac: '00:1A:79:00:00:01' }));
    expect(accountIdentity('stalker', { portal: 'http://portal.example.test/stalker_portal/c/', mac: '00:1A:79:00:00:02' })).not.toBe(s);
    expect(accountIdentity('other', {})).toBeUndefined();
  });
});
