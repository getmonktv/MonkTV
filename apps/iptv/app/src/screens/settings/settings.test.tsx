// @vitest-environment jsdom
// Settings through react-native-web with FakeDataClient and the real descriptors/meta entries: sources (remove with
// confirm + wipe, refresh, account state, per-source settings with the UA field disabled on web), metadata keys masked
// after save, parental PIN lockout with fake timers, groups, EPG offsets, diagnostics redaction and export.
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { mdblistEntry } from '@monktv/meta-mdblist/descriptor';
import { RowFlag } from '../../contracts';
import { isUnlocked, lockNow, unlock } from '../../data/access';
import { init } from '../../focus';
import { createSettingsBackend } from '../../settings/backend';
import { FAKE_SOURCE_ID } from '../../testing/fake-data';
import { Screen } from './index';
import { formatDate, formatTime } from '../../features/settings/model';
import { diagnosticsLines } from './sections/Diagnostics';
import { PREF, rememberSecrets } from '../../settings/prefs';
import { PIN_LOCKOUT_MS } from '../../settings/pin';
import { ANDROID, SECRET_PASS, SECRET_USER, harness, nav, renderWith } from './testkit';
import type { Harness } from './testkit';

beforeAll(() => { init(); });
afterEach(() => { cleanup(); lockNow(); vi.useRealTimers(); vi.restoreAllMocks(); });

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const click = async (id: string) => { fireEvent.click(screen.getByTestId(id)); await flush(); };
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });
const open = (h: Harness, section?: string) => renderWith(h, <Screen nav={nav(h)} {...(section ? { params: { section } } : {})} />);

