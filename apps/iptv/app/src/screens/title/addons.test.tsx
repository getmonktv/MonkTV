// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import type { MetaRecord } from '../../contracts';
import { urlOf, withAddons, type AddonKit } from '../../addons/testkit';
import { lockNow, unlock } from '../../data/access';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { harness, renderScreen, settle, type Harness } from '../movies/testkit';
import { PREF } from '../../settings/prefs';
import { PAGE_ROWS } from './addons';
import { Screen } from './index';
import { strings } from './strings';
import { cardOf, deferred, seriesCardOf, withContent } from './testkit';

afterEach(() => { cleanup(); lockNow(); });
const s = strings.en;
const FILM = 'tmdb:movie:7', SERIES = 'tmdb:tv:8';
const link = (n: string, more: object = {}) => ({ name: n, url: `https://media.example.net/${n}.mp4?token=S3cretLink`, ...more });
const press = async (id: string) => { await act(async () => { fireEvent.click(screen.getByTestId(id)); }); await settle(); };
const rows = () => Array.from(document.querySelectorAll('[data-testid^="title-addons-v-"],[data-testid^="title-addons-off-"]')) as HTMLElement[];
const names = () => rows().map((e) => e.textContent!.split(/ ?(?:Addon|https)/)[0]!);
const SEARCH = 'title-addons-search';

async function mount(o: { accepted?: boolean; locale?: 'it' | 'en'; series?: boolean; record?: Partial<MetaRecord>; prepare?(kit: AddonKit, h: Harness): Promise<unknown> } = {}) {
  const h = harness({ locale: o.locale ?? 'en' });
  const content = withContent(h);
  content.cards.set(FILM, cardOf(7, 'The Film'));
  content.cards.set(SERIES, seriesCardOf(8, 'The Series'));
  content.titleOf = async () => o.record ?? { title: o.series ? 'The Series' : 'The Film', imdb: 'tt0000007', tmdb: 7 };
  h.data.matchTitles = async () => [[]];
  const kit = withAddons(h.services, o.accepted === undefined ? {} : { accepted: o.accepted });
  await o.prepare?.(kit, h);
  const show = () => renderScreen(Screen, h, { id: o.series ? SERIES : FILM });
  const r = show();
  await settle();
  return { h, kit, show, ...r };
}

describe('without add-ons', () => {
  it('the page has no add-on section, and nothing is requested', async () => {
    const { kit } = await mount();
    expect(screen.queryByTestId('title-addons')).toBeNull();
    expect(screen.getByTestId('title-none')).toBeTruthy();
    expect(kit.requests).toEqual([]);
  });

  it('nor with only add-ons that are off, or for adults', async () => {
    const { kit } = await mount({ prepare: async (k, h) => {
      const off = await k.install('off');
      await (await h.services.addons!.load()).setEnabled(off.id, false);
      await k.install('adult', { manifest: { behaviorHints: { adult: true } } });
    } });
    expect(screen.queryByTestId('title-addons')).toBeNull();
    expect(document.body.textContent).not.toContain('Addon');
    await act(async () => { unlock(); });
    expect(screen.getByTestId('title-addons')).toBeTruthy();
    expect(kit.requests).toEqual([]);
  });
});

