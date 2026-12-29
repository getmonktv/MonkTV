// What the tests share: the app opened offline, a remote's keys, the mock's counters and screenshots.
import { expect, type ElementHandle, type Page, type Route } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import type { MockStats } from '../../../../tests/iptv-mock/server.ts';
import type { PlexMock } from '../../../../tests/plex-mock/server.ts';
import { join } from 'node:path';

export const mock = (): string => process.env.MONKTV_E2E_MOCK!;
/** Synthetic mock credentials (tests/iptv-mock defaults), never real ones. */
export const USER = 'u1',
  PASS = 'p@ss/1';
/** The panel link a user pastes: get.php with the credentials in it. `toggles`: the mock's behaviour switches
 *  (tests/iptv-mock, e.g. 'maxcons=1;tslag=4000'). */
export const panelLink = (toggles?: string): string =>
  `${mock()}${toggles ? `/x/${encodeURIComponent(toggles)}` : ''}/get.php?username=${USER}&password=${encodeURIComponent(PASS)}&type=m3u_plus&output=ts`;

const SHOTS = process.env.MONKTV_E2E_SHOTS || join(process.cwd(), 'test-results', 'e2e-shots');
mkdirSync(SHOTS, { recursive: true });
/** The theme a run draws in, MONKTV_E2E_THEME=ground[-day|-night][-black] (warm, indigo-day, moss-night-black…):
 *  openApp sets it, and shots carry it in their name. Without it: the app's defaults (Warm and Vermilion; Auto, which
 *  the headless browser reports as Day). */
export const THEME = process.env.MONKTV_E2E_THEME;
/** The settings of a theme id (see THEME). */
export function themeSettings(id: string): { theme: string; mode: 'dark' | 'light'; oled: boolean } {
  const [theme = 'warm', ...rest] = id.split('-');
  return { theme, mode: rest.includes('day') ? 'light' : 'dark', oled: rest.includes('black') };
}
/** The pigment a run draws in (MONKTV_E2E_ACCENT=vermilion|ochre|pine|cobalt), like THEME. */
export const ACCENT = process.env.MONKTV_E2E_ACCENT;
const LOOK = `${THEME ? `-${THEME}` : ''}${ACCENT ? `-${ACCENT}` : ''}`;
/** Once every animation that ends has ended (the skeleton pulse goes on): what a user sees when the screen rests. */
export async function settle(page: Page): Promise<void> {
  await quiet(page, 0);
}
/** Once the app has answered: two frames drawn, no animation that ends still running, and the page unchanged for
 *  `still` ms (a screen that opens, a list that fills). Never sooner than `min` ms after the call. Instead of a fixed
 *  wait: as long as the app needs, on a fast or a loaded machine. */
export async function quiet(page: Page, min = 0, still = 100): Promise<void> {
  const t0 = Date.now();
  await page.waitForFunction(
    ([still]) => {
      const w = window as unknown as { __quiet?: { at: number; obs: MutationObserver } };
      if (!w.__quiet) {
        const q = { at: performance.now(), obs: new MutationObserver(() => (q.at = performance.now())) };
        q.obs.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
        w.__quiet = q;
        return false;
      }
      const done =
        performance.now() - w.__quiet.at >= still &&
        document
          .getAnimations()
          .every((a) => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity);
      if (done) {
        w.__quiet.obs.disconnect();
        delete w.__quiet;
      }
      return done;
    },
    [still] as const,
    { timeout: 5000, polling: 'raf' },
  );
  const left = min - (Date.now() - t0);
  if (left > 0) await page.waitForTimeout(left);
}
/** A screenshot named after the test (and the theme and accent). `rest: false` takes it as it is, e.g. a skeleton or a splash. */
export async function shot(page: Page, name: string, rest = true): Promise<void> {
  if (rest) {
    await settle(page);
    expect(await clippedRing(page), `the focus ring in ${name}`).toBeNull();
  }
  await page.screenshot({ path: join(SHOTS, `e2e-${name}${LOOK}.png`) });
}

