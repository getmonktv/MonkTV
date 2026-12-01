// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import { lockNow, unlock } from '../../data/access';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderedPosters, renderScreen, settle } from '../movies/testkit';
import { ALL, gridView } from '../../features/catalog/model';
import { strings as movieStrings } from '../../features/catalog/strings';
import { Screen } from './index';
import { strings } from './strings';

afterEach(() => { cleanup(); lockNow(); });

describe('Series grid', () => {
  it('renders the series section and opens the series detail', async () => {
    const h = harness();
    const { container, getByTestId } = renderScreen(Screen, h);
    await settle();
    const sec = h.data.section(FAKE_SOURCE_ID, 'series')!;
    const first = gridView(sec, ALL, 'provider')[0]!;
    expect(container.querySelector('[data-pos="0"]')!.getAttribute('data-testid')).toBe(`poster-${first}`);
    expect(getByTestId('series-count').textContent).toContain(String(sec.count));
    fireEvent.click(container.querySelector(`[data-testid="poster-${first}"]`)!);
    expect(h.pushes[0]).toEqual({ screen: 'detail', params: { kind: 'series', idx: first } });
  });

  it('the order and the names chosen in Settings apply to the rail', async () => {
    const h = harness();
    const cats = h.data.section(FAKE_SOURCE_ID, 'series')!.categories;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: { [cats[1]!.rid]: 'My series' }, locked: [], order: [cats[2]!.rid, cats[1]!.rid] });
    const { container } = renderScreen(Screen, h);
    await settle();
    expect(Array.from(container.querySelectorAll('[role="tab"][data-testid^="rail-"]')).slice(0, 4).map((e) => e.getAttribute('aria-label')))
      .toEqual([strings.en.all, cats[2]!.name, 'My series', cats[0]!.name]);
  });

  it('locked → unlocked (in another screen) → relocked', async () => {
    const h = harness();
    const sec = h.data.section(FAKE_SOURCE_ID, 'series')!, hidden = new Set(sec.members(1));
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: {}, locked: [sec.categories[1]!.rid] });
    await h.data.user.pin.set('1234');
    const { container, getByTestId, queryByTestId } = renderScreen(Screen, h);
    const check = async (open: boolean) => {
      await settle();
      expect(getByTestId('series-count').textContent).toBe(`${sec.count - (open ? 0 : hidden.size)} series`);
      expect([!!queryByTestId('rail-1'), !!queryByTestId('rail-locked'), !!queryByTestId('rail-relock')]).toEqual([open, !open, open]);
      if (!open) expect(renderedPosters(container).some((i) => hidden.has(i))).toBe(false);
    };
    await check(false);
    act(unlock);
    await check(true);
    act(lockNow);
    await check(false);
  });
});

describe('strings', () => {
  it('differ from Movies only where Series has its own words', () => {
    for (const l of ['it', 'en'] as const) {
      expect((Object.keys(strings[l]) as (keyof typeof strings.en)[]).filter((k) => strings[l][k] !== movieStrings[l][k]).sort())
        .toEqual((l === 'en' ? ['empty', 'items', 'sortAdded', 'title'] : ['all', 'empty', 'items', 'sortAdded', 'title']));
    }
    expect([strings.it.title, strings.it.all, strings.it.sortAdded, strings.it.empty, strings.it.items])
      .toEqual(['Serie TV', 'Tutte', 'Aggiornate di recente', 'Nessuna serie in questa categoria', 'serie']);
    expect([strings.en.title, strings.en.all, strings.en.sortAdded, strings.en.empty, strings.en.items])
      .toEqual(['Series', 'All', 'Recently updated', 'No series in this category', 'series']);
  });

  it('both locales have the same non-empty keys, matching the grid keys', () => {
    expect(Object.keys(strings.it).sort()).toEqual(Object.keys(strings.en).sort());
    expect(Object.keys(strings.en).sort()).toEqual(Object.keys(movieStrings.en).sort());
    for (const v of [...Object.values(strings.it), ...Object.values(strings.en)]) expect(v.length).toBeGreaterThan(0);
  });
});
