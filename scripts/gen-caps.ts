// Generates packages/player-core/src/caps/{base,web,tizen,webos,android,ios}.ts from docs/capabilities/capabilities.json and
// MATRIX-CON-LIBRERIE.md. Pure `as const` data, compact (no prose notes: the source tag/URL is kept).
// Run: npm run gen:caps (Node >= 23 strips types). CI runs it and fails if the output differs (gen:caps:check).
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const docs = resolve(here, '../docs/capabilities');
const outDir = resolve(here, '../packages/player-core/src/caps');
const json = JSON.parse(readFileSync(resolve(docs, 'capabilities.json'), 'utf8')) as Array<{
  platform: string; cells: Array<{ area: string; item: string; value: string; note?: string; source?: string }>;
}>;
const matrix = readFileSync(resolve(docs, 'MATRIX-CON-LIBRERIE.md'), 'utf8');
const web = json.find((p) => /^Web/.test(p.platform));
if (!web) throw new Error('web section missing in capabilities.json');

type Cell = { level: string; source: string; confidence: 'spec' | 'probed' | 'device-verified' };
const LEVEL: Record<string, string> = { yes: 'yes', no: 'no', partial: 'device', depends: 'device' };

function fromJson(item: string): Cell {
  const c = web!.cells.find((x) => x.item === item);
  if (!c) throw new Error(`capabilities.json: missing web item "${item}"`);
  return { level: LEVEL[c.value] ?? 'unknown', source: c.source ?? 'capabilities.json', confidence: 'spec' };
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
  return { level, source: `MATRIX-CON-LIBRERIE.md#${rowLabel}`, confidence: 'spec' };
}
// `note` documents the claim in this generator only; the emitted table keeps level + source + confidence.
const curated = (level: string, source: string, _note?: string): Cell => ({ level, source, confidence: 'spec' });

type P = keyof typeof COL;
const PLATFORMS: P[] = ['web-chromium', 'web-firefox', 'web-safari', 'electron'];
const pick = (p: P, m: Partial<Record<P | 'default', string>>): string => (m[p] ?? m.default)!;

const MDN_CONT = 'https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Containers';
const ENG = 'docs/research/engines.md#2';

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


// ── TV tables (Tizen, webOS) ────────────────────────────────────────────────
function section(re: RegExp) {
  const p = json.find((x) => re.test(x.platform));
  if (!p) throw new Error(`capabilities.json: missing section ${re}`);
  return (item: string): Cell => {
    const c = p.cells.find((x) => x.item === item);
    if (!c) throw new Error(`capabilities.json ${re}: missing item "${item}"`);
    return { level: LEVEL[c.value] ?? 'unknown', source: c.source ?? 'capabilities.json', confidence: 'spec' };
  };
}
const tz = section(/^Samsung Tizen/);
const lg = section(/^LG webOS/);
const MSE_ONLY = curated('no', ENG, '<video> cannot play this container without an MSE engine');