/** Writes a value into the app's kv (IndexedDB 'monktv', JSON text); the app reads it at its next start. Before the
 *  app's first start it makes the stores as the app would (packages/platform/src/dom/storage.ts). */
export function putKv(page: Page, key: string, value: unknown): Promise<void> {
  return page.evaluate(
    ([k, v]) =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('monktv', 1);
        open.onupgradeneeded = () => {
          for (const s of ['kv', 'secrets'])
            if (!open.result.objectStoreNames.contains(s)) open.result.createObjectStore(s);
        };
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(JSON.stringify(v), k as string);
          tx.oncomplete = () => {
            db.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    [key, value] as const,
  );
}
/** Reads a value from the app's kv. */
export function getKv<T>(page: Page, key: string): Promise<T | undefined> {
  return page.evaluate(
    (k) =>
      new Promise<T | undefined>((ok, fail) => {
        const open = indexedDB.open('monktv');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const g = db.transaction('kv').objectStore('kv').get(k);
          g.onsuccess = () => {
            db.close();
            ok(g.result ? (JSON.parse(g.result as string) as T) : undefined);
          };
          g.onerror = () => fail(g.error);
        };
      }),
    key,
  );
}

/** Writes `patch` into the app's saved settings (kv 'app:settings' in IndexedDB, JSON text), deletes the kv keys
 *  `drop`, then reloads. */
export async function saveSettings(page: Page, patch: Record<string, unknown>, drop: string[] = []): Promise<void> {
  await page.evaluate(
    ({ p, drop }) =>
      new Promise<void>((done, fail) => {
        const open = indexedDB.open('monktv');
        open.onerror = () => fail(open.error);
        open.onsuccess = () => {
          const db = open.result;
          const tx = db.transaction('kv', 'readwrite');
          const kv = tx.objectStore('kv');
          const get = kv.get('app:settings');
          get.onsuccess = () => {
            const old = get.result ? (JSON.parse(get.result as string) as object) : {};
            kv.put(JSON.stringify({ ...old, ...p }), 'app:settings');
          };
          for (const k of drop) kv.delete(k);
          tx.oncomplete = () => {
            db.close();
            done();
          };
          tx.onerror = () => fail(tx.error);
        };
      }),
    { p: patch, drop },
  );
  await page.reload();
}

const hue = (s: string): number => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 360;
};
/** A flat placeholder per image URL, so posters and backdrops differ on screen without the network. */
const art = (url: string): string => {
  const h = hue(url);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="900" viewBox="0 0 600 900"><rect width="600" height="900" fill="hsl(${h},30%,30%)"/>` +
    `<circle cx="300" cy="380" r="150" fill="hsl(${(h + 60) % 360},35%,42%)"/></svg>`
  );
};

/** A team's crest: a shield of its own colour. */
const crest = (id: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80" viewBox="0 0 80 80"><path d="M12 8h56v32c0 18-14 28-28 34C26 68 12 58 12 40z" fill="hsl(${(id * 67) % 360},55%,42%)" stroke="#fff" stroke-width="4"/></svg>`;

/** Answers a catalog request from the mock. The app may cancel it meanwhile (it left the screen): then nobody waits
 *  for the answer, and a failed fetch reaches the app as a failed request. */
async function forward(r: Route, url: string): Promise<void> {
  try {
    await r.fulfill({ response: await r.fetch({ url }) });
  } catch {
    await r.abort().catch(() => undefined);
  }
}
/** No real network: TMDB and Cinemeta go to the mock, images are drawn locally (logos fail, so names show), anything
 *  else off this machine is refused. */
export async function offline(page: Page): Promise<void> {
  const ctx = page.context();
  await ctx.route(/^https:\/\/api\.themoviedb\.org\/3\//, (r) =>
    forward(r, r.request().url().replace('https://api.themoviedb.org/3/', `${mock()}/tmdb/3/`)),
  );
  await ctx.route(/^https:\/\/site\.api\.espn\.com\/apis\/site\/v2\/sports\//, (r) =>
    forward(r, r.request().url().replace('https://site.api.espn.com/apis/site/v2/sports/', `${mock()}/espn/`)),
  );
  await ctx.route(/^https:\/\/site\.api\.espn\.com\/apis\/v2\/sports\//, (r) =>
    forward(r, r.request().url().replace('https://site.api.espn.com/apis/v2/sports/', `${mock()}/espn/`)),
  );
  await ctx.route(/^https:\/\/v3-cinemeta\.strem\.io\//, (r) =>
    forward(r, r.request().url().replace('https://v3-cinemeta.strem.io/', `${mock()}/cinemeta/`)),
  );
  await ctx.route(/^https:\/\/(image\.tmdb\.org|images\.metahub\.space)\//, (r) => {
    const url = r.request().url();
    if (/\.png($|\?)/.test(url) || /\/logo\//.test(url)) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: art(url) });
  });
  // Crests: a shield of the team's own colour; one of them has none for a dark ground (ESPN lacks some).
  await ctx.route(/^https:\/\/a\.espncdn\.com\//, (r) => {
    const m = /\/(500|500-dark)\/(\w+)\.png/.exec(r.request().url());
    if (!m || (m[1] === '500-dark' && m[2] === '12')) return r.fulfill({ status: 404, body: '' });
    return r.fulfill({ status: 200, contentType: 'image/svg+xml', body: crest(Number(m[2]) || m[2]!.length) });
  });
  // Registered last, so it runs first (Playwright): it lets the routes above handle their hosts.
  await ctx.route(
    (u) =>
      !/^(https?:\/\/(localhost|127\.0\.0\.1)[:/]|data:|blob:)/.test(u.href) &&
      !/^https:\/\/(api\.themoviedb\.org|image\.tmdb\.org|v3-cinemeta\.strem\.io|images\.metahub\.space|site\.api\.espn\.com|a\.espncdn\.com)\//.test(
        u.href,
      ),
    (r) => r.abort('blockedbyclient'),
  );
}

