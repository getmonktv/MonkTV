// DESIGN §3 detection table across the real m3u / xtream / stalker descriptors, as the web/TV builds wire them
// (stalker root not in the build → available:false with 'transport-unsupported' on web/TV).
import { describe, expect, it } from 'vitest';
import { detectInput, type BuildTarget, type SourceDescriptor } from '@monktv/source-core';
import { m3uDescriptor } from '@monktv/source-m3u/descriptor';
import { xtreamDescriptor } from '@monktv/source-xtream/descriptor';
import { stalkerDescriptor } from '@monktv/source-stalker/descriptor';

const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
const TIZEN: BuildTarget = { id: 'tizen', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'tv' };
const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };
const DESCRIPTORS = [m3uDescriptor, xtreamDescriptor, stalkerDescriptor] as readonly SourceDescriptor[];
const IN_BUILD = new Set(['m3u', 'xtream']);
const B = 'http://panel.example:8080';
const MAC = '00:1A:79:AA:BB:CC';

const order = (text: string, target = WEB, fields?: Record<string, string>) =>
  detectInput(fields ? { text, fields } : { text }, DESCRIPTORS, target, target.id === 'android' ? {} : { inBuild: IN_BUILD })
    .map((r) => `${r.descriptor.id}:${r.detection.score}:${r.available ? 'ok' : r.reason}`);

describe('detect ordering (DESIGN §3, web/TV wiring)', () => {
  const rows: [string, string, string[]][] = [
    ['get.php with credentials → xtream 90 first, m3u fallback', `${B}/get.php?username=u1&password=pw&type=m3u_plus&output=ts`, ['xtream:90:ok', 'm3u:10:ok']],
    ['&amp; encoded get.php', `${B}/get.php?username=u1&amp;password=pw&amp;type=m3u_plus`, ['xtream:90:ok', 'm3u:10:ok']],
    ['player_api.php URL', `${B}/player_api.php?username=u1&password=pw`, ['xtream:90:ok', 'm3u:10:ok']],
    ['sub-path panel', `${B}/panel/get.php?username=u1&password=pw`, ['xtream:90:ok', 'm3u:10:ok']],
    ['host user pass triplet', `${B} u1 pw`, ['xtream:85:ok']],
    ['xtream:// prefix', 'xtream://panel.example:8080 u1 pw', ['xtream:85:ok']],
    ['plain .m3u8 URL', 'https://lists.example/my.m3u8', ['m3u:50:ok']],
    ['plain other URL', 'https://lists.example/playlist', ['m3u:10:ok']],
    ['M3U text', '#EXTM3U\n#EXTINF:-1,One\nhttp://x/1.ts\n', ['m3u:60:ok']],
    ['stalker get.php export → stalker 95 first, unavailable on web', `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=10001&extension=ts&type=m3u_plus`,
      ['stalker:95:transport-unsupported']],
    ['/play/live.php → stalker only', `${B}/play/live.php?mac=${MAC}&stream=10001&extension=ts`, ['stalker:95:transport-unsupported']],
    ['normal get.php with a stray mac= → xtream, not stalker', `${B}/get.php?username=u1&password=pw&type=m3u_plus&output=ts&mac=${MAC}`, ['xtream:90:ok', 'm3u:10:ok']],
  ];
  for (const [name, text, want] of rows) {
    it(name, () => {
      const got = order(text);
      // Every expected candidate in this order at the top; the rest (if any) lower.
      expect(got.slice(0, want.length)).toEqual(want);
    });
  }

  it('stalker claim wins over xtream before any probe (no Xtream request is possible: xtream ranks below)', () => {
    const got = detectInput({ text: `${B}/get.php?username=${MAC}&password=live.php?mac=${MAC}&stream=1&extension=ts&type=m3u_plus` }, DESCRIPTORS, TIZEN, { inBuild: IN_BUILD });
    expect(got[0]!.descriptor.id).toBe('stalker');
    expect(got[0]!.available).toBe(false);
  });

  it('on a native build the stalker descriptor is available (root in the build)', () => {
    const got = order(`${B}/play/live.php?mac=${MAC}&stream=10001&extension=ts`, ANDROID);
    expect(got[0]).toBe('stalker:95:ok');
  });

  it('format hint output=ts / m3u8 is carried by the xtream detection', () => {
    const ts = detectInput({ text: `${B}/get.php?username=u1&password=pw&output=mpegts` }, DESCRIPTORS, WEB, { inBuild: IN_BUILD })[0]!;
    const hls = detectInput({ text: `${B}/get.php?username=u1&password=pw&output=hls` }, DESCRIPTORS, WEB, { inBuild: IN_BUILD })[0]!;
    expect(ts.detection.formatHint).toBe('ts');
    expect(hls.detection.formatHint).toBe('m3u8');
  });
});