describe('searching', () => {
  it('nothing is asked before the press; the disclosure comes first, and is asked once', async () => {
    const { kit } = await mount({ accepted: false, prepare: async (k) => { await k.install('a', { streams: [link('one')] }); await k.settings.set(PREF.addonsAuto, true); } });
    expect(screen.getByTestId(SEARCH).textContent).toBe(s.addonsSearch);
    expect(kit.requests).toEqual([]);                    // the automatic search too waits for the disclosure
    await press(SEARCH);
    expect(screen.getByTestId('title-addons-disclosure').textContent).toContain('your IP address');
    expect(kit.requests).toEqual([]);
    await press('title-addons-cancel');
    expect([screen.queryByTestId('title-addons-disclosure'), kit.requests, kit.settings.get(PREF.addonsAccepted)]).toEqual([null, [], undefined]);
    await press(SEARCH);
    await press('title-addons-accept');
    expect(kit.addons.a!.asked).toEqual(['stream/movie/tt0000007.json']);
    expect(names()).toEqual(['one']);
    await press(SEARCH);                                 // "again": no disclosure any more
    expect(kit.addons.a!.asked).toHaveLength(2);
  });

  it('shows each state, sorts by verdict and then by add-on, and says what was left out (it)', async () => {
    const hold = deferred<void>();
    const hash = { infoHash: '0123456789abcdef0123456789abcdef01234567' };
    const { kit } = await mount({ locale: 'it', prepare: async (k) => {
      await k.install('a', { hold: hold.promise, streams: [
        link('forbidden', { behaviorHints: { notWebReady: true, proxyHeaders: { request: { Referer: 'https://example.net' } } } }),
        link('maybe', { behaviorHints: { notWebReady: true } }),
        link('sure', { description: 'Full HD\nItaliano', behaviorHints: { videoSize: 1_500_000_000 } }), hash, hash, { ytId: 'x' },
      ] });
      await k.install('b', { streams: [link('second'), hash] });
      await k.install('c', { status: 503 });
    } });
    const it_ = strings.it;
    await press(SEARCH);
    const state = (n: number) => document.querySelectorAll('[data-testid^="title-addon-addon_"]')[n]!.textContent;
    expect(screen.getByTestId(SEARCH).textContent).toBe(it_.addonsAsking);
    expect([state(0), state(1)]).toEqual([`Addon a: ${it_.addonAsking}`, 'Addon b: 1 versione']);
    expect(state(2)).toMatch(/^Addon c: L’add-on ha risposto con l’errore 503\. Riprova dopo le \d\d:\d\d\.$/);
    expect(names()).toEqual(['second']);
    await press(SEARCH);                                 // while it asks, a press does nothing
    expect(kit.addons.b!.asked).toHaveLength(1);
    await act(async () => { hold.resolve(); });
    await settle();
    expect(state(0)).toBe('Addon a: 3 versioni');
    expect(rows().map((e) => e.textContent)).toEqual([
      'sureFull HD\nItalianoAddon a · 1,50 GB', 'secondAddon b', `maybeAddon a${it_['issue_not-web-ready']}`,
      'forbiddenAddon aRichiede intestazioni che questo dispositivo non può inviare: Referer',
    ]);
    expect(screen.getByTestId('title-addons-left-out').textContent).toBe('Escluse: 3 richiedono i torrent, non supportati; 1 è su YouTube, non supportato');
    expect(document.body.innerHTML).not.toMatch(/S3cret|media\.example/);
  });

  it('the automatic search asks once for a film, and never for a series', async () => {
    const prepare = async (k: AddonKit) => { await k.install('a', { streams: [link('one')] }); await k.settings.set(PREF.addonsAuto, true); };
    const film = await mount({ prepare });
    await settle(100);                                   // the router's spacing after the manifest
    expect(names()).toEqual(['one']);
    expect(film.kit.addons.a!.asked).toEqual(['stream/movie/tt0000007.json']);
    cleanup();
    const series = await mount({ prepare, series: true });
    await settle(100);
    expect(series.kit.requests).toEqual([]);
  });

  it('a relock does not start the automatic search again', async () => {
    const { kit } = await mount({ prepare: async (k) => { await k.install('a', { streams: [link('one')] }); await k.settings.set(PREF.addonsAuto, true); unlock(); } });
    await settle(100);
    expect(names()).toEqual(['one']);
    await act(async () => { lockNow(); });
    await settle(200);
    expect([names(), kit.addons.a!.asked.length]).toEqual([[], 1]);
  });

  it('without an IMDb id only an add-on that takes TMDB ids is asked', async () => {
    await mount({ record: { title: 'The Film', imdb: undefined, tmdb: undefined }, prepare: async (k, h) => {
      (h.services.content as unknown as { cards: Map<string, unknown> }).cards.set(FILM, { id: FILM, kind: 'movie', title: 'The Film' });
      await k.install('a');
      await k.install('t', { manifest: { idPrefixes: ['tmdb:'] }, streams: [link('t')] });
    } }).then(async ({ kit }) => {
      await press(SEARCH);
      expect([kit.addons.a!.asked, kit.addons.t!.asked]).toEqual([[], ['stream/movie/tmdb%3A7.json']]);
      expect(document.body.textContent).toContain(`Addon a: ${s.addonOther}`);
    });
  });

  it('leaving ends it, and coming back (from the player) shows the answers again without asking', async () => {
    const { kit, show, unmount } = await mount({ prepare: (k) => k.install('a', { streams: [link('one')] }) });
    await press(SEARCH);
    unmount();
    show();
    await settle();
    expect(names()).toEqual(['one']);
    expect(kit.addons.a!.asked).toHaveLength(1);
    expect(screen.getByTestId(SEARCH).textContent).toBe(s.addonsAgain);
  });
});

