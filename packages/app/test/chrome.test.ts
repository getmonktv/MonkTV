import { describe, expect, it } from 'vitest';
import type { Look } from '@monktv/platform/types';
import { chromeFor, tabsBottom, uiFor } from '../src/ui/theme';

const look = (idiom: Look['idiom'], material: Look['material'] = 'solid', systemTabs = false): Look => ({
  idiom,
  material,
  edgeSwipe: idiom === 'apple',
  systemTabs,
});
const phone = uiFor(390, 844, false, false);
const tv = uiFor(1920, 1080, true, false);

describe('chrome', () => {
  it('a TV is always plain', () => {
    expect(chromeFor(tv, look('apple', 'glass'))).toMatchObject({ tabs: 'dock', backIcon: 'back' });
    expect(chromeFor(tv, look('material')).switch).toBe('plain');
  });

  it("the system's tab bar where it draws one: content ends where its safe area does", () => {
    const c = chromeFor(phone, look('apple', 'glass', true));
    expect(c).toMatchObject({ tabs: 'system', tabHeight: 0, sheetRadius: 34, sheetInset: 8, dialogRadius: 28 });
    // The tab's safe area holds the bar (and the home indicator).
    expect(tabsBottom(c, 83)).toBe(83);
    expect(chromeFor(phone, look('apple', 'solid', true)).tabs).toBe('system');
    expect(chromeFor(tv, look('apple', 'glass', true)).tabs).toBe('dock');
    // Glass without the system's bar (the web's preview of the look): the dock.
    expect(chromeFor(phone, look('apple', 'glass'))).toMatchObject({ tabs: 'dock', sheetRadius: 34 });
    const solid = chromeFor(phone, look('apple'));
    expect(solid).toMatchObject({ tabs: 'dock', sheetRadius: 16, switch: 'system', backSize: 44 });
  });

  it("an iPhone's bar holds four sections and Search, Settings being Home's gear; every other bar keeps Settings", () => {
    expect(chromeFor(phone, look('apple', 'glass', true)).gear).toBe(true);
    // Before iOS 26.1 (the dock), and the web under ?look=apple: the same iPhone.
    expect(chromeFor(phone, look('apple', 'glass')).gear).toBe(true);
    expect(chromeFor(phone, look('apple')).gear).toBe(true);
    // iPad (its rail), Android, TVs, the plain web.
    expect(chromeFor(uiFor(1180, 820, false, false), look('apple', 'glass')).gear).toBe(false);
    expect(chromeFor(phone, look('material')).gear).toBe(false);
    expect(chromeFor(tv, look('apple', 'glass')).gear).toBe(false);
    expect(chromeFor(phone, look('plain')).gear).toBe(false);
  });

  it('Material 3 on Android phones', () => {
    const c = chromeFor(phone, look('material'));
    expect(c).toMatchObject({ tabs: 'm3', backIcon: 'arrow-back', backSize: 48, sheetRadius: 28 });
    expect(tabsBottom(c, 24)).toBe(64 + 24);
  });

  it('the dock bar keeps clear of an edge without a home indicator', () => {
    const c = chromeFor(phone, look('plain'));
    expect(c.tabs).toBe('dock');
    expect(tabsBottom(c, 34)).toBe(56 + 34);
    expect(tabsBottom(c, 0)).toBe(56 + 8);
  });
});
