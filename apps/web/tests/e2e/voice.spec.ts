// Voice search: the microphone in Search fills the field by speech (the Web Speech API on the web), by taps on a phone
// and by keys on a TV. The browser's recognizer is replaced by a scripted one (no microphone, no Google service): the
// test says what it "hears". Where there is no Web Speech API the microphone is not shown. Nothing here opens a stream.
import { expect, test, type Page } from '@playwright/test';
import { focusedTestId, mock, openApp, openSection, press, shot } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } as const;

interface Speech {
  started: string[];
  stopped: number;
  aborted: number;
}
declare global {
  interface Window {
    __speech: Speech & {
      current: { say(text: string, final: boolean): void; fail(code: string): void } | null;
    };
  }
}

/** A scripted SpeechRecognition (a page script, before the app loads): `say` sends words, final ends the phrase; `stop`
 *  ends it with the words so far; `abort` ends it with nothing. */
async function fakeSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const log = { started: [] as string[], stopped: 0, aborted: 0, current: null as unknown };
    (window as unknown as { __speech: unknown }).__speech = log;
    class Recognition {
      lang = '';
      interimResults = false;
      maxAlternatives = 1;
      continuous = false;
      onresult: ((e: unknown) => void) | null = null;
      onerror: ((e: { error: string }) => void) | null = null;
      onend: (() => void) | null = null;
      private words = '';
      private over = false;
      start(): void {
        log.started.push(this.lang);
        log.current = this;
      }
      private end(): void {
        if (this.over) return;
        this.over = true;
        log.current = null;
        this.onend?.();
      }
      say(text: string, final: boolean): void {
        this.words = text;
        const result = Object.assign([{ transcript: text }], { isFinal: final });
        this.onresult?.({ resultIndex: 0, results: [result] });
        if (final) this.end();
      }
      fail(code: string): void {
        this.onerror?.({ error: code });
        this.end();
      }
      stop(): void {
        log.stopped++;
        if (this.words) this.say(this.words, true);
        else this.end();
      }
      abort(): void {
        log.aborted++;
        this.onerror?.({ error: 'aborted' });
        this.end();
      }
    }
    const w = window as unknown as Record<string, unknown>;
    w.SpeechRecognition = Recognition;
    w.webkitSpeechRecognition = Recognition;
  });
}

const speech = (page: Page): Promise<Speech> =>
  page.evaluate(() => ({
    started: window.__speech.started,
    stopped: window.__speech.stopped,
    aborted: window.__speech.aborted,
  }));
const listening = (page: Page): Promise<boolean> => page.evaluate(() => !!window.__speech.current);
const say = (page: Page, text: string, final: boolean): Promise<void> =>
  page.evaluate(([t, f]) => window.__speech.current!.say(t as string, f as boolean), [text, final] as const);

/** The remote's focus is on Search's field: the ring is drawn around its input. */
const ringOnField = (page: Page): Promise<boolean> =>
  page.evaluate(() => {
    const input = document.querySelector('[data-testid="search-input"]');
    const ring = Array.from(document.querySelectorAll<HTMLElement>('div')).find(
      (d) =>
        ['rgb(247, 128, 42)', 'rgb(194, 65, 12)'].indexOf(getComputedStyle(d).borderTopColor) >= 0 &&
        getComputedStyle(d).position === 'absolute',
    );
    if (!input || !ring) return false;
    const a = input.getBoundingClientRect(),
      b = ring.getBoundingClientRect();
    return b.left <= a.left + 1 && b.top <= a.top + 1 && b.bottom >= a.bottom - 1;
  });

/** The longest word of the first trending movie in the mock catalog: it finds that movie. */
async function aWord(): Promise<string> {
  const r = (await (
    await fetch(`${mock()}/tmdb/3/trending/movie/week?api_key=tmdb-test-key&language=en-US`)
  ).json()) as { results: { title: string }[] };
  return r.results[0]!.title.split(/\s+/).sort((a, b) => b.length - a.length)[0]!;
}

