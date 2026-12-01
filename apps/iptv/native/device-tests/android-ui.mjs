// Test only. The normal Android app as a person uses it: `adb` touches on the emulator, pictures to look at, nothing reaches
// into the app. See android-ui.sh. Film n of FILMS, then live; prints one "TAP" line per step and exits 1 if one failed.
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const ADB = `${process.env.HOME}/Library/Android/sdk/platform-tools/adb`, OUT = process.env.OUT, base = 'http://localhost:8096';
const adb = (...a) => execFileSync(ADB, ['-s', 'emulator-5580', ...a], { maxBuffer: 64e6, timeout: 60e3, stdio: ['ignore', 'pipe', 'ignore'] });
const sh = (c) => adb('shell', c).toString();
const TV = process.env.TV === '1'; // the set-up by touch (it only has to be done), then the remote's keys
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const log = (s) => console.log(`TAP ${s}`);
let failed = 0;
const check = (ok, what) => { if (!ok) { failed++; log(`FAILED: ${what}`); } };
const shot = (name) => writeFileSync(`${OUT}/tap-android-${name}.png`, adb('exec-out', 'screencap', '-p'));
/** What is on screen now: id, text and box of each element. Empty when Android cannot read it (the screen keeps changing). */
function screen() {
  let xml = '';
  try { sh('rm -f /sdcard/ui.xml; uiautomator dump /sdcard/ui.xml >/dev/null 2>&1'); xml = sh('cat /sdcard/ui.xml'); } catch { return []; }
  return [...xml.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const at = (k) => (new RegExp(` ${k}="([^"]*)"`).exec(n) ?? [])[1] ?? '';
    const [x1, y1, x2, y2] = (at('bounds').match(/-?\d+/g) ?? [0, 0, 0, 0]).map(Number);
    return { id: at('resource-id'), text: at('text'), x1, y1, x2, y2 };
  });
}
const find = (s, id) => s.find((e) => e.id === id && e.x2 > e.x1 && e.y2 > e.y1);
async function see(id, ms = 15000) {
  for (const end = Date.now() + ms; Date.now() < end;) { const e = find(screen(), id); if (e) return e; await wait(200); }
}
const touch = (e) => sh(`input tap ${(e.x1 + e.x2) >> 1} ${(e.y1 + e.y2) >> 1}`);
/** Scrolls down, as a finger does, until it is there: Android lists only what is on screen. */
async function scrollTo(id) {
  for (let i = 0; i < 6; i++) { const e = await see(id, 1500); if (e) return e; sh(TV ? 'input swipe 960 800 960 400 400' : 'input swipe 540 1700 540 900 400'); await wait(600); }
}
async function tap(id, ms) {
  const e = await see(id, ms) ?? await scrollTo(id);
  if (!e) { shot('missing'); throw new Error(`not on screen: ${id}`); }
  touch(e);
}
const get = async (p) => (await fetch(base + p)).text();
const secs = (c) => c.split(' / ').map((p) => (/^[\d:]+$/.test(p) ? p.split(':').reduce((a, b) => a * 60 + Number(b), 0) : NaN));
/** How much of the middle of the screen is not dark, 0...1: above 0.9 for the bright test films, not for the app's dark screens. */
function lit() {
  const b = adb('exec-out', 'screencap'), w = b.readUInt32LE(0), h = b.readUInt32LE(4), from = b.length - w * h * 4;
  let n = 0, all = 0;
  for (let y = Math.round(h * 0.43); y < h * 0.57; y += 20) for (let x = Math.round(w * 0.1); x < w * 0.9; x += 20) {
    const k = from + (y * w + x) * 4; all++; if (b[k] + b[k + 1] + b[k + 2] > 120) n++;
  }
  return n / all;
}
// Android cannot list a screen that keeps changing, as the player does while it plays. So the controls are called with a touch
// (they hide after 5 s), the film is paused with the Pause button of a 1080x2400 phone, and the screen is read while it is still.
const MIDDLE = '540 600', PAUSE = '104 2267';
/** Pauses and reads the position, the bar and the buttons. `go()` lets the film play on. */
async function pausedView(name) {
  await wait(6000); sh(`input tap ${MIDDLE}`); await wait(500); sh(`input tap ${PAUSE}`); await wait(1500);
  const s = screen(), t = s.map((e) => /([\d:]+ \/ [\d:]+)\s*$/.exec(e.text)?.[1]).find(Boolean), play = find(s, 'player-playpause');
  shot(`${name}-paused`);
  return { text: t ?? 'none', // "In pausa  0:13 / 10:00"
    bar: find(s, 'player-seekbar'), back: find(s, 'player-back'), go: () => play && touch(play) };
}

async function firstRun() {
  if (!await see('screen-onboarding', 20000)) return;
  await tap('onboarding-lang-it'); await tap('onboarding-continue'); await tap('field-paste');
  sh(`input text '${base}/x/maxcons=1;maxconn=1;scale=small/get.php?username=u1&password=p%40ss%2F1&type=m3u_plus&output=ts'`);
  sh('input keyevent 66'); await wait(500);
  await tap('action-done', 40000);
  await tap('onboarding-finish', 8000);
}