describe('sources', () => {
  it('lists sources with mode and account status from the add result', async () => {
    const h = harness();
    await h.backend.set(PREF.sourceAccount(FAKE_SOURCE_ID), { status: 'active', expiresAt: Date.UTC(2027, 0, 15) / 1000, maxConnections: 3, activeConnections: 1 });
    open(h);
    const row = screen.getByTestId(`source-${FAKE_SOURCE_ID}`);
    expect(row.textContent).toContain('Fake provider · Active');
    expect(row.textContent).toContain('Full mode');
    expect(row.textContent).toContain('Account: active');
    expect(row.textContent).toContain('Expires: January 15, 2027');
    expect(row.textContent).toContain('Connections: 1 of 3');
  });

  it('says when the account was checked: the status and the connections are not live', async () => {
    const h = harness();
    const rec = { ...h.data.sources()[0]!, addedAt: Date.UTC(2026, 10, 3, 12) };
    vi.spyOn(h.data, 'sources').mockReturnValue([rec]);
    await h.backend.set(PREF.sourceAccount(FAKE_SOURCE_ID), { status: 'active', maxConnections: 3, activeConnections: 1 });
    open(h);
    expect(screen.getByTestId(`source-${FAKE_SOURCE_ID}-account-checked`).textContent).toBe('Account details from November 3, 2026, when the source was added.');
    cleanup();
    await h.backend.del(PREF.sourceAccount(FAKE_SOURCE_ID));
    open(h);
    expect(screen.queryByTestId(`source-${FAKE_SOURCE_ID}-account-checked`)).toBeNull();
  });

  it('shows the last account answer of the session with its time, as soon as it comes', async () => {
    const h = harness();
    const rec = { ...h.data.sources()[0]!, addedAt: Date.UTC(2026, 10, 3, 12) };
    vi.spyOn(h.data, 'sources').mockReturnValue([rec]);
    await h.backend.set(PREF.sourceAccount(FAKE_SOURCE_ID), { status: 'active', maxConnections: 3, activeConnections: 1 });
    open(h);
    const row = screen.getByTestId(`source-${FAKE_SOURCE_ID}`);
    const at = new Date(2026, 10, 30, 14, 5).getTime();
    h.data.accounts.set(FAKE_SOURCE_ID, { info: { status: 'expired', maxConnections: 2, activeConnections: 0 }, checkedAt: at });
    expect(row.textContent).toContain('Connections: 1 of 3');
    act(() => { h.data.emitSync(h.data.sync.status()); });    // the same status object, as the client sends it
    expect(row.textContent).toContain('Connections: 0 of 2');
    expect(row.textContent).toContain('Account: expired');
    const checked = screen.getByTestId(`source-${FAKE_SOURCE_ID}-account-checked`).textContent!;
    expect(checked).toBe(`Account details from ${formatDate(at, 'en')}, ${formatTime(at, 'en')}.`);
    expect(h.data.calls.filter((c) => c.method !== 'row')).toEqual([]);   // nothing was asked
  });

  it('remove asks for confirmation, then removes and wipes the source keys', async () => {
    const h = harness();
    await h.backend.set(PREF.sourceSettings(FAKE_SOURCE_ID), { epgUrl: 'https://epg.example.invalid/x.xml' });
    await h.backend.set(PREF.sourceAccount(FAKE_SOURCE_ID), { status: 'active' });
    open(h);
    await click(`source-${FAKE_SOURCE_ID}-remove`);
    expect(screen.getByTestId(`source-${FAKE_SOURCE_ID}-confirm`).textContent).toContain('Remove "Fake provider"?');
    expect(h.data.calls.some((c) => c.method === 'removeSource')).toBe(false);
    await click(`source-${FAKE_SOURCE_ID}-confirm-no`);
    expect(h.data.sources()).toHaveLength(1);
    await click(`source-${FAKE_SOURCE_ID}-remove`);
    await click(`source-${FAKE_SOURCE_ID}-confirm-yes`);
    expect(h.data.calls.filter((c) => c.method === 'removeSource')).toEqual([{ method: 'removeSource', args: [FAKE_SOURCE_ID] }]);
    expect(h.backend.get(PREF.sourceSettings(FAKE_SOURCE_ID))).toBeUndefined();
    expect(h.backend.get(PREF.sourceAccount(FAKE_SOURCE_ID))).toBeUndefined();
    expect(screen.queryByTestId(`source-${FAKE_SOURCE_ID}`)).toBeNull();
    expect(screen.getByText('No sources yet.')).toBeTruthy();
  });

  it('refresh calls sync.refresh; degraded mode shows the banner; catalog too large', async () => {
    const h = harness();
    const rec = h.data.sources()[0]!;
    (rec as { mode: string }).mode = 'degraded';
    vi.spyOn(h.data, 'sources').mockReturnValue([rec]);
    open(h);
    expect(screen.getByTestId(`source-${FAKE_SOURCE_ID}-mode`).textContent).toMatch(/^Limited mode/);
    await click(`source-${FAKE_SOURCE_ID}-refresh`);
    expect(h.data.calls.some((c) => c.method === 'sync.refresh' && c.args[0] === FAKE_SOURCE_ID)).toBe(true);
    act(() => { h.data.emitSync({ phase: 'idle', source: FAKE_SOURCE_ID, partial: { live: { cap: 60000, seen: 90000 } } }); });
    expect(screen.getByTestId(`source-${FAKE_SOURCE_ID}`).textContent).toContain('Live: Catalog too large for this device (60000 of 90000 shown).');
  });

  it('per-source settings from the descriptor: UA disabled on a web target with the explanation', async () => {
    const h = harness();
    open(h);
    await click(`source-${FAKE_SOURCE_ID}-settings`);
    const ua = screen.getByTestId(`setting-${FAKE_SOURCE_ID}-userAgent`) as HTMLInputElement;
    expect(ua.readOnly).toBe(true);
    expect(screen.getByTestId(`setting-${FAKE_SOURCE_ID}-userAgent-note`).textContent).toContain('NETWORK_HEADERS_UNSUPPORTED');
    await click(`setting-${FAKE_SOURCE_ID}-formatPreference`);
    expect(screen.getByTestId(`setting-${FAKE_SOURCE_ID}-formatPreference`).getAttribute('aria-label')).toBe('Live format: m3u8');
    expect(screen.getByTestId(`setting-${FAKE_SOURCE_ID}-formatPreference`).textContent).toBe('Live formatm3u8›');
    type(`setting-${FAKE_SOURCE_ID}-epgUrl`, 'https://epg.example.invalid/guide.xml.gz');
    await click(`setting-${FAKE_SOURCE_ID}-save`);
    expect(h.backend.get(PREF.sourceSettings(FAKE_SOURCE_ID))).toEqual({ formatPreference: 'm3u8', epgUrl: 'https://epg.example.invalid/guide.xml.gz' });
  });

  it.each([[3, 'Your provider allows 3, shared by every device on this account.'], [undefined, 'Your provider does not say how many it allows.']])('one connection, not a setting: the provider allowance (%s) is only told', async (maxConnections, text) => {
    const h = harness();
    await h.backend.set(PREF.sourceAccount(FAKE_SOURCE_ID), { status: 'active', ...(maxConnections ? { maxConnections } : {}) });
    await h.backend.set(PREF.sourceSettings(FAKE_SOURCE_ID), { connectionLimit: '3' }); // saved by an older version
    open(h);
    await click(`source-${FAKE_SOURCE_ID}-settings`);
    expect(screen.queryByTestId(`setting-${FAKE_SOURCE_ID}-connectionLimit`)).toBeNull();
    expect(screen.getByTestId(`setting-${FAKE_SOURCE_ID}-connections`).textContent).toBe('This app uses one stream connection at a time, whatever your provider allows.');
    expect(screen.getByTestId(`setting-${FAKE_SOURCE_ID}-allowance`).textContent).toBe(text);
    await click(`setting-${FAKE_SOURCE_ID}-save`);
    expect(h.backend.get(PREF.sourceSettings(FAKE_SOURCE_ID))).not.toHaveProperty('connectionLimit');
  });

  it('UA field is editable on a native target', async () => {
    const h = harness({ target: ANDROID });
    open(h);
    await click(`source-${FAKE_SOURCE_ID}-settings`);
    expect((screen.getByTestId(`setting-${FAKE_SOURCE_ID}-userAgent`) as HTMLInputElement).readOnly).toBe(false);
  });

  it('adds a source from Settings', async () => {
    const h = harness();
    open(h);
    await click('sources-add');
    type('field-paste', `https://panel.example.invalid/get.php?username=${SECRET_USER}&password=${SECRET_PASS}`);
    expect(screen.getByTestId('detect-preview').textContent).toBe('Recognized: Xtream (from get.php)');
    await click('action-submit');
    await click('action-done');
    expect(h.data.sources()).toHaveLength(2);
    expect(screen.getByText('Added (fake) · Active')).toBeTruthy();
    expect(h.data.calls.some((c) => c.method === 'setActiveSource')).toBe(false); // addSource() has activated it
  });
});

