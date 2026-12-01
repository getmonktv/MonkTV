// @vitest-environment jsdom
// Onboarding through react-native-web: language first, descriptor forms + live detection preview, every §3 outcome
// rendered from FakeDataClient, keep-as-M3U, the IME rules, Cinemeta opt-in (U8), finish → Live.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { init } from '../../focus';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { Screen } from './index';
import { PREF } from '../../settings/prefs';
import { imeKey } from '../../features/settings/controls';
import { strings } from '../../features/settings/strings';
import { GET_PHP, SECRET_PASS, SECRET_USER, harness, nav, outcomes, renderWith } from '../settings/testkit';
import type { AddSourceResult, SourceInput } from '../../contracts';

// The shell calls norigin init() once at start; screens need it before useFocusable registers anything.
beforeAll(() => { init(); });
afterEach(cleanup);

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await flush(); };
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

describe('onboarding', () => {
  it('starts with the language, then the add-source form in that language', async () => {
    const h = harness();
    renderWith(h, <Screen nav={nav(h)} />);
    expect(screen.getByTestId('onboarding-language')).toBeTruthy();
    await click('onboarding-lang-it');
    expect(h.backend.get(PREF.locale)).toBe('it');
    expect(screen.getByText('Scegli la lingua')).toBeTruthy();
    await click('onboarding-continue');
    expect(screen.getByText('Incolla un link completo')).toBeTruthy();
    expect(screen.getByText('URL della playlist')).toBeTruthy();
  });

  it('generates the forms from the descriptors and previews detection while typing', async () => {
    const h = harness();
    renderWith(h, <Screen nav={nav(h)} />);
    await click('onboarding-continue');
    // default tab: the first descriptor that runs in this build
    expect(screen.getByTestId('form-m3u')).toBeTruthy();
    expect(['m3u', 'xtream', 'stalker'].map((id) => screen.getByTestId(`tab-${id}`).textContent)).toEqual(['M3U playlist', 'Xtream', 'Stalker / Ministra portal']);
    expect(screen.getByTestId('field-m3u-text-note').textContent).toBe(`Playlist file: ${strings.en.fileNotHere}`);
    await click('tab-xtream');
    expect(screen.getByTestId('field-xtream-base')).toBeTruthy();
    expect((screen.getByTestId('field-xtream-pass') as HTMLInputElement).type).toBe('password');
    await click('tab-stalker');
    expect(screen.getByTestId('form-stalker-unavailable').textContent).toContain('Needs the Android/iOS app');
    expect((screen.getByTestId('field-stalker-portal') as HTMLInputElement).readOnly).toBe(true);
    expect(screen.queryByTestId('field-stalker-portal-note')).toBeNull();
    expect(screen.getByTestId('detect-preview').textContent).toBe('Not recognized yet');
    type('field-paste', GET_PHP);
    expect(screen.getByTestId('detect-preview').textContent).toBe('Recognized: Xtream (from get.php)');
    expect(h.data.calls.filter((c) => c.method === 'addSource')).toHaveLength(0); // preview is pure
  });

  const now = Date.now();
  for (const { id, result } of outcomes(now)) {
    it(`renders the §3 outcome "${id}"`, async () => {
      const h = harness({ data: { addSource: () => result } });
      renderWith(h, <Screen nav={nav(h)} />);
      await click('onboarding-continue');
      type('field-paste', GET_PHP);
      await click('action-submit');
      const box = screen.getByTestId(`outcome-${id}`);
      expect(box.textContent!.length).toBeGreaterThan(10);
      expect(h.data.activeSource()).toBe('record' in result ? result.record.id : FAKE_SOURCE_ID);
      expect(h.data.calls.some((c) => c.method === 'setActiveSource')).toBe(false);
      const all = document.body.textContent || '';
      expect(all).not.toContain(SECRET_PASS);
      expect(all).not.toContain('example.invalid');
      if (id === 'upgraded') expect(box.textContent).toContain('Upgraded to Xtream API: movies, series, guide and ratings available');
      if (id === 'kept-m3u:cors') expect(box.textContent).toContain('HOST');
      if (id === 'account-inactive') expect(box.textContent).toMatch(/Account expired\.Expired on /);
    });
  }

  it('shows "catalog too large (N of M)" from the sync status of the new source', async () => {
    const r = outcomes(Date.now())[0]!.result as Extract<AddSourceResult, { status: 'added' }>;
    const h = harness({ data: { addSource: () => r } });
    renderWith(h, <Screen nav={nav(h)} />);
    await click('onboarding-continue');
    type('field-paste', GET_PHP);
    await click('action-submit');
    act(() => { h.data.emitSync({ phase: 'vod', source: r.record.id, partial: { movie: { cap: 80000, seen: 120000 } } }); });
    expect(screen.getByTestId('outcome-partial').textContent).toBe('Movies: Catalog too large for this device (80000 of 120000 shown).');
  });

  it('auth rejected → keep as M3U resubmits a plain M3U input', async () => {
    const inputs: SourceInput[] = [];
    const [rejected, kept] = [outcomes(Date.now()).find((o) => o.id === 'auth-rejected')!.result, outcomes(Date.now()).find((o) => o.id === 'kept-m3u')!.result];
    const h = harness({ data: { addSource: (i) => { inputs.push(i); return inputs.length === 1 ? rejected : kept; } } });
    renderWith(h, <Screen nav={nav(h)} />);
    await click('onboarding-continue');
    type('field-paste', GET_PHP);
    await click('action-submit');
    expect(screen.getByTestId('outcome-auth-rejected').textContent).toContain('The provider rejected these credentials.');
    await click('action-keep-m3u');
    expect(inputs[1]).toEqual({ fields: { url: GET_PHP } });
    expect(screen.getByTestId('outcome-kept-m3u')).toBeTruthy();
  });

  it('submits the xtream fields, records the account, then Cinemeta stays off until accepted, finish → live', async () => {
    const h = harness();
    renderWith(h, <Screen nav={nav(h)} />);
    await click('onboarding-continue');
    await click('tab-xtream');
    await click('action-submit');
    expect(screen.getByTestId('field-xtream-user-error').textContent).toBe('Username is required');
    type('field-xtream-base', 'https://panel.example.invalid:8443');
    type('field-xtream-user', SECRET_USER);
    type('field-xtream-pass', SECRET_PASS);
    expect(screen.getByTestId('detect-preview').textContent).toBe('Recognized: Xtream (from the fields)');
    await click('action-submit');
    const call = h.data.calls.find((c) => c.method === 'addSource')!;
    expect(call.args[0]).toEqual({ fields: { base: 'https://panel.example.invalid:8443', user: SECRET_USER, pass: SECRET_PASS } });
    expect(screen.getByTestId('outcome-upgraded')).toBeTruthy();
    const added = h.data.sources()[1]!;
    expect(h.backend.get(PREF.sourceAccount(added.id))).toEqual({ status: 'active', maxConnections: 1, activeConnections: 0 });
    expect(h.data.activeSource()).toBe(added.id);
    expect(h.data.calls.some((c) => c.method === 'setActiveSource')).toBe(false); // addSource() has activated it
    await click('action-done');
    // metadata step: Cinemeta disclosure, off until accepted (U8)
    expect(screen.getByTestId('onboarding-cinemeta-disclosure').textContent).toContain('IMDb ids of the titles you open are sent');
    expect(h.backend.get(PREF.metaEnabled('cinemeta'))).toBeUndefined();
    await click('onboarding-cinemeta-accept');
    expect(h.backend.get(PREF.metaEnabled('cinemeta'))).toBe(true);
    // optional TMDB key: secret, masked after save
    type('meta-tmdb-apiKey-input', 'tmdbKeySynthetic123');
    await click('meta-tmdb-apiKey-save');
    expect(h.backend.secrets.has(PREF.metaSecret('tmdb', 'apiKey'))).toBe(true);
    expect(document.body.textContent).not.toContain('tmdbKeySynthetic123');
    expect(Array.from(document.querySelectorAll('input')).some((i) => i.value === 'tmdbKeySynthetic123')).toBe(false);
    expect(screen.getByTestId('meta-tmdb-apiKey-masked').textContent).toContain('••••');
    await click('onboarding-finish');
    expect(h.backend.get(PREF.onboarded)).toBe(true);
    expect(h.navCalls).toEqual([{ method: 'replace', args: ['live', { locale: 'en' }] }]);
  });
});

