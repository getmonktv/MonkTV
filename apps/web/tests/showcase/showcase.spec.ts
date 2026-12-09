// The README's screenshots and clips, taken like a user (a remote's keys on a TV-sized window, a finger on a phone, a
// mouse on a desktop) from the production web build, offline: TMDB-shaped answers, their images and the IPTV panel's
// lists and guide come from catalog.ts (Blender Studio's open films and an invented line-up), the panel's account
// from the IPTV mock; every film plays Sintel itself, every channel a cut of its trailer. Writes docs/media/ (WebP
// stills, WebP and MP4 clips, CREDITS.md). Run: pnpm showcase.
import { test, expect, type Browser, type BrowserContextOptions, type Page, type Route } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import {
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream } from 'node:stream/web';
import { fileURLToPath } from 'node:url';
import { startMock, type IptvMock } from '../../../../tests/iptv-mock/server.ts';
import {
  addPanel,
  addSource,
  focusedTestId,
  getKv,
  offline,
  openSection,
  openSourcePage,
  openSources,
  panelLink,
  press,
  putKv,
  quiet,
  SEEN_HINTS,
  SET_UP,
  touchDrag,
  waitSynced,
} from '../e2e/helpers';
import { CHANNELS, DOCUMENTARIES, FILM, FILMS, GENRES, TRAILER, projectPage, type Film } from './catalog';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const CACHE = join(ROOT, 'test-results/showcase-cache');
const WORK = join(ROOT, 'test-results/showcase');
const OUT = join(ROOT, 'docs/media');
const STATE = join(WORK, 'state.json');
const MOVIE = join(CACHE, 'sintel-film.mp4');
const CLIP = join(CACHE, 'sintel-clip.mp4');
const CLIP_TS = join(CACHE, 'sintel-clip.ts');

const TV = { viewport: { width: 1920, height: 1080 } };
const PHONE = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const DESKTOP = { viewport: { width: 1440, height: 900 } };

test.describe.configure({ mode: 'serial' });

let panel: IptvMock;
test.beforeAll(async () => {
  mkdirSync(OUT, { recursive: true });
  mkdirSync(WORK, { recursive: true });
  await download();
  credits();
  panel = await startMock({ scale: 'small', port: 0, port2: 0, httpsPort: false });
  process.env.MONKTV_E2E_MOCK = panel.url;
  await startLocal();
});
test.afterAll(async () => {
  local.server?.closeAllConnections();
  local.server?.close();
  await panel?.close();
});

// ── media: downloaded once into the cache, never committed ──

async function fetchTo(url: string, file: string): Promise<void> {
  if (existsSync(file)) return;
  const r = await fetch(url, { headers: { 'User-Agent': 'showcase-capture/1.0' } });
  if (!r.ok || !r.body) throw new Error(`${url}: ${r.status}`);
  await pipeline(Readable.fromWeb(r.body as ReadableStream), createWriteStream(file + '.part'));
  renameSync(file + '.part', file);
}
const run = (cmd: string, args: string[]): void =>
  void execFileSync(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] });

/** A card's poster: the poster's top `cut`, as wide as keeps its shape (its file name says the cut). */
const card = (f: Film) => `${f.slug}-poster-${Math.round(f.cut * 1000)}.webp`;

async function download(): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  for (const f of FILMS) {
    const poster = join(CACHE, `${f.slug}-poster.webp`);
    await fetchTo(f.poster, poster);
    await fetchTo(f.backdrop, join(CACHE, `${f.slug}-backdrop.webp`));
    const png = join(CACHE, `${f.slug}-poster-cut.png`);
    if (!existsSync(join(CACHE, card(f)))) {
      run('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-i',
        poster,
        '-vf',
        `crop=iw*${f.cut}:ih*${f.cut}:iw*${(1 - f.cut) / 2}:0`,
        png,
      ]);
      run('cwebp', ['-quiet', '-q', '90', png, '-o', join(CACHE, card(f))]);
      rmSync(png);
    }
  }
  const film = join(CACHE, 'Sintel.2010.1080p.mkv');
  if (!existsSync(MOVIE)) {
    await fetchTo(FILM.url, film);
    // The video as it is; the AC-3 5.1 sound, which browsers do not play, as AAC stereo.
    run('ffmpeg', [
      ...['-v', 'error', '-y', '-i', film, '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy'],
      ...['-c:a', 'aac', '-ac', '2', '-b:a', '160k', '-movflags', '+faststart', MOVIE + '.part.mp4'],
    ]);
    renameSync(MOVIE + '.part.mp4', MOVIE);
  }
  const trailer = join(CACHE, 'sintel-trailer-1080p.mp4');
  await fetchTo(TRAILER.url, trailer);
  if (!existsSync(CLIP))
    run('ffmpeg', [
      ...['-v', 'error', '-y', '-ss', String(TRAILER.from), '-t', String(TRAILER.seconds), '-i', trailer],
      ...['-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '128k'],
      ...['-movflags', '+faststart', CLIP],
    ]);
  if (!existsSync(CLIP_TS)) run('ffmpeg', ['-v', 'error', '-y', '-i', CLIP, '-c', 'copy', '-f', 'mpegts', CLIP_TS]);
}