describe('metadata', () => {
  it('a list service of the build: what it receives is said, it is on from the start and can be turned off', async () => {
    const h = harness();
    open(h, 'meta');
    expect(screen.queryByTestId('lists-mdblist')).toBeNull();
    cleanup();
    h.services.plugins = { ...h.services.plugins, lists: [mdblistEntry] };
    open(h, 'meta');
    expect(screen.getByTestId('lists-mdblist-disclosure').textContent).toContain('IP address');
    expect(h.backend.get(PREF.metaEnabled('mdblist'))).toBeUndefined();
    await click('lists-mdblist-enabled');
    expect(h.backend.get(PREF.metaEnabled('mdblist'))).toBe(false);
    await click('lists-mdblist-enabled');
    expect(h.backend.get(PREF.metaEnabled('mdblist'))).toBe(true);
  });

  it('Cinemeta needs acceptance of the disclosure; the TMDB key is masked after save; About shows the attribution', async () => {
    const h = harness();
    open(h, 'meta');
    expect(screen.getByTestId('meta-cinemeta-disclosure').textContent).toContain('IMDb ids');
    expect(screen.queryByTestId('meta-cinemeta-enabled')).toBeNull();
    await click('meta-cinemeta-accept');
    expect(h.backend.get(PREF.metaEnabled('cinemeta'))).toBe(true);
    expect(screen.getByTestId('meta-cinemeta-enabled').getAttribute('aria-label')).toBe('Use Cinemeta: On');
    expect(screen.getByTestId('meta-cinemeta-enabled').textContent).toBe('Use CinemetaOn');
    // TMDB: toggle disabled until a key is saved; the key is never echoed back
    expect(screen.getByTestId('meta-tmdb-enabled').getAttribute('aria-disabled')).toBe('true');
    type('meta-tmdb-apiKey-input', 'tmdbKeySynthetic456');
    await click('meta-tmdb-apiKey-save');
    expect(document.body.textContent).not.toContain('tmdbKeySynthetic456');
    expect(Array.from(document.querySelectorAll('input')).every((i) => i.value !== 'tmdbKeySynthetic456')).toBe(true);
    expect(screen.getByTestId('meta-tmdb-apiKey-masked').textContent).toBe('API key: •••••••• Saved (hidden)');
    expect(h.backend.get(PREF.metaEnabled('tmdb'))).toBe(true); // a saved key turns it on
    await click('meta-tmdb-enabled');
    expect(h.backend.get(PREF.metaEnabled('tmdb'))).toBe(false);
    await click('meta-tmdb-apiKey-clear');
    expect(h.backend.secrets.has(PREF.metaSecret('tmdb', 'apiKey'))).toBe(false);
    expect(h.backend.get(PREF.metaEnabled('tmdb'))).toBe(false);
    await click('settings-tab-about');
    expect(screen.getByTestId('about-tmdb-attribution').textContent).toBe('This product uses the TMDB API but is not endorsed or certified by TMDB.');
  });
});

