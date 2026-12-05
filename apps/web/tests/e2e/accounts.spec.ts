// Trakt and SIMKL accounts as a user meets them: Settings › Accounts, the code and its QR code, the user confirming on
// another device, the account's watchlist on Home's Watchlist row and its paused film on Continue watching, what plays scrobbled,
// disconnecting. Offline: both services answer from tests/trackers-mock (helpers.ts).
import { expect, test } from '@playwright/test';
import {
  addPanel,
  expectVideoPlays,
  focusedTestId,
  mock,
  openApp,
  openSection,
  openSettings,
  press,
  shot,
  trackers,
} from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

type Movie = { id: number; title: string };
async function movies(): Promise<Movie[]> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/movie/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: Movie[] };
  return r.results;
}
const post = (path: string, body: unknown = {}): Promise<Response> =>
  fetch(trackers() + path, { method: 'POST', body: JSON.stringify(body) });
type Log = { method: string; path: string; query: string; body: unknown };
const state = async (svc: 'trakt' | 'simkl') =>
  (await (await fetch(`${trackers()}/${svc}/__state`)).json()) as {
    watchlist: string[];
    watched: string[];
    scrobbles: { action: string; progress: number; kind: string; ids: { tmdb?: number } }[];
    log: Log[];
  };

test.beforeEach(async () => {
  await fetch(`${trackers()}/__reset`);
});

test('A1. keys: Trakt by its code, its watchlist on Home’s Watchlist row, its paused film on Continue watching', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  const [, listed, paused] = await movies();
  await post('/trakt/__seed', {
    watchlist: [{ kind: 'movie', ids: { tmdb: listed!.id } }],
    playback: [{ kind: 'movie', ids: { tmdb: paused!.id }, progress: 40, at: Date.now() - 3600_000 }],
  });
  await openApp(page);
  await openSection(page, 'settings');
  // Sources, Home, Playback, Languages, Appearance, Adult content, Profiles, Accounts.
  await press(page, 'ArrowDown', 7, 250);
  expect(await focusedTestId(page)).toBe('settings-tab-accounts');
  await press(page, 'Enter', 1, 500);
  await expect(page.getByTestId('settings-accounts')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('settings-account-trakt');
  await expect(page.getByTestId('settings-account-trakt')).toContainText('Not connected');
  await expect(page.getByTestId('settings-account-simkl')).toContainText('Not connected');
  await shot(page, 'accounts-tv');

  await press(page, 'Enter', 1, 400);
  await expect(page.getByTestId('account-code')).toHaveText('MONK1234');
  await expect(page.getByTestId('account-url')).toHaveText('trakt.tv/activate');
  await expect(page.getByTestId('account-qr')).toHaveAttribute('aria-label', 'https://trakt.tv/activate/MONK1234');
  // The focus stays on Cancel, where the dialog opened; a browser can also open the page (TV builds have no such
  // button).
  await expect(page.getByTestId('account-open')).toBeVisible();
  await expect.poll(() => focusedTestId(page)).toBe('account-cancel');
  await shot(page, 'accounts-tv-code');

  // The user enters the code on a phone.
  await post('/trakt/__approve');
  await expect(page.getByTestId('account-login')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId('settings-account-trakt')).toContainText('monk-tester');
  await expect(page.getByTestId('settings-account-trakt')).toContainText('Synced', { timeout: 15_000 });
  await shot(page, 'accounts-tv-connected');

  await openSection(page, 'home');
  await expect(page.getByTestId('row-list')).toContainText(listed!.title, { timeout: 15_000 });
  await expect(page.getByTestId('row-continue')).toContainText(paused!.title);
  await expect(page.getByTestId('row-continue')).toContainText('min left');
  // Down to Continue watching, then the Watchlist.
  await press(page, 'ArrowDown', 1, 500);
  await expect.poll(() => focusedTestId(page)).toBe('card-home-continue-0');
  await shot(page, 'accounts-tv-home-continue');
  await press(page, 'ArrowDown', 1, 500);
  await expect.poll(() => focusedTestId(page)).toBe('card-home-list-0');
  await shot(page, 'accounts-tv-home');

  // Only catalog ids, numbers, progress and times went out; the client id in its header, the secret only to log in.
  const s = await state('trakt');
  const bodies = JSON.stringify(s.log.map((l) => l.body));
  expect(bodies).not.toMatch(/localhost|127\.0\.0\.1|http:|u1|p@ss/);
  expect(s.log.filter((l) => JSON.stringify(l.body).indexOf('trakt-test-secret') >= 0).map((l) => l.path)).toEqual([
    '/oauth/device/token',
  ]);
});