// ── the catalog, as TMDB answers it ──

const row = (f: Film) => ({
  id: f.id,
  title: f.title,
  original_title: f.title,
  overview: f.overview,
  release_date: `${f.year}-01-01`,
  poster_path: `/${card(f)}`,
  backdrop_path: `/${f.slug}-backdrop.webp`,
  genre_ids: f.genres,
  original_language: 'en',
  adult: false,
  popularity: 100,
  // No ratings: the films have none of ours to show.
  vote_average: 0,
  vote_count: 0,
});
/** The films from the `k`th on, so that each row starts somewhere else. */
const from = (k: number): Film[] => FILMS.slice(k).concat(FILMS.slice(0, k));
const LISTS: Record<string, Film[]> = {
  'trending/all/day': FILMS,
  'trending/all/week': FILMS,
  'trending/movie/week': FILMS,
  'trending/movie/day': from(1),
  'movie/popular': from(5),
  'movie/top_rated': from(9),
};
const detail = (f: Film) => ({
  ...row(f),
  genres: f.genres.map((id) => ({ id, name: GENRES[id] })),
  runtime: f.minutes ?? null,
  status: 'Released',
  tagline: '',
  imdb_id: null,
  credits: { cast: [], crew: [] },
  images: { logos: [], backdrops: [{ file_path: `/${f.slug}-backdrop.webp`, width: 1280, height: 720 }], posters: [] },
  external_ids: { imdb_id: null },
  recommendations: {
    page: 1,
    results: FILMS.filter((x) => x !== f && x.genres.some((g) => f.genres.includes(g))).map(row),
  },
  similar: { page: 1, results: [] },
  translations: { translations: [] },
  videos: { results: [] },
  'watch/providers': { results: {} },
  release_dates: { results: [] },
});
function tmdb(path: string, q: URLSearchParams): unknown {
  const page = (results: unknown[]) => ({
    page: 1,
    results: Number(q.get('page') || 1) > 1 ? [] : results,
    total_pages: 1,
    total_results: results.length,
  });
  const mixed = path.startsWith('trending/all') || path === 'search/multi';
  const rows = (films: Film[]) => films.map((f) => (mixed ? { ...row(f), media_type: 'movie' } : row(f)));
  if (path === 'configuration')
    return {
      images: { secure_base_url: 'https://image.tmdb.org/t/p/', poster_sizes: ['w342'], backdrop_sizes: ['w1280'] },
    };
  if (/^genre\/(movie|tv)\/list$/.test(path))
    return { genres: Object.entries(GENRES).map(([id, name]) => ({ id: Number(id), name })) };
  if (LISTS[path]) return page(rows(LISTS[path]));
  if (path === 'discover/movie') {
    const g = Number(q.get('with_genres'));
    return page(rows(g ? FILMS.filter((f) => f.genres.includes(g)) : from(3)));
  }
  if (/^search\/(multi|movie)$/.test(path)) {
    const s = (q.get('query') ?? '').toLowerCase();
    return page(rows(FILMS.filter((f) => f.title.toLowerCase().includes(s))));
  }
  // No series, nothing upcoming or in cinemas (these films are years old), no streaming services: those rows stay empty.
  if (/^(trending\/tv|tv\/|discover\/tv|movie\/(upcoming|now_playing)|search\/)/.test(path) && !/^tv\/\d+/.test(path))
    return page([]);
  if (/^watch\/providers\//.test(path)) return { results: [] };
  const m = /^movie\/(\d+)(\/images|\/external_ids)?$/.exec(path);
  const f = m && FILMS.find((x) => x.id === Number(m![1]));
  if (f && m![2] === '/images') return { id: f.id, logos: [], backdrops: [], posters: [] };
  if (f && m![2]) return { id: f.id, imdb_id: null };
  return f ? detail(f) : undefined;
}

// ── the panel's channels, films and guide ──

const streamId = (c: (typeof CHANNELS)[number]) => 100 + c.num;
const epgId = (c: (typeof CHANNELS)[number]) => `${c.name.toLowerCase().replace(/[^a-z]+/g, '')}.showcase`;
const groups = [...new Set(CHANNELS.map((c) => c.group))];
interface Slot {
  title: string;
  desc: string;
  start: number;
  stop: number;
  category: string;
}
/** The guide's clock: today at 1:08 PM, local time. The windows that show the guide (and the one that syncs it) start
 *  their clock there: the grid opens 7.5 minutes before now, so the 1:00 PM label is just off it, the now seal stands
 *  clear of 1:30 PM and the last label at the right edge is whole. */
const NOW = new Date().setHours(13, 8, 0, 0);
/** Each channel's programmes, back to back, from three hours ago to eight hours ahead: half an hour for a film (it
 *  fits in one), a documentary's own length rounded up to 5 minutes. The programme on air started at 1:00, 12:55 or
 *  12:50, so the channels do not all turn at once and none ends in the grid's first quarter of an hour (no cut-off
 *  title at its left edge); Lumen One has Sintel on air. */
const schedule = new Map<number, Slot[]>();
{
  const now = Math.floor(NOW / 1_800_000) * 1_800_000;
  for (const c of CHANNELS) {
    const items = c.docs
      ? DOCUMENTARIES.map((d) => ({
          title: d.title,
          desc: d.about,
          minutes: Math.ceil(d.minutes / 5) * 5,
          category: 'Documentary',
        }))
      : c.films.map((s) => {
          const f = FILMS.find((x) => x.slug === s)!;
          return { title: f.title, desc: f.overview, minutes: 30, category: GENRES[f.genres[0]!]! };
        });
    const at = (i: number) => items[((i % items.length) + items.length) % items.length]!;
    const slot = (i: number, start: number): Slot => {
      const p = at(i);
      return { title: p.title, desc: p.desc, start, stop: start + p.minutes * 60_000, category: p.category };
    };
    const onAir = now - ((c.num * 2) % 3) * 5 * 60_000;
    const slots = [slot(0, onAir)];
    for (let i = -1; slots[0]!.start > now - 3 * 3_600_000; i--)
      slots.unshift(slot(i, slots[0]!.start - at(i).minutes * 60_000));
    for (let i = 1; slots[slots.length - 1]!.stop < now + 8 * 3_600_000; i++)
      slots.push(slot(i, slots[slots.length - 1]!.stop));
    schedule.set(c.num, slots);
  }
}
const xmlEsc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const xmlTime = (ms: number) => new Date(ms).toISOString().replace(/[-:T]/g, '').slice(0, 14) + ' +0000';
const xmltv = () =>
  '<?xml version="1.0" encoding="UTF-8"?>\n<tv>\n' +
  CHANNELS.map((c) => `<channel id="${epgId(c)}"><display-name>${xmlEsc(c.name)}</display-name></channel>\n`).join('') +
  CHANNELS.flatMap((c) =>
    schedule
      .get(c.num)!
      .map(
        (p) =>
          `<programme start="${xmlTime(p.start)}" stop="${xmlTime(p.stop)}" channel="${epgId(c)}">` +
          `<title lang="en">${xmlEsc(p.title)}</title><desc lang="en">${xmlEsc(p.desc)}</desc>` +
          `<category lang="en">${xmlEsc(p.category)}</category></programme>\n`,
      ),
  ).join('') +
  '</tv>\n';
const b64 = (s: string) => Buffer.from(s).toString('base64');
/** `backup`: the second panel, films only, in 720p. */
function playerApi(q: URLSearchParams, backup: boolean): unknown {
  const action = q.get('action') ?? '';
  if (backup && /live|epg|data_table/.test(action)) return [];
  switch (action) {
    case 'get_live_categories':
      return groups.map((g, k) => ({ category_id: String(k + 1), category_name: g, parent_id: 0 }));
    case 'get_live_streams':
      return CHANNELS.map((c) => ({
        num: c.num,
        name: c.name,
        stream_type: 'live',
        stream_id: streamId(c),
        stream_icon: '',
        epg_channel_id: epgId(c),
        added: '1700000000',
        category_id: String(groups.indexOf(c.group) + 1),
        tv_archive: 0,
        tv_archive_duration: 0,
      }));
    case 'get_vod_categories':
      return [{ category_id: '20', category_name: 'Blender Studio', parent_id: 0 }];
    case 'get_vod_streams':
      return FILMS.map((f, k) => ({
        num: k + 1,
        name: f.title,
        stream_type: 'movie',
        stream_id: 2001 + k,
        stream_icon: '',
        added: '1700000000',
        category_id: '20',
        container_extension: 'mp4',
        tmdb: String(f.id),
        year: String(f.year),
      }));
    case 'get_vod_info': {
      const f = FILMS[Number(q.get('vod_id')) - 2001];
      return {
        info: {
          tmdb_id: String(f?.id ?? ''),
          name: f?.title,
          video: { codec_name: 'h264', width: backup ? 1280 : 1920, height: backup ? 720 : 1080 },
          audio: { codec_name: 'aac', profile: 'LC', channels: 2, tags: { language: 'eng' } },
          bitrate: backup ? 2400 : 5200,
        },
        movie_data: { stream_id: Number(q.get('vod_id')), name: f?.title, container_extension: 'mp4' },
      };
    }
    case 'get_series_categories':
    case 'get_series':
      return [];
    case 'get_short_epg':
    case 'get_simple_data_table': {
      const c = CHANNELS.find((x) => streamId(x) === Number(q.get('stream_id')));
      return {
        epg_listings: (c ? schedule.get(c.num)! : []).map((p, k) => ({
          id: String(k),
          epg_id: c ? epgId(c) : '',
          title: b64(p.title),
          description: b64(p.desc),
          lang: 'en',
          start: new Date(p.start).toISOString().replace('T', ' ').slice(0, 19),
          end: new Date(p.stop).toISOString().replace('T', ' ').slice(0, 19),
          start_timestamp: String(p.start / 1000),
          stop_timestamp: String(p.stop / 1000),
          channel_id: c ? epgId(c) : '',
        })),
      };
    }
  }
  return undefined;
}

const CORS = { 'Access-Control-Allow-Origin': '*' };
const json = (r: Route, body: unknown) =>
  body === undefined
    ? r.fulfill({ status: 404, headers: CORS, contentType: 'application/json', body: '{"status_code":34}' })
    : r.fulfill({ status: 200, headers: CORS, contentType: 'application/json', body: JSON.stringify(body) });

/** The showcase's world, on top of the e2e's offline routes (a page's routes come first): TMDB and its images from
 *  the catalog, the panel's lists, guide and streams from the catalog and the clip, the rest of the panel (its
 *  account) from the mock. */
async function world(page: Page): Promise<void> {
  await offline(page);
  await page.route(/^https:\/\/api\.themoviedb\.org\/3\//, (r) => {
    const u = new URL(r.request().url());
    return json(r, tmdb(u.pathname.slice(3), u.searchParams));
  });
  await page.route(/^https:\/\/image\.tmdb\.org\//, (r) => {
    const file = join(CACHE, new URL(r.request().url()).pathname.split('/').pop()!);
    return existsSync(file)
      ? r.fulfill({ path: file, contentType: 'image/webp', headers: CORS })
      : r.fulfill({ status: 404, body: '' });
  });
  await page.route(/^https:\/\/(v3-cinemeta\.strem\.io|images\.metahub\.space)\//, (r) =>
    r.fulfill({ status: 404, headers: CORS, body: '' }),
  );
  const main = new URL(panel.url).origin;
  const backup = new URL(panel.url2).origin;
  await page.route(
    (u) => u.origin === main || u.origin === backup,
    (r) => {
      const u = new URL(r.request().url());
      if (u.pathname.endsWith('/player_api.php') && u.searchParams.get('action'))
        return json(r, playerApi(u.searchParams, u.origin === backup));
      if (u.pathname.endsWith('/xmltv.php'))
        return r.fulfill({
          status: 200,
          headers: CORS,
          contentType: 'application/xml',
          body: u.origin === backup ? '<tv/>' : xmltv(),
        });
      if (/^\/movie\//.test(u.pathname)) return r.continue({ url: local.url + '/film.mp4' });
      if (/^\/live\/.*\.ts$/.test(u.pathname)) return r.continue({ url: local.url + '/live.ts' });
      return r.fallback();
    },
  );
}

