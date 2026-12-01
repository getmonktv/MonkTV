#!/usr/bin/env node
// Opt-in live smoke test against a real provider (DESIGN §7.4). Node only, never in CI, skipped unless MONKTV_LIVE_M3U_FILE
// names a file holding one get.php URL. Etiquette: ONE global semaphore (one request at a time, >= 250 ms apart, 15 s
// timeouts). Privacy: the URL is read into memory only; host, user and password are never printed, logged or written;
// every URL shown goes through redactUrl and appears as HOST/***. The script ends by scanning its own output and
// test-results/live-smoke.json for the credential substrings and fails if any is found.
//
//   MONKTV_LIVE_M3U_FILE=/abs/path pnpm smoke:live          sequence below, no stream is opened
//   MONKTV_LIVE_XMLTV=1                                       adds one xmltv.php download (bytes counted, not parsed)
//   MONKTV_LIVE_PLAY=1                                        ONLY with explicit user approval: one live, one movie and one
//                                                          timeshift URL, redirect:'manual', 64 KiB range read each, no decoding,
//                                                          no audio device; refused unless >= 2 connection slots are free
//
// Sequence: detectInput → probe (1) → 3 category lists → 3 stream lists → get_vod_info (1) → get_series_info (1, the series
// with the smallest category) → get_short_epg (1) → get_simple_data_table (1, an archive channel) → <= 20 logo GETs.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const WS = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = resolve(WS, 'test-results/live-smoke.json');
const FILE = process.env.MONKTV_LIVE_M3U_FILE;
if (!FILE) { console.log('live smoke: skipped (MONKTV_LIVE_M3U_FILE not set)'); process.exit(0); }

const { redactUrl } = await import('../../packages/player-core/dist/index.js');
const { detectInput, INGEST_LIMITS } = await import('../../packages/source-core/dist/index.js');
const { xtreamDescriptor } = await import('../../packages/source-xtream/dist/descriptor.js');
const { m3uDescriptor } = await import('../../packages/source-m3u/dist/descriptor.js');
const { stalkerDescriptor } = await import('../../packages/source-stalker/dist/descriptor.js');