/** plex.tv and the account's server at its secure name, both answered by the Plex mock (tests/plex-mock). */
export async function plexTv(page: Page, plex: PlexMock): Promise<void> {
  const secure = (plex.options.uri = 'https://127-0-0-1.mock.plex.direct:32400');
  for (const host of ['https://plex.tv', secure])
    await page.context().route(
      (u) => u.href.startsWith(`${host}/`),
      (r) => forward(r, r.request().url().replace(host, plex.url)),
    );
}

/** Skip segments, as the public databases answer them, in seconds. */
export interface MockSegments {
  intro?: [number, number];
  recap?: [number, number];
  credits?: [number, number];
}
/** Answers the skip segment databases for every episode, offline (`offline` refuses them otherwise): ARM maps any id
 *  to one MyAnimeList id, AniSkip gives `segs`; IntroDB (not asked on the web, which its CORS refuses) gives the same.
 *  Returns every URL asked, to check that only catalog ids went out. */
export async function mockSegments(page: Page, segs: MockSegments): Promise<string[]> {
  const asked: string[] = [];
  const json = (r: Route, body: unknown): Promise<void> =>
    r.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify(body),
    });
  const part = (x?: [number, number]) =>
    x ? { start_sec: x[0], end_sec: x[1], start_ms: x[0] * 1000, end_ms: x[1] * 1000 } : null;
  await page.context().route(/^https:\/\/(arm\.haglund\.dev|api\.aniskip\.com|api\.introdb\.app)\//, (r) => {
    const url = r.request().url();
    asked.push(url);
    if (url.indexOf('https://arm.haglund.dev/') === 0) return json(r, [{ myanimelist: 4242 }]);
    if (url.indexOf('https://api.introdb.app/') === 0)
      return json(r, { intro: part(segs.intro), recap: part(segs.recap), outro: part(segs.credits) });
    const kinds: [string, [number, number] | undefined][] = [
      ['op', segs.intro],
      ['recap', segs.recap],
      ['ed', segs.credits],
    ];
    const results = kinds
      .filter((k) => k[1])
      .map(([skipType, x]) => ({ interval: { startTime: x![0], endTime: x![1] }, skipType, skipId: skipType }));
    return json(r, { found: results.length > 0, results, statusCode: results.length ? 200 : 404 });
  });
  return asked;
}