describe('a saved secret that is read after the screen opens', () => {
  it('replaces the empty field and enables the provider; its value never shows', async () => {
    const h = harness();
    let release = (): void => undefined;
    const settings = createSettingsBackend({ get: () => undefined, set: () => undefined }, {
      read: async (keys) => { await new Promise<void>((r) => { release = r; }); return { [keys[0]!]: 'tmdbKeySaved789' }; },
      write: async () => undefined,
    });
    h.services.settings = settings;
    const done = settings.hydrate([PREF.metaSecret('tmdb', 'apiKey')]);
    open(h, 'meta');
    expect(screen.getByTestId('meta-tmdb-apiKey-input')).toBeTruthy();
    expect(screen.getByTestId('meta-tmdb-enabled').getAttribute('aria-disabled')).toBe('true');
    await act(async () => { release(); await done; });
    expect(screen.getByTestId('meta-tmdb-apiKey-masked').textContent).toBe('API key: •••••••• Saved (hidden)');
    expect(screen.queryByTestId('meta-tmdb-apiKey-input')).toBeNull();
    expect(screen.getByTestId('meta-tmdb-enabled').getAttribute('aria-disabled')).toBeNull();
    expect(document.body.innerHTML).not.toContain('tmdbKeySaved789');
    // Replacing it keeps the field open until it is saved.
    await click('meta-tmdb-apiKey-replace');
    expect(screen.getByTestId('meta-tmdb-apiKey-input')).toBeTruthy();
    type('meta-tmdb-apiKey-input', 'tmdbKeyNew');
    await click('meta-tmdb-apiKey-save');
    expect(screen.getByTestId('meta-tmdb-apiKey-masked')).toBeTruthy();
    expect(settings.secrets.get(PREF.metaSecret('tmdb', 'apiKey'))).toBe('tmdbKeyNew');
  });
});

describe('parental PIN', () => {
  it('set, then 5 wrong tries lock for 5 minutes (fake timers)', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(Date.UTC(2026, 10, 28, 20, 0));
    const h = harness();
    open(h, 'parental');
    type('pin-new', '12');
    await click('pin-save');
    expect(screen.getByTestId('pin-msg').textContent).toBe('The PIN must be 4 digits.');
    type('pin-new', '4321');
    await click('pin-save');
    expect(h.data.user.pin.isSet()).toBe(true);
    // leave and come back: locked again
    cleanup();
    open(h, 'parental');
    for (let i = 1; i <= 4; i++) {
      type('pin-current', '0000');
      await click('pin-unlock');
      expect(screen.getByTestId('pin-msg').textContent).toBe(`Wrong PIN. ${5 - i} tries left.`);
    }
    type('pin-current', '0000');
    await click('pin-unlock');
    expect(screen.getByTestId('pin-msg').textContent).toMatch(/^Too many wrong tries\. Try again after /);
    type('pin-current', '4321');
    await click('pin-unlock');
    expect(screen.getByTestId('pin-msg').textContent).toMatch(/^Too many wrong tries/);
    expect(screen.queryByTestId('pin-new')).toBeNull();
    vi.setSystemTime(Date.now() + PIN_LOCKOUT_MS);
    type('pin-current', '4321');
    await click('pin-unlock');
    expect(screen.getByTestId('pin-new')).toBeTruthy();
    // the PIN never appears in the UI
    expect(document.body.textContent).not.toContain('4321');
  });
});