test('A2. @phone SIMKL by its PIN, then disconnected', async ({ browser }) => {
  const ctx = await browser.newContext(PHONE);
  const page = await ctx.newPage();
  await openApp(page);
  await openSettings(page);
  await page.getByTestId('settings-go-accounts').click();
  await page.getByTestId('settings-account-simkl').click();
  await expect(page.getByTestId('account-code')).toHaveText('SMK42');
  await expect(page.getByTestId('account-url')).toHaveText('simkl.com/pin');
  // The PIN page takes no code from the link: the QR code opens the page, the user types the code.
  await expect(page.getByTestId('account-qr')).toHaveAttribute('aria-label', 'https://simkl.com/pin');
  await expect(page.getByTestId('account-open')).toBeVisible();
  await shot(page, 'accounts-phone-code');
  await post('/simkl/__approve');
  await expect(page.getByTestId('account-login')).toHaveCount(0, { timeout: 15_000 });
  await expect(page.getByTestId('settings-account-simkl')).toContainText('Monk Simkl');
  await shot(page, 'accounts-phone-connected');
  // Every SIMKL request names the app.
  expect((await state('simkl')).log.every((l) => /client_id=simkl-test-id&app-name=monktv/.test(l.query))).toBe(true);

  await page.getByTestId('settings-account-simkl').click();
  await expect(page.getByTestId('account-dialog')).toContainText('Connected as Monk Simkl');
  await page.getByTestId('account-disconnect').click();
  await expect(page.getByTestId('settings-account-simkl')).toContainText('Not connected');
  await ctx.close();
});

test('A3. what plays is scrobbled: start, then a pause when it is left before its end', async ({ page }) => {
  await openApp(page);
  await addPanel(page);
  await openSettings(page);
  const go = page.getByTestId('settings-go-accounts');
  if (await go.count()) await go.click();
  else await page.getByTestId('settings-tab-accounts').click();
  await page.getByTestId('settings-account-trakt').click();
  await expect(page.getByTestId('account-code')).toBeVisible();
  await post('/trakt/__approve');
  await expect(page.getByTestId('settings-account-trakt')).toContainText('Synced', { timeout: 15_000 });

  // The billboard's film: the mock library has it.
  await page.getByTestId('menu-home').click();
  await page.getByTestId('home-info').click();
  await page.getByTestId('title-play').click();
  await expect(page.getByTestId('screen-player')).toBeVisible();
  await expectVideoPlays(page);
  await expect.poll(async () => (await state('trakt')).scrobbles.map((x) => x.action)).toEqual(['start']);
  await press(page, 'Escape', 1, 300);
  if (await page.getByTestId('screen-player').count()) await press(page, 'Escape', 1, 300);
  await expect(page.getByTestId('screen-title')).toBeVisible();
  await expect.poll(async () => (await state('trakt')).scrobbles.map((x) => x.action)).toEqual(['start', 'pause']);
  const s = await state('trakt');
  expect(s.scrobbles[0]!.kind).toBe('movie');
  expect(s.scrobbles[0]!.ids.tmdb).toBeGreaterThan(0);
  expect(s.scrobbles[1]!.progress).toBeGreaterThan(0);
  // A scrobble names the film by its ids and its progress, nothing else.
  const sent = s.log.filter((l) => l.path.indexOf('/scrobble/') === 0).map((l) => Object.keys(l.body as object).sort());
  expect(sent).toEqual([
    ['movie', 'progress'],
    ['movie', 'progress'],
  ]);
});