function tvCodecs(c: (i: string) => Cell, t: 'tizen' | 'webos') {
  const hevc = t === 'tizen' ? c('hevc-8bit') : c('hevc-8/10bit');
  return {
    video: { h264: c('h264-8bit'), 'h264-hi10p': c('h264-10bit'), hevc, 'hevc-main10': t === 'tizen' ? c('hevc-10bit') : hevc, av1: c('av1'), vp9: c('vp9'), mpeg2: c('mpeg2'), vc1: c('vc1') },
    audio: {
      aac: c('aac'), mp3: c('mp3'), ac3: c('ac3'), eac3: c('eac3'), opus: c('opus'), flac: c('flac'), mp2: c('mp2'),
      dts: c('dts'), truehd: c('truehd'),
    },
  };
}
function tvNetwork(c: (i: string) => Cell, element: boolean) {
  return {
    customHeaders: element ? curated('no', ENG, '<video src> cannot send custom headers') : curated('yes', ENG, 'engine request hooks'),
    userAgent: curated('no', 'https://fetch.spec.whatwg.org/#forbidden-request-header'),
    corsApplies: element ? curated('no', 'https://html.spec.whatwg.org/#the-video-element') : c('cors'),
    mixedContentBlocked: curated('device', 'https://www.w3.org/TR/mixed-content/', 'packaged apps run from file:, not mixed content; hosted https apps follow Chromium policy'),
  };
}
function tvTable(t: 'tizen' | 'webos') {
  const c = t === 'tizen' ? tz : lg;
  const codecs = tvCodecs(c, t);
  const vtt = c('webvtt');
  const srtShaka = c('srt');
  const hlsVod = c('hls-vod');
  return {
    'html-video': {
      containers: { mp4: c('mp4/mov'), mov: c('mp4/mov'), webm: c('webm'), mkv: t === 'webos' ? c('mkv') : curated('device', ENG, 'MKV is AVPlay-only on Tizen; <video> must be probed'), mpegts: MSE_ONLY, avi: curated('device', ENG), flv: MSE_ONLY },
      codecs,
      streaming: { progressive: c('http-progressive-range'), hls: hlsVod, dash: curated('no', ENG, 'no native DASH in <video>') },
      subtitles: { sidecar: { vtt } },
      drm: {},
      network: tvNetwork(c, true),
    },
    hlsjs: {
      containers: { mpegts: hlsVod, fmp4: hlsVod },
      codecs,
      streaming: { hls: hlsVod, 'll-hls': c('low-latency') },
      subtitles: { sidecar: { vtt } },
      drm: {},
      network: tvNetwork(c, false),
    },
    mpegts: {
      containers: { mpegts: c('mpegts-live'), m2ts: c('mpegts-live'), flv: c('flv') },
      codecs,
      streaming: { 'mpegts-live': c('mpegts-live'), 'flv-live': c('flv'), progressive: curated('device', 'https://github.com/xqq/mpegts.js#readme') },
      subtitles: { sidecar: { vtt } },
      drm: {},
      network: tvNetwork(c, false),
    },
    // Shaka is not in the TV presets (pending user question 1); its cells exist for the subset path.
    shaka: {
      containers: { mp4: c('dash'), fmp4: c('dash'), webm: c('webm') },
      codecs,
      streaming: { dash: c('dash'), hls: hlsVod },
      subtitles: { sidecar: { vtt, srt: srtShaka } },
      drm: { widevine: c('widevine'), playready: c('playready'), fairplay: c('fairplay'), clearkey: c('clearkey') },
      network: tvNetwork(c, false),
    },
  };
}