describe('IME rules (§5.15)', () => {
  it('Back closes the IME first and never reaches the shell; Backspace edits', async () => {
    const h = harness();
    renderWith(h, <Screen nav={nav(h)} />);
    await click('onboarding-continue');
    const input = screen.getByTestId('field-paste') as HTMLInputElement;
    expect(input.tabIndex).toBe(-1); // focus navigation never opens the IME by itself
    let reachedShell = 0;
    const shell = () => { reachedShell++; };
    document.addEventListener('keydown', shell);
    try {
      act(() => { input.focus(); });
      expect(document.activeElement).toBe(input);
      fireEvent.keyDown(input, { key: 'Backspace' });
      expect(document.activeElement).toBe(input); // Backspace edits text, the IME stays open
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(document.activeElement).not.toBe(input); // Back closed the IME
      expect(reachedShell).toBe(0); // the shell's Back ladder (and norigin) never saw either key
    } finally {
      document.removeEventListener('keydown', shell);
    }
  });
  it('key table', () => {
    expect(imeKey('Backspace', 'back')).toBe('pass');
    expect(imeKey('Escape', 'back')).toBe('close');
    expect(imeKey(undefined, 'back')).toBe('close');
    expect(imeKey('ArrowLeft', 'left')).toBe('pass');
  });
});