/** A new profile from "Who's watching?": Add profile, its name, Continue past the avatar shown first, Later, Home. */
export async function makeProfile(page: Page, name: string): Promise<void> {
  await page.getByTestId('profile-add').click();
  await page.getByTestId('setup-name').fill(name);
  await finishSetup(page);
}

/** Through the first run as it is (Continue on every step with the name it has, Later or Start watching at the end),
 *  to Home. */
export async function finishSetup(page: Page): Promise<void> {
  for (let i = 0; i < 4 && (await page.getByTestId('setup-next').count()); i++) {
    await page.getByTestId('setup-next').click();
    await quiet(page);
  }
  await expect(page.getByTestId('home-play')).toBeVisible();
}

/** The one-time hints (a held press, the player's gestures), already seen: a tip stays until closed and would cover
 *  what a test looks at. nav.spec.ts N3 shows one (pull-search) and closes it. */
export const SEEN_HINTS = {
  hints: [
    'home-hold',
    'tv-hold',
    'player-gestures',
    'order-hold',
    'live-keys',
    'pull-search',
    'sports-hold',
    'team-star',
    'league-star',
    'title-ep-hold',
  ],
};

/** The device's one profile, its first run done: a returning user with nothing else saved. */
export const SET_UP = { list: [{ id: 'main', name: '', color: 0 }], current: 'main' };

/** A first run done: no other saved state, Home with its rows (in MONKTV_E2E_THEME's theme when it is set). `path`:
 *  the page's URL ('/?look=apple' draws a phone's chrome under the dev server). `setup`: a new device, the first run's
 *  Name shows instead of Home. */
export async function openApp(page: Page, path = '/', { setup = false } = {}): Promise<void> {
  await offline(page);
  if (!setup) {
    // Before the app's first start, from a page of its origin that is not the app.
    await page.goto('/icon.png');
    await putKv(page, 'app:profiles', SET_UP);
    await putKv(page, 'app:settings', SEEN_HINTS);
  }
  await page.goto(path);
  if (setup) {
    await expect(page.getByTestId('setup-name')).toBeVisible();
    return;
  }
  await expect(page.getByTestId('home-play')).toBeVisible();
  if (THEME || ACCENT) {
    // Still a first run after the reload: no hero history, so Home shows the catalogue's #1 as without a theme.
    await saveSettings(page, { ...(THEME ? themeSettings(THEME) : {}), ...(ACCENT ? { accent: ACCENT } : {}) }, [
      'app:home:heroes',
    ]);
    await expect(page.getByTestId('home-play')).toBeVisible();
  }
  // The billboard takes the focus once its title is known; a remote user sees the screen before pressing.
  await quiet(page);
}

/** Leaves the app for another page of its origin (the app writes its stores as it goes), runs `seed` there, and opens
 *  the app again (and waits for Home unless `home` is false: the profile picker shows first). */
export async function restartWith(page: Page, seed: () => Promise<unknown>, home = true): Promise<void> {
  await page.goto('/icon.png');
  await page.waitForTimeout(300);
  await seed();
  await page.goto('/');
  if (home) {
    await expect(page.getByTestId('home-play')).toBeVisible();
    await quiet(page);
  }
}

/** The app takes keys less than 120 ms apart as a held key (ui/keyRest.ts): presses of a remote are further apart. */
const KEY_REST_MS = 130;
/** Keys like a remote, one press each. After each, the app answers (`quiet`), and the next press comes at least 130
 *  ms later; `gap` up to 150 ms is an exact rhythm (fast digits), 0 none at all (a burst). */
export async function press(page: Page, key: string, times = 1, gap = 160): Promise<void> {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(key);
    if (gap > 150) await quiet(page, i < times - 1 ? KEY_REST_MS : 0);
    else if (gap) await page.waitForTimeout(gap);
  }
}

/** The test id of what shows the focus: the accent ring is drawn inside the focused control (the nearest node with a
 *  test id). What the user sees, not norigin's internal state. */