describe('focus and long lists', () => {
  it('the focused version keeps the focus while better ones arrive and push it off the page', async () => {
    const hold = deferred<void>();
    await mount({ prepare: async (k) => {
      await k.install('a', { hold: hold.promise, streams: Array.from({ length: PAGE_ROWS + 5 }, (_, i) => link(`good${i}`)) });
      await k.install('b', { streams: [link('mine', { behaviorHints: { notWebReady: true } })] });
    } });
    await press(SEARCH);
    const key = rows()[0]!.dataset.testid!;
    await act(async () => { await setFocus(key); });
    await act(async () => { hold.resolve(); });
    await settle(400);                                   // longer than norigin's own restore
    expect(getCurrentFocusKey()).toBe(key);
    expect(rows()).toHaveLength(PAGE_ROWS + 1);
    expect(screen.getByTestId(key).textContent).toContain('mine');
  });

  it('shows one page at a time, and moves the focus to the new one', async () => {
    await mount({ prepare: (k) => k.install('a', { streams: Array.from({ length: PAGE_ROWS * 2 + 3 }, (_, i) => link(`v${i}`)) }) });
    await press(SEARCH);
    expect([rows().length, names()[0], screen.getByTestId('title-addons-more').textContent]).toEqual([PAGE_ROWS, 'v0', `Show more (${PAGE_ROWS + 3})`]);
    await act(async () => { await setFocus('title-addons-more'); });
    await press('title-addons-more');
    await press('title-addons-more');
    expect([rows().length, names()[0], screen.queryByTestId('title-addons-more')]).toEqual([3, `v${PAGE_ROWS * 2}`, null]);
    expect(getCurrentFocusKey()).toBe(rows()[0]!.dataset.testid);
    await press('title-addons-previous');
    expect(names()[0]).toBe(`v${PAGE_ROWS}`);
  });

  it('a search does not take the focus from the rest of the page', async () => {
    await mount({ prepare: (k) => k.install('a', { streams: [link('one')] }) });
    await act(async () => { await setFocus('title-page'); });
    const before = getCurrentFocusKey();
    expect(before).not.toBe(SEARCH);
    await press(SEARCH);
    expect(getCurrentFocusKey()).toBe(before);
  });
});