// ── Android: Media3 through react-native-video (engines.md §0) ──────────────
const an = section(/^Android/);
const RNV = 'https://github.com/TheWidlarzGroup/react-native-video/blob/v6.19.3';
// capabilities.json counts Media3's FFmpeg extension, which react-native-video cannot load (MATRIX-CON-LIBRERIE.md, note B):
// what is left is a decoder of the device or HDMI passthrough.
const deviceOnly = (item: string): Cell => ({ ...an(item), level: 'device' });
// 6.19.3 sets sidecars on the MediaItem but builds it with the Progressive/Hls/Dash factories, which do not read them.
const sidecar = curated('unknown', `${RNV}/android/src/main/java/com/brentvatne/exoplayer/ReactExoplayerView.java#L1143-L1241`);
const other = an('mpeg-ps / ogg / wav / adts / flac / mp3 / amr');
const android = {
  media3: {
    containers: {
      mp4: an('mp4/mov'), fmp4: an('mp4/mov'), mov: an('mp4/mov'), mkv: an('mkv'), webm: an('webm'), mpegts: an('mpeg-ts'), avi: an('avi'), flv: an('flv'),
      ogg: other, wav: other, 'aac-adts': other, flac: other, mp3: other,
    },
    codecs: {
      video: {
        h264: an('h264-8bit'), 'h264-hi10p': an('h264-10bit'), hevc: an('hevc-8bit'), 'hevc-main10': an('hevc-10bit'), av1: an('av1'), vp9: an('vp9'),
        mpeg2: an('mpeg2'), vc1: an('vc1'),
      },
      audio: {
        aac: an('aac'), mp3: an('mp3'), opus: an('opus'), flac: an('flac'), mp2: an('mp2'),
        ac3: deviceOnly('ac3'), eac3: deviceOnly('eac3'), 'eac3-joc': an('eac3-atmos'), dts: deviceOnly('dts'), truehd: an('truehd'),
      },
    },
    streaming: {
      progressive: an('http-progressive-range'), hls: an('hls-live'), 'll-hls': an('low-latency'), dash: an('dash'), 'll-dash': an('low-latency'),
      smooth: curated('extension', `${RNV}/android/gradle.properties`, 'RNVideo_useExoplayerSmoothStreaming, true by default'),
      'mpegts-live': an('mpegts-live'), 'flv-live': an('flv'),
    },
    subtitles: { sidecar: { vtt: sidecar, srt: sidecar, ttml: sidecar, ass: curated('no', `${RNV}/docs/pages/component/props.mdx`, 'textTracks: SUBRIP, TTML, VTT'), ssa: curated('no', `${RNV}/docs/pages/component/props.mdx`) } },
    drm: {},
    network: {
      customHeaders: an('custom-headers-user-agent'), userAgent: an('custom-headers-user-agent'), corsApplies: an('cors'),
      mixedContentBlocked: curated('no', 'https://developer.android.com/privacy-and-security/security-config', 'no web page; cleartext follows the app\'s Network Security Config'),
    },
  },
};
const ORDER_ANDROID = Object.fromEntries(['hls', 'dash', 'smooth', 'mpegts-live', 'flv-live', 'progressive'].map((k) => [k, ['media3']]));

// ── iPhone: libmpv with FFmpeg (MPVKit 1.0.0, LGPL) ─────────────────────────
const FF = 'https://ffmpeg.org/general.html#Supported-File-Formats_002c-Codecs-or-Features';
const MPV = 'https://github.com/mpvkit/MPVKit/tree/1.0.0';
const plays = curated('yes', FF), heavy = curated('device', FF, 'decoded in software where VideoToolbox does not: the phone must keep up');
const notWired = curated('no', MPV, 'apps/iptv/native/modules/mpv-player does not pass it on yet');
const ios = {
  mpv: {
    containers: {
      mp4: plays, fmp4: plays, mov: plays, mkv: plays, webm: plays, mpegts: plays, avi: plays, flv: plays,
      ogg: plays, wav: plays, 'aac-adts': plays, flac: plays, mp3: plays,
    },
    codecs: {
      video: { h264: plays, 'h264-hi10p': heavy, hevc: plays, 'hevc-main10': plays, av1: heavy, vp9: heavy, mpeg2: heavy, vc1: heavy },
      audio: { aac: plays, mp3: plays, opus: plays, flac: plays, mp2: plays, ac3: plays, eac3: plays, 'eac3-joc': heavy, dts: plays, truehd: plays },
    },
    streaming: { progressive: plays, hls: plays, 'll-hls': curated('device', FF), dash: notWired, 'll-dash': notWired, smooth: notWired, 'mpegts-live': plays, 'flv-live': plays },
    subtitles: { sidecar: { vtt: notWired, srt: notWired, ttml: notWired, ass: notWired, ssa: notWired } },
    drm: {},
    network: {
      customHeaders: plays, userAgent: plays, corsApplies: curated('no', MPV, 'no web page'),
      mixedContentBlocked: curated('no', 'https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity', 'no web page; App Transport Security does not cover FFmpeg'),
    },
  },
};
const ORDER_IOS = Object.fromEntries(['hls', 'mpegts-live', 'flv-live', 'progressive'].map((k) => [k, ['mpv']]));

