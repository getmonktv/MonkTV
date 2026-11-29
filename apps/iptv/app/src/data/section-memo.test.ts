import { expect, it, vi } from 'vitest';
import { FAKE_SOURCE_ID, FakeDataClient } from '../testing/fake-data';
import type { SectionView } from '../contracts';
import { perSection } from './section-memo';

it('builds once per section object, when asked, whatever its rev', () => {
  const s = new FakeDataClient().section(FAKE_SOURCE_ID, 'live')!;
  const build = vi.fn((x: SectionView) => ({ count: x.count }));
  const memo = perSection(build);
  expect(build).not.toHaveBeenCalled();
  const first = memo(s);
  expect(memo(s)).toBe(first);
  expect(build).toHaveBeenCalledTimes(1);
  const next = { ...s, count: 1 };                        // a refresh with the same rev
  expect(memo(next)).toEqual({ count: 1 });
  expect(memo(s)).toBe(first);
  expect(build).toHaveBeenCalledTimes(2);
  const other = perSection(build);                        // each memo has its own values
  expect(other(s)).not.toBe(first);
});
