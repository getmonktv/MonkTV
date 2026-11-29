// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent } from '@testing-library/react';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { harness, renderScreen, settle } from '../movies/testkit';
import { ALL, gridView } from '../movies/model';
import { strings as movieStrings } from '../movies/strings';
import { Screen } from './index';
import { strings } from './strings';

afterEach(cleanup);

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
