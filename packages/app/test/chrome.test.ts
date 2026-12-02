import { describe, expect, it } from 'vitest';
import type { Look } from '@monktv/platform/types';
import { chromeFor, tabsBottom, uiFor } from '../src/ui/theme';

const look = (idiom: Look['idiom'], material: Look['material'] = 'solid'): Look => ({
  idiom,
  material,
  edgeSwipe: idiom === 'apple',
});
const phone = uiFor(390, 844, false, false);
const tv = uiFor(1920, 1080, true, false);

describe('chrome', () => {
  it('a TV is always plain', () => {
    expect(chromeFor(tv, look('apple', 'glass'))).toMatchObject({ tabs: 'dock', backIcon: 'back', ripple: false });
    expect(chromeFor(tv, look('material')).switch).toBe('plain');
  });

  it('the floating glass bar only with glass; it floats over the home indicator', () => {
    const c = chromeFor(phone, look('apple', 'glass'));
    expect(c).toMatchObject({ tabs: 'float', tabHeight: 62, sheetRadius: 34, sheetInset: 8, dialogRadius: 28 });
    expect(c.tabBottom(34)).toBe(21);
    expect(c.tabBottom(0)).toBe(12);
    expect(tabsBottom(c, 34)).toBe(21 + 62 + 8);
    const solid = chromeFor(phone, look('apple'));
    expect(solid).toMatchObject({ tabs: 'dock', sheetRadius: 16, switch: 'system', backSize: 44 });
  });

  it('Material 3 on Android phones', () => {
    const c = chromeFor(phone, look('material'));
    expect(c).toMatchObject({ tabs: 'm3', backIcon: 'arrow-back', backSize: 48, sheetRadius: 28, ripple: true });
    expect(tabsBottom(c, 24)).toBe(64 + 24);
  });

  it('the dock bar keeps clear of an edge without a home indicator', () => {
    const c = chromeFor(phone, look('plain'));
    expect(c.tabs).toBe('dock');
    expect(tabsBottom(c, 34)).toBe(56 + 34);
    expect(tabsBottom(c, 0)).toBe(56 + 8);
  });
});