/** What a panel's server sends, from a local server (a route's answer comes whole, at once). `/live.ts`: a live
 *  channel, the clip's MPEG-TS at its own pace (two seconds at once, then in real time), the connection left open at its
 *  end, as a live player expects. `/film.mp4`: the film, by byte ranges, as a player seeks in it. */
const local = { url: '', server: undefined as Server | undefined };
async function startLocal(): Promise<void> {
  const ts = readFileSync(CLIP_TS);
  const rate = ts.length / TRAILER.seconds;
  const size = statSync(MOVIE).size;
  local.server = createServer((req, res) => {
    if (req.url === '/film.mp4') {
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range ?? '');
      const start = m ? Number(m[1]) : 0;
      const end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
      res.writeHead(m ? 206 : 200, {
        ...CORS,
        'Content-Type': 'video/mp4',
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      });
      const file = createReadStream(MOVIE, { start, end });
      file.pipe(res);
      req.on('close', () => file.destroy());
      return;
    }
    res.writeHead(200, { ...CORS, 'Content-Type': 'video/mp2t' });
    let sent = Math.min(ts.length, Math.round(rate * 2));
    res.write(ts.subarray(0, sent));
    const tick = setInterval(() => {
      if (sent >= ts.length) return clearInterval(tick);
      const n = Math.min(ts.length - sent, Math.round(rate / 4));
      res.write(ts.subarray(sent, sent + n));
      sent += n;
    }, 250);
    req.on('close', () => clearInterval(tick));
  });
  await new Promise<void>((ok) => local.server!.listen(0, '127.0.0.1', ok));
  local.url = `http://127.0.0.1:${(local.server.address() as AddressInfo).port}`;
}

