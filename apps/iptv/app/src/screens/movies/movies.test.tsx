// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Ext } from '../../contracts';
import { FAKE_SOURCE_ID, FakeDataClient } from '../../testing/fake-data';
import { LIST_PROBE } from '../../listProbe';
import { ServicesContext } from '../../services';
import { Screen } from './index';
import { strings } from './strings';
import { ALL, gridRows, gridView, hotRow, posterUrl, sortsFor } from './model';
import { createGridStore, HELD_REST_MS, type GridStore } from './store';
import { PosterCell, type CellContext } from './grid';
import { cellSize } from './model';
import { harness, installLayout, renderScreen, renderedPosters, settle } from './testkit';

afterEach(() => { cleanup(); vi.useRealTimers(); });

const movieSection = (d: FakeDataClient) => d.section(FAKE_SOURCE_ID, 'movie')!;
/** Version rows hidden by the store: members of a category that are not its representatives (the fake's `group`). */
function versionRows(d: FakeDataClient): Set<number> {
  const sec = movieSection(d);
  const out = new Set<number>();
  for (let c = 0; c < sec.categories.length; c++) {
    const reps = new Set(sec.reps(c));
    for (const i of sec.members(c)) if (!reps.has(i)) out.add(i);
  }
  // every TMDB-id version known to the fake is among them
  for (let i = 0; i < sec.count; i++) for (const j of d.versionsOf(i).slice(1)) if (!out.has(j)) throw new Error(`version ${j} not hidden`);
  return out;
}
const byPos = (root: HTMLElement, pos: number) => root.querySelector(`[data-pos="${pos}"]`)?.getAttribute('data-testid');

