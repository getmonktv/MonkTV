import { describe, expect, it } from 'vitest';
import { detectInput } from '@monktv/source-core';
import type { BuildTarget, SourceDescriptor } from '@monktv/source-core';
import { stalkerDescriptor } from '../../source-stalker/src/descriptor';
import { xtreamDescriptor } from '../src/descriptor';
import { PASS, USER, WEB } from './helpers';

const B = 'http://panel.example.test:8080';
const PE = encodeURIComponent(PASS);
const MAC = '00:1A:79:12:34:56';
const d = (text: string) => xtreamDescriptor.detect({ text });
const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };
const BOTH = [xtreamDescriptor, stalkerDescriptor] as unknown as SourceDescriptor[];

describe('xtream detect', () => {
  it.each([
    ['raw get.php', `${B}/get.php?username=${USER}&password=${PASS}&type=m3u_plus&output=ts`, B, 90, 'ts'],
    ['encoded get.php, output=mpegts', `${B}/get.php?username=${USER}&password=${PE}&type=m3u_plus&output=mpegts`, B, 90, 'ts'],
    ['&amp; get.php, output=m3u8', `${B}/get.php?username=${USER}&amp;password=${PASS}&amp;type=m3u_plus&amp;output=m3u8`, B, 90, 'm3u8'],
    ['output=hls', `${B}/get.php?username=${USER}&password=${PASS}&output=hls`, B, 90, 'm3u8'],
    ['sub-path panel', `${B}/panel/get.php?username=${USER}&password=${PASS}&type=m3u_plus`, `${B}/panel`, 90, undefined],
    ['player_api.php', `${B}/player_api.php?username=${USER}&password=${PASS}`, B, 90, undefined],
    ['xmltv.php, user/pass aliases', `${B}/XMLTV.PHP?user=${USER}&pwd=${PASS}`, B, 90, undefined],
    ['https, port kept', `https://panel.example.test:8443/get.php?username=${USER}&password=${PASS}`, 'https://panel.example.test:8443', 90, undefined],
    ['xtream:// prefix', `xtream://panel.example.test:8080?username=${USER}&password=${PASS}`, B, 90, undefined],
    ['xc:// prefix', `xc://panel.example.test:8080/get.php?username=${USER}&password=${PASS}`, B, 90, undefined],
    ['xstream:// prefix', `xstream://panel.example.test:8080?uname=${USER}&pass=${PASS}`, B, 90, undefined],
    ['xtreamcodes:// prefix', `xtreamcodes://panel.example.test:8080?username=${USER}&password=${PASS}`, B, 90, undefined],
    ['base64', Buffer.from(`${B}/get.php?username=${USER}&password=${PASS}&type=m3u_plus`).toString('base64'), B, 90, undefined],
    ['triplet (lines)', `${B}\n${USER}\n${PASS}`, B, 85, undefined],
    ['triplet (spaces, no scheme)', `panel.example.test:8080 ${USER} ${PASS}`, B, 85, undefined],
    ['stream URL', `${B}/live/${USER}/${PE}/10001.ts`, B, 70, undefined],
    // Short stream URLs go to the Xtream probe (player_api.php, no stream) instead of an M3U GET of the stream itself.
    ['short stream URL', `${B}/${USER}/${PE}/10001`, B, 60, undefined],
    ['short stream URL .ts', `${B}/${USER}/${PE}/10001.ts`, B, 60, undefined],
    ['short stream URL .m3u8 (beats the M3U .m3u8 rule, 50)', `${B}/${USER}/${PE}/10001.m3u8`, B, 60, undefined],
  ])('%s', (_n, text, base, score, hint) => {
    const r = d(text);
    expect(r).not.toBeNull();
    expect(r!.cfg).toMatchObject({ base, user: USER, pass: PASS });
    expect(r!.score).toBe(score);
    expect(r!.formatHint).toBe(hint);
    expect(r!.cfg.formatHint).toBe(hint);
  });

  it('fields (the form) score 85', () => {
    const r = xtreamDescriptor.detect({ fields: { base: `${B}/`, user: USER, pass: PASS } });
    expect(r).toMatchObject({ plugin: 'xtream', score: 85, cfg: { base: B, user: USER, pass: PASS } });
  });

  it('fallback is the original get.php only', () => {
    expect(d(`${B}/get.php?username=${USER}&amp;password=${PASS}`)!.fallback).toEqual({ text: `${B}/get.php?username=${USER}&password=${PASS}` });
    expect(d(`${B}/player_api.php?username=${USER}&password=${PASS}`)!.fallback).toBeUndefined();
    expect(xtreamDescriptor.detect({ text: `${B}\n${USER}\n${PASS}` })!.fallback).toBeUndefined();
  });

  it.each([
    ['blank password', `${B}/get.php?username=${USER}&password=`],
    ['no credentials', `${B}/get.php?type=m3u_plus`],
    ['plain m3u', `${B}/lists/plain.m3u`],
    ['m3u text', '#EXTM3U\n#EXTINF:-1,A\nhttp://x/a.ts'],
    ['empty', ''],
  ])('null for %s', (_n, text) => { expect(d(text)).toBeNull(); });

  it('a stray mac= on a normal get.php: xtream wins, stalker does not claim', () => {
    const input = { text: `${B}/get.php?username=${USER}&password=${PASS}&type=m3u_plus&output=ts&mac=00:1A:79:AA:BB:CC` };
    expect(stalkerDescriptor.detect(input)).toBeNull();
    const r = detectInput(input, BOTH, WEB);
    expect(r.map((x) => x.descriptor.id)).toEqual(['xtream']);
    expect(r[0]!.available).toBe(true);
  });

  it('the Stalker get.php conjunction: stalker wins (95 > 90), unavailable on web, available on Android', () => {
    const input = { text: `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=10001&extension=ts&type=m3u_plus` };
    const web = detectInput(input, BOTH, WEB);
    expect(web.map((x) => [x.descriptor.id, x.detection.score])).toEqual([['stalker', 95], ['xtream', 90]]);
    expect(web[0]).toMatchObject({ available: false, reason: 'transport-unsupported' });
    const native = detectInput(input, BOTH, ANDROID);
    expect(native[0]).toMatchObject({ available: true, detection: { cfg: { portal: B, mac: MAC } } });
  });

  it('detect is deterministic and pure', () => {
    const t = `${B}/get.php?username=${USER}&password=${PASS}`;
    expect(JSON.stringify(d(t))).toBe(JSON.stringify(d(t)));
  });
});
