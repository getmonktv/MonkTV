// @vitest-environment jsdom
// Smoke test of the screen test stack later units rely on: react-native-web under jsdom, Testing Library,
// ServicesContext/useServices, the placeholder screens, and the fakes.
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { ServicesContext, useServices } from '../services';
import type { AppServices, ScreenId, ScreenProps } from '../contracts';
import { FakeDataClient } from './fake-data';
import { FakePlaybackController } from './fake-playback';
import { Screen as Home } from '../screens/home';
import { Screen as Live } from '../screens/live';
import { Screen as Guide } from '../screens/guide';
import { Screen as Movies } from '../screens/movies';
import { Screen as Series } from '../screens/series';
import { Screen as Detail } from '../screens/detail';
import { Screen as Search } from '../screens/search';
import { Screen as Settings } from '../screens/settings';
import { Screen as Onboarding } from '../screens/onboarding';
import { Screen as Player } from '../screens/player';

const SCREENS: Record<ScreenId, (p: ScreenProps) => JSX.Element> = {
  home: Home, live: Live, guide: Guide, movies: Movies, series: Series, detail: Detail, search: Search, settings: Settings,
  onboarding: Onboarding, player: Player,
};

function services(): AppServices {
  return {
    data: new FakeDataClient(), playback: new FakePlaybackController(),
    keys: { action: () => undefined, digit: () => undefined, codes: {} },
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' },
    plugins: { sources: [], meta: [] }, diagnostics: { log: () => [] }, locale: 'en', marks: () => {},
  };
}
const nav = { push() {}, back: () => false, replace() {} };

afterEach(cleanup);

describe('screen placeholders', () => {
  for (const [id, C] of Object.entries(SCREENS)) {
    it(`${id} renders through react-native-web`, () => {
      render(<ServicesContext.Provider value={services()}><C nav={nav} /></ServicesContext.Provider>);
      expect(screen.getByTestId(`screen-${id}`).textContent).toBe(id);
    });
  }

  it('useServices throws without a provider', () => {
    function Probe() { useServices(); return null; }
    expect(() => render(<Probe />)).toThrow(/ServicesContext/);
  });
});