describe('model', () => {
  it('gridView holds reps only, for ALL and per category, in every sort', () => {
    const d = new FakeDataClient();
    const sec = movieSection(d);
    const versions = versionRows(d);
    expect(versions.size).toBeGreaterThan(0);
    for (const sort of sortsFor(sec)) {
      const all = gridView(sec, ALL, sort);
      expect(all.length).toBe(sec.count - versions.size);
      for (const i of all) expect(versions.has(i)).toBe(false);
      for (let c = 0; c < sec.categories.length; c++) {
        const v = gridView(sec, c, sort);
        expect(v.length).toBe(sec.reps(c).length);
        expect(new Set(v)).toEqual(new Set(sec.reps(c)));
      }
    }
    // a non-provider sort follows order(sort, cat)
    const rating = gridView(sec, 0, 'rating');
    const reps0 = new Set(sec.reps(0));
    expect(Array.from(rating)).toEqual(Array.from(sec.order('rating', 0)).filter((i) => reps0.has(i)));
  });

  it("offers 'name' only from rev 1", () => {
    expect(sortsFor({ rev: 0 })).not.toContain('name');
    expect(sortsFor({ rev: 1 })).toContain('name');
  });

  it('builds rows of N as a Uint32Array or an Array', () => {
    const t = gridRows(10, 4, true);
    expect(t).toBeInstanceOf(Uint32Array);
    expect(Array.from(t)).toEqual([0, 4, 8]);
    expect(gridRows(10, 4, false)).toEqual([0, 4, 8]);
  });

  it('sizes TMDB posters per device class and keeps other hosts', () => {
    const tmdb = 'https://image.tmdb.org/t/p/w600_and_h900_bestv2/abc.jpg';
    expect(posterUrl(tmdb, 'tv-low')).toBe('https://image.tmdb.org/t/p/w185/abc.jpg');
    expect(posterUrl(tmdb, 'tv')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(posterUrl(tmdb, 'desktop')).toBe('https://image.tmdb.org/t/p/w342/abc.jpg');
    expect(posterUrl('https://posters.example.invalid/x.jpg', 'tv-low')).toBe('https://posters.example.invalid/x.jpg');
  });
});

describe('Movies screen', () => {
  it('renders representatives, never other version members', async () => {
    const h = harness();
    const { container } = renderScreen(Screen, h);
    await settle();
    const shown = renderedPosters(container);
    expect(shown.length).toBeGreaterThan(0);
    const versions = versionRows(h.data);
    for (const i of shown) expect(versions.has(i)).toBe(false);
    const all = gridView(movieSection(h.data), ALL, 'provider');
    expect(byPos(container, 0)).toBe(`poster-${all[0]}`);
    expect(container.querySelector('[data-testid="movie-count"]')!.textContent).toContain(String(all.length));
  });

  it('switches sorts', async () => {
    const h = harness();
    const { container, getByTestId } = renderScreen(Screen, h);
    await settle();
    const sec = movieSection(h.data);
    for (const sort of ['rating', 'added', 'name'] as const) {
      fireEvent.click(getByTestId(`sort-${sort}`));
      await settle();
      expect(getByTestId(`sort-${sort}`).getAttribute('data-active')).toBe('1');
      expect(byPos(container, 0)).toBe(`poster-${gridView(sec, ALL, sort)[0]}`);
      expect(byPos(container, 1)).toBe(`poster-${gridView(sec, ALL, sort)[1]}`);
    }
  });

  it("hides the 'name' sort before gen x.1", async () => {
    const h = harness({ data: { rev: 0 } });
    const { queryByTestId } = renderScreen(Screen, h);
    await settle();
    expect(queryByTestId('sort-name')).toBeNull();
    expect(queryByTestId('sort-rating')).not.toBeNull();
  });

  for (const [dc, w] of [['tv-low', 'w185'], ['tv', 'w342'], ['desktop', 'w342']] as const) {
    it(`requests ${w} posters on ${dc} with explicit sizes`, async () => {
      const h = harness({ deviceClass: dc });
      const { container } = renderScreen(Screen, h);
      await settle(HELD_REST_MS + 30);
      const imgs = Array.from(container.querySelectorAll('[data-uri]'));
      const tmdb = imgs.map((e) => e.getAttribute('data-uri')!).filter((u) => u.includes('image.tmdb.org'));
      expect(tmdb.length).toBeGreaterThan(0);
      for (const u of tmdb) expect(u).toContain(`/t/p/${w}/`);
      for (const e of imgs) expect(e.getAttribute('loading')).toBeNull();
      const cell = cellSize(dc);
      const style = (imgs[0] as HTMLElement).style;
      expect(style.width).toBe(`${cell.width}px`);
      expect(style.height).toBe(`${cell.posterHeight}px`);
    });
  }

  it("shows the canPlay badge ('no' → not playable, 'unknown' → unknown)", async () => {
    const verdict = (ext: number): 'yes' | 'no' | 'unknown' => (ext === Ext.mp4 ? 'yes' : ext === Ext.mkv ? 'no' : 'unknown');
    const h = harness({ playback: { canPlay: (r) => verdict(r.ext) } });
    const { container } = renderScreen(Screen, h);
    await settle();
    const sec = movieSection(h.data);
    const shown = renderedPosters(container);
    let badges = 0;
    for (const i of shown) {
      const b = container.querySelector(`[data-testid="badge-${i}"]`);
      const v = verdict(sec.ext[i]!);
      if (v === 'yes') expect(b).toBeNull();
      else { badges++; expect(b!.textContent).toBe(v === 'no' ? strings.en.notPlayable : strings.en.unknownPlayable); }
    }
    expect(badges).toBeGreaterThan(0);
    // the badge is computed from the hot columns of the row
    const asked = h.playback.callsOf('canPlay').map((c) => c.args[0]);
    expect(asked.every((r) => r.containerExt === r.ext && r.name === sec.name(Number(r.ref.rid)))).toBe(true);
  });

  it('applies the rail after 200 ms of focus rest and marks the paint once', async () => {
    const h = harness();
    const { getByTestId, container } = renderScreen(Screen, h);
    await settle();
    for (let c = 0; c < 5; c++) act(() => { (getByTestId(`rail-${c}`) as HTMLElement).focus(); });
    await settle(100);
    expect(getByTestId(`rail-${ALL}`).getAttribute('data-active')).toBe('1');
    await settle(400);
    expect(getByTestId('rail-4').getAttribute('data-active')).toBe('1');
    expect(h.marks.filter((m) => m === 'nav:category-painted')).toHaveLength(1);
    const reps4 = movieSection(h.data).reps(4);
    expect(byPos(container, 0)).toBe(`poster-${reps4[0]}`);
    for (const i of renderedPosters(container)) expect(Array.from(reps4)).toContain(i);
  });

  it('the rail counts representatives; hidden and locked categories are left out', async () => {
    const h = harness();
    const { getByTestId, queryByTestId } = renderScreen(Screen, h);
    await settle();
    const sec = movieSection(h.data);
    const count = (id: number) => getByTestId(`rail-${id}`).textContent!.match(/\d+$/)![0];
    const name = (id: number) => getByTestId(`rail-${id}`).getAttribute('aria-label');
    const check = (shown: number[]) => {
      expect([name(ALL), count(ALL)]).toEqual([strings.en.all, String(gridView(sec, ALL, 'provider').length)]);
      for (const c of shown) expect([name(c), count(c)]).toEqual([sec.categories[c]!.name, String(sec.reps(c).length)]);
    };
    check([0, 1, 2, 3]);
    act(() => { void h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: ['200'], renamed: {}, locked: ['202'] }); });
    await settle();
    expect(queryByTestId('rail-0')).toBeNull();
    expect(queryByTestId('rail-2')).toBeNull();
    check([1, 3]);
  });

  it('OK on a poster opens the detail', async () => {
    const h = harness();
    const { container } = renderScreen(Screen, h);
    await settle();
    const first = gridView(movieSection(h.data), ALL, 'provider')[0]!;
    fireEvent.click(container.querySelector(`[data-testid="poster-${first}"]`)!);
    expect(h.pushes).toEqual([{ screen: 'detail', params: { kind: 'movie', idx: first } }]);
  });

  it('typed and Array data render the same grid', async () => {
    const shots: (string | null | undefined)[][] = [];
    const { gridData } = LIST_PROBE;
    try {
      for (const data of ['typed', 'array'] as const) {
        LIST_PROBE.gridData = data;
        expect(Array.isArray(gridRows(10, 4))).toBe(data === 'array');
        const h = harness();
        const { container } = renderScreen(Screen, h);
        await settle();
        shots.push([0, 1, 2, 3, 4].map((p) => byPos(container, p)));
        cleanup();
      }
    } finally { LIST_PROBE.gridData = gridData; }
    expect(shots[0]).toEqual(shots[1]);
  });
});