/** docs/media/CREDITS.md, from the catalog. */
function credits(): void {
  const films = FILMS.map((f) => `| [${f.title}](${projectPage(f)}) | ${f.year} | ${f.directors.join(', ')} |`).join(
    '\n',
  );
  writeFileSync(
    join(OUT, 'CREDITS.md'),
    `# Credits

The screenshots and clips in this folder show MonkTV's own interface. What plays in them is a stand-in catalogue of
Blender Studio's open movies, © Blender Foundation, released under Creative Commons Attribution licences. MonkTV does
not include, host or distribute these films; it shows them here only because their licences allow it. They were made
by \`pnpm showcase\` (\`apps/web/tests/showcase\`).

| Film | Year | Directed by |
| ---- | ---- | ----------- |
${films}

- **Posters and stills**: each film's poster and still from its project page on [Blender Studio](https://studio.blender.org/films/)
  (linked above), © Blender Foundation, available under
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) per
  [Blender Studio's terms](https://studio.blender.org/terms-and-conditions) ("Unless notified otherwise, all digital
  content [...] is available under the Creative Commons Attribution 4.0"). Shown resized inside the app; the
  posters are cropped above their credits block.
- **Video**: [Sintel](${FILM.url}), © Blender Foundation (durian.blender.org),
  [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), its sound re-encoded: what every film plays in these
  images. [Sintel's trailer](${TRAILER.url}), same author and licence, cut to ${TRAILER.seconds}
  seconds (from 0:${TRAILER.from}) and re-encoded: what every channel plays.
- **Guide**: the documentaries' titles are Blender Studio's; the synopses are our own words. The channel names are
  invented and belong to no broadcaster; the accounts and providers are local test servers.
`,
  );
}

