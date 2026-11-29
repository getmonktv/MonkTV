// @vitest-environment jsdom
// Smoke test of the screen test stack later units rely on: react-native-web under jsdom, Testing Library,
// ServicesContext/useServices, every screen's index.tsx, and the fakes. Screens use norigin, so init() runs first.
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { JSX } from 'react';
import { ServicesContext, useServices } from '../services';
import { init } from '../focus';
import type { AppServices, ScreenId, ScreenProps } from '../contracts';
import { FakeDataClient } from './fake-data';
import { FakePlaybackController } from './fake-playback';
import { Screen as Home } from '../screens/home';
import { Screen as Live } from '../screens/live';
import { Screen as Guide } from '../screens/guide';
import { Screen as Movies } from '../screens/movies';
import { Screen as Series } from '../screens/series';
import { Screen as Detail } from '../screens/detail';
import { Screen as Title } from '../screens/title';
import { Screen as Search } from '../screens/search';
import { Screen as Settings } from '../screens/settings';
import { Screen as Onboarding } from '../screens/onboarding';
import { Screen as Player } from '../screens/player';

const SCREENS: Record<ScreenId, (p: ScreenProps) => JSX.Element> = {
  home: Home, live: Live, guide: Guide, movies: Movies, series: Series, detail: Detail, title: Title, search: Search, settings: Settings,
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

beforeAll(() => { init({}); });
afterEach(cleanup);

describe('screens', () => {
  for (const [id, C] of Object.entries(SCREENS)) {
    it(`${id} renders through react-native-web`, () => {
      render(<ServicesContext.Provider value={services()}><C nav={nav} /></ServicesContext.Provider>);
      expect(screen.getByTestId(`screen-${id}`)).toBeTruthy();
    });
  }

  it('useServices throws without a provider', () => {
    function Probe() { useServices(); return null; }
    expect(() => render(<Probe />)).toThrow(/ServicesContext/);
  });
});