export async function focusedTestId(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    // The ring (ui/press.tsx Ring, test id "ring") is a child view of the focused control.
    const ring = document.querySelector('[data-testid="ring"]');
    let el: HTMLElement | null = ring ? ring.parentElement : null;
    while (el && !el.getAttribute('data-testid')) el = el.parentElement;
    return el ? el.getAttribute('data-testid') : null;
  });
}

/** Where the focus ring is cut off, by the window or by a box that clips (a scroll view, a sheet): the focused
 *  control's test id and the cut sides, or null when the whole ring shows (or no ring does). */
export async function clippedRing(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const ring = document.querySelector<HTMLElement>('[data-testid="ring"]');
    if (!ring) return null;
    const r = ring.getBoundingClientRect();
    let box = { top: 0, left: 0, bottom: innerHeight, right: innerWidth };
    for (let el = ring.parentElement; el; el = el.parentElement) {
      const cs = getComputedStyle(el);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const c = el.getBoundingClientRect();
      box = {
        top: Math.max(box.top, c.top),
        left: Math.max(box.left, c.left),
        bottom: Math.min(box.bottom, c.bottom),
        right: Math.min(box.right, c.right),
      };
    }
    const cut = [
      r.top < box.top - 0.5 ? 'top' : '',
      r.left < box.left - 0.5 ? 'left' : '',
      r.bottom > box.bottom + 0.5 ? 'bottom' : '',
      r.right > box.right + 0.5 ? 'right' : '',
    ].filter(Boolean);
    if (!cut.length) return null;
    let el: HTMLElement | null = ring.parentElement;
    while (el && !el.getAttribute('data-testid')) el = el.parentElement;
    return `${el?.getAttribute('data-testid') ?? '?'}: ${cut.join(', ')}`;
  });
}

export async function stats(): Promise<MockStats> {
  return (await fetch(`${mock()}/__stats`)).json() as Promise<MockStats>;
}
export async function resetStats(): Promise<void> {
  await fetch(`${mock()}/__reset`);
}

/** The <video> plays: its time moves on by at least `seconds`, and the player no longer says it is opening. */
/** How the player names the quality of the picture now playing. */
export const pictureQuality = (page: Page): Promise<string> =>
  page.evaluate(() => {
    const h = document.querySelector('video')!.videoHeight;
    return h >= 2160 ? '4K' : h >= 720 ? `${h}p` : 'SD';
  });

export async function expectVideoPlays(page: Page, seconds = 1.5): Promise<void> {
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')?.currentTime ?? 0), { timeout: 30_000 })
    .toBeGreaterThan(0.2);
  const t0 = await page.evaluate(() => document.querySelector('video')!.currentTime);
  await expect
    .poll(() => page.evaluate(() => document.querySelector('video')!.currentTime), { timeout: 20_000 })
    .toBeGreaterThan(t0 + seconds);
  const box = await page.evaluate(() => {
    const r = document.querySelector('video')!.getBoundingClientRect();
    return { w: r.width, h: r.height };
  });
  expect(box.w).toBeGreaterThan(300);
  expect(box.h).toBeGreaterThan(150);
  // The video runs, and the app knows it: nothing says it is still opening over the picture.
  await expect(page.getByTestId('player-opening')).toHaveCount(0);
}

/** Settings (its root), where the sources are: by its tab (wide screens, TVs), or on a phone by Home's gear. */
export async function openSettings(page: Page): Promise<void> {
  const tab = page.getByTestId('menu-settings');
  if (await tab.count()) await tab.click();
  else {
    await page.getByTestId('menu-home').click();
    // A page that leaves fades out over the new one: one gear once it is gone.
    await expect(page.getByTestId('home-settings')).toHaveCount(1);
    await page.getByTestId('home-settings').click();
  }
  await expect(page.getByTestId('settings-root')).toBeVisible();
}

/** Settings → Sources: a phone's root lists the categories, a wide root shows Sources in its pane. */
export async function openSources(page: Page): Promise<void> {
  await openSettings(page);
  const go = page.getByTestId('settings-go-sources');
  if (await go.count()) await go.click();
  await expect(page.getByTestId('settings-sources')).toBeVisible();
}