test.describe('phone', () => {
  test.use(PHONE);

  test('V1. @phone the microphone fills Search while one speaks and searches the phrase; a second tap ends it early', async ({
    page,
  }) => {
    const word = await aWord();
    await fakeSpeech(page);
    await openApp(page);
    await page.getByTestId('menu-search').click();
    const field = page.getByTestId('search-input');
    const mic = page.getByTestId('search-input-mic');
    await expect(mic).toBeVisible();
    await expect(mic).toHaveAttribute('aria-label', 'Search by voice');
    // The microphone sits inside the field, at its end.
    const f = (await field.boundingBox())!,
      m = (await mic.boundingBox())!;
    expect(m.x).toBeGreaterThan(f.x + f.width - 2);
    expect(Math.abs(m.y + m.height / 2 - (f.y + f.height / 2))).toBeLessThan(3);
    await mic.click();
    await expect.poll(() => listening(page)).toBe(true);
    expect((await speech(page)).started).toEqual(['en-US']);
    await expect(field).toHaveAttribute('placeholder', 'Speak now…');
    await shot(page, 'V1-phone-listening');
    // The words show while they are spoken; the phrase is searched when it ends.
    await say(page, word.slice(0, 3), false);
    await expect(field).toHaveValue(word.slice(0, 3));
    await say(page, word, true);
    await expect(field).toHaveValue(word);
    await expect(field).toHaveAttribute('placeholder', 'Movies, series, channels, programmes');
    await expect(page.getByTestId('search-grid')).toContainText(new RegExp(word, 'i'), { timeout: 20_000 });
    await shot(page, 'V1-phone-heard');
    // A second tap while listening ends the phrase with the words so far.
    await mic.click();
    await expect.poll(() => listening(page)).toBe(true);
    await say(page, 'zzqx', false);
    await mic.click();
    await expect.poll(() => listening(page)).toBe(false);
    expect((await speech(page)).stopped).toBe(1);
    await expect(field).toHaveValue('zzqx');
    await expect(page.getByTestId('search-note')).toHaveText('No results for “zzqx”.', { timeout: 20_000 });
    // Both phrases are recent searches.
    await field.fill('');
    await expect(page.getByTestId('search-recent')).toContainText('zzqx');
    await expect(page.getByTestId('search-recent')).toContainText(word);
  });

  test('V2. @phone a refused microphone and silence are said; leaving Search stops listening', async ({ page }) => {
    await fakeSpeech(page);
    await openApp(page);
    await page.getByTestId('menu-search').click();
    const mic = page.getByTestId('search-input-mic');
    await mic.click();
    await page.evaluate(() => window.__speech.current!.fail('not-allowed'));
    await expect(page.getByText('The microphone is not allowed.', { exact: false })).toBeVisible();
    await shot(page, 'V2-phone-denied');
    await mic.click();
    await page.evaluate(() => window.__speech.current!.fail('no-speech'));
    await expect(page.getByText('Nothing was heard. Press the microphone and speak.')).toBeVisible();
    await expect(page.getByTestId('search-input')).toHaveValue('');
    await mic.click();
    await expect.poll(() => listening(page)).toBe(true);
    await page.getByTestId('menu-home').click();
    await expect(page.getByTestId('screen-search')).toHaveCount(0);
    await expect.poll(() => listening(page)).toBe(false);
    expect((await speech(page)).aborted).toBe(1);
  });

  test('V3. @phone no Web Speech API: no microphone', async ({ page }) => {
    await page.addInitScript(() => {
      const w = window as unknown as Record<string, unknown>;
      delete w.SpeechRecognition;
      delete w.webkitSpeechRecognition;
    });
    await openApp(page);
    await page.getByTestId('menu-search').click();
    await expect(page.getByTestId('search-input')).toBeVisible();
    await expect(page.getByTestId('search-input-mic')).toHaveCount(0);
  });
});

test('V4. keys: Right from the field to the microphone, OK listens, Back cancels and stays in Search, OK again searches', async ({
  page,
}) => {
  const word = await aWord();
  await fakeSpeech(page);
  await openApp(page);
  await openSection(page, 'search');
  await expect(page.getByTestId('screen-search')).toBeVisible();
  await page.waitForTimeout(400);
  await press(page, 'ArrowRight', 1, 300);
  expect(await focusedTestId(page)).toBe('search-input-mic');
  await press(page, 'ArrowLeft', 1, 300);
  expect(await ringOnField(page)).toBe(true);
  await press(page, 'ArrowRight', 1, 300);
  await press(page, 'Enter', 1, 300);
  await expect.poll(() => listening(page)).toBe(true);
  await shot(page, 'V4-tv-listening');
  await press(page, 'Escape', 1, 300);
  await expect.poll(() => listening(page)).toBe(false);
  expect((await speech(page)).aborted).toBe(1);
  await expect(page.getByTestId('screen-search')).toBeVisible();
  expect(await focusedTestId(page)).toBe('search-input-mic');
  await press(page, 'Enter', 1, 300);
  await say(page, word, true);
  await expect(page.getByTestId('search-input')).toHaveValue(word);
  await expect(page.getByTestId('search-grid')).toContainText(new RegExp(word, 'i'), { timeout: 20_000 });
  await shot(page, 'V4-tv-heard');
});
