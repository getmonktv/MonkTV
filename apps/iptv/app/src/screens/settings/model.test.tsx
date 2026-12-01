// Pure rules of the add-source flow and Settings: form generation from the real descriptors, the detection preview
// table, every §3 outcome message, the PIN lockout (fake timers) and the string catalogs.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { detectInput } from '@monktv/source-core';
import { xtreamDescriptor } from '@monktv/source-xtream/descriptor';
import { m3uDescriptor } from '@monktv/source-m3u/descriptor';
import { stalkerDescriptor } from '@monktv/source-stalker/descriptor';
import type { SourceDescriptor } from '../../contracts';
import { detectPreview, formFields, formInput, keepAsM3uInput, outcomeView, partialLines, publicAccount, settingsFields, validateForm } from '../../features/settings/model';
import { PIN_LOCKOUT_MS, pinGate } from '../../settings/pin';
import { strings } from '../../features/settings/strings';
import { strings as onboardingStrings } from '../onboarding/strings';
import { ANDROID, DESCRIPTORS, GET_PHP, SECRET_PASS, SECRET_USER, STALKER, WEB, outcomes } from './testkit';

const s = strings.en;
const X = xtreamDescriptor as unknown as SourceDescriptor;
const M = m3uDescriptor as unknown as SourceDescriptor;
const S = stalkerDescriptor as unknown as SourceDescriptor;

describe('form generation from the real descriptors', () => {
  it('xtream: server, user, password (password masked)', () => {
    const f = formFields(X, WEB, s);
    expect(f.map((x) => [x.key, x.kind, x.required, x.secret, x.disabled])).toEqual([
      ['base', 'url', true, false, false], ['user', 'text', true, false, false], ['pass', 'secret', true, true, false],
    ]);
    expect(f.map((x) => x.label)).toEqual(['Server URL', 'Username', 'Password']);
    expect(formFields(X, WEB, strings.it).map((x) => x.label)).toEqual(['URL del server', 'Nome utente', 'Password']);
  });
  it('m3u: URL field, the file field is not usable on web/TV', () => {
    const f = formFields(M, WEB, s);
    expect(f.map((x) => [x.key, x.disabled, x.reason, x.note])).toEqual([['url', false, undefined, undefined], ['text', true, 'file-unsupported', s.fileNotHere]]);
  });
  it('stalker: portal + MAC (then optional fields), disabled on web (needs the native app), enabled on Android', () => {
    const web = formFields(S, WEB, s);
    expect(web.slice(0, 2).map((x) => [x.key, x.kind])).toEqual([['portal', 'url'], ['mac', 'mac']]);
    expect(web.length).toBeGreaterThan(2);
    expect(web.every((x) => x.disabled && x.reason === 'plugin-unavailable' && x.note === undefined)).toBe(true);  // the form says it once
    const native = formFields(S, ANDROID, s);
    expect(native.every((x) => !x.disabled)).toBe(true);
    expect(validateForm(native, { portal: 'https://portal.example.invalid/c/', mac: 'zz' }, s).mac).toMatch(/MAC/);
    expect(validateForm(native, { portal: 'https://portal.example.invalid/c/', mac: '00:1a:79:12:34:56' }, s)).toEqual({});
  });
  it('required fields are reported with their label', () => {
    expect(validateForm(formFields(X, WEB, s), { base: 'https://panel.example.invalid' }, s)).toEqual({ user: 'Username is required', pass: 'Password is required' });
  });
  it('settings: UA disabled on a web target with the headers explanation, enabled natively', () => {
    const web = settingsFields(X, WEB, s);
    const ua = web.find((f) => f.key === 'userAgent')!;
    expect([ua.disabled, ua.reason, ua.note]).toEqual([true, 'headers-unsupported', s.uaUnsupported]);
    expect(web.find((f) => f.key === 'formatPreference')!.options).toEqual(['auto', 'm3u8', 'ts']);
    expect(settingsFields(X, ANDROID, s).find((f) => f.key === 'userAgent')!.disabled).toBe(false);
    expect(web.map((f) => f.key)).toEqual((X.settings ?? []).map((f) => f.key)); // only the descriptor's: no connection limit
  });
  it('the reason of a field follows the plugin, then the native restriction, then the file kind', () => {
    const fields = [
      { key: 'userAgent', kind: 'text', label: 'UA', nativeOnly: true }, { key: 'other', kind: 'file', label: 'Other', nativeOnly: true },
      { key: 'list', kind: 'file', label: 'List' }, { key: 'plain', kind: 'text', label: 'Plain' },
    ] as const;
    const of = (d: SourceDescriptor, target: typeof WEB) => formFields(d, target, strings.it).map((f) => [f.disabled, f.reason, f.note]);
    const open = { ...M, form: fields };
    expect(of(open, WEB)).toEqual([
      [true, 'headers-unsupported', strings.it.uaUnsupported], [true, 'native-only', strings.it.nativeOnly],
      [true, 'file-unsupported', strings.it.fileNotHere], [false, undefined, undefined],
    ]);
    expect(of(open, ANDROID).map((f) => f[1])).toEqual([undefined, 'file-unsupported', 'file-unsupported', undefined]);
    expect(of({ ...S, form: fields }, WEB)).toEqual(fields.map(() => [true, 'plugin-unavailable', undefined]));
  });
  it('form values become inputs every descriptor detects as intended', () => {
    const xi = formInput(X, { base: 'https://panel.example.invalid:8443', user: SECRET_USER, pass: SECRET_PASS });
    expect(detectInput(xi, DESCRIPTORS, WEB)[0]!.descriptor.id).toBe('xtream');
    const mi = formInput(M, { url: 'https://lists.example.invalid/list.m3u8' });
    expect(detectInput(mi, DESCRIPTORS, WEB)[0]!.descriptor.id).toBe('m3u');
    // a get.php typed into the M3U form still takes the §3 upgrade path
    expect(detectInput(formInput(M, { url: GET_PHP }), DESCRIPTORS, WEB)[0]!.descriptor.id).toBe('xtream');
    const si = formInput(S, { portal: 'https://portal.example.invalid/stalker_portal/c/', mac: '00:1A:79:12:34:56' });
    const sr = detectInput(si, DESCRIPTORS, WEB)[0]!;
    expect([sr.descriptor.id, sr.available]).toEqual(['stalker', false]);
    expect(detectInput(si, DESCRIPTORS, ANDROID)[0]!.available).toBe(true);
  });
});

