// Test-only helpers for the Settings and Onboarding suites (imported by *.test.tsx only; never by a screen).
// Builds AppServices around FakeDataClient with the REAL source descriptors and meta entries, and one AddSourceResult
// per DESIGN §3 outcome, built from real detectInput results. All hosts are reserved .invalid/.example names.
import { render } from '@testing-library/react';
import type { RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { detectInput } from '@monktv/source-core';
import { xtreamDescriptor } from '@monktv/source-xtream/descriptor';
import { m3uDescriptor } from '@monktv/source-m3u/descriptor';
import { stalkerDescriptor } from '@monktv/source-stalker/descriptor';
import { cinemetaEntry } from '@monktv/meta-cinemeta';
import { tmdbEntry } from '@monktv/meta-tmdb';
import type { AddSourceResult, AppServices, BuildTarget, DetectResult, SourceDescriptor, SourceRecord } from '../../contracts';
import { ServicesContext } from '../../services';
import { FakeDataClient } from '../../testing/fake-data';
import type { FakeDataOptions } from '../../testing/fake-data';
import { FakePlaybackController } from '../../testing/fake-playback';
import { createMemorySettingsBackend } from '../../settings/prefs';
import type { SettingsBackend } from '../../settings/prefs';

export const WEB: BuildTarget = { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' };
export const ANDROID: BuildTarget = { id: 'android', liveFormats: ['ts', 'm3u8'], canSetForbiddenHeaders: true, corsApplies: false, deviceClass: 'phone' };
export const DESCRIPTORS = [m3uDescriptor, xtreamDescriptor, stalkerDescriptor] as unknown as readonly SourceDescriptor[];

/** Synthetic credentials: tests assert they never show up in the UI or in diagnostics. */
export const SECRET_USER = 'synthUserQ7';
export const SECRET_PASS = 'synthPassZ9x';
export const GET_PHP = `https://panel.example.invalid:8443/get.php?username=${SECRET_USER}&password=${SECRET_PASS}&type=m3u_plus&output=ts`;

export interface Harness { services: AppServices & { settings: SettingsBackend }; data: FakeDataClient; backend: SettingsBackend; navCalls: { method: string; args: unknown[] }[] }

export function harness(o: { target?: BuildTarget; locale?: 'it' | 'en'; data?: FakeDataOptions; log?: readonly string[] } = {}): Harness {
  const data = new FakeDataClient(o.data || {});
  const backend = createMemorySettingsBackend();
  const services = {
    data, playback: new FakePlaybackController(),
    keys: {
      action: (e: { keyCode?: number; key?: string }) => (e.key === 'Escape' || e.key === 'Backspace' || e.keyCode === 10009 ? 'back' as const : e.key === 'Enter' ? 'ok' as const : undefined),
      digit: () => undefined, codes: {},
    },
    target: o.target || WEB,
    plugins: { sources: DESCRIPTORS, meta: [cinemetaEntry, tmdbEntry] },
    diagnostics: { log: () => o.log || [] }, locale: o.locale || 'en', marks: () => {},
    settings: backend,
  };
  return { services, data, backend, navCalls: [] };
}

export function nav(h: Harness) {
  return {
    push: (...args: unknown[]) => { h.navCalls.push({ method: 'push', args }); },
    back: () => { h.navCalls.push({ method: 'back', args: [] }); return false; },
    replace: (...args: unknown[]) => { h.navCalls.push({ method: 'replace', args }); },
  };
}

export function renderWith(h: Harness, el: ReactElement): RenderResult {
  return render(<ServicesContext.Provider value={h.services}>{el}</ServicesContext.Provider>);
}

export function detected(text: string, target: BuildTarget = WEB): DetectResult {
  const r = detectInput({ text }, DESCRIPTORS, target)[0];
  if (!r) throw new Error('no detection');
  return r;
}

const rec = (id: string, plugin: string): SourceRecord => ({ id, plugin, label: 'Synthetic provider', cfg: {}, secretsKey: `source:${id}`, mode: 'primary', addedAt: 0 });
const STALKER = `https://portal.example.invalid/get.php?username=00:1A:79:12:34:56&password=live.php?stream=1&extension=ts&type=m3u&stream=1&extension=ts`;

/** One AddSourceResult per DESIGN §3 row (plus the source-core extras), with the outcome id outcomeView gives it. */
export function outcomes(now: number): { id: string; result: AddSourceResult }[] {
  const x = detected(GET_PHP);
  const xs = x as DetectResult & { available: true };
  return [
    { id: 'upgraded', result: { status: 'added', record: rec('src_aaaaaaaaaaaa', 'xtream'), detection: xs, upgraded: true, account: { status: 'active', maxConnections: 1, activeConnections: 0, expiresAt: Math.floor(now / 1000) + 86400 * 30 } } },
    { id: 'added', result: { status: 'added', record: rec('src_bbbbbbbbbbbb', 'xtream'), detection: xs, upgraded: false } },
    { id: 'account-inactive', result: { status: 'account-inactive', record: rec('src_cccccccccccc', 'xtream'), detection: xs, account: { status: 'Expired', expiresAt: Math.floor(now / 1000) - 86400 } } },
    { id: 'auth-rejected', result: { status: 'auth-rejected', detection: xs, keepAsM3u: { text: GET_PHP } } },
    { id: 'kept-m3u', result: { status: 'kept-m3u', record: rec('src_dddddddddddd', 'm3u'), detection: xs, reason: 'network', nextProbeAt: now + 86400_000 } },
    { id: 'kept-m3u:cors', result: { status: 'kept-m3u', record: rec('src_eeeeeeeeeeee', 'm3u'), detection: xs, reason: 'cors', nextProbeAt: now + 86400_000 } },
    { id: 'kept-m3u:mixed-content', result: { status: 'kept-m3u', record: rec('src_ffffffffffff', 'm3u'), detection: xs, reason: 'mixed-content', nextProbeAt: now + 86400_000 } },
    { id: 'failed:cors', result: { status: 'failed', detection: xs, reason: 'cors' } },
    { id: 'failed:mixed-content', result: { status: 'failed', detection: xs, reason: 'mixed-content' } },
    { id: 'failed:timeout', result: { status: 'failed', detection: xs, reason: 'timeout' } },
    { id: 'unavailable', result: { status: 'unavailable', detection: detected(STALKER) as DetectResult & { available: false } } },
    { id: 'retry-later', result: { status: 'retry-later', detection: xs, reason: 'cooldown', retryAt: now + 300_000 } },
    { id: 'no-match', result: { status: 'no-match' } },
  ];
}
export { STALKER };
