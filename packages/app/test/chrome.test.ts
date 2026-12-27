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
    expect(c).toMatchObject({ tabs: 'system', tabHeight: 0, sheetRadius: 34, dialogRadius: 34 });
    // The tab's safe area holds the bar (and the home indicator).
    expect(tabsBottom(c, 83)).toBe(83);
    expect(chromeFor(phone, look('apple', 'solid', true)).tabs).toBe('system');
    expect(chromeFor(tv, look('apple', 'glass', true)).tabs).toBe('dock');
    // Glass without the system's bar (the web's preview of the look): the dock.
    expect(chromeFor(phone, look('apple', 'glass'))).toMatchObject({ tabs: 'dock', sheetRadius: 34 });
    const solid = chromeFor(phone, look('apple'));
    expect(solid).toMatchObject({ tabs: 'dock', sheetRadius: 24, switch: 'system', backSize: 44 });
  });

  it("every phone leaves Settings to Home's gear", () => {
    for (const l of [
      look('apple', 'glass', true),
      look('apple', 'glass'),
      look('apple'),
      look('material'),
      look('plain'),
    ])
      expect(chromeFor(phone, l).gear).toBe(true);
    // iPad (its rail) and TVs keep Settings in their menu.
    expect(chromeFor(uiFor(1180, 820, false, false), look('apple', 'glass')).gear).toBe(false);
    expect(chromeFor(tv, look('apple', 'glass')).gear).toBe(false);
  });

  it('a tablet has the phone page upright and the rail on its side, never under what a finger needs', () => {
    for (const [w, h] of [
      [744, 1133], // iPad mini
      [820, 1180], // iPad Air
      [800, 1280], // an Android tablet
    ] as const) {
      expect(uiFor(w, h, false, false).stacked).toBe(true);
      const side = uiFor(h, w, false, false);
      expect(side.stacked).toBe(false);
      expect(side.button).toBeGreaterThanOrEqual(44);
      expect(side.type.body.fontSize).toBeGreaterThanOrEqual(16);
    }
    // A TV keeps its own scale, whatever the size its system reports.
    expect(uiFor(960, 540, true, false)).toMatchObject({ stacked: false, button: 32 });
  });

  it('Material 3 on Android phones', () => {
    const c = chromeFor(phone, look('material'));
    expect(c).toMatchObject({ tabs: 'm3', backIcon: 'arrow-back', backSize: 48, sheetRadius: 24 });
    expect(tabsBottom(c, 24)).toBe(64 + 24);
  });

  it('the dock bar keeps clear of an edge without a home indicator', () => {
    const c = chromeFor(phone, look('plain'));
    expect(c.tabs).toBe('dock');
    expect(tabsBottom(c, 34)).toBe(56 + 34);
    expect(tabsBottom(c, 0)).toBe(56 + 8);
  });
});