describe('parental lock of the app', () => {
  it('the unlock here never opens the categories; changing the PIN does not either; removing it locks them', async () => {
    const h = harness();
    open(h, 'parental');
    type('pin-new', '4321');
    await click('pin-save');
    expect(isUnlocked()).toBe(false);
    cleanup();
    open(h, 'parental');
    type('pin-current', '4321');
    await click('pin-unlock');
    type('pin-new', '1111');
    await click('pin-save');
    expect(isUnlocked()).toBe(false);
    act(unlock);
    await click('pin-remove');
    expect([isUnlocked(), h.data.user.pin.isSet()]).toEqual([false, false]);
  });

  it('Lock again locks the categories and Settings; without its PIN it is there only while they are open', async () => {
    const h = harness({ locale: 'it' });
    await h.data.user.pin.set('1111');
    open(h, 'parental');
    expect(screen.queryByTestId('parental-lock')).toBeNull();
    act(unlock);
    expect(screen.getByTestId('parental-lock').textContent).toBe('Blocca di nuovo');
    type('pin-current', '1111');
    await click('pin-unlock');
    await click('parental-lock');
    expect(isUnlocked()).toBe(false);
    expect(screen.getByTestId('pin-current')).toBeTruthy();
    expect(screen.queryByTestId('parental-lock')).toBeNull();
  });

  it('the PIN for public lists: on by default, changed only with a PIN set and entered here', async () => {
    const h = harness();
    open(h, 'parental');
    expect(screen.getByTestId('parental-public').getAttribute('aria-disabled')).toBe('true');
    expect(screen.getByTestId('parental-public').getAttribute('aria-checked')).toBe('true');
    await h.data.user.pin.set('1111');
    cleanup();
    open(h, 'parental');
    expect(screen.queryByTestId('parental-public')).toBeNull();
    type('pin-current', '1111');
    await click('pin-unlock');
    await click('parental-public');
    expect(h.backend.get(PREF.publicNeedsPin)).toBe(false);
  });

  it('EPG offsets: a hidden channel is not found by its number', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const i = s.members(s.categories.findIndex((c) => c.adult))[1]!;
    const find = async () => {
      type('epg-channel-number', String(s.num![i]));
      await click('epg-channel-find');
      return screen.getByTestId('epg-channel-msg').textContent;
    };
    open(h, 'epg');
    expect(await find()).toBe('No channel with this number');
    expect(screen.queryByTestId('epg-offset-channel')).toBeNull();
    act(unlock);
    expect(await find()).toBe(s.name(i));
  });
});