describe('held keys', () => {
  it('detects > 8 Hz moves and releases after 120 ms of rest', () => {
    vi.useFakeTimers();
    const s = createGridStore();
    s.move(0, 1000);
    expect(s.getState().held).toBe(false);
    s.move(1, 1050);
    s.move(2, 1100);
    expect(s.getState()).toEqual({ focused: 2, held: true });
    vi.advanceTimersByTime(HELD_REST_MS - 1);
    expect(s.getState().held).toBe(true);
    vi.advanceTimersByTime(1);
    expect(s.getState().held).toBe(false);
    s.move(3, 5000);
    expect(s.getState().held).toBe(false);
  });

  /** One poster on its own store; `renders` counts its renders (each one reads the name once). */
  function poster(store: GridStore) {
    installLayout();
    const h = harness({ deviceClass: 'tv-low' });
    const sec = movieSection(h.data);
    const renders = vi.fn();
    const idx = gridView(sec, ALL, 'provider').find((i) => !!sec.icon(i)?.includes('image.tmdb.org'))!;
    const ctx: CellContext = {
      section: { ...sec, name: (i) => { renders(); return sec.name(i); } },
      store, cell: cellSize('tv-low'), deviceClass: 'tv-low', strings: strings.en, prefix: 't',
      canPlay: (i) => h.playback.canPlay(hotRow(FAKE_SOURCE_ID, 'movie', sec, i)), open() {},
    };
    return { idx, renders, ...render(<ServicesContext.Provider value={h.services}><PosterCell idx={idx} pos={0} ctx={ctx} /></ServicesContext.Provider>) };
  }

  it('a poster that shows its image does not render when a held key starts or stops', () => {
    const store = createGridStore();
    const { idx, renders, queryByTestId } = poster(store);
    expect(queryByTestId(`poster-img-${idx}`)).not.toBeNull();
    renders.mockClear();
    act(() => store.setState({ held: true }));
    act(() => store.setState({ held: false }));
    act(() => store.setState({ held: true }));
    expect(renders).not.toHaveBeenCalled();
    expect(queryByTestId(`poster-img-${idx}`)).not.toBeNull();
  });

  it('a poster mounted during a hold shows its image 120 ms after the key rests', () => {
    vi.useFakeTimers();
    const store = createGridStore();
    store.move(5, 1000);
    store.move(6, 1050);
    const { idx, queryByTestId } = poster(store);
    act(() => { vi.advanceTimersByTime(100); store.move(7, 1150); });
    act(() => { vi.advanceTimersByTime(HELD_REST_MS - 1); });
    expect(queryByTestId(`poster-ph-${idx}`)).not.toBeNull();
    act(() => { vi.advanceTimersByTime(1); });
    expect(queryByTestId(`poster-img-${idx}`)).not.toBeNull();
  });

  it('cells mounted while held show a placeholder and set the src after the rest', async () => {
    const store = createGridStore();
    store.setState({ held: true });
    const { idx, queryByTestId } = poster(store);
    expect(queryByTestId(`poster-ph-${idx}`)).not.toBeNull();
    expect(queryByTestId(`poster-img-${idx}`)).toBeNull();
    act(() => store.setState({ held: false }));
    expect(queryByTestId(`poster-img-${idx}`)!.getAttribute('data-uri')).toContain('/w185/');
    // once shown it stays shown through the next hold
    act(() => store.setState({ held: true }));
    expect(queryByTestId(`poster-img-${idx}`)).not.toBeNull();
  });

  it('focusing a poster records its position in the store', () => {
    const store = createGridStore();
    const { idx, getByTestId } = poster(store);
    act(() => { getByTestId(`poster-${idx}`).focus(); });
    expect(store.getState().focused).toBe(0);
    expect(getByTestId(`poster-${idx}`).getAttribute('data-focus')).toBe('1');
  });
});

describe('strings', () => {
  it('both locales have the same non-empty keys', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
  it('renders Italian labels with locale it', async () => {
    const h = harness({ locale: 'it' });
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    expect(getByTestId('sort-added').textContent).toBe(strings.it.sortAdded);
  });
});