// ── Policies (Q7) and engine order (Q8) ─────────────────────────────────────
const MC = 'https://www.w3.org/TR/mixed-content/';
const CR_UPGRADE = 'https://blog.chromium.org/2019/10/no-more-mixed-messages-about-https.html';
const policies = {
  web: {
    element: { id: 'web-element-autoupgrade', outcome: 'auto-upgraded', minChromium: 80, below: 'allowed', confidence: 'spec', source: MC },
    fetch: { id: 'web-fetch-blocked', outcome: 'blocked', confidence: 'spec', source: MC },
  },
  tv: (t: string) => ({
    // A packaged app runs from file: (not https), so isMixedContent is false there; these apply to hosted https apps.
    element: { id: `${t}-element-chromium`, outcome: 'auto-upgraded', minChromium: 80, below: 'allowed', confidence: 'spec', source: CR_UPGRADE },
    fetch: { id: `${t}-fetch-blocked`, outcome: 'blocked', confidence: 'spec', source: MC },
  }),
};
// Web: hls follows the runtime rule of core defaultEngineOrder() (native first only with ManagedMediaSource or without any MSE).
const ORDER_WEB = { dash: ['shaka'], 'mpegts-live': ['mpegts'], 'flv-live': ['mpegts'] };
// TV (Q8): native first for HLS, hls.js as automatic fallback.
const ORDER_TV = { hls: ['html-video', 'hlsjs'], dash: ['shaka'], 'mpegts-live': ['mpegts'], 'flv-live': ['mpegts'] };

const HEADER = `// GENERATED by scripts/gen-caps.ts from docs/capabilities/capabilities.json + MATRIX-CON-LIBRERIE.md. Do not edit.\n`;
const write = (name: string, body: string) => { writeFileSync(resolve(outDir, `${name}.ts`), HEADER + body); console.log(`wrote packages/player-core/src/caps/${name}.ts`); };
const lit = (v: unknown) => JSON.stringify(v);

write('base', `/** Facts shared by every table: standards-level, not tied to one runtime. */
export const ENGINE_ORDER_TV = ${lit(ORDER_TV)} as const;
`);
// Compact format: every distinct cell is emitted once in C and referenced by index (pure data, no code).
function compact(data: unknown): { cells: string; body: string } {
  const index = new Map<string, number>();
  const walkOut = (v: unknown): string => {
    if (v && typeof v === 'object' && !Array.isArray(v) && 'level' in (v as object) && 'confidence' in (v as object)) {
      const k = JSON.stringify(v);
      if (!index.has(k)) index.set(k, index.size);
      return `C[${index.get(k)}]`;
    }
    if (v && typeof v === 'object') return `{${Object.entries(v as object).map(([k, x]) => `${JSON.stringify(k)}:${walkOut(x)}`).join(',')}}`;
    return JSON.stringify(v);
  };
  const body = walkOut(data);
  return { cells: `const C = [\n  ${[...index.keys()].join(',\n  ')},\n] as const;`, body };
}
const table = (id: string, tv: boolean, mixed: unknown, packaged: string, data: unknown, order: unknown = ORDER_WEB) => { const c = compact(data); return `import type { CapsTable } from '../types';
${tv ? "import { ENGINE_ORDER_TV } from './base';\n" : ''}
${c.cells}

export const caps = {
  id: '${id}',
  engineOrder: ${tv ? 'ENGINE_ORDER_TV' : lit(order)},
  origin: { packaged: '${packaged}', mixedContent: ${lit(mixed)} },
  table: ${c.body},
} as const satisfies CapsTable;

export const engineOrder = caps.engineOrder;
export default caps;
`; };
write('web', table('web', false, policies.web, 'https', out));
write('tizen', table('tizen', true, policies.tv('tizen'), 'file', { tizen: tvTable('tizen') }));
write('webos', table('webos', true, policies.tv('webos'), 'file', { webos: tvTable('webos') }));
// No web page on Android, so nothing is ever mixed content there; the table shape still wants a policy.
const noPage = { id: 'android-no-page', outcome: 'allowed', confidence: 'spec', source: 'https://developer.android.com/privacy-and-security/security-config' };
write('android', table('android', false, { element: noPage, fetch: noPage }, 'any', { android }, ORDER_ANDROID));
const noPageIos = { ...noPage, id: 'ios-no-page', source: MPV };
write('ios', table('ios', false, { element: noPageIos, fetch: noPageIos }, 'any', { ios }, ORDER_IOS));
