// Q6 demo: the open web always uses presets/web (caps + engine order + adapters; libraries stay lazy).
import { createPlayer } from '@monktv/player-web';
import * as preset from '@monktv/player-web/presets/web';
import { fullscreenSupport } from '@monktv/player-web/features/fullscreen';
import { pipSupport } from '@monktv/player-web/features/pip';
import { bindMediaSession, mediaSessionSupported } from '@monktv/player-web/features/media-session';
import { airplaySupported, hlsjsAirplay } from '@monktv/player-web/features/airplay';
import type { EngineAdapter, Player, PlayerEvents, PlayerOptions, PlayerSource } from '@monktv/player-web';

const ALL: EngineAdapter[] = preset.engines;
const BASE: Partial<PlayerOptions> = { caps: preset.caps, engineConfig: { hlsjsSetup: hlsjsAirplay } };
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const A = location.origin.startsWith('https') ? 'http://localhost:4000' : location.origin;
const B = 'http://127.0.0.1:4001';
const x = (o: string, t: string, f: string) => `${o}/x/${encodeURIComponent(t)}/${f}`;

// localhost / 127.0.0.1 sources are TEST-ONLY: on the https per-branch deploy they are mixed content.
const PRESETS: Record<string, Partial<PlayerSource>> = {
  'MP4 H.264/AAC': { url: x(A, '-', 'mp4_h264_aac.mp4') },
  'WebM VP9/Opus': { url: x(A, '-', 'webm_vp9_opus.webm') },
  'MP4 H.264/AC-3': { url: x(A, '-', 'mp4_h264_ac3.mp4') },
  'MKV H.264/AC-3 (test-media 03)': { url: x(A, '-', '../test-media/03_mkv_h264_ac3.mkv') },
  'TS VOD': { url: x(A, '-', 'ts_h264_aac.ts') },
  'HLS TS 2 audio': { url: x(A, '-', 'hls_ts/master.m3u8') },
  'HLS fMP4': { url: x(A, '-', 'hls_fmp4/master.m3u8') },
  'HLS discontinuity': { url: x(A, '-', 'hls_disc/index.m3u8') },
  'HLS live': { url: x(A, '-', 'live/hls/index.m3u8'), live: true },
  'DASH H.264/AAC': { url: x(A, '-', 'dash_h264/manifest.mpd') },
  'DASH VP9/Opus': { url: x(A, '-', 'dash_vp9/manifest.mpd') },
  'Live TS': { url: x(A, '-', 'live/ch.ts'), live: true },
  'HLS on B, CORS off': { url: x(B, 'cors=off', 'hls_ts/master.m3u8') },
  'Extensionless + filename': { url: x(A, '-', 'dl/a1'), hints: { filename: 'movie.mp4' } },
  'HTML 200': { url: x(A, '-', 'dl/n5') },
};

const log: unknown[] = [];
let player: Player;
let presetIndex = 0;

function engineChoices(): EngineAdapter[] {
  return ALL.filter((e) => ($(`eng-${e.id}`) as HTMLInputElement).checked);
}

function build(opts: Partial<PlayerOptions> = {}): Player {
  const p = createPlayer({ ...BASE, engines: engineChoices(), logLevel: 'warn', ...opts });
  p.attach($('video'));
  const evs: Array<keyof PlayerEvents> = ['statusChange', 'error', 'warning', 'firstFrame', 'sessionEnd', 'reconnecting', 'tracksChange', 'selectionChange', 'seeked'];
  for (const ev of evs) p.on(ev, (payload) => {
    log.push({ ev, payload });
    const el = $('log');
    el.textContent = `${ev} ${JSON.stringify(payload)}\n${el.textContent ?? ''}`.slice(0, 20000);
    if (ev === 'error') renderError(payload as PlayerEvents['error']);
  });
  p.subscribe(render);
  return p;
}

function renderError(e: PlayerEvents['error']) {
  $('error').textContent = JSON.stringify({ code: e.code, category: e.category, recovery: e.recovery, confidence: e.confidence, phase: e.phase, position: e.position, message: e.message }, null, 1);
}

function render() {
  const s = player.getState();
  $('state').textContent = JSON.stringify({ status: s.status, engine: s.engine, t: +s.currentTime.toFixed(2), d: s.duration, live: s.live, vol: s.volume, muted: s.muted, rate: s.rate, sel: s.selection, offset: s.subtitleOffset }, null, 1);
  fill('sel-audio', s.tracks.audio.map((t) => [t.id, `${t.language ?? ''} ${t.label ?? ''}`]), s.selection.audio);
  fill('sel-text', [['', 'subs off'] as [string, string]].concat(s.tracks.text.map((t) => [t.id, `${t.language ?? ''} ${t.label ?? t.origin}`])), s.selection.text ?? '');
  fill('sel-quality', [['auto', 'auto'] as [string, string]].concat(s.tracks.video.map((t) => [t.id, `${t.height ?? '?'}p ${t.bitrate ?? ''}`])), s.selection.video);
}