/** Settings → Sources → Add a source → Paste any link → the link (and a guide link) → Add, by clicks. Stops where the
 *  form asks for more. */
export async function addSource(page: Page, url: string, guide?: string): Promise<void> {
  await openSources(page);
  await page.getByTestId('settings-add').click();
  await page.getByTestId('add-kind-link').click();
  await page.getByTestId('add-url').fill(url);
  if (guide) {
    await page.getByTestId('add-guide').click();
    await page.getByTestId('add-epg').fill(guide);
  }
  await page.getByTestId('add-go').click();
}

/** The page of the source at `pos` in the Sources list. */
export async function openSourcePage(page: Page, pos = 0): Promise<void> {
  await page.getByTestId(`src-${pos}`).click();
  await expect(page.getByTestId('src-page')).toBeVisible();
}

/** Waits for the first sync of the source at `pos` (its page says when it updated), from Sources and back to it. */
export async function waitSynced(page: Page, pos = 0): Promise<void> {
  await expect(page.getByTestId('settings-form')).toHaveCount(0, { timeout: 30_000 });
  await openSources(page);
  await openSourcePage(page, pos);
  await expect(page.getByTestId('src-refresh')).toContainText(/Today|Oggi/, { timeout: 60_000 });
  await openSources(page);
}

/** Adds the mock panel (with the mock's `toggles`) and waits for its first sync. Clicks (touch-like) through "Paste
 *  any link", or keys (remote) in the kind chooser that is already open, through "M3U playlist" (the panel's get.php
 *  link becomes the panel). Ends on Sources. */
export async function addPanel(page: Page, by: 'click' | 'keys' = 'click', toggles?: string): Promise<void> {
  if (by === 'click') {
    await addSource(page, panelLink(toggles));
  } else {
    // The focus starts on the first kind (shown once a key is used).
    await expect(page.getByTestId('settings-chooser')).toBeVisible();
    await quiet(page);
    await press(page, 'ArrowDown', 2);
    await expect.poll(() => focusedTestId(page)).toBe('add-kind-m3u');
    await press(page, 'Enter', 1, 400);
    await expect(page.getByTestId('settings-form')).toBeVisible();
    await page.getByTestId('add-url').fill(panelLink(toggles));
    await press(page, 'ArrowDown');
    // Return is Done: the keyboard closes and the focus goes to Add, which OK presses.
    await press(page, 'Enter', 1, 300);
    await expect.poll(() => focusedTestId(page)).toBe('add-go');
    await press(page, 'Enter');
  }
  await waitSynced(page);
}

/** Another device watching on the same account: a stream of the mock held open until `release()`. */
export async function holdStream(id = '10009'): Promise<{ release(): void }> {
  const ctl = new AbortController();
  const res = await fetch(`${mock()}/live/${USER}/${encodeURIComponent(PASS)}/${id}.ts`, { signal: ctl.signal });
  await res.body!.getReader().read();
  return { release: () => ctl.abort() };
}

/** Presses Back until the section menu has the focus (screens step back through their own panes first). */
export async function backToMenu(page: Page): Promise<void> {
  for (let i = 0; i < 5; i++) {
    const f = await focusedTestId(page);
    if (f && f.indexOf('menu-') === 0) return;
    await press(page, 'Escape', 1, 250);
  }
  expect(await focusedTestId(page)).toMatch(/^menu-/);
}

/** The rail, top to bottom: Search (everything) apart at the top, Settings at the bottom. */
export const SECTIONS = ['search', 'home', 'movies', 'series', 'tv', 'sports', 'library', 'settings'] as const;

/** From the menu, moves to `id` with Up/Down and opens it with OK. */
export async function openSection(page: Page, id: (typeof SECTIONS)[number]): Promise<void> {
  await backToMenu(page);
  const from = SECTIONS.indexOf(((await focusedTestId(page)) ?? 'menu-home').slice(5) as (typeof SECTIONS)[number]);
  const to = SECTIONS.indexOf(id);
  await press(page, to > from ? 'ArrowDown' : 'ArrowUp', Math.abs(to - from), 200);
  expect(await focusedTestId(page)).toBe(`menu-${id}`);
  await press(page, 'Enter', 1, 400);
}