// ---------- secrets: in memory only ----------
const raw = readFileSync(FILE, 'utf8').trim().split(/\s+/)[0] ?? '';
const secrets = new Set();
const lines = [];
/** Masks every known secret and redacts URLs; the only way anything reaches stdout. */
function mask(s) {
  let out = String(s).replace(/https?:\/\/[^\s"'<>]+/g, (u) => { try { return redactUrl(u); } catch { return 'HOST/***'; } });
  for (const v of secrets) if (v && v.length >= 3) out = out.split(v).join(v === hostOf ? 'HOST' : '***');
  return out;
}
let hostOf = '';
function say(...a) { const l = mask(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); lines.push(l); console.log(l); }

const target = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'desktop' };
const det = detectInput({ text: raw }, [xtreamDescriptor, m3uDescriptor, stalkerDescriptor], target);
const best = det[0];
if (!best) { say('detect: no match'); process.exit(1); }
const cfg = best.detection.cfg;
let host = '';
try { host = new URL(cfg.base ?? cfg.url ?? raw).host; } catch { host = ''; }
hostOf = host;
for (const v of [host, host.split(':')[0], cfg.user, cfg.pass, cfg.mac, encodeURIComponent(cfg.user ?? ''), encodeURIComponent(cfg.pass ?? '')]) if (v) secrets.add(String(v));
say(`detect: plugin=${best.descriptor.id} score=${best.detection.score} available=${best.available} fallback=${!!best.detection.fallback}`);
if (best.descriptor.id !== 'xtream') { say('only the Xtream path is exercised by this smoke'); finish({ detect: best.descriptor.id }); }

// ---------- the one global semaphore ----------
const GAP_MS = 250, TIMEOUT_MS = 15_000;
let chain = Promise.resolve();
let lastEnd = 0, inFlight = 0, maxInFlight = 0, requests = 0;
const log = [];
/** Every network call goes through here: serialized, spaced, timed out. */
function request(url, init = {}, read = 'json') {
  const run = async () => {
    const wait = lastEnd + GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); requests++;
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), TIMEOUT_MS);
    const t0 = Date.now();
    const entry = { n: requests, what: init.what ?? 'request', ms: 0, status: 0, bytes: 0 };
    try {
      const res = await fetch(url, { ...init, signal: ac.signal, credentials: 'omit' });
      entry.status = res.status;
      entry.redirected = res.redirected || (res.status >= 300 && res.status < 400);
      if (entry.redirected) entry.redirectClass = classOf(res.headers.get('location') ?? res.url);
      entry.acao = res.headers.get('access-control-allow-origin') !== null;
      let body;
      if (read === 'json') { const t = await res.text(); entry.bytes = t.length; try { body = JSON.parse(t); } catch { body = undefined; } }
      else if (read === 'bytes') { const b = new Uint8Array(await res.arrayBuffer()); entry.bytes = b.length; body = b; }
      else if (read === 'head64k') { body = await readUpTo(res, 65536); entry.bytes = body.length; ac.abort(); }
      else if (read === 'count') { entry.bytes = (await readUpTo(res, Infinity)).length; }
      return { res, body, entry };
    } catch (e) {
      entry.error = e?.name === 'AbortError' ? 'timeout' : 'network';
      return { res: undefined, body: undefined, entry };
    } finally {
      clearTimeout(timer);
      entry.ms = Date.now() - t0;
      inFlight--; lastEnd = Date.now();
      log.push(entry);
      say(`#${entry.n} ${entry.what}: ${entry.status || entry.error} ${entry.ms} ms ${entry.bytes} B${entry.redirected ? ` redirect=${entry.redirectClass}` : ''}`);
    }
  };
  const p = chain.then(run, run);
  chain = p.then(() => undefined, () => undefined);
  return p;
}
async function readUpTo(res, max) {
  if (!res.body) return new Uint8Array(0);
  const rd = res.body.getReader(); const parts = []; let n = 0;
  while (n < max) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; }
  try { await rd.cancel(); } catch { /* closed */ }
  const out = new Uint8Array(Math.min(n, max)); let o = 0;
  for (const p of parts) { const take = Math.min(p.length, out.length - o); out.set(p.subarray(0, take), o); o += take; if (o >= out.length) break; }
  return out;
}
function classOf(u) {
  try { const x = new URL(u); if (/^\d+\.\d+\.\d+\.\d+$|^\[/.test(x.hostname)) return `${x.protocol.replace(':', '')}+ip`; return x.protocol.replace(':', ''); } catch { return 'unknown'; }
}

const api = (params) => `${cfg.base}/player_api.php?username=${encodeURIComponent(cfg.user)}&password=${encodeURIComponent(cfg.pass)}${params ? `&${params}` : ''}`;
const report = { detect: best.descriptor.id, counts: {}, timings: {}, fill: {}, caps: {}, logos: {}, redirects: [], account: {} };
const t00 = Date.now();

// ---------- probe ----------
const probe = await request(api(''), { what: 'probe' });
const ui = probe.body?.user_info ?? {};
report.account = { auth: ui.auth, status: ui.status, maxConnections: Number(ui.max_connections) || null, activeCons: Number(ui.active_cons) || 0,
  outputs: Array.isArray(ui.allowed_output_formats) ? ui.allowed_output_formats : null, serverTz: probe.body?.server_info?.timezone ? 'present' : null };
say('account:', report.account);
if (String(ui.auth) !== '1') { say('probe: not authorised; stopping'); finish(report); }

// ---------- lists ----------
const kinds = [['live', 'get_live_categories', 'get_live_streams'], ['movie', 'get_vod_categories', 'get_vod_streams'], ['series', 'get_series_categories', 'get_series']];
const data = {};
for (const [k, catA] of kinds) {
  const r = await request(api(`action=${catA}`), { what: catA });
  report.counts[`${k}Categories`] = Array.isArray(r.body) ? r.body.length : null;
  report.timings[catA] = r.entry.ms;
}
for (const [k, , listA] of kinds) {
  const r = await request(api(`action=${listA}`), { what: listA });
  data[k] = Array.isArray(r.body) ? r.body : [];
  report.counts[k] = data[k].length;
  report.timings[listA] = r.entry.ms;
  report.timings[`${listA}Bytes`] = r.entry.bytes;
}
const pct = (a, f) => (a.length ? Math.round((1000 * a.filter(f).length) / a.length) / 10 : null);
const has = (v) => v !== undefined && v !== null && v !== '' && v !== '0' && v !== 0;
report.fill = {
  liveEpgId: pct(data.live, (x) => has(x.epg_channel_id)), liveLogo: pct(data.live, (x) => has(x.stream_icon)), liveArchive: pct(data.live, (x) => String(x.tv_archive) === '1'),
  movieTmdb: pct(data.movie, (x) => has(x.tmdb) || has(x.tmdb_id)), moviePoster: pct(data.movie, (x) => has(x.stream_icon)), movieRating: pct(data.movie, (x) => has(x.rating)),
  seriesTmdb: pct(data.series, (x) => has(x.tmdb) || has(x.tmdb_id)), seriesCover: pct(data.series, (x) => has(x.cover)),
};
for (const dc of ['tv-low', 'tv', 'desktop']) {
  const caps = INGEST_LIMITS[dc]?.maxRows ?? {};
  report.caps[dc] = Object.fromEntries(['live', 'movie', 'series'].map((k) => [k, typeof caps[k] === 'number' ? report.counts[k] > caps[k] : null]));
}
// Snapshot size estimate (hot columns only, R-data §8 model: names UTF-8 + 4 B offsets + ~12 B per row of typed columns).
const enc = new TextEncoder();
report.snapshotEstimateBytes = ['live', 'movie', 'series'].reduce((n, k) => n + data[k].reduce((m, x) => m + enc.encode(String(x.name ?? '')).length + 16, 0), 0);

// ---------- details ----------
const vod = data.movie[0];
if (vod) { const r = await request(api(`action=get_vod_info&vod_id=${encodeURIComponent(vod.stream_id)}`), { what: 'get_vod_info' }); report.timings.get_vod_info = r.entry.ms; report.counts.vodInfoOk = !!r.body?.info; }
if (data.series.length) {
  const byCat = new Map(); for (const s of data.series) byCat.set(s.category_id, (byCat.get(s.category_id) ?? 0) + 1);
  const smallest = [...byCat.entries()].sort((a, b) => a[1] - b[1])[0]?.[0];
  const s = data.series.find((x) => x.category_id === smallest) ?? data.series[0];
  const r = await request(api(`action=get_series_info&series_id=${encodeURIComponent(s.series_id)}`), { what: 'get_series_info' });
  report.timings.get_series_info = r.entry.ms;
  const eps = r.body?.episodes ? Object.values(r.body.episodes).reduce((n, a) => n + (Array.isArray(a) ? a.length : 0), 0) : 0;
  report.counts.seriesInfoEpisodes = eps; report.counts.seriesInfoSeasons = Array.isArray(r.body?.seasons) ? r.body.seasons.length : null;
}
const epgCh = data.live.find((x) => has(x.epg_channel_id));
if (epgCh) { const r = await request(api(`action=get_short_epg&stream_id=${encodeURIComponent(epgCh.stream_id)}&limit=4`), { what: 'get_short_epg' }); report.timings.get_short_epg = r.entry.ms; report.counts.shortEpg = Array.isArray(r.body?.epg_listings) ? r.body.epg_listings.length : null; }
const arch = data.live.find((x) => String(x.tv_archive) === '1');
if (arch) { const r = await request(api(`action=get_simple_data_table&stream_id=${encodeURIComponent(arch.stream_id)}`), { what: 'get_simple_data_table' }); report.timings.get_simple_data_table = r.entry.ms; report.counts.archiveTable = Array.isArray(r.body?.epg_listings) ? r.body.epg_listings.length : null; }

// ---------- logos (<= 20, sequential) ----------
const logos = data.live.map((x) => x.stream_icon).filter((u) => typeof u === 'string' && /^https?:\/\//.test(u)).slice(0, 20);
const sizes = [], dims = [], logoHosts = { https: 0, http: 0, ip: 0, failed: 0 };
for (const u of logos) {
  const r = await request(u, { what: 'logo' }, 'bytes');
  const cls = classOf(u); if (cls.includes('ip')) logoHosts.ip++; else if (cls === 'https') logoHosts.https++; else logoHosts.http++;
  if (!r.res || !r.res.ok) { logoHosts.failed++; continue; }
  sizes.push(r.body.length);
  const d = imageSize(r.body); if (d) dims.push(`${d.w}x${d.h}`);
}
report.logos = { sampled: logos.length, ...logoHosts, medianBytes: sizes.sort((a, b) => a - b)[Math.floor(sizes.length / 2)] ?? null, maxBytes: Math.max(0, ...sizes), dims: [...new Set(dims)].slice(0, 10) };

if (process.env.MONKTV_LIVE_XMLTV === '1') {
  const r = await request(`${cfg.base}/xmltv.php?username=${encodeURIComponent(cfg.user)}&password=${encodeURIComponent(cfg.pass)}`, { what: 'xmltv.php', headers: { 'Accept-Encoding': 'gzip' } }, 'count');
  report.timings.xmltv = r.entry.ms; report.counts.xmltvBytes = r.entry.bytes;
}

// ---------- optional playback reachability (explicit approval only) ----------
if (process.env.MONKTV_LIVE_PLAY === '1') {
  const max = report.account.maxConnections ?? 1, active = report.account.activeCons ?? 0;
  if (max - active < 2) say(`play: refused, ${max - active} free slot(s) (< 2)`);
  else {
    const live = data.live.find((x) => !/^-+|separator/i.test(String(x.name ?? ''))), movie = data.movie[0];
    const urls = [];
    if (live) urls.push(['live', `${cfg.base}/live/${encodeURIComponent(cfg.user)}/${encodeURIComponent(cfg.pass)}/${live.stream_id}.ts`]);
    if (movie) urls.push(['movie', `${cfg.base}/movie/${encodeURIComponent(cfg.user)}/${encodeURIComponent(cfg.pass)}/${movie.stream_id}.${movie.container_extension || 'mp4'}`]);
    if (arch) {
      const d = new Date(Date.now() - 3 * 3600_000); const p2 = (n) => String(n).padStart(2, '0');
      urls.push(['timeshift', `${cfg.base}/timeshift/${encodeURIComponent(cfg.user)}/${encodeURIComponent(cfg.pass)}/30/${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}:${p2(d.getUTCHours())}-00/${arch.stream_id}.ts`]);
    }
    for (const [what, u] of urls) {
      const r = await request(u, { what: `open ${what}`, redirect: 'manual', headers: { Range: 'bytes=0-65535' } }, 'head64k');
      report.redirects.push({ what, status: r.entry.status, redirect: r.entry.redirected ? r.entry.redirectClass : null, acao: r.entry.acao, bytes: r.entry.bytes });
    }
    const after = await request(api(''), { what: 'probe (active_cons after opens)' });
    report.account.activeConsAfter = Number(after.body?.user_info?.active_cons) || 0;
  }
}

report.timings.totalMs = Date.now() - t00;
report.requests = requests; report.maxInFlight = maxInFlight;
report.log = log;
finish(report);

function imageSize(b) {
  if (b.length > 24 && b[0] === 0x89 && b[1] === 0x50) return { w: (b[16] << 24 | b[17] << 16 | b[18] << 8 | b[19]) >>> 0, h: (b[20] << 24 | b[21] << 16 | b[22] << 8 | b[23]) >>> 0 };
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) { if (b[i] !== 0xff) { i++; continue; } const m = b[i + 1]; const len = b[i + 2] << 8 | b[i + 3]; if (m >= 0xc0 && m <= 0xc3) return { w: b[i + 7] << 8 | b[i + 8], h: b[i + 5] << 8 | b[i + 6] }; i += 2 + len; }
  }
  return null;
}

function finish(rep) {
  mkdirSync(dirname(OUT), { recursive: true });
  const json = mask(JSON.stringify(rep, null, 2));
  writeFileSync(OUT, json);
  say(`summary: requests=${rep.requests ?? 0} maxInFlight=${rep.maxInFlight ?? 0} counts=${JSON.stringify(rep.counts ?? {})}`);
  // Self-scan: stdout lines and the JSON must not contain any credential substring.
  const hay = lines.join('\n') + '\n' + readFileSync(OUT, 'utf8');
  const leaks = [...secrets].filter((v) => v.length >= 3 && hay.includes(v)).length;
  if (leaks) { console.error(`live smoke: FAIL, ${leaks} credential substring(s) found in the output`); process.exit(2); }
  if ((rep.maxInFlight ?? 0) > 1) { console.error('live smoke: FAIL, more than one request in flight'); process.exit(3); }
  console.log('live smoke: self-scan clean (no host/user/pass in output or live-smoke.json)');
  process.exit(0);
}