describe('playing', () => {
  it('nothing plays by default; a press plays that link under the title, and the Player opens', async () => {
    const { h, kit } = await mount({ prepare: (k) => k.install('a', { streams: [link('one', { subtitles: [{ id: '1', url: 'https://subs.example.net/a.srt', lang: 'ita' }] }), link('no', { behaviorHints: { proxyHeaders: { request: { Cookie: 'x' } } } })] }) });
    await press(SEARCH);
    expect(h.playback.callsOf('play')).toEqual([]);
    await act(async () => { fireEvent.click(rows()[1]!); });
    expect(h.playback.callsOf('play')).toEqual([]);      // a refused one cannot be pressed
    await press(rows()[0]!.dataset.testid!);
    const ref = { source: 'addons', kind: 'movie', rid: 'tt0000007' };
    expect(h.playback.state().row).toEqual({ ref, name: 'The Film', ext: 0 });
    expect(h.playback.callsOf('play')[0]).toMatchObject({ args: [{ ref, direct: { url: link('one').url, metadata: { title: 'The Film' }, subtitles: [{ format: 'srt', language: 'ita' }] } }] });
    expect(h.pushes).toEqual([{ screen: 'player' }]);
    expect(h.data.calls.filter((c) => c.method === 'pushHistory')).toEqual([]);
    expect(kit.requests.every((u) => u.indexOf('.example.org/') > 0)).toBe(true); // no request to the link
    expect(JSON.stringify(Array.from(kit.prefs))).not.toMatch(/S3cret|media/);
  });

  it('resumes by title; "start over" resets the position first', async () => {
    const { h } = await mount({ prepare: async (k, x) => {
      await k.install('a', { streams: [link('one')] });
      await x.data.user.setProgress('addons|movie|tt0000007', { pos: 600, dur: 6000, at: 1 });
    } });
    expect(screen.queryByTestId('title-addons-resume')).toBeNull();
    await press(SEARCH);
    expect(screen.getByTestId('title-addons-resume').textContent).toContain('10:00');
    await press('title-addons-start-over');
    await press(rows()[0]!.dataset.testid!);
    expect(h.data.user.progress('addons|movie|tt0000007')!.pos).toBe(0);
    expect(h.playback.callsOf('play')).toHaveLength(1);
  });

  it('a lock or a removal between the press and the start plays nothing', async () => {
    for (const how of ['relock', 'off'] as const) {
      const wait = deferred<void>();
      const { h } = await mount({ prepare: async (k, x) => {
        await k.install('a', { streams: [link('one')], manifest: { behaviorHints: { adult: true } } });
        unlock();
        await x.data.user.setProgress('addons|movie|tt0000007', { pos: 600, dur: 6000, at: 1 });
      } });
      await press(SEARCH);
      await press('title-addons-start-over');
      const write = h.data.user.setProgress.bind(h.data.user);
      h.data.user.setProgress = async (k, p) => { await wait.promise; return write(k, p); };
      await press(rows()[0]!.dataset.testid!);
      await act(async () => {
        if (how === 'relock') lockNow();
        else { const rt = await h.services.addons!.load(); await rt.setEnabled((h.services as never as { settings: AddonKit['settings'] }).settings.get<{ id: string }[]>(PREF.addons)![0]!.id, false); }
        wait.resolve();
      });
      await settle();
      expect([h.playback.state().status, h.pushes]).toEqual(['idle', []]);
      cleanup(); lockNow();
    }
  });
});

describe('the lock', () => {
  it('a relock removes every result and drops the late answer', async () => {
    const hold = deferred<void>();
    const { kit } = await mount({ prepare: async (k) => {
      await k.install('a', { hold: hold.promise, streams: [link('late')] });
      await k.install('x', { streams: [link('adult-one')], manifest: { behaviorHints: { adult: true } } });
      unlock();
    } });
    await press(SEARCH);
    expect(names()).toEqual(['adult-one']);
    await act(async () => { await setFocus(rows()[0]!.dataset.testid!); });
    await act(async () => { lockNow(); });
    expect([names(), document.body.textContent!.indexOf('Addon')]).toEqual([[], -1]);
    await act(async () => { hold.resolve(); });
    await settle(400);
    expect(names()).toEqual([]);
    expect(getCurrentFocusKey()).toBe(SEARCH);
    expect(kit.addons.x!.asked).toHaveLength(1);
  });

  it('while public content needs the PIN the page shows and asks nothing', async () => {
    const { kit } = await mount({ prepare: async (k, h) => {
      await k.install('a', { streams: [link('one')] });
      await k.settings.set(PREF.addonsAuto, true);
      await h.data.user.pin.set('1234');
    } });
    expect([screen.queryByTestId('title-addons'), kit.requests]).toEqual([null, []]);
  });
});