// ── the app ──

/** A new window on the app, set up (a profile, the hints seen, the sources added), in a ground and mode. `random`:
 *  what Math.random answers, so that a billboard's random pick is the same at each run. `guide`: its clock starts at
 *  the guide's NOW. */
async function open(
  browser: Browser,
  o: BrowserContextOptions,
  mode: 'dark' | 'light',
  path = '/',
  random?: number,
  guide = false,
): Promise<{ page: Page; started: number }> {
  const ctx = await browser.newContext({ ...o, storageState: STATE, locale: 'en-US', colorScheme: mode });
  if (guide) await ctx.clock.install({ time: NOW });
  if (random !== undefined) await ctx.addInitScript((r) => void (Math.random = () => r), random);
  const page = await ctx.newPage();
  const started = Date.now();
  await world(page);
  await page.goto('/icon.png');
  const saved = (await getKv<object>(page, 'app:settings')) ?? {};
  await putKv(page, 'app:settings', { ...saved, ...SEEN_HINTS, theme: 'warm', mode, oled: false, accent: 'vermilion' });
  // No billboard history: Home opens on the catalogue's first title, Sintel, as on a first visit.
  await page.evaluate(
    () =>
      new Promise((done) => {
        const req = indexedDB.open('monktv');
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete('app:home:heroes');
          tx.oncomplete = () => done(req.result.close());
        };
      }),
  );
  await page.goto(path);
  await expect(page.getByTestId('home-play')).toBeVisible();
  await settled(page);
  return { page, started };
}

/** Fonts and every image loaded, and the screen at rest a while: no half-drawn row. */
async function settled(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.waitForFunction(() => Array.from(document.images).every((i) => i.complete), null, { timeout: 30_000 });
  await quiet(page, 400, 500);
}