describe('what Settings keeps of an account', () => {
  it('only the four public facts; the saved JSON leaves out missing values', () => {
    const account = { status: 'active', expiresAt: 1_800_000_000, maxConnections: 2, activeConnections: 0, outputs: ['ts'], serverTz: 'Europe/Rome',
      serverNow: 1, serverOffsetMin: 60, username: SECRET_USER, password: SECRET_PASS, url: 'panel.example.invalid' };
    expect(JSON.stringify(publicAccount(account))).toBe('{"status":"active","expiresAt":1800000000,"maxConnections":2,"activeConnections":0}');
    expect(JSON.stringify(publicAccount({ activeConnections: 1, status: 'x' }))).toBe('{"status":"x","activeConnections":1}');
    expect(JSON.stringify(publicAccount({}))).toBe('{}');
    expect(publicAccount(undefined)).toBeUndefined();
  });
});

describe('detection preview table (pure detectInput, no network)', () => {
  const table: [string, string, string, boolean][] = [
    ['get.php → xtream', GET_PHP, 'Recognized: Xtream (from get.php)', true],
    ['stray mac= → xtream', `${GET_PHP}&mac=00:1A:79:00:00:01`, 'Recognized: Xtream (from get.php)', true],
    ['player_api.php → xtream', `https://panel.example.invalid/player_api.php?username=${SECRET_USER}&password=${SECRET_PASS}`, 'Recognized: Xtream (from player_api.php)', true],
    ['triplet → xtream', `panel.example.invalid:8080 ${SECRET_USER} ${SECRET_PASS}`, 'Recognized: Xtream (from the fields)', true],
    ['m3u8 URL → m3u', 'https://lists.example.invalid/tv.m3u8', 'Recognized: M3U playlist (from the playlist URL)', true],
    ['#EXTM3U text → m3u', '#EXTM3U\n#EXTINF:-1,One\nhttps://cdn.example.invalid/1.ts', 'Recognized: M3U playlist (from the playlist text)', true],
    ['conjunction → stalker unavailable on web', STALKER, 'Recognized: Stalker / Ministra portal (from get.php), needs the Android/iOS app', false],
  ];
  for (const [name, text, msg, available] of table) {
    it(name, () => {
      const p = detectPreview({ text }, DESCRIPTORS, WEB, s)!;
      expect(p.text).toBe(msg);
      expect(p.available).toBe(available);
      expect(p.text).not.toContain(SECRET_PASS);
      expect(p.text).not.toContain('example.invalid');
    });
  }
  it('nothing typed → no preview; gibberish → no preview', () => {
    expect(detectPreview({}, DESCRIPTORS, WEB, s)).toBeUndefined();
    expect(detectPreview({ text: 'hello' }, DESCRIPTORS, WEB, s)).toBeUndefined();
  });
  it('the stalker conjunction is available on a native target', () => {
    expect(detectPreview({ text: STALKER }, DESCRIPTORS, ANDROID, s)!.available).toBe(true);
  });
  it('Italian preview', () => {
    expect(detectPreview({ text: GET_PHP }, DESCRIPTORS, WEB, strings.it)!.text).toBe('Riconosciuto: Xtream (da get.php)');
  });
});

