// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { Dimensions } from 'react-native';
import { RowFlag, type SectionView } from '../../contracts';
import { allowedOf, hiddenIn, lockNow } from '../../data/access';
import { getCurrentFocusKey, setFocus } from '../../focus';
import { FAKE_SOURCE_ID, FakeDataClient } from '../../testing/fake-data';
import { LIST_PROBE } from '../../listProbe';
import { ServicesContext } from '../../services';
import { uiFor, type Ui } from '../../ui/theme';
import { Screen } from './index';
import { strings } from '../../features/catalog/strings';
import { ALL, columnsFor, countText, gridRows, gridView, hotRow, posterUrl, sortsFor } from '../../features/catalog/model';
import { createGridStore, gridPlaces, HELD_REST_MS, type GridStore } from '../../features/catalog/store';
import { PosterCell, type CellContext } from '../../features/catalog/grid';
import { PillButton } from '../../ui/press';
import { cellSize } from '../../features/catalog/model';
import { harness, installLayout, renderScreen, renderedPosters, settle } from './testkit';

afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); vi.restoreAllMocks(); gridPlaces.clear(); });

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
const MenuItem = ({ id = 'nav-movies' }: { id?: string }) => <PillButton focusKey={id} label="Movies" onPress={() => undefined} />;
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

describe('geometry (design A)', () => {
  const railAndGap = (u: Ui) => (u.stacked ? 0 : u.px(300) + u.px(40));
  for (const [w, h, dc, cols] of [[1920, 1080, 'tv', 6], [1280, 720, 'tv', 6], [1280, 720, 'desktop', 6], [390, 844, 'phone', 3], [360, 740, 'phone', 3]] as const) {
    it(`${dc} ${w}x${h}: ${cols} columns that fit, rows as high as their content`, () => {
      const u = uiFor(w, h, dc), c = cellSize(u);
      const room = u.width - u.gutter * 2 - railAndGap(u);
      expect(columnsFor(room, c)).toBe(cols);
      expect(cols * c.width + (cols - 1) * c.gap).toBeLessThanOrEqual(room);
      expect(c.posterHeight).toBe(Math.round(c.width * 1.5));
      expect(c.rowHeight).toBeGreaterThanOrEqual(c.pad + c.posterHeight + c.titleGap + u.type.title.lineHeight + u.type.meta.lineHeight);
      // Two whole rows on a wide screen, and at most 60 mounted posters with a row (250 px) above and below.
      const list = u.height - u.bar - (u.stacked ? 160 : u.px(72));
      if (!u.stacked) expect(c.rowHeight * 2).toBeLessThanOrEqual(list + c.titleGap);
      expect((Math.ceil((list + 2 * Math.max(250, c.rowHeight)) / c.rowHeight) + 1) * cols).toBeLessThanOrEqual(60);
    });
  }
  it('groups the digits of a count', () => {
    expect([countText(7, 'it'), countText(999, 'en'), countText(30809, 'it'), countText(1234567, 'en')]).toEqual(['7', '999', '30.809', '1,234,567']);
  });
});