describe('groups', () => {
  it('the names of adult and locked groups are masked until the PIN is entered here', async () => {
    const h = harness();
    const cats = h.data.section(FAKE_SOURCE_ID, 'live')!.categories;
    const adult = cats.find((c) => c.adult)!, locked = cats[1]!;
    await h.data.user.setGroups(FAKE_SOURCE_ID, { hidden: [], renamed: { [locked.rid]: 'Secret name' }, locked: [locked.rid] });
    await h.data.user.pin.set('1111');
    act(unlock);                                          // the app's own lock is another one
    open(h, 'groups');
    for (const c of [adult, locked]) {
      expect(screen.getByTestId(`group-${c.rid}`).textContent).toContain('Locked category');
      expect(screen.getByTestId(`group-${c.rid}-rename`).getAttribute('aria-disabled')).toBe('true');
    }
    const text = screen.getByTestId('settings-groups').textContent!;
    for (const name of [adult.name, locked.name, 'Secret name']) expect(text).not.toContain(name);
    await click('settings-tab-parental');
    type('pin-current', '1111');
    await click('pin-unlock');
    await click('settings-tab-groups');
    expect(screen.getByTestId(`group-${locked.rid}`).textContent).toContain('Secret name (locked)');
    expect(screen.getByTestId(`group-${adult.rid}`).textContent).toContain(adult.name);
  });

  it('hide, rename, reorder and lock (lock needs a PIN)', async () => {
    const h = harness();
    open(h, 'groups');
    const first = h.data.section(FAKE_SOURCE_ID, 'live')!.categories[0]!;
    const second = h.data.section(FAKE_SOURCE_ID, 'live')!.categories[1]!;
    expect(screen.getByTestId(`group-${first.rid}-lock`).getAttribute('aria-disabled')).toBe('true');
    await click(`group-${first.rid}-hide`);
    expect(h.data.user.groups(FAKE_SOURCE_ID).hidden).toEqual([first.rid]);
    await click(`group-${first.rid}-rename`);
    type(`group-${first.rid}-name`, 'Main channels');
    await click(`group-${first.rid}-name-save`);
    expect(h.data.user.groups(FAKE_SOURCE_ID).renamed).toEqual({ [first.rid]: 'Main channels' });
    expect(screen.getByTestId(`group-${first.rid}`).textContent).toContain('Main channels (hidden)');
    await click(`group-${first.rid}-down`);
    expect(h.data.user.groups(FAKE_SOURCE_ID).order!.slice(0, 2)).toEqual([second.rid, first.rid]);
    await h.data.user.pin.set('1111');
    cleanup();
    open(h, 'groups');
    await click(`group-${second.rid}-lock`);
    expect(h.data.user.groups(FAKE_SOURCE_ID).locked).toEqual([second.rid]);
    // unlocking a locked group needs the parental unlock
    expect(screen.getByTestId(`group-${second.rid}-lock`).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('EPG and player', () => {
  it('guide URLs, per-source and per-channel offsets; player preferences', async () => {
    const h = harness();
    open(h, 'epg');
    type('epg-url-new', 'https://epg.example.invalid/guide.xml');
    await click('epg-url-add');
    expect(h.backend.get(PREF.epgUrls)).toEqual(['https://epg.example.invalid/guide.xml']);
    await click('epg-offset-source-plus');
    await click('epg-offset-source-plus');
    expect(h.backend.get(PREF.epgOffsetSource(FAKE_SOURCE_ID))).toBe(60);
    type('epg-channel-number', '5');
    await click('epg-channel-find');
    await click('epg-offset-channel-minus');
    const idx = h.data.section(FAKE_SOURCE_ID, 'live')!.num!.indexOf(5);
    const rid = String((await h.data.row(FAKE_SOURCE_ID, 'live', idx)).ref.rid);
    expect(h.backend.get(PREF.epgOffsetChannels(FAKE_SOURCE_ID))).toEqual({ [rid]: -30 });
    type('epg-channel-number', '99999');
    await click('epg-channel-find');
    expect(screen.getByTestId('epg-channel-msg').textContent).toBe('No channel with this number');
    await click('settings-tab-player');
    await click('player-previews');
    await click('player-audio');
    expect(h.backend.get(PREF.previews)).toBe(true);
    expect(h.backend.get(PREF.audioLang)).toBe('it');
  });
});

describe('EPG of another source', () => {
  const OTHER = 'src_other';
  function two() {
    const h = harness();
    const live = h.data.section(FAKE_SOURCE_ID, 'live')!;
    let active = FAKE_SOURCE_ID;
    vi.spyOn(h.data, 'activeSource').mockImplementation(() => active);
    const section = h.data.section.bind(h.data);
    vi.spyOn(h.data, 'section').mockImplementation((s, k) => (s === OTHER ? (k === 'live' ? live : undefined) : section(s, k)));
    return { h, pick: (id: string) => { active = id; act(() => { h.data.emitSync({ source: id, phase: 'idle' }); }); } };
  }
  it('a source change shows and saves the offsets of the new source; the channel goes, the guide URL stays', async () => {
    const { h, pick } = two();
    await h.backend.set(PREF.epgOffsetSource(FAKE_SOURCE_ID), 60);
    await h.backend.set(PREF.epgOffsetSource(OTHER), -90);
    open(h, 'epg');
    type('epg-url-new', 'https://epg.example.invalid/typed.xml');
    type('epg-channel-number', '5');
    await click('epg-channel-find');
    await click('epg-offset-channel-plus');
    const first = h.backend.get(PREF.epgOffsetChannels(FAKE_SOURCE_ID));
    expect(screen.getByTestId('epg-offset-source').textContent).toContain('+60 min');
    pick(OTHER);
    expect(screen.getByTestId('epg-offset-source').textContent).toContain('-90 min');
    expect((screen.getByTestId('epg-url-new') as HTMLInputElement).value).toBe('https://epg.example.invalid/typed.xml');
    expect((screen.getByTestId('epg-channel-number') as HTMLInputElement).value).toBe('');
    expect(screen.queryByTestId('epg-offset-channel')).toBeNull();
    await click('epg-offset-source-plus');
    expect([h.backend.get(PREF.epgOffsetSource(FAKE_SOURCE_ID)), h.backend.get(PREF.epgOffsetSource(OTHER))]).toEqual([60, -60]);
    expect([h.backend.get(PREF.epgOffsetChannels(FAKE_SOURCE_ID)), h.backend.get(PREF.epgOffsetChannels(OTHER))]).toEqual([first, undefined]);
    pick(FAKE_SOURCE_ID);
    expect(screen.getByTestId('epg-offset-source').textContent).toContain('+60 min');
  });
  it('a channel found late for the source left meanwhile is not selected', async () => {
    const { h, pick } = two();
    let answer = (): void => undefined;
    const row = h.data.row.bind(h.data);
    vi.spyOn(h.data, 'row').mockImplementation(async (...a) => { await new Promise<void>((r) => { answer = r; }); return row(...a); });
    open(h, 'epg');
    type('epg-channel-number', '5');
    await click('epg-channel-find');
    pick(OTHER);
    await act(async () => { answer(); await new Promise((r) => setTimeout(r, 0)); });
    expect(screen.queryByTestId('epg-offset-channel')).toBeNull();
    expect(screen.queryByTestId('epg-channel-msg')).toBeNull();
  });
  it('a setting changed elsewhere updates the screen', async () => {
    const h = harness();
    open(h, 'epg');
    await act(async () => { await h.backend.set(PREF.epgOffsetSource(FAKE_SOURCE_ID), 120); });
    expect(screen.getByTestId('epg-offset-source').textContent).toContain('+120 min');
  });
});

describe('the channel number of an EPG offset', () => {
  it('skips separators: the next channel with the same number answers, else none does', async () => {
    const h = harness();
    const s = h.data.section(FAKE_SOURCE_ID, 'live')!;
    const sep = Array.from(s.flags).findIndex((f) => !!(f & RowFlag.separator));
    const num = Uint32Array.from(s.num!);
    num[sep] = 5;                                         // a separator before the channel 5
    const only = Array.from(s.flags).findIndex((f, i) => i > sep && !!(f & RowFlag.separator));
    num[only] = 7777;
    const twin = num.lastIndexOf(0) - 1;
    num[twin] = 5;                                        // a later duplicate
    let sec = { ...s, num } as typeof s;
    vi.spyOn(h.data, 'section').mockImplementation(() => sec);
    open(h, 'epg');
    const find = async (n: string) => {
      type('epg-channel-number', n);
      await click('epg-channel-find');
      return screen.getByTestId('epg-channel-msg').textContent;
    };
    expect(await find('5')).toBe(s.name(s.num!.indexOf(5)));
    expect(await find('7777')).toBe('No channel with this number');
    expect(await find('99999')).toBe('No channel with this number');
    const { num: _none, ...bare } = s;
    sec = bare;
    expect(await find('5')).toBe('No channel with this number');
  });
});

describe('diagnostics', () => {
  it('shows the redacted log with session secrets masked and exports it as a file on web', async () => {
    rememberSecrets([SECRET_PASS, SECRET_USER]);
    const log = [
      '12:00:01 probe ok host=HOST',
      `12:00:02 GET https://panel.example.invalid/player_api.php?username=${SECRET_USER}&password=${SECRET_PASS}`,
      `12:00:03 live url /live/${SECRET_USER}/${SECRET_PASS}/1001.ts`,
    ];
    const h = harness({ log });
    const created: Blob[] = [];
    const createObjectURL = vi.fn((b: Blob) => { created.push(b); return 'blob:diag'; });
    Object.assign(URL, { createObjectURL, revokeObjectURL: vi.fn() });
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open(h, 'diagnostics');
    const shown = screen.getByTestId('diag-log').textContent || '';
    expect(shown).toContain('probe ok host=HOST');
    expect(shown).not.toContain(SECRET_PASS);
    expect(shown).not.toContain(SECRET_USER);
    await click('diag-export');
    expect(clicks).toHaveBeenCalledTimes(1);
    const text = await created[0]!.text();
    expect(text.split('\n')).toHaveLength(3);
    expect(text).not.toContain(SECRET_PASS);
    expect(text).not.toContain(SECRET_USER);
    expect(screen.getByTestId('diag-export').textContent).toBe('Log exported');
  });
});

describe('diagnostics of a worker', () => {
  it('asks for the log once, when it opens; masks it here too; exports what is shown, inside the click', async () => {
    rememberSecrets([SECRET_PASS]);
    const h = harness();
    let answer!: (l: readonly string[]) => void;
    const load = vi.fn(() => new Promise<readonly string[]>((r) => { answer = r; }));
    Object.assign(h.services.diagnostics, { load });
    const created: Blob[] = [];
    Object.assign(URL, { createObjectURL: (b: Blob) => { created.push(b); return 'blob:diag'; }, revokeObjectURL: vi.fn() });
    const clicks = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    open(h, 'about');
    act(() => { h.data.emitSync({ source: FAKE_SOURCE_ID, phase: 'live' }); });
    expect(load).toHaveBeenCalledTimes(0);
    cleanup();
    open(h, 'diagnostics');
    expect(load).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('diag-export'));       // nothing to export yet
    expect(clicks).toHaveBeenCalledTimes(0);
    await act(async () => { answer([`line with ${SECRET_PASS}`, 'second']); });
    expect(screen.getByTestId('diag-log').textContent).toBe('line with ***\nsecond');
    fireEvent.click(screen.getByTestId('diag-export'));
    expect(clicks).toHaveBeenCalledTimes(1);                  // in the same step as the click
    expect(await created[0]!.text()).toBe('line with ***\nsecond');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('a late answer after closing changes nothing; a failed one leaves an empty log', async () => {
    const h = harness();
    let fail!: (e: Error) => void;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    Object.assign(h.services.diagnostics, { load: () => new Promise((_r, j) => { fail = j; }) });
    open(h, 'diagnostics');
    await act(async () => { fail(new Error('worker')); });
    expect(screen.getByTestId('diag-log').textContent).toBe('The log is empty.');
    cleanup();
    open(h, 'diagnostics');
    cleanup();
    await act(async () => { fail(new Error('late')); });
    expect(error).not.toHaveBeenCalled();
  });
});

describe('diagnosticsLines', () => {
  it('masks raw, encoded and overlapping secrets and URL credentials, and keeps the last 300 lines', () => {
    const short = 'synthKey', long = 'synthKey-longer/7 x', inPath = 'pathUser55';
    rememberSecrets([short, long, inPath]);               // the shorter one first
    const lines = diagnosticsLines([
      'dropped line',
      ...Array.from({ length: 295 }, (_, i) => `line ${i}`),
      `raw ${long} and ${short}.`,
      `encoded ${encodeURIComponent(long)}.`,
      `open https://HOST/live/${inPath}/${encodeURIComponent(long)}/1001.ts`,
      'get https://HOST/get.php?username=unseenUser&password=unseenPass&type=m3u_plus',
      7 as unknown as string,
    ]);
    expect(lines).toHaveLength(300);
    expect(lines.slice(0, 2)).toEqual(['line 0', 'line 1']);
    expect(lines.slice(295)).toEqual([
      'raw *** and ***.',
      'encoded ***.',
      'open https://HOST/live/***/***/1001.ts',
      'get https://HOST/get.php?username=***&password=***&type=m3u_plus',
      '7',
    ]);
  });
});

describe('locales', () => {
  it('renders in Italian', async () => {
    const h = harness({ locale: 'it' });
    open(h);
    expect(screen.getByText('Impostazioni')).toBeTruthy();
    expect(screen.getByTestId('settings-tab-parental').textContent).toBe('Controllo genitori');
    expect(screen.getByTestId(`source-${FAKE_SOURCE_ID}-remove`).textContent).toBe('Rimuovi');
  });
});
