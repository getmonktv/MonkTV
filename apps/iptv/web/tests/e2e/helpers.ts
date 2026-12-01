// Shared e2e helpers: open the app muted, drive onboarding through the real UI, read the mock's /__stats, press keys
// with the DESIGN §5.14 codes. The `window.__monktv` debug handle is only read (worker, sync, playback state).
import { expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

export interface TestHook {
  data: {
    thread(): 'worker' | 'ui' | undefined; ready: Promise<unknown>; sources(): { id: string; plugin: string; upgrade?: unknown }[]; activeSource(): string | undefined;
    section(s: string, k: string): { count: number } | undefined;
    epgAddonLoaded(): boolean; sync: { status(): { phase: string; partial?: Record<string, { cap: number; seen: number }>; error?: { code: string } }; on(cb: (s: { phase: string }) => void): () => void };
  };
  playback: { state(): { status: string; layout: string; error: { code: string } | null } };
  target: { deviceClass: string };
  /** norigin's current focus key (read-only). */
  focus: { current(): string };
}
declare global { interface Window { __monktv?: TestHook } }

export const env = {
  mock: () => process.env.MONKTV_E2E_MOCK!,
  mockHttps: () => process.env.MONKTV_E2E_MOCK_HTTPS!,
  app: () => process.env.MONKTV_E2E_APP!,
  appHttps: () => process.env.MONKTV_E2E_APP_HTTPS!,
  dist: () => process.env.MONKTV_E2E_DIST!,
};

/** Synthetic mock credentials (tests/iptv-mock defaults), never real ones. */
export const USER = 'u1', PASS = 'p@ss/1';
export function getPhp(base: string, toggles = '', output = 'ts', path = ''): string {
  const pre = toggles ? `/x/${toggles}` : '';
  return `${base}${pre}${path}/get.php?username=${USER}&password=${encodeURIComponent(PASS)}&type=m3u_plus&output=${output}`;
}

export function webUrl(o: { https?: boolean } = {}): string { return `${o.https ? env.appHttps() : env.app()}/web/index.html?muted=1`; }
export function fileUrl(target: 'tizen' | 'webos'): string { return `${pathToFileURL(resolve(env.dist(), target, 'index.html')).href}?muted=1`; }

export async function openApp(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForFunction(() => !!window.__monktv);
  await page.evaluate(() => window.__monktv!.data.ready);
}

/** Onboarding up to the §3 result; returns the outcome test id (`outcome-<id>`). `preview`: text the pre-submit detection must show. */
export async function addViaOnboarding(page: Page, link: string, preview?: string): Promise<string> {
  await expect(page.getByTestId('screen-onboarding')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('onboarding-lang-en').click();
  await page.getByTestId('onboarding-continue').click();
  await page.getByTestId('field-paste').fill(link);
  if (preview) await expect(page.getByTestId('detect-preview')).toContainText(preview);
  await page.getByTestId('action-submit').click();
  await expect(page.getByTestId('add-source-result')).toBeVisible({ timeout: 60_000 });
  return (await page.locator('[data-testid^="outcome-"]').first().getAttribute('data-testid')) ?? '';
}

/** From an outcome with a record: Done → metadata step → Live. */
export async function finishOnboarding(page: Page): Promise<void> {
  await page.getByTestId('action-done').click();
  await expect(page.getByTestId('onboarding-meta')).toBeVisible();
  await page.getByTestId('onboarding-finish').click();
  await expect(page.getByTestId('screen-live')).toBeVisible({ timeout: 60_000 });
}

export async function waitLiveRows(page: Page, timeout = 60_000): Promise<void> {
  await page.waitForFunction(() => {
    const d = window.__monktv!.data; const s = d.activeSource();
    return !!s && (d.section(s, 'live')?.count ?? 0) > 0;
  }, undefined, { timeout });
  await expect(page.locator('[data-testid^="live-row-"]').first()).toBeVisible({ timeout });
}

export async function waitIdle(page: Page, timeout = 120_000): Promise<void> {
  await page.waitForFunction(() => window.__monktv!.data.sync.status().phase === 'idle', undefined, { timeout });
}

/** Full cold start: onboarding with `link`, Live rows visible, sync idle. */
export async function onboardSource(page: Page, url: string, link: string): Promise<void> {
  await openApp(page, url);
  const outcome = await addViaOnboarding(page, link);
  expect(outcome).toMatch(/^outcome-(added|upgraded)$/);
  await finishOnboarding(page);
  await waitLiveRows(page);
  await waitIdle(page);
}

export interface MockStats { streamOpens: number; apiByAction: Record<string, number>; byClass: Record<string, number>;
  inFlight: { api: number; streams: number }; max: { api: number; streams: number; streamsPlusApi: number }; requests: { cls: string; action?: string }[] }
export async function stats(base = env.mock()): Promise<MockStats> { return (await fetch(`${base}/__stats`)).json() as Promise<MockStats>; }
export async function resetStats(base = env.mock()): Promise<void> { await fetch(`${base}/__reset`); }

export const markCount = (page: Page, name: string): Promise<number> => page.evaluate((n) => performance.getEntriesByName(n).length, name);
export const lastMark = (page: Page, name: string): Promise<number | undefined> =>
  page.evaluate((n) => { const e = performance.getEntriesByName(n); return e.length ? e[e.length - 1]!.startTime : undefined; }, name);

/** Web key (DESIGN §5.14 "Web" column) through Playwright's keyboard: keyCode and key are both set by the browser. */
export async function key(page: Page, k: string, times = 1, gapMs = 0): Promise<void> {
  for (let i = 0; i < times; i++) { await page.keyboard.press(k); if (gapMs) await page.waitForTimeout(gapMs); }
}

/** Hides / shows the page for the lifecycle code (§5.12): overrides document.visibilityState and fires visibilitychange. */
export async function setHidden(page: Page, hidden: boolean): Promise<void> {
  await page.evaluate((h) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => h });
    document.dispatchEvent(new Event('visibilitychange'));
  }, hidden);
}
