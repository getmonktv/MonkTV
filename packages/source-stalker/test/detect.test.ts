import { describe, expect, it } from 'vitest';
import { detectInput } from '@monktv/source-core';
import type { BuildTarget, SourceDescriptor } from '@monktv/source-core';
import { stalkerDescriptor, validateMac } from '../src/descriptor';

const B = 'http://portal.example.test:8080';
const MAC = '00:1A:79:12:34:56';
const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: false, deviceClass: 'desktop' };
const d = (text: string, fields?: Record<string, string>) => stalkerDescriptor.detect(fields ? { text, fields } : { text });

describe('stalker detect', () => {
  it.each([
    ['get.php export (top-level route)', `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=10001&extension=ts&type=m3u_plus`, B, 95, MAC],
    ['get.php export (route nested in the password)', `${B}/get.php?username=x&password=${encodeURIComponent(`live.php?mac=${MAC}&stream=1&extension=ts`)}&type=m3u`, B, 95, MAC],
    ['get.php export, MAC only in username', `${B}/get.php?username=${MAC}&password=live.php?x=1&stream=1&extension=ts&type=m3u_plus`, B, 95, MAC],
    ['sub-path get.php export', `${B}/sub/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=1&extension=ts&type=m3u_plus`, `${B}/sub`, 95, MAC],
    ['/play/live.php', `${B}/play/live.php?mac=${MAC}&stream=10001&extension=ts`, B, 95, MAC],
    ['invalid MAC → cfg.mac null', `${B}/play/live.php?mac=zz:1A&stream=10001&extension=ts`, B, 95, null],
    ['lower-case MAC is normalised', `${B}/play/live.php?mac=${MAC.toLowerCase()}&stream=1&extension=ts`, B, 95, MAC],
  ])('%s', (_n, text, portal, score, mac) => {
    expect(d(text)).toEqual({ plugin: 'stalker', score, cfg: { portal, mac } });
  });

  it('portal URL with a MAC field scores 90', () => {
    expect(d(`${B}/stalker_portal/c/`, { mac: MAC })).toEqual({ plugin: 'stalker', score: 90, cfg: { portal: `${B}/stalker_portal/c`, mac: MAC } });
    expect(d(`${B}/c/`, { mac: MAC })).toMatchObject({ score: 90, cfg: { portal: `${B}/c` } });
    expect(d(`${B}/c/`, { mac: 'bad' })).toMatchObject({ score: 90, cfg: { mac: null } });
  });

  it('the form: any address, only what was typed, the password as it is', () => {
    const fields = { portal: 'portal.example.test:8080', mac: MAC.toLowerCase(), login: ' me ', password: ' p ', deviceId: '  ' };
    expect(stalkerDescriptor.detect({ text: fields.portal, fields })).toEqual({ plugin: 'stalker', score: 90, cfg: { portal: B, mac: MAC, login: 'me', password: ' p ' } });
    expect(d(`${B}/`, { mac: MAC })).toBeNull(); // not this form
    expect(stalkerDescriptor.detect({ fields: { portal: 'ftp://h/c/', mac: MAC } })).toBeNull();
    expect(stalkerDescriptor.form.filter((f) => f.required).map((f) => f.key)).toEqual(['portal', 'mac']);
  });

  it('every identity value is a secret, and the endpoint is not', () => {
    expect([...stalkerDescriptor.secrets].sort()).toEqual(['deviceId', 'deviceId2', 'login', 'mac', 'password', 'signature', 'sn']);
    expect(stalkerDescriptor.capabilities.probeRequests).toBe(9);
    expect(stalkerDescriptor.form.every((f) => f.nativeOnly)).toBe(true);
  });

  it.each([
    ['portal without MAC', `${B}/stalker_portal/c/`],
    ['normal get.php with a stray mac=', `${B}/get.php?username=u1&password=pw&type=m3u_plus&output=ts&mac=00:1A:79:AA:BB:CC`],
    ['get.php export without the stream route', `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&type=m3u_plus`],
    ['get.php export with a wrong type', `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=1&extension=ts&type=xml`],
    ['/play/live.php without stream', `${B}/play/live.php?mac=${MAC}`],
    ['plain m3u', `${B}/list.m3u`],
    ['text', 'hello'],
  ])('null for %s', (_n, text) => { expect(d(text)).toBeNull(); });

  it('validateMac', () => {
    expect(validateMac(MAC)).toBeNull();
    expect(validateMac(' 00:1a:79:12:34:56 ')).toBeNull();
    expect(validateMac('00-1A-79-12-34-56')).toMatch(/MAC/);
    expect(stalkerDescriptor.form.find((f) => f.key === 'mac')!.validate!('nope')).toMatch(/MAC/);
  });

  it('on a web target the claim is available:false transport-unsupported', () => {
    const r = detectInput({ text: `${B}/play/live.php?mac=${MAC}&stream=1&extension=ts` }, [stalkerDescriptor as unknown as SourceDescriptor], WEB);
    expect(r[0]).toMatchObject({ available: false, reason: 'transport-unsupported' });
  });

  it('descriptor contract', () => {
    expect(stalkerDescriptor).toMatchObject({ id: 'stalker', priority: 40, capabilities: { needs: { forbiddenHeaders: true } } });
  });
});