async function film(n, name) {
  await get(`/_film/${n}`);
  await tap('nav-movies', 40000); await tap(`poster-${n}`, 40000);
  if (!await see('movie-play', 15000)) check(false, `${name}: no Watch button`);
  const s = screen(), button = find(s, 'movie-start-over') ?? find(s, 'movie-play');
  const t0 = Date.now(), since = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  touch(button); await wait(700); shot(`${name}-1-opened`);
  let seen = 0;
  while (Date.now() - t0 < 45000 && (seen = lit()) < 0.9) await wait(200);
  log(`${name}: picture ${seen >= 0.9 ? 'seen' : 'NEVER SEEN (black)'} after ${since()}, lit ${seen.toFixed(2)}`);
  check(seen >= 0.9, `${name}: black`);
  await wait(6000); shot(`${name}-2-picture`);
  const a = await pausedView(`${name}-3`), [was] = secs(a.text);
  check(was >= 1, `${name}: the clock did not move: ${a.text}`);
  if (!a.bar) { check(false, `${name}: no bar`); } else {
    const y = (a.bar.y1 + a.bar.y2) >> 1, x = (k) => Math.round(a.bar.x1 + (a.bar.x2 - a.bar.x1) * k);
    a.go(); await wait(600);
    sh(`input swipe ${x(0.05)} ${y} ${x(0.6)} ${y} 1200`);
    await wait(9000); shot(`${name}-4-after-drag`); const after = lit();
    const d = await pausedView(`${name}-5`), [at, total] = secs(d.text);
    log(`${name}: dragged to 60 %: ${a.text} -> ${d.text}, lit ${after.toFixed(2)}`);
    check(after >= 0.9, `${name}: black after the drag`);
    // It played on for about 17 s between the drag and this reading.
    check(total > 0 && at > total * 0.6 - 5 && at < total * 0.6 + 40, `${name}: the bar did not move the film`);
    check(at > total * 0.6 + 5, `${name}: the film did not play on after the drag`);
    if (d.back) touch(d.back);
  }
  await wait(3000); check(!find(screen(), 'screen-player'), `${name}: the player did not close`);
  const r = JSON.parse(await get('/_report'));
  log(`${name}: most ${r.most}, open ${r.open}, ${r.reqs.map((q) => `${q.step} ${q.status} ${q.range ?? ''}`).join(' | ')}`);
  check(r.most === 1 && r.open === 0 && !r.reqs.some((q) => q.status === 458), `${name}: more than one request, or one left open`);
}
const key = (...k) => sh(`input keyevent ${k.join(' ')}`);
const OK = 23, RIGHT = 22, BACK = 4, PLAY_PAUSE = 85, CH_UP = 166;
async function bright(name, ms = 30000) {
  const t0 = Date.now(); let l = 0;
  while (Date.now() - t0 < ms && (l = lit()) < 0.9) await wait(200);
  log(`${name}: picture ${l >= 0.9 ? 'seen' : 'NEVER SEEN (black)'} after ${((Date.now() - t0) / 1000).toFixed(1)} s, lit ${l.toFixed(2)}`);
  check(l >= 0.9, `${name}: black`);
}
/** Pauses with the remote and reads the position; the film stays paused. */
async function tvClock(name) {
  key(PLAY_PAUSE); await wait(1500); shot(name);
  return screen().map((e) => /([\d:]+ \/ [\d:]+)\s*$/.exec(e.text)?.[1]).find(Boolean) ?? 'none';
}
async function tvFilm() {
  await get('/_film/0');
  await tap('nav-movies', 40000); await tap('poster-0', 40000);
  check(await see('movie-play', 15000), 'tv film: no Watch button'); shot('tv-0-detail');
  key(OK); await wait(700); shot('tv-1-opened');
  await bright('tv film'); await wait(7000); shot('tv-2-picture');
  const a = await tvClock('tv-3-paused'); key(PLAY_PAUSE); await wait(1000);
  for (let i = 0; i < 4; i++) { key(RIGHT); await wait(250); }
  shot('tv-4-seeking'); await wait(7000); shot('tv-5-after-seek'); check(lit() >= 0.9, 'tv film: black after the seek');
  const b = await tvClock('tv-6-paused'); log(`tv film: RIGHT four times: ${a} -> ${b}`);
  check(secs(a)[0] >= 1 && secs(b)[0] >= secs(a)[0] + 40, 'tv film: a press was lost (four are 40 s)');
  for (let i = 0; i < 3 && find(screen(), 'screen-player'); i++) { key(BACK); await wait(1500); }
  check(!find(screen(), 'screen-player'), 'tv film: the player did not close'); shot('tv-7-back');
  const r = JSON.parse(await get('/_report'));
  log(`tv film: most ${r.most}, open ${r.open}, ${r.reqs.map((q) => `${q.step} ${q.status}`).join(' | ')}`);
  check(r.most === 1 && r.open === 0 && !r.reqs.some((q) => q.status === 458), 'tv film: more than one request, or one left open');
}
async function tvLive() {
  key(BACK); await wait(1500);
  await tap('nav-live', 30000); await tap('live-row-2', 30000); await wait(5000); shot('tv-8-live-preview');
  key(OK); await wait(4000); shot('tv-9-live'); check(lit() >= 0.9, 'tv live: black');
  key(CH_UP); await wait(6000); shot('tv-10-channel-up'); check(lit() >= 0.9, 'tv live: black after CH+');
  for (let i = 0; i < 3 && find(screen(), 'screen-player'); i++) { key(BACK); await wait(1500); }
  shot('tv-11-live-back');
}

try {
  await firstRun();
  if (TV) { await tvFilm(); await tvLive(); } else {
  await film(0, 'mkv'); sh('input keyevent 4'); await wait(1500);
  await film(1, 'mp4end'); sh('input keyevent 4'); await wait(1500);
  await tap('nav-live', 30000); await tap('live-row-2', 30000);
  await wait(7000); shot('live-1'); const live = lit(); log(`live: lit ${live.toFixed(2)}`); check(live >= 0.9, 'live: black');
  sh('input keyevent 4'); await wait(3000); shot('live-2-back'); check(!find(screen(), 'screen-player'), 'live: the player did not close');
  }
} catch (e) { failed++; log(`FAILED: ${e.message}`); try { shot('failed'); } catch { /* the emulator is gone */ } }
log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