function fill(id: string, opts: Array<[string, string]>, value: string | null) {
  const sel = $<HTMLSelectElement>(id);
  const sig = JSON.stringify(opts);
  if (sel.dataset.sig !== sig) {
    sel.innerHTML = '';
    for (const [v, l] of opts) { const o = document.createElement('option'); o.value = v; o.textContent = l; sel.appendChild(o); }
    sel.dataset.sig = sig;
  }
  if (value !== null && document.activeElement !== sel) sel.value = value;
}

function currentSource(): PlayerSource {
  const url = $<HTMLInputElement>('url').value;
  const src: PlayerSource = { url, id: `src-${Date.now()}` };
  const h = $<HTMLTextAreaElement>('headers').value.trim();
  if (h) src.headers = JSON.parse(h) as Record<string, string>;
  if ($<HTMLInputElement>('live').checked) src.live = true;
  const fn = $<HTMLInputElement>('filename').value.trim();
  if (fn) src.hints = { filename: fn };
  const mime = $<HTMLInputElement>('mime').value.trim();
  if (mime) src.mimeType = mime;
  const kind = $<HTMLSelectElement>('kind').value;
  if (kind) src.kind = kind as PlayerSource['kind'];
  return src;
}

function applyPreset(name: string) {
  const p = PRESETS[name]!;
  $<HTMLInputElement>('url').value = p.url ?? '';
  $<HTMLInputElement>('live').checked = !!p.live;
  $<HTMLInputElement>('filename').value = p.hints?.filename ?? '';
}

async function doLoad(src: PlayerSource, keepSelection = false) {
  $('error').textContent = '';
  try { await player.load(src, { keepSelection }); } catch (e) { renderError(e as PlayerEvents['error']); }
}

function init() {
  const preset = $<HTMLSelectElement>('preset');
  for (const name of Object.keys(PRESETS)) { const o = document.createElement('option'); o.textContent = name; preset.appendChild(o); }
  preset.onchange = () => { presetIndex = preset.selectedIndex; applyPreset(preset.value); };
  applyPreset(preset.value);
  const box = $('engines');
  for (const e of ALL) {
    const l = document.createElement('label');
    l.innerHTML = `<input type="checkbox" id="eng-${e.id}" checked /> ${e.id}`;
    box.appendChild(l);
  }
  box.addEventListener('change', async () => { await player.destroy(); player = build(); lab.player = player; });
  player = build();
  $('btn-canplay').onclick = async () => {
    const r = await player.canPlay(currentSource(), { inspect: $<HTMLSelectElement>('inspect').value as 'none' });
    $('canplay').textContent = JSON.stringify(r, null, 1);
  };
  $('btn-load').onclick = () => doLoad(currentSource());
  $('btn-next').onclick = () => {
    presetIndex = (presetIndex + 1) % preset.options.length;
    preset.selectedIndex = presetIndex;
    applyPreset(preset.value);
    void doLoad(currentSource(), true);
  };
  $('btn-stop').onclick = () => void player.stop();
  $('btn-destroy').onclick = () => void player.destroy();
  $('btn-zap').onclick = async () => { for (let i = 0; i < 20; i++) void player.load(currentSource()).catch(() => undefined); };
  $<HTMLSelectElement>('sel-audio').onchange = (e) => player.selectAudioTrack((e.target as HTMLSelectElement).value);
  $<HTMLSelectElement>('sel-text').onchange = (e) => player.selectTextTrack((e.target as HTMLSelectElement).value || null);
  $<HTMLSelectElement>('sel-quality').onchange = (e) => player.selectVideoQuality((e.target as HTMLSelectElement).value);
  $('btn-sub-url').onclick = () => void player.addSubtitle({ url: $<HTMLInputElement>('sub-url').value, format: 'vtt', language: 'en', label: 'Sidecar' }).then((t) => player.selectTextTrack(t.id));
  $('btn-sub-content').onclick = () => void player.addSubtitle({ content: $<HTMLTextAreaElement>('sub-content').value, format: 'vtt', language: 'en', label: 'Pasted' }).then((t) => player.selectTextTrack(t.id));
  $<HTMLInputElement>('offset').oninput = (e) => { const v = Number((e.target as HTMLInputElement).value); $('offset-val').textContent = String(v); player.setSubtitleOffset(v); };
}

// Automation hook for the Playwright suite.
const lab = {
  get player() { return player; },
  set player(p: Player) { player = p; },
  build: (opts: Partial<PlayerOptions> & { engineIds?: string[] } = {}) => {
    const { engineIds, ...rest } = opts;
    const engines = engineIds ? ALL.filter((e) => engineIds.indexOf(e.id) >= 0) : ALL;
    void player?.destroy();
    log.length = 0;
    player = createPlayer({ ...BASE, engines, logLevel: 'silent', ...rest });
    player.attach($('video'));
    const evs: Array<keyof PlayerEvents> = ['statusChange', 'error', 'warning', 'firstFrame', 'sessionEnd', 'reconnecting', 'tracksChange', 'selectionChange'];
    for (const ev of evs) player.on(ev, (payload) => log.push({ ev, payload }));
    player.subscribe(render);
    return player;
  },
  log,
  A, B, x,
  features: { fullscreenSupport, pipSupport, mediaSessionSupported, airplaySupported, bindMediaSession },
};
(window as unknown as { __lab: typeof lab }).__lab = lab;
init();
