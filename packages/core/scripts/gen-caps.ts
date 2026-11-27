// Generates src/caps/web.ts from ../../../../docs/capabilities/capabilities.json (web section)
// and MATRIX-CON-LIBRERIE.md. Run: node scripts/gen-caps.ts (Node >= 23 strips types).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../../../../../docs/capabilities');
const json = JSON.parse(readFileSync(resolve(docs, 'capabilities.json'), 'utf8')) as Array<{
  platform: string; cells: Array<{ area: string; item: string; value: string; note?: string; source?: string }>;
}>;
const matrix = readFileSync(resolve(docs, 'MATRIX-CON-LIBRERIE.md'), 'utf8');
const web = json.find((p) => /^Web/.test(p.platform));
if (!web) throw new Error('web section missing in capabilities.json');

type Cell = { level: string; note?: string; source: string };
const LEVEL: Record<string, string> = { yes: 'yes', no: 'no', partial: 'device', depends: 'device' };

function fromJson(item: string): Cell {
  const c = web!.cells.find((x) => x.item === item);
  if (!c) throw new Error(`capabilities.json: missing web item "${item}"`);
  const cell: Cell = { level: LEVEL[c.value] ?? 'unknown', source: c.source ?? 'capabilities.json' };
  if (c.note) cell.note = c.note.slice(0, 140);
  return cell;
}

// MATRIX-CON-LIBRERIE.md row -> column index for each platform.
const COL = { 'web-chromium': 8, 'web-firefox': 9, 'web-safari': 10, electron: 11 } as const;
function fromMatrix(rowLabel: string, platform: keyof typeof COL): Cell {
  const line = matrix.split('\n').find((l) => l.startsWith(`| ${rowLabel} |`));
  if (!line) throw new Error(`MATRIX: missing row "${rowLabel}"`);
  const raw = line.split('|').map((s) => s.trim())[COL[platform] + 1] ?? '';
  // Take the final value after any "X→Y" change arrow.
  const last = raw.includes('→') ? raw.slice(raw.lastIndexOf('→') + 1) : raw;
  const level = last.includes('✅') ? 'yes' : last.includes('❌') ? 'no' : last.includes('⚠') ? 'device' : 'unknown';
  return { level, note: raw, source: `MATRIX-CON-LIBRERIE.md#${rowLabel}` };
}
const curated = (level: string, source: string, note?: string): Cell => (note ? { level, source, note } : { level, source });

type P = keyof typeof COL;
const PLATFORMS: P[] = ['web-chromium', 'web-firefox', 'web-safari', 'electron'];
const pick = (p: P, m: Partial<Record<P | 'default', string>>): string => (m[p] ?? m.default)!;

const MDN_CONT = 'https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers';
const ENG = 'pkg-design/engines.md#2';

function codecs(p: P) {
  return {
    video: {
      h264: fromJson('h264 8-bit'),
      'h264-hi10p': fromJson('h264 10-bit (Hi10P)'),
      hevc: fromJson(pick(p, { 'web-chromium': 'chrome: hevc 8/10-bit', electron: 'chrome: hevc 8/10-bit', 'web-firefox': 'firefox: hevc 8/10-bit', 'web-safari': 'safari: hevc 8/10-bit' })),
      av1: fromJson('av1'),
      vp9: fromJson('vp9'),
      mpeg2: fromJson('mpeg2'),
      vc1: fromJson('vc1'),
    },
    audio: {
      aac: fromJson('aac'),
      mp3: fromJson('mp3'),
      opus: fromJson('opus'),
      flac: fromJson('flac'),
      ac3: p === 'web-safari' ? fromJson('safari: ac3, eac3') : fromJson('chrome/firefox/electron: ac3, eac3'),
      eac3: p === 'web-safari' ? fromJson('safari: ac3, eac3') : fromJson('chrome/firefox/electron: ac3, eac3'),
      dts: fromJson('dts, dts-hd, truehd'),
      truehd: fromJson('dts, dts-hd, truehd'),
      mp2: fromJson('mp2'),
    },
  };
}

function network(customHeaders: Cell, cors: boolean) {
  return {
    customHeaders,
    userAgent: curated('no', 'https://fetch.spec.whatwg.org/#forbidden-request-header', 'Browsers forbid setting User-Agent from page scripts'),
    corsApplies: cors ? fromJson('cors') : curated('no', 'https://html.spec.whatwg.org/#the-video-element', '<video src> without crossorigin is no-cors'),
    mixedContentBlocked: curated('yes', 'https://www.w3.org/TR/mixed-content/', 'http media on an https page is blocked or auto-upgraded'),
  };
}