/** A still in docs/media of a screen at rest; `clip`: only its top `clip` px. */
async function still(page: Page, name: string, height?: number, clip?: number): Promise<void> {
  await settled(page);
  const png = join(WORK, `${name}.png`);
  const width = page.viewportSize()!.width;
  await page.screenshot({ path: png, ...(clip ? { clip: { x: 0, y: 0, width, height: clip } } : {}) });
  webp(png, name, height);
}
/** WebP at quality 88 (lower until it is under 600 KB), `height` px tall at most. */
function webp(png: string, name: string, height?: number): void {
  const out = join(OUT, `${name}.webp`);
  for (const q of [88, 85, 82, 78, 74, 70]) {
    run('cwebp', [
      '-quiet',
      '-q',
      String(q),
      '-m',
      '6',
      ...(height ? ['-resize', '0', String(height)] : []),
      png,
      '-o',
      out,
    ]);
    if (statSync(out).size < 600 * 1024) return;
  }
  throw new Error(`${name}.webp is over 600 KB`);
}

/** Records a window as Chromium draws it (the DevTools protocol's screencast: a frame each time the page changes,
 *  JPEG at most `w`×`h`), then `stop()` writes the clip in docs/media at `outW`×`outH`: an MP4 (H.264, faststart) and
 *  a looping animated WebP (12 fps, under 4 MB), its last frame (`last`, a screenshot, if given) held `hold` seconds.
 *  `cut(from)` leaves out what is drawn from `from` (a `now()`) until the call: a wait the viewer need not see. Playwright's own recordVideo needs a
 *  build of ffmpeg of its own; this needs only the system's. */
async function record(page: Page, name: string, w: number, h: number) {
  const dir = join(WORK, `${name}-frames`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames: { file: string; t: number }[] = [];
  const view = page.viewportSize()!;
  cdp.on('Page.screencastFrame', (f) => {
    void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => undefined);
    // A frame of another size than the window (at times, as a 1080p video starts, an 800×600 corner of the page) is
    // left out: the frame before it lasts until the next whole one.
    const m = f.metadata;
    if (Math.round(m.deviceWidth) !== view.width || Math.round(m.deviceHeight) !== view.height) return;
    const file = join(dir, `${String(frames.length).padStart(5, '0')}.jpg`);
    writeFileSync(file, Buffer.from(f.data, 'base64'));
    frames.push({ file, t: m.timestamp ?? Date.now() / 1000 });
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: w, maxHeight: h });
  const cuts: [number, number][] = [];
  const now = () => Date.now() / 1000;
  return {
    now,
    cut(from: number): void {
      cuts.push([from, now()]);
    },
    async stop(outW: number, outH: number, hold = 0, last?: string): Promise<void> {
      await cdp.send('Page.stopScreencast');
      const end = now();
      // Each frame lasts until the next one (the last until the end), less what is cut: the concat demuxer's list.
      // Before a `last` screenshot, only what was drawn before the last cut began.
      const until = last ? (cuts[cuts.length - 1]?.[0] ?? end) : end;
      const kept = (a: number, b: number) =>
        cuts.reduce((d, [x, y]) => d - Math.max(0, Math.min(b, y) - Math.max(a, x)), b - a);
      const before = frames.filter((f) => f.t < until);
      const shown = before
        .map((f, i) => ({ file: f.file, d: kept(f.t, Math.min(before[i + 1]?.t ?? until, until)) }))
        .filter((f) => f.d > 0.001);
      if (last) {
        // The screenshot at the frames' size.
        const file = join(dir, 'last.jpg');
        run('ffmpeg', ['-v', 'error', '-y', '-i', last, '-vf', `scale=${w}:${h}:flags=lanczos`, '-q:v', '2', file]);
        shown.push({ file, d: 0 });
      }
      shown[shown.length - 1]!.d += hold;
      const list = shown.map((f) => `file '${f.file}'\nduration ${f.d.toFixed(3)}\n`).join('');
      const txt = join(dir, 'list.txt');
      writeFileSync(txt, list + `file '${shown[shown.length - 1]!.file}'\n`);
      // The concat demuxer adds a last frame of its own (the list's closing line): `-t` keeps the clip as long as listed.
      const total = ['-t', shown.reduce((s, f) => s + f.d, 0).toFixed(3)];
      const scale = `scale=${outW}:${outH}:flags=lanczos`;
      // The JPEG frames are full range: limited range BT.709, as players expect of H.264.
      run('ffmpeg', [
        ...['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', txt, ...total],
        ...['-vf', `fps=30,${scale}:out_range=tv:out_color_matrix=bt709,format=yuv420p`, '-pix_fmt', 'yuv420p'],
        ...['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709'],
        ...['-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-movflags', '+faststart', join(OUT, `${name}.mp4`)],
      ]);
      const stills = join(dir, 'webp');
      mkdirSync(stills);
      run('ffmpeg', [
        '-v',
        'error',
        '-y',
        '-f',
        'concat',
        '-safe',
        '0',
        '-i',
        txt,
        ...total,
        '-vf',
        `fps=12,${scale}`,
        join(stills, '%04d.png'),
      ]);
      const pngs = readdirSync(stills)
        .sort()
        .map((f) => join(stills, f));
      const out = join(OUT, `${name}.webp`);
      for (const q of [75, 65, 55, 45, 35, 25]) {
        run('img2webp', ['-loop', '0', '-lossy', '-q', String(q), '-m', '4', '-d', '83', ...pngs, '-o', out]);
        if (statSync(out).size < 4 * 1024 * 1024) return;
      }
      throw new Error(`${name}.webp is over 4 MB`);
    },
  };
}