describe('Movies screen', () => {
  it('a missing or broken poster shows the title, never initials; year and name come from the provider name', async () => {
    const h = harness();
    const sec = movieSection(h.data);
    const all = gridView(sec, ALL, 'provider');
    const i = all[0]!;
    vi.spyOn(h.data, 'section').mockImplementation(() => named);
    const named: SectionView = { ...sec, name: (k) => (k === i ? 'Café Noir (2021) [4K]' : sec.name(k)), icon: () => undefined };
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    expect(getByTestId(`poster-ph-${i}`).textContent).toBe('Café Noir');
    expect(getByTestId(`poster-${i}`).textContent).toBe('Café NoirCafé Noir2021');
    expect(getByTestId(`poster-${i}`).getAttribute('aria-label')).toBe('Café Noir (2021) [4K]');
  });

  it('only one thing looks focused: a poster loses its ring when the remote goes to the categories', async () => {
    const h = harness();
    const { container } = renderScreen(Screen, h);
    await settle();
    const ringed = () => Array.from(container.querySelectorAll('[data-focus="1"]')).map((e) => e.getAttribute('data-pos'));
    await act(async () => { await setFocus('movie-1'); });
    expect(ringed()).toEqual(['1']);
    await act(async () => { await setFocus('movie-2'); });
    expect(ringed()).toEqual(['2']);
    await act(async () => { await setFocus('movie-rail-0'); });
    expect(ringed()).toEqual([]);
    await act(async () => { await setFocus('movie-2'); });
    expect(ringed()).toEqual(['2']);
  });

  it('Up from the first posters goes to the sort in use, whatever the column', async () => {
    const h = harness();
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    fireEvent.click(getByTestId('sort-rating'));
    await settle();
    await act(async () => { await setFocus('movie-0'); });
    fireEvent.keyDown(window, { key: 'ArrowUp', keyCode: 38 });
    await settle();
    expect(getCurrentFocusKey()).toBe('movie-sort-rating');
  });

  it('Left from the first column goes to the selected category, from another column to the poster before', async () => {
    const h = harness();
    const { getByTestId } = renderScreen(Screen, h);
    await settle();
    fireEvent.click(getByTestId('rail-3'));
    await settle();
    await act(async () => { await setFocus('movie-1'); });
    fireEvent.keyDown(window, { key: 'ArrowLeft', keyCode: 37 });
    await settle();
    expect(getCurrentFocusKey()).not.toContain('rail');
    await act(async () => { await setFocus('movie-0'); });
    fireEvent.keyDown(window, { key: 'ArrowLeft', keyCode: 37 });
    await settle();
    expect(getCurrentFocusKey()).toBe('movie-rail-3');
  });

  describe('coming back from Detail', () => {
    /** Opens the poster at `pos` of category 3 by rating, then leaves the screen as a push does. */
    async function away(pos = 1) {
      const h = harness();
      const r = renderScreen(Screen, h);
      await settle();
      fireEvent.click(r.getByTestId('rail-3'));
      await settle();
      fireEvent.click(r.getByTestId('sort-rating'));
      await settle();
      await act(async () => { await setFocus(`movie-${pos}`); });
      const id = byPos(r.container, pos)!;
      fireEvent.click(r.getByTestId(id));
      await settle();
      expect(h.pushes.length).toBe(1);
      r.unmount();
      const detail = render(<ServicesContext.Provider value={h.services}><MenuItem id="detail-play" /></ServicesContext.Provider>);
      await act(async () => { await setFocus('detail-play'); });
      detail.unmount();
      return { h, idx: Number(id.slice(7)), sec: movieSection(h.data) };
    }
    const ringed = (root: HTMLElement) => Array.from(root.querySelectorAll('[data-focus="1"]')).map((e) => e.getAttribute('data-testid'));

    it('restores the category, the sort and the focused poster, once', async () => {
      const { h, idx } = await away();
      const r = renderScreen(Screen, h);
      await settle(60);
      expect(r.getByTestId('rail-3').getAttribute('data-active')).toBe('1');
      expect(r.getByTestId('sort-rating').getAttribute('data-active')).toBe('1');
      expect(ringed(r.container)).toEqual([`poster-${idx}`]);
      expect(getCurrentFocusKey()).toBe('movie-1');
      r.unmount();
      const later = renderScreen(Screen, h);
      await settle(60);
      expect(later.getByTestId('rail--1').getAttribute('data-active')).toBe('1');
    });

    it('after a refresh: the same category and film, not the same numbers', async () => {
      const { h, idx, sec } = await away();
      const n = sec.count, to = (i: number): number => (i + 7) % n, from = (i: number): number => (i + n - 7) % n;
      const map = (a: Uint32Array): Uint32Array => a.map(to);
      const cats = sec.categories.slice().reverse(), old = (c: number): number => cats.length - 1 - c;
      const next: SectionView = { ...sec, categories: cats, name: (i) => sec.name(from(i)), icon: (i) => sec.icon(from(i)),
        flags: sec.flags.map((_f, i) => sec.flags[from(i)]!), ext: sec.ext.map((_e, i) => sec.ext[from(i)]!),
        members: (c) => map(sec.members(old(c))), reps: (c) => map(sec.reps(old(c))),
        order: (s, c) => map(c === undefined ? sec.order(s) : sec.order(s, old(c))) };
      vi.spyOn(h.data, 'section').mockImplementation(() => next);
      const lookup = vi.spyOn(h.data, 'indexOf').mockImplementation((ref) => Promise.resolve(to(Number(ref.rid) - 50_000)));
      const r = renderScreen(Screen, h);
      await settle(60);
      expect(lookup).toHaveBeenCalledWith({ source: FAKE_SOURCE_ID, kind: 'movie', rid: 50_000 + idx });
      expect(r.getByTestId(`rail-${old(3)}`).getAttribute('data-active')).toBe('1');
      expect(ringed(r.container)).toEqual([`poster-${to(idx)}`]);
    });

    it('a film that is gone, or locked meanwhile, selects no other one', async () => {
      const { h, sec } = await away();
      const next = { ...sec };
      vi.spyOn(h.data, 'section').mockImplementation(() => next);
      vi.spyOn(h.data, 'indexOf').mockResolvedValue(-1);
      const r = renderScreen(Screen, h);
      await settle(60);
      expect(r.getByTestId('rail-3').getAttribute('data-active')).toBe('1');
      expect(ringed(r.container)).toEqual([]);
      r.unmount();

      const again = await away();
      await again.h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [again.sec.categories[3]!.rid] });
      const locked = renderScreen(Screen, again.h);
      await settle(60);
      expect(locked.getByTestId('rail--1').getAttribute('data-active')).toBe('1');
      expect(ringed(locked.container)).toEqual([]);
    });

    it('never takes the focus from something that has it (the menu)', async () => {
      const { h } = await away();
      const r = render(<ServicesContext.Provider value={h.services}><MenuItem /></ServicesContext.Provider>);
      await act(async () => { await setFocus('nav-movies'); });
      const screen = renderScreen(Screen, h);
      await settle(60);
      expect(getCurrentFocusKey()).toBe('nav-movies');
      expect(ringed(screen.container)).toEqual([]);
      r.unmount();
    });

    it('scrolls back to where the row was, and focusing the poster scrolls no further', async () => {
      const { h } = await away();
      const key = `${FAKE_SOURCE_ID}|movie`;
      const view = gridView(movieSection(h.data), 3, 'rating');
      gridPlaces.set(key, { ...gridPlaces.get(key)!, idx: view[60]!, top: -100 });
      // jsdom does not scroll.
      const proto = HTMLElement.prototype as unknown as { scrollTo?: unknown };
      const old = proto.scrollTo;
      const tops: number[] = [];
      proto.scrollTo = function (this: HTMLElement, o: { top?: number }) { this.scrollTop = o.top ?? 0; tops.push(this.scrollTop); this.dispatchEvent(new Event('scroll')); };
      const height = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(100_000);
      try {
        const r = renderScreen(Screen, h);
        await settle(150);
        expect(ringed(r.container)).toEqual([`poster-${view[60]!}`]);
        const { width, height: h2 } = Dimensions.get('window');
        const u = uiFor(width, h2, 'desktop'), c = cellSize(u);
        const cols = columnsFor(u.width - u.gutter * 2 - (u.stacked ? 0 : u.px(300) + u.px(40)), c);
        expect(Array.from(new Set(tops))).toEqual([Math.floor(60 / cols) * c.rowHeight - 100]);
      } finally { proto.scrollTo = old; height.mockRestore(); }
    });
  });

  it('a phone chooses the category in a list that replaces the grid; Back closes it first', async () => {
    const h = harness({ deviceClass: 'phone' });
    h.services.keys = { ...h.services.keys, action: (e) => (e.key === 'Escape' ? 'back' : undefined) };
    const size = vi.spyOn(Dimensions, 'get').mockReturnValue({ width: 390, height: 844, scale: 1, fontScale: 1 });
    try {
      const { container, getByTestId, queryByTestId } = renderScreen(Screen, h);
      await settle();
      const sec = movieSection(h.data);
      expect(queryByTestId('movie-rail')).toBeNull();
      expect(getByTestId('movie-categories').textContent).toContain(strings.en.allCategories);
      fireEvent.click(getByTestId('movie-categories'));
      await settle();
      expect([!!queryByTestId('rail-1'), !!queryByTestId('movie-grid')]).toEqual([true, false]);
      const reachedShell = vi.fn();
      window.addEventListener('keydown', reachedShell);   // past the document: the shell's Back ladder
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await settle();
      expect(reachedShell).not.toHaveBeenCalled();
      expect([!!queryByTestId('movie-rail'), !!queryByTestId('movie-grid')]).toEqual([false, true]);
      fireEvent.keyDown(document.body, { key: 'Escape' });
      window.removeEventListener('keydown', reachedShell);
      expect(reachedShell).toHaveBeenCalledTimes(1);
      fireEvent.click(getByTestId('movie-categories'));
      await settle();
      fireEvent.click(getByTestId('rail-1'));
      await settle();
      expect(queryByTestId('movie-rail')).toBeNull();
      expect(getByTestId('movie-heading').textContent).toBe(sec.categories[1]!.name);
      expect(byPos(container, 0)).toBe(`poster-${sec.reps(1)[0]}`);
    } finally { size.mockRestore(); }
  });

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
    expect(container.querySelector('[data-testid="movie-count"]')!.textContent).toBe(`${countText(all.length, 'en')} titles`);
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
      const { width, height } = Dimensions.get('window');
      const cell = cellSize(uiFor(width, height, dc));
      const style = (imgs[0] as HTMLElement).style;
      expect(style.width).toBe(`${cell.width}px`);
      expect(style.height).toBe(`${cell.posterHeight}px`);
    });
  }

  it("shows the canPlay badge only for a real 'no'", async () => {
    const verdict = (i: number): 'yes' | 'no' | 'unknown' => (['yes', 'no', 'unknown'] as const)[i % 3]!;
    const h = harness({ playback: { canPlay: (r) => verdict(Number(r.ref.rid)) } });
    const { container } = renderScreen(Screen, h);
    await settle();
    const sec = movieSection(h.data);
    const shown = renderedPosters(container);
    let badges = 0;
    for (const i of shown) {
      const b = container.querySelector(`[data-testid="badge-${i}"]`);
      const v = verdict(i);
      if (v !== 'no') expect(b).toBeNull();
      else { badges++; expect(b!.textContent).toBe(strings.en.notPlayable); }
    }
    expect(badges).toBeGreaterThan(0);
    expect(shown.some((i) => verdict(i) === 'unknown')).toBe(true);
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
    const count = (id: number) => getByTestId(`rail-${id}`).textContent!.match(/[\d,]+$/)![0];
    const name = (id: number) => getByTestId(`rail-${id}`).getAttribute('aria-label');
    const check = (shown: number[]) => {
      expect([name(ALL), count(ALL)]).toEqual([strings.en.all, countText(allowedOf(gridView(sec, ALL, 'provider'), hiddenIn(h.data, FAKE_SOURCE_ID, sec).blocked).length, 'en')]);
      for (const c of shown) expect([name(c), count(c)]).toEqual([sec.categories[c]!.name, countText(sec.reps(c).length, 'en')]);
    };
    check([0, 1, 2, 3]);
    act(() => { void h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: ['200'], renamed: {}, locked: ['202'] }); });
    await settle();
    expect(queryByTestId('rail-0')).toBeNull();
    expect(queryByTestId('rail-2')).toBeNull();
    check([1, 3]);
  });

  it('the order and the names chosen in Settings apply to the rail and the header; numbers stay with their category', async () => {
    const h = harness();
    const sec = movieSection(h.data), [a, b, c] = sec.categories as [(typeof sec.categories)[0], (typeof sec.categories)[0], (typeof sec.categories)[0]];
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [b.rid], renamed: { [c.rid]: 'My films' }, locked: [], order: [c.rid, 'gone', c.rid, b.rid] });
    const { container, getByTestId } = renderScreen(Screen, h);
    await settle();
    const rail = () => Array.from(container.querySelectorAll('[role="tab"][data-testid^="rail-"]')).map((e) => e.getAttribute('aria-label'));
    expect(rail().slice(0, 3)).toEqual([strings.en.all, 'My films', a.name]);
    fireEvent.click(getByTestId('rail-2'));
    await settle();
    expect(getByTestId('movie-heading').textContent).toBe('My films');
    expect(byPos(container, 0)).toBe(`poster-${sec.reps(2)[0]}`);
    await act(async () => { await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [], order: [b.rid] }); });
    await settle();
    expect(rail().slice(0, 4)).toEqual([strings.en.all, b.name, a.name, c.name]);
    expect(getByTestId('movie-heading').textContent).toBe(c.name);
  });

  it('locked → unlocked → relocked: rail, counts, every sort and the open category follow the PIN', async () => {
    const h = harness();
    const sec = movieSection(h.data), rid = sec.categories[2]!.rid;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [rid] });
    const { container, getByTestId, queryByTestId } = renderScreen(Screen, h, { cat: 2 });   // a link to a locked category
    await settle();
    const inCat = new Set(sec.members(2));
    const total = gridView(sec, ALL, 'provider').length, open = total - sec.reps(2).length;
    const count = () => Number(getByTestId('movie-count').textContent!.replace(/\D+/g, ''));
    const hiddenNow = async () => {
      expect(queryByTestId('rail-2')).toBeNull();
      expect(getByTestId('rail-locked').textContent).toContain('1');
      expect(getByTestId(`rail-${ALL}`).textContent).toContain(countText(open, 'en'));
      for (const sort of sortsFor(sec)) {
        await act(async () => { getByTestId(`sort-${sort}`).click(); });
        await settle();
        expect(count()).toBe(open);
        expect(renderedPosters(container).length).toBeGreaterThan(0);
        expect(renderedPosters(container).some((i) => inCat.has(i))).toBe(false);
      }
    };
    await hiddenNow();

    // No PIN yet: the entry says where to set one, and digits do nothing.
    await act(async () => { getByTestId('rail-locked').click(); });
    expect(getByTestId('live-pin-message').textContent).toContain('Settings');
    for (const d of '1234') await act(async () => { getByTestId(`live-pin-${d}`).click(); });
    await settle();
    expect(getByTestId('live-pin')).toBeTruthy();
    await act(async () => { await h.data.user.pin.set('1234'); });
    for (const d of '1234') await act(async () => { getByTestId(`live-pin-${d}`).click(); });
    await settle();
    expect(queryByTestId('live-pin')).toBeNull();
    expect(queryByTestId('rail-locked')).toBeNull();
    expect(count()).toBe(total);
    await act(async () => { getByTestId('rail-2').click(); });
    await settle();
    expect(count()).toBe(sec.reps(2).length);
    expect(renderedPosters(container).every((i) => inCat.has(i))).toBe(true);

    await act(async () => { getByTestId('rail-relock').click(); });
    await settle();
    expect(queryByTestId('rail-relock')).toBeNull();
    await hiddenNow();
  });

  it('a sync that replaces the section keeps the focused poster', async () => {
    const h = harness();
    const sec = movieSection(h.data);
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [sec.categories[2]!.rid] });
    const { container } = renderScreen(Screen, h);
    await settle();
    const focused = () => container.querySelector('[data-focus="1"]')?.getAttribute('data-pos');
    await act(async () => { await setFocus('movie-1'); });
    expect(focused()).toBe('1');
    const next = { ...sec };
    vi.spyOn(h.data, 'section').mockImplementation(() => next);
    await act(async () => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'idle' }); });
    await settle();
    expect(focused()).toBe('1');
  });

  it('a poster of a row that is blocked meanwhile does not open the detail', async () => {
    const h = harness();
    const { container } = renderScreen(Screen, h);
    await settle();
    const sec = movieSection(h.data), i = renderedPosters(container)[0]!;
    const cat = sec.categories.findIndex((_c, c) => Array.from(sec.members(c)).includes(i));
    const el = container.querySelector<HTMLElement>(`[data-testid="poster-${i}"]`)!;
    act(() => {
      void h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [sec.categories[cat]!.rid] });
      el.click();
    });
    expect(h.pushes).toEqual([]);
  });

  it('version groups: a blocked version is never shown, and neither is an allowed one behind a blocked representative', async () => {
    // Category 0 (open): group {0, 1}, its representative 0 is adult; group {2, 3}: the other version 3 is adult; row 4 is
    // also in the locked category 1. Category 2 (open) holds row 5, of the group of 4, as its own representative.
    const members = [[0, 1, 2, 3, 4], [4], [5]], reps = [[0, 2, 4], [4], [5]];
    const all = Uint32Array.of(0, 1, 2, 3, 4, 5), flags = new Uint8Array(6);
    flags[0] = flags[3] = RowFlag.adult;
    const sec: SectionView = { kind: 'movie', count: 6, rev: 1, flags, ext: new Uint8Array(6), name: (i) => `M${i}`, icon: () => undefined,
      categories: ['a', 'b', 'c'].map((rid, order) => ({ rid, name: rid, order })), order: (_s, c) => (c === undefined ? all : Uint32Array.from(members[c]!)),
      members: (c) => Uint32Array.from(members[c]!), reps: (c) => Uint32Array.from(reps[c]!) };
    const d = new FakeDataClient();
    await d.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: ['b'] });
    const { blocked } = hiddenIn(d, FAKE_SOURCE_ID, sec);
    for (const sort of sortsFor(sec)) {
      expect(Array.from(allowedOf(gridView(sec, ALL, sort), blocked))).toEqual([2, 5]);
      expect(Array.from(allowedOf(gridView(sec, 0, sort), blocked))).toEqual([2]);
      // Stable arrays: the list and the focus see no change.
      for (const cat of [ALL, 0]) expect(allowedOf(gridView(sec, cat, sort), blocked)).toBe(allowedOf(gridView(sec, cat, sort), blocked));
    }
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
    const u = uiFor(1280, 720, 'tv-low');
    const ctx: CellContext = {
      u, section: { ...sec, name: (i) => { renders(); return sec.name(i); } },
      store, cell: cellSize(u), deviceClass: 'tv-low', strings: strings.en, prefix: 't',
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