const vtt = fromJson('webvtt');
const noSrt = curated('no', ENG, 'only WebVTT through <track>; SRT/TTML via Shaka addTextTrackAsync');

const out: Record<string, Record<string, unknown>> = {};
for (const p of PLATFORMS) {
  const mkv = p === 'electron' ? fromMatrix('MKV', 'electron') : fromJson(pick(p, { 'web-chromium': 'chrome: mkv', 'web-firefox': 'firefox: mkv', 'web-safari': 'safari: mkv' }));
  const nativeHls =
    p === 'web-safari' ? fromJson('hls vod')
    : p === 'web-firefox' ? curated('no', 'https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers', 'Firefox has no native HLS; use hls.js')
    : fromJson('chrome/edge: native hls');
  out[p] = {
    'html-video': {
      containers: {
        mp4: fromJson(pick(p, { 'web-firefox': 'firefox: mp4', default: p === 'web-safari' ? 'safari: mp4/mov' : 'chrome: mp4/mov' })),
        mov: fromJson(p === 'web-safari' ? 'safari: mp4/mov' : 'chrome: mp4/mov'),
        mkv,
        webm: fromJson('webm'),
        mpegts: p === 'web-safari' ? curated('no', MDN_CONT, 'Safari plays TS only inside HLS') : fromJson('mpeg-ts'),
        avi: fromJson('avi'),
        flv: curated('no', MDN_CONT, 'no browser demuxes FLV natively'),
      },
      codecs: codecs(p),
      streaming: { progressive: fromJson('http progressive with range'), hls: nativeHls, dash: curated('no', ENG, 'no browser plays DASH natively') },
      subtitles: { sidecar: { vtt, srt: noSrt, ttml: noSrt } },
      drm: {},
      network: network(curated('no', ENG, '<video src> cannot send custom headers'), false),
    },
    hlsjs: {
      containers: { mpegts: fromMatrix('HLS live', p), fmp4: fromJson('hls vod') },
      codecs: codecs(p),
      streaming: { hls: fromJson('hls vod'), 'll-hls': fromJson('low-latency') },
      subtitles: { sidecar: { vtt, srt: noSrt, ttml: noSrt } },
      drm: {},
      network: network(curated('yes', ENG, 'xhrSetup'), true),
    },
    shaka: {
      containers: { mp4: fromJson('dash'), fmp4: fromJson('dash'), webm: fromJson('webm'), mpegts: fromJson('hls vod'), mkv: fromJson('shaka: mkv (experimental)') },
      codecs: codecs(p),
      streaming: { dash: fromJson('dash'), hls: fromJson('hls vod'), 'll-dash': fromJson('low-latency') },
      subtitles: { sidecar: { vtt, srt: fromJson('srt'), ttml: fromJson('ttml/imsc1') } },
      drm: { widevine: fromJson('widevine'), playready: fromJson('playready'), fairplay: fromJson('fairplay'), clearkey: fromJson('clearkey') },
      network: network(curated('yes', ENG, 'networkingEngine.registerRequestFilter'), true),
    },
    mpegts: {
      containers: { mpegts: fromMatrix('MPEG-TS live (IPTV `.ts`)', p), m2ts: fromMatrix('MPEG-TS live (IPTV `.ts`)', p), flv: fromJson('flv') },
      codecs: codecs(p),
      streaming: { 'mpegts-live': fromJson('mpegts-live'), 'flv-live': fromJson('flv'), progressive: curated('device', 'https://github.com/xqq/mpegts.js#readme', 'static TS/FLV play; seek is not supported for static MPEG-TS') },
      subtitles: { sidecar: { vtt: noSrt } },
      drm: {},
      network: network(curated('yes', 'https://github.com/xqq/mpegts.js/blob/master/docs/api.md', 'config.headers, static per player'), true),
    },
  };
}

const header = `// GENERATED by scripts/gen-caps.ts from docs/capabilities/capabilities.json + MATRIX-CON-LIBRERIE.md. Do not edit.\n`;
const body = `import type { StaticCapabilityTable } from '../types';\n\nexport const WEB_CAPABILITIES: StaticCapabilityTable = ${JSON.stringify(out)} as StaticCapabilityTable;\n`;
writeFileSync(resolve(here, '../src/caps/web.ts'), header + body);
console.log('wrote src/caps/web.ts');