// ── the shots ──

test('set up: a profile and two panels, synced', async ({ browser }) => {
  const ctx = await browser.newContext({ ...TV, locale: 'en-US' });
  // The guide synced at its own time, as the window that shows it will be.
  await ctx.clock.install({ time: NOW });
  const page = await ctx.newPage();
  await world(page);
  await page.goto('/icon.png');
  await putKv(page, 'app:profiles', SET_UP);
  await putKv(page, 'app:settings', SEEN_HINTS);
  await page.goto('/');
  await expect(page.getByTestId('home-play')).toBeVisible();
  await addPanel(page);
  await addSource(page, panelLink().replace(new URL(panel.url).origin, new URL(panel.url2).origin));
  await waitSynced(page, 1);
  for (const [pos, name] of ['My IPTV', 'Backup IPTV'].entries()) {
    await openSourcePage(page, pos);
    await page.getByTestId('src-rename').click();
    await page.getByTestId('rename-input').fill(name);
    await page.getByTestId('rename-save').click();
    await expect(page.getByTestId('src-page')).toContainText(name);
    await openSources(page);
  }
  await page.goto('/icon.png');
  await ctx.storageState({ path: STATE, indexedDB: true });
  await ctx.close();
});

test('TV: Home, Sintel, the player', async ({ browser }) => {
  const { page } = await open(browser, TV, 'dark');
  await press(page, 'ArrowDown');
  expect(await focusedTestId(page)).toBe('card-home-trending-0');
  await still(page, 'tv-home');
  await press(page, 'Enter');
  await expect(page.getByTestId('title-play')).toBeVisible();
  expect(await focusedTestId(page)).toBe('title-play');
  await still(page, 'tv-title');
  await press(page, 'Enter');
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await playFrom(page, FILM.at);
  await focusPause(page);
  await shoot(page, 'tv-player');
  await ctxClose(page);
});

test('TV: the guide, a channel in the preview', async ({ browser }) => {
  const { page } = await open(browser, TV, 'dark', '/', undefined, true);
  await openSection(page, 'tv');
  await press(page, 'Enter');
  await settled(page);
  expect(await focusedTestId(page)).toBe('tv-ch-0');
  await press(page, 'Enter');
  await videoAt(page, 2.5);
  await shoot(page, 'tv-guide');
  await ctxClose(page);
});

test('phone: Home and Sintel', async ({ browser }) => {
  const { page } = await open(browser, PHONE, 'light', '/?look=apple');
  await still(page, 'phone-home', 1170);
  await page.getByTestId('card-home-trending-0').tap();
  await expect(page.getByTestId('title-play')).toBeVisible();
  await settled(page);
  await still(page, 'phone-title', 1170);
  await ctxClose(page);
});

test('desktop: Home again', async ({ browser }) => {
  // A second visit: the billboard picks another title than the first's (Sintel), at random: the fifth, Big Buck Bunny.
  const { page } = await open(browser, DESKTOP, 'light', '/', 0.5);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Big Buck Bunny' })).toBeVisible();
  // The pointer on no card (a card under it would take the billboard), nothing focused: no hover, no ring.
  await page.mouse.move(760, 380);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // The billboard and Trending whole; the frame ends above the next row (Top 10's numerals would be cut by the window).
  const next = await page.getByText('Top 10 movies', { exact: true }).boundingBox();
  await still(page, 'desktop-browse', undefined, Math.round(next!.y - 20));
  await ctxClose(page);
});

