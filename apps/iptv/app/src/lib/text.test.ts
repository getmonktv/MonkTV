import { expect, it } from 'vitest';
import { clockOf, fmt } from './text';

it('fmt fills placeholders and leaves unknown ones', () => {
  expect(fmt('{a} of {b}, {a}', { a: 1, b: 'two' })).toBe('1 of two, 1');
  expect(fmt('{a} {c}', { a: '$&' })).toBe('$& {c}');
  expect(fmt('plain', {})).toBe('plain');
});

it('clockOf formats positions', () => {
  expect(clockOf(0)).toBe('0:00');
  expect(clockOf(65)).toBe('1:05');
  expect(clockOf(754.9)).toBe('12:34');
  expect(clockOf(3599)).toBe('59:59');
  expect(clockOf(3600)).toBe('1:00:00');
  expect(clockOf(3725)).toBe('1:02:05');
  expect(clockOf(36_000)).toBe('10:00:00');
  for (const x of [-1, NaN, Infinity, -Infinity]) expect(clockOf(x)).toBe('0:00');
});