/** A popular series of the mock catalog with a backdrop and at least two seasons (one in progress at S2 E5). */
export async function aSeriesWithSeason2(): Promise<{ id: number; name: string; backdrop_path: string }> {
  const tmdb = async <T>(path: string): Promise<T> =>
    (await (await fetch(`${mock()}/tmdb/3/${path}?api_key=tmdb-test-key&language=en-US&page=1`)).json()) as T;
  const { results } = await tmdb<{ results: { id: number; name: string; backdrop_path?: string }[] }>('tv/popular');
  for (const x of results) {
    if (!x.backdrop_path) continue;
    const d = await tmdb<{ number_of_seasons?: number }>(`tv/${x.id}`);
    if ((d.number_of_seasons ?? 0) >= 2) return { id: x.id, name: x.name, backdrop_path: x.backdrop_path };
  }
  throw new Error('no series with two seasons in the mock');
}

/** The first title of the mock catalog's trending movies, as TMDB names it. */
export async function aMovieName(): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/movie/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title: string }[] };
  return r.results[0]!.title;
}

/** A finger held on an element for `ms` (the touches are dispatched: Playwright only taps). */
export async function holdTouch(page: Page, testId: string, ms = 800): Promise<void> {
  const el = page.getByTestId(testId);
  const box = (await el.boundingBox())!;
  const t = { identifier: 1, clientX: box.x + box.width / 2, clientY: box.y + box.height / 3 };
  await el.dispatchEvent('touchstart', { touches: [t], targetTouches: [t], changedTouches: [t] });
  await page.waitForTimeout(ms);
  await el.dispatchEvent('touchend', { touches: [], targetTouches: [], changedTouches: [t] });
}
/** A finger put down at (`x`, `from`), held `hold` ms, moved to `to` in `steps`, `held` run before it lets go. Chromium's
 *  touches come through CDP (the browser scrolls under them as under a finger); WebKit (the iPhone project) has none, so
 *  the same touches are dispatched in the page on what is under the finger (nothing scrolls by itself there: a spec
 *  checks the moves were cancelled, which is what keeps Safari from scrolling). */
export async function touchDrag(
  page: Page,
  x: number,
  from: number,
  to: number,
  { hold = 0, steps = 8, held }: { hold?: number; steps?: number; held?: () => Promise<void> } = {},
): Promise<void> {
  const cdp =
    page.context().browser()?.browserType().name() === 'chromium'
      ? await page.context().newCDPSession(page)
      : undefined;
  let under: ElementHandle | undefined;
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number): Promise<void> => {
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
      return;
    }
    if (type === 'touchStart')
      under = (await page.evaluateHandle(([x, y]) => document.elementFromPoint(x, y)!, [x, y] as const)).asElement()!;
    const t = { identifier: 1, clientX: x, clientY: y, pageX: x, pageY: y };
    const on = type === 'touchEnd' ? [] : [t];
    await under!.dispatchEvent(type.toLowerCase(), { touches: on, targetTouches: on, changedTouches: [t] });
  };
  await touch('touchStart', from);
  if (hold) await page.waitForTimeout(hold);
  for (let i = 1; i <= steps; i++) await touch('touchMove', from + ((to - from) * i) / steps);
  if (held) await held();
  await touch('touchEnd', to);
  await cdp?.detach();
}
/** A finger dragged down the middle of a phone's page from `from` to `to` (y, CSS px), `held` run before it lets go:
 *  past the threshold from a page's top, the pull-down to Search. */
export async function pullDown(page: Page, from: number, to: number, held?: () => Promise<void>): Promise<void> {
  await touchDrag(page, (page.viewportSize()?.width ?? 390) / 2, from, to, { held });
}
/** OK held like a remote's: down, `ms`, up. */
export async function holdOk(page: Page, ms = 800): Promise<void> {
  await page.keyboard.down('Enter');
  await page.waitForTimeout(ms);
  await page.keyboard.up('Enter');
}