describe('series', () => {
  const asked = (kit: AddonKit) => kit.addons.a!.asked.map((p) => decodeURIComponent(p));
  it('with episode data: seasons (specials last) and episodes to choose; only the chosen one is asked', async () => {
    const { h, kit } = await mount({ series: true, record: { title: 'The Series', imdb: 'tt0000008', episodes: [
      { season: 0, ep: 1, title: 'Special' }, { season: 2, ep: 4, title: 'Fourth' }, { season: 1, ep: 2 }, { season: 1, ep: 1, title: 'Pilot' }, { season: 2, ep: 3 },
    ] }, prepare: (k) => k.install('a', { streams: [link('one')] }) });
    expect(screen.getByTestId('title-addons-chosen').textContent).toBe('Season 1, episode 1 · Pilot');
    expect(Array.from(screen.getByTestId('title-addons-season').querySelectorAll('[data-testid]')).map((e) => e.textContent)).toEqual(['1', '2', '0']);
    await press('title-addons-season-2');
    expect(screen.getByTestId('title-addons-chosen').textContent).toBe('Season 2, episode 3');
    await press('title-addons-ep-4');
    expect(kit.requests).toEqual([]);
    await press(SEARCH);
    expect(asked(kit)).toEqual(['stream/series/tt0000008:2:4.json']);
    await press(rows()[0]!.dataset.testid!);
    expect(h.playback.callsOf('play')[0]).toMatchObject({ args: [{ ref: { source: 'addons', kind: 'series', rid: 'tt0000008' }, episode: { rid: '2:4' } }] });
    expect(h.pushes).toEqual([{ screen: 'player', params: { season: 2, ep: 4 } }]);
    await press('title-addons-ep-3');                    // another episode is another search
    expect([names(), asked(kit).length]).toEqual([[], 1]);
  });

  it('without episode data: known seasons as buttons, the episode with − and +; nothing known: both', async () => {
    const first = await mount({ series: true, record: { title: 'S', imdb: 'tt0000008', seasons: 3 }, prepare: (k) => k.install('a') });
    await press('title-addons-season-3');
    for (const id of ['10', '1', '-1', '1']) await press(`title-addons-ep-step${id}`);
    await press(SEARCH);
    expect(asked(first.kit)).toEqual(['stream/series/tt0000008:3:12.json']);
    cleanup();
    await mount({ series: true, record: { title: 'S', imdb: 'tt0000008' }, prepare: (k) => k.install('a') });
    await press('title-addons-season-step-1');
    expect(screen.getByTestId('title-addons-chosen').textContent).toBe('Season 1, episode 1');
    await press('title-addons-season-step1');
    expect(screen.getByTestId('title-addons-chosen').textContent).toBe('Season 2, episode 1');
  });

  it('a long season has no more buttons than it needs', async () => {
    await mount({ series: true, record: { title: 'S', imdb: 'tt0000008', episodes: Array.from({ length: 1000 }, (_, i) => ({ season: 1, ep: i + 1 })) }, prepare: (k) => k.install('a') });
    expect(screen.getByTestId('title-addons-ep').querySelectorAll('[data-testid]')).toHaveLength(4);
    await press('title-addons-ep-step10');
    expect(screen.getByTestId('title-addons-chosen').textContent).toBe('Season 1, episode 11');
  });

  it('a series in the library has the search too', async () => {
    const { h } = await mount({ series: true, prepare: async (k, x) => { await k.install('a'); x.data.matchTitles = async () => [[{ source: x.data.activeSource()!, idx: 0, sure: true }]]; } });
    expect([screen.getByTestId('title-episodes'), screen.getByTestId('title-addons-episode'), screen.getByTestId(SEARCH)]).toHaveLength(3);
    expect(h.playback.callsOf('play')).toEqual([]);
  });
});

it('a runtime that cannot load says so, and the next press tries again', async () => {
  const { h, kit, unmount, show } = await mount({ prepare: (k) => k.install('a', { streams: [link('one')] }) });
  unmount();
  const load = h.services.addons!.load;
  let fails = 1;
  h.services.addons = { load: vi.fn(() => (fails-- > 0 ? Promise.reject(new Error('chunk')) : load())) };
  show();
  await settle();
  expect(screen.getByTestId('title-addons-failed').textContent).toBe(s.addonsFailed);
  await press(SEARCH);
  expect([names(), screen.queryByTestId('title-addons-failed')]).toEqual([['one'], null]);
  expect(kit.requests.filter((u) => u === urlOf('a'))).toHaveLength(0); // its manifest was read at the installation
});
