import { describe, expect, it } from 'vitest';
import { detectInput } from '@monktv/source-core';
import type { SourceDescriptor, SourceInput } from '@monktv/source-core';
import { m3uDescriptor } from '../../source-m3u/src/descriptor';
import { stalkerDescriptor } from '../../source-stalker/src/descriptor';
import { xtreamDescriptor } from '../../source-xtream/src/descriptor';
import { jellyfinDescriptor } from '../src/descriptor';
import { ANDROID } from './helpers';

const OTHERS = [m3uDescriptor, xtreamDescriptor, stalkerDescriptor] as readonly SourceDescriptor[];
const ALL = [...OTHERS, jellyfinDescriptor as SourceDescriptor];
const H = 'media.example.invalid';
const form = (url: string, user = 'anna', password = ''): SourceInput =>
  ({ fields: { jellyfinUrl: url, jellyfinUser: user, ...(password ? { jellyfinPassword: password } : {}) }, text: url });

describe('jellyfin detect', () => {
  it.each([
    [`https://${H}/jellyfin/`, `https://${H}/jellyfin`],
    [`http://${H}:8096`, `http://${H}:8096`],
    [`${H}:8096/a/b`, `http://${H}:8096/a/b`],
    [`https://${H}/jellyfin/web/index.html#/home`, `https://${H}/jellyfin`],
    [`https://u:p@${H}/`, `https://${H}`],
  ])('form %s → %s, 90, before every other plugin', (url, base) => {
    const r = detectInput(form(url, ' anna ', ' p w '), ALL, ANDROID);
    expect(r[0]?.detection).toEqual({ plugin: 'jellyfin', score: 90, cfg: { base, user: 'anna', pass: ' p w ' } });
  });
  it('an empty password is kept as empty', () => {
    expect(jellyfinDescriptor.detect(form(`https://${H}`))?.cfg).toMatchObject({ pass: '' });
  });
  it.each([
    [`https://${H}/web/index.html#/home`, `https://${H}`],
    [`http://${H}:8096/web/#/details?id=00ff&serverId=11`, `http://${H}:8096`],
    [`https://${H}/jelly/web/index.html#!/home.html`, `https://${H}/jelly`],
  ])('web link %s → 80', (text, base) => {
    const r = detectInput({ text }, ALL, ANDROID);
    expect(r[0]?.detection).toEqual({ plugin: 'jellyfin', score: 80, cfg: { base } });
    expect(r[1]?.descriptor.id).toBe('m3u');
  });

  const FOREIGN: SourceInput[] = [
    { text: `http://${H}/get.php?username=u1&password=p1&type=m3u_plus&output=ts` },
    { text: `http://${H}/player_api.php?username=u1&password=p1` },
    { text: `http://${H}/xmltv.php?username=u1&password=p1` },
    { text: `http://${H}:8080/live/u1/p1/123.ts` },
    { text: `http://${H}:8080/u1/p1/123` },
    { text: `${H}:8080 u1 p1` },
    { text: `xtream://${H}/web/index.html#/home` },
    { fields: { base: `http://${H}`, user: 'u1', pass: 'p1' } },
    { fields: { url: `http://${H}`, username: 'u1', password: 'p1' } },
    { text: `https://${H}/list.m3u` }, { text: `https://${H}/list.m3u8` }, { text: `https://${H}/any` }, { text: '#EXTM3U\n' },
    { text: `http://${H}/c/`, fields: { mac: '00:1A:79:00:00:01' } },
    { text: `http://${H}/stalker_portal/c/`, fields: { mac: '00:1A:79:00:00:01' } },
    { text: `http://${H}/get.php?username=u1&password=live.php?mac=00:1A:79:00:00:01&stream=1&extension=ts&type=m3u` },
    { text: `https://${H}/web/` }, { text: `https://${H}/web/movies.html` },
    { text: `http://${H}:32400/web/index.html#!/server/abc` }, { text: `https://${H}/web/index.html#!/media/abc` },
    { text: '' }, {},
  ];
  it.each(FOREIGN.map((i) => [JSON.stringify(i), i] as const))('never claims %s', (_n, input) => {
    expect(jellyfinDescriptor.detect(input)).toBeNull();
    expect(detectInput(input, ALL, ANDROID)).toEqual(detectInput(input, OTHERS, ANDROID));
  });
  it('a link of another plugin typed into the Jellyfin form stays with that plugin', () => {
    for (const [url, id] of [[`http://${H}/get.php?username=u1&password=p1`, 'xtream'], [`http://${H}:8080/live/u1/p1/123.ts`, 'xtream'], [`https://${H}/l.m3u`, 'm3u']]) {
      expect(detectInput(form(url!), ALL, ANDROID)[0]?.descriptor.id).toBe(id);
    }
  });
  it('the form has no shared Xtream field names, and everything secret is a secret', () => {
    expect(jellyfinDescriptor.form.map((f) => f.key)).toEqual(['jellyfinUrl', 'jellyfinUser', 'jellyfinPassword']);
    expect(jellyfinDescriptor.form[2]).toMatchObject({ kind: 'secret' });
    expect(jellyfinDescriptor.form[2]!.required).toBeUndefined();
    expect([...jellyfinDescriptor.secrets].sort()).toEqual(['pass', 'token', 'user', 'userId']);
  });
});