test('clip: a remote across Home, a title, Play', async ({ browser }) => {
  const { page } = await open(browser, TV, 'dark');
  const rec = await record(page, 'tv-tour', 1280, 720);
  await page.waitForTimeout(1000);
  // Down to Trending, two cards right and back to Sintel, its first: a key each 1.2 s, the billboard settled on the
  // focused card (its crossfade done) a moment before the next. Paced from each key, so a slower machine does not make
  // the clip longer.
  const after = async (since: number, ms: number) => page.waitForTimeout(Math.max(300, ms - (Date.now() - since)));
  for (const [key, card] of [
    ['ArrowDown', 0],
    ['ArrowRight', 1],
    ['ArrowRight', 2],
    ['ArrowLeft', 1],
    ['ArrowLeft', 0],
  ] as const) {
    const t = Date.now();
    await press(page, key);
    expect(await focusedTestId(page)).toBe(`card-home-trending-${card}`);
    await expect
      .poll(() =>
        page.evaluate(() =>
          [...document.querySelectorAll('[data-testid="home-hero-name"]')].map((e) => e.textContent).join('|'),
        ),
      )
      .toBe(FILMS[card]!.title);
    await after(t, 1200);
  }
  const t = Date.now();
  await press(page, 'Enter');
  await expect(page.getByTestId('title-play')).toBeVisible();
  await settled(page);
  await after(t, 2600);
  // The player's opening and the seek to the scene are cut, from the moment OK is pressed on Play: the clip goes from
  // the title page to the film playing, its controls shown, held. A screenshot, as the screencast of a playing 1080p
  // video drops frames.
  const from = rec.now();
  await press(page, 'Enter', 1, 0);
  await playFrom(page, FILM.at);
  await focusPause(page);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const last = join(WORK, 'tv-tour-last.png');
  await page.screenshot({ path: last });
  rec.cut(from);
  await rec.stop(1280, 720, 2, last);
  await ctxClose(page);
});

test('clip: a finger on Home, a title', async ({ browser }) => {
  const { page } = await open(browser, PHONE, 'light', '/?look=apple');
  const rec = await record(page, 'phone-tour', 780, 1688);
  await page.waitForTimeout(2000);
  // Home is four rows long: two short swipes reach its end.
  await touchDrag(page, 195, 650, 380, { steps: 24 });
  await page.waitForTimeout(1700);
  await touchDrag(page, 195, 650, 380, { steps: 24 });
  await page.waitForTimeout(1700);
  await page.getByTestId('card-home-popular-movie-0').tap();
  await expect(page.getByTestId('title-play')).toBeVisible();
  await settled(page);
  // The title page whole, its name clear of the back button, More like this above the tab bar.
  await page.waitForTimeout(2000);
  await rec.stop(390, 844, 0.8);
  await ctxClose(page);
});

/** The film playing from `at` (s): played a moment, moved there (the app sees a seek) and a second and a half on. */
async function playFrom(page: Page, at: number): Promise<void> {
  await videoAt(page, 0.3);
  await page.evaluate((at) => void (document.querySelector('video')!.currentTime = at), at);
  await videoAt(page, at + 1.5);
}

/** The <video> has played to `seconds` (a frame of the film is on screen). */
async function videoAt(page: Page, seconds: number): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), {
      timeout: 30_000,
      intervals: [50],
    })
    .toBeGreaterThan(seconds);
}
/** The controls shown, Pause under the remote (up from the seek bar to the buttons, then left): the row reads as
 *  controls, its hint above it. */
async function focusPause(page: Page): Promise<void> {
  await showHud(page);
  if ((await focusedTestId(page)) === 'player-bar') await press(page, 'ArrowUp', 1, 0);
  for (let i = 0; i < 6 && (await focusedTestId(page)) !== 'player-playpause'; i++)
    await press(page, 'ArrowLeft', 1, 0);
  expect(await focusedTestId(page)).toBe('player-playpause');
  await page.waitForTimeout(400);
}
/** The player's controls, shown by a key as a remote shows them. */
async function showHud(page: Page): Promise<void> {
  await page.keyboard.press('ArrowUp');
  await expect(page.getByTestId('player-hud')).toHaveCSS('opacity', '1');
}
/** A still of a screen that does not rest (a video plays): as it is, fonts and images loaded. */
async function shoot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const png = join(WORK, `${name}.png`);
  await page.screenshot({ path: png });
  webp(png, name);
}
const ctxClose = (page: Page): Promise<void> => page.context().close();