describe('§3 outcome messages', () => {
  const now = Date.UTC(2026, 10, 28, 12);
  for (const { id, result } of outcomes(now)) {
    it(`${id}`, () => {
      const v = outcomeView(result, s, 'en', now);
      expect(v.id).toBe(id);
      expect(v.lines.length).toBeGreaterThan(0);
      const text = v.lines.join('\n');
      expect(text).not.toContain('example.invalid');
      expect(text).not.toContain(SECRET_PASS);
      expect(text).not.toContain(SECRET_USER);
    });
  }
  const byId = (id: string) => outcomeView(outcomes(now).find((o) => o.id === id)!.result, s, 'en', now);
  it('wording of the key rows', () => {
    expect(byId('upgraded').lines[0]).toBe('Upgraded to Xtream API: movies, series, guide and ratings available');
    expect(byId('auth-rejected').actions).toContain('keep-m3u');
    expect(byId('account-inactive').lines.join(' ')).toMatch(/Account expired\. Expired on November 27, 2026 No lists were downloaded\./);
    expect(byId('kept-m3u').lines.join(' ')).toMatch(/Kept as a plain M3U.*tried again on refresh, not before November 29, 2026/);
    expect(byId('kept-m3u:cors').lines.join(' ')).toContain('The provider HOST does not allow access');
    expect(byId('kept-m3u:cors').lines.join(' ')).toContain('use the Android/iOS app');
    expect(byId('failed:mixed-content').lines.join(' ')).toContain('NETWORK_MIXED_CONTENT');
    expect(byId('unavailable').lines.join(' ')).toContain('needs the Android/iOS app');
    expect(byId('added').lines[0]).toContain('Xtream');
    expect(byId('added').lines[0]).not.toContain(X.label);
    expect(byId('unavailable').lines[0]).toContain(S.label);
  });
  it('keep as M3U resubmits through the m3u descriptor only', () => {
    const r = outcomes(now).find((o) => o.id === 'auth-rejected')!.result;
    if (r.status !== 'auth-rejected') throw new Error('shape');
    const input = keepAsM3uInput(r)!;
    expect(input.text).toBeUndefined();
    expect(detectInput(input, DESCRIPTORS, WEB)[0]!.descriptor.id).toBe('m3u');
  });
  it('catalog too large (N of M)', () => {
    expect(partialLines({ phase: 'idle', partial: { movie: { cap: 80000, seen: 120000 } } }, s)).toEqual(['Movies: Catalog too large for this device (80000 of 120000 shown).']);
    expect(partialLines({ phase: 'idle' }, s)).toEqual([]);
  });
});

describe('PIN lockout', () => {
  afterEach(() => { vi.useRealTimers(); });
  it('5 wrong tries lock for 5 minutes, then it accepts again', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(Date.UTC(2026, 10, 28, 20));
    let stored: string | undefined = '1234';
    const pin = { isSet: () => !!stored, set: async (p: string) => { stored = p; }, verify: vi.fn(async (p: string) => p === stored), clear: async () => { stored = undefined; } };
    const g = pinGate(pin);
    for (let i = 1; i <= 4; i++) expect(await g.verify('0000')).toEqual({ ok: false, reason: 'wrong', left: 5 - i });
    const locked = await g.verify('0000');
    expect(locked).toMatchObject({ ok: false, reason: 'locked' });
    expect(g.lockedUntil()).toBe(Date.now() + PIN_LOCKOUT_MS);
    pin.verify.mockClear();
    expect(await g.verify('1234')).toMatchObject({ ok: false, reason: 'locked' });
    expect(pin.verify).not.toHaveBeenCalled(); // locked: the right PIN is not even checked
    // a fresh gate over the same pin object keeps the lockout (leaving Settings does not reset it)
    expect(await pinGate(pin).verify('1234')).toMatchObject({ reason: 'locked' });
    vi.advanceTimersByTime(PIN_LOCKOUT_MS - 1000);
    expect(await g.verify('1234')).toMatchObject({ reason: 'locked' });
    vi.advanceTimersByTime(1000);
    expect(await g.verify('1234')).toEqual({ ok: true });
    expect(g.lockedUntil()).toBe(0);
    expect(await g.verify('12a4')).toEqual({ ok: false, reason: 'format' });
  });
});

describe('strings in both locales', () => {
  const catalogs = { settings: strings, onboarding: onboardingStrings } as const;
  for (const [name, cat] of Object.entries(catalogs)) {
    it(`${name}: it and en have the same non-empty keys and placeholders`, () => {
      const en = cat.en as Record<string, string>, itc = cat.it as Record<string, string>;
      expect(Object.keys(itc).sort()).toEqual(Object.keys(en).sort());
      for (const k of Object.keys(en)) {
        expect(en[k], k).toBeTruthy();
        expect(itc[k], k).toBeTruthy();
        const ph = (x: string) => (x.match(/\{\w+\}/g) || []).sort();
        expect(ph(itc[k]!), k).toEqual(ph(en[k]!));
      }
    });
  }
});
