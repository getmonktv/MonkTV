/// <reference types="node" />
// The add-on service with the real settings backend, router and protocol client, against tests/stremio-mock.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRedactingLogger, type FetchLike } from '@tuo/source-core';
// @ts-ignore untyped .mjs test helper
import { start } from '../../../../../tests/stremio-mock/server.mjs';
import type { AddonInfo, AddonRuntime, AppServices } from '../contracts';
import { lockNow, unlock } from '../data/access';
import { PREF, knownSecrets } from '../screens/settings/prefs';
import { createSettingsBackend, type SecretStore } from '../shell/settings';
import { FakeDataClient } from '../testing/fake-data';
import { createAddons } from './index';
import { savedAddons } from './saved';
import { failureText } from './strings';

let m: any;
let ctl: AbortController;
beforeAll(async () => { m = await start(); });
afterAll(() => m.close());
beforeEach(() => { m.reset(); m.state.slowMs = 60_000; ctl = new AbortController(); });
afterEach(() => { ctl.abort(); lockNow(); expect(m.stats().media).toBe(0); });

const FILM = { type: 'movie' as const, imdb: 'tt1254207' };
const SECRET = 'K%7Cey=S3cretConf|x';

/** `disk`: what a restart finds. */
function setup(disk = { prefs: new Map<string, string>(), secrets: new Map<string, string>() }, o: { accepted?: boolean; failWrite?: boolean; hold?: Promise<void>; pageProtocol?: string } = {}) {
  const writes: string[] = [];
  const store: SecretStore = {
    read: async (keys) => { await o.hold; const out: Record<string, string> = {}; for (const k of keys) { const v = disk.secrets.get(k); if (v !== undefined) out[k] = v; } return out; },
    write: async (k, v) => { writes.push(`${k} ${v === undefined ? 'del' : 'set'}`); if (o.failWrite) throw new Error('disk'); if (v === undefined) disk.secrets.delete(k); else disk.secrets.set(k, v); },
  };
  const settings = createSettingsBackend({ get: (k) => disk.prefs.get(k), set: (k, v) => { disk.prefs.set(k, v); }, del: (k) => { disk.prefs.delete(k); } }, store);
  if (o.accepted !== false) void settings.set(PREF.addonsAccepted, true);
  const data = new FakeDataClient();
  const services = { data, settings, target: { id: 'web', liveFormats: [], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop' } } as unknown as AppServices;
  const inits: unknown[] = [];
  const fetchLike: FetchLike = (url, init) => { inits.push(init); return fetch(url, init as RequestInit) as unknown as ReturnType<FetchLike>; };
  const hydrated = settings.hydrate(savedAddons(settings).map((a) => PREF.addonUrl(a.id)));
  const service = createAddons({ services: () => services, settings, hydrated, fetch: fetchLike, ...(o.pageProtocol ? { pageProtocol: o.pageProtocol } : {}) });
  return { disk, settings, data, service, inits, writes, o };
}
type Setup = ReturnType<typeof setup>;
const add = async (rt: AddonRuntime, name: string, conf?: string): Promise<AddonInfo> => {
  const r = await rt.add(m.manifest(name, conf), ctl.signal);
  if (!r.ok) throw new Error(r.error.reason);
  return r.addon;
};
const open = (rt: AddonRuntime, request = FILM, onChange: () => void = () => undefined) => rt.search(request, { signal: ctl.signal, onChange });

describe('adding and removing', () => {
  it('a first run requests nothing, and loading the runtime neither', async () => {
    const x = setup(undefined, { accepted: false });
    const rt = await x.service.load();
    const s = open(rt);
    await s.ask();
    expect(s.results()).toEqual([]);
    expect(await rt.add(m.manifest('simple'), ctl.signal)).toEqual({ ok: false, error: { reason: 'not-accepted' } });
    expect(m.stats().requests).toEqual([]);
    expect([Array.from(x.disk.prefs), x.writes]).toEqual([[], []]);
  });

  it('saves the facts in the settings and the URL in the secret store only; a restart has it again', async () => {
    const x = setup();
    const a = await add(await x.service.load(), 'config', SECRET);
    expect(a).toEqual({ id: a.id, host: new URL(m.url).host, name: 'Mock config', adult: false, enabled: true });
    expect(Array.from(x.disk.secrets)).toEqual([[`addon:${a.id}:url`, m.manifest('config', SECRET)]]);
    expect(JSON.stringify(Array.from(x.disk.prefs))).not.toMatch(/S3cret|manifest\.json|\/config/);
    expect(x.inits[0]).toMatchObject({ method: 'GET', cache: 'no-store', referrerPolicy: 'no-referrer', credentials: 'omit' });

    m.reset();
    const again = setup(x.disk);
    const rt = await again.service.load();
    expect(m.stats().requests).toEqual([]);              // a start asks nothing
    const s = open(rt);
    await s.ask();
    expect(s.results()).toMatchObject([{ status: 'done', versions: [{ verdict: { verdict: 'unknown' } }] }]);
    expect([m.count('config', 'manifest'), m.count('config')]).toEqual([1, 1]);
    expect(m.stats().requests[1].path).toBe(`/config/${SECRET}/stream/movie/tt1254207.json`);
  });

  it('gives a readable reason for every failure, without the URL', async () => {
    const x = setup();
    const rt = await x.service.load();
    const reason = async (url: string) => { const r = await rt.add(url, ctl.signal); return r.ok ? 'ok' : r.error.reason; };
    expect(await reason('nothing')).toBe('invalid-url');
    expect(await reason(`${m.url}/simple`)).toBe('not-a-manifest');
    expect(await reason(m.manifest('invalid'))).toBe('invalid-manifest');
    expect(await reason(m.manifest('huge'))).toBe('too-large');
    expect(await rt.add(m.manifest('missing'), ctl.signal)).toEqual({ ok: false, error: { reason: 'http-status', status: 404 } });
    expect(await rt.add(m.manifest('config'), ctl.signal)).toEqual({ ok: false, error: { reason: 'needs-configuration' }, configureUrl: `${m.url}/config/configure` });
    expect(m.count('config', 'configure')).toBe(0);
    expect(savedAddons(x.settings)).toEqual([]);
    expect(await reason(m.manifest('simple'))).toBe('ok');
    expect(await reason(`  ${m.manifest('simple')}#x `)).toBe('already');
    const aborted = new AbortController();
    aborted.abort();
    expect((await rt.add(m.manifest('cache'), aborted.signal)).ok).toBe(false);
    expect(savedAddons(x.settings)).toHaveLength(1);
    expect(failureText({ reason: 'cooldown', retryAt: new Date(2026, 0, 1, 9, 4, 30).getTime() }, 'it')).toBe('L’add-on ha rifiutato l’ultima richiesta. Riprova dopo le 09:05.');
    const https = setup(undefined, { pageProtocol: 'https:' });
    expect(await (await https.service.load()).add(m.manifest('simple'), ctl.signal)).toEqual({ ok: false, error: { reason: 'mixed-content' } });
  });

  it('the same add-on added twice at once is there once', async () => {
    const x = setup();
    const rt = await x.service.load();
    const r = await Promise.all([rt.add(m.manifest('simple'), ctl.signal), rt.add(m.manifest('simple'), ctl.signal)]);
    expect(r.map((y) => y.ok).sort()).toEqual([false, true]);
    expect(savedAddons(x.settings)).toHaveLength(1);
  });

  it('a URL that cannot be saved leaves nothing behind', async () => {
    const x = setup(undefined, { failWrite: true });
    const rt = await x.service.load();
    expect(await rt.add(m.manifest('simple'), ctl.signal)).toEqual({ ok: false, error: { reason: 'storage' } });
    expect([savedAddons(x.settings), x.disk.secrets.size]).toEqual([[], 0]);
  });

  it('a saved URL with the same id but another address is a conflict', async () => {
    const x = setup();
    const rt = await x.service.load();
    const a = await add(rt, 'simple');
    void x.settings.secrets.set(PREF.addonUrl(a.id), 'https://other.example.org/manifest.json');
    expect(await rt.add(m.manifest('simple'), ctl.signal)).toEqual({ ok: false, error: { reason: 'conflict' } });
  });

  it('removing ends its request, forgets its answers and deletes its URL', async () => {
    const x = setup();
    const rt = await x.service.load();
    const slow = await add(rt, 'slow'), other = await add(rt, 'cache');
    const s = open(rt);
    const asked = s.ask();
    await expect.poll(() => [m.count('slow'), s.results()[1]?.status]).toEqual([1, 'done']);
    await rt.remove(slow.id);
    await asked;
    await expect.poll(() => m.stats().aborted).toBe(1);
    expect(s.results().map((r) => r.addon.id)).toEqual([other.id]);
    expect(Array.from(x.disk.secrets.keys())).toEqual([`addon:${other.id}:url`]);
    expect(savedAddons(x.settings).map((a) => a.id)).toEqual([other.id]);
    await rt.setEnabled(other.id, false);
    expect([s.results(), rt.allowed(other.id)]).toEqual([[], false]);
    await rt.setEnabled(other.id, true);
    m.reset();
    await open(rt).ask();
    expect([m.count('cache', 'manifest'), m.count('cache')]).toEqual([1, 1]); // nothing of before is used
  });

  it('a removal that cannot delete the URL keeps the add-on, off, to try again', async () => {
    const x = setup();
    const rt = await x.service.load();
    const a = await add(rt, 'simple');
    x.o.failWrite = true;
    await expect(rt.remove(a.id)).rejects.toBeTruthy();
    expect(savedAddons(x.settings)).toMatchObject([{ id: a.id, enabled: false }]);
    x.o.failWrite = false;
    await rt.remove(a.id);
    expect([savedAddons(x.settings), x.disk.secrets.size]).toEqual([[], 0]);
  });

  it('saved entries of another shape are left out', () => {
    const good = { id: 'addon_0123456789abcdef', name: 'A', host: 'h', adult: false, enabled: true };
    for (const v of [undefined, null, {}, 'x']) expect(savedAddons({ get: () => v as never })).toEqual([]);
    expect(savedAddons({ get: () => [null, good, { ...good, id: 'x' }, { ...good, adult: undefined }, 5] as never })).toEqual([good]);
  });
});

describe('searching', () => {
  it('asks each add-on once, also when one fails or does not answer the title; refresh asks one again', async () => {
    const x = setup();
    const rt = await x.service.load();
    const [fail, , cache] = [await add(rt, 'fail'), await add(rt, 'prefixes'), await add(rt, 'cache')];
    m.reset();
    const seen: string[] = [];
    const s = open(rt, FILM, () => { seen.push(s.results().map((r) => r.status[0]).join('')); });
    expect(m.stats().requests).toEqual([]);
    await Promise.all([s.ask(), s.ask()]);
    await s.ask();
    expect(s.results().map((r) => [r.status, r.other ?? false, r.error?.reason])).toEqual([['error', false, 'http-status'], ['done', true, undefined], ['done', false, undefined]]);
    expect([m.count('fail'), m.count('prefixes'), m.count('cache')]).toEqual([1, 0, 1]);
    expect(seen.length).toBeGreaterThan(3);
    const key = s.results()[2]!.versions[0]!.key;
    await s.refresh(cache!.id);
    expect([m.count('fail'), m.count('cache')]).toEqual([1, 2]);
    expect(s.results()[2]!.versions[0]!.key).toBe(key);  // the same stream keeps its row
    expect(key).not.toContain('media');
    await s.refresh(fail!.id);
    expect(m.count('fail')).toBe(2);
  });

  it('the same title opened again (after the player) shows its answers and asks nothing; another title starts empty', async () => {
    const x = setup();
    const rt = await x.service.load();
    await add(rt, 'simple');
    const first = new AbortController();
    const s = rt.search(FILM, { signal: first.signal, onChange: () => undefined });
    await s.ask();
    const key = s.results()[0]!.versions[0]!.key;
    first.abort();
    m.reset();
    const again = open(rt);
    expect(again.results()[0]!.versions[0]!.key).toBe(key);
    await again.ask();
    expect(m.stats().requests).toEqual([]);
    expect(open(rt, { type: 'movie', imdb: 'tt0000002' }).results()).toEqual([]);
  });

  it('leaving ends the requests; a late answer changes nothing', async () => {
    const x = setup();
    const rt = await x.service.load();
    await add(rt, 'slow');
    m.state.slowMs = 150;
    const changed = vi.fn();
    const s = open(rt, FILM, changed);
    const asked = s.ask();
    await expect.poll(() => m.count('slow')).toBe(1);
    changed.mockClear();
    ctl.abort();
    await asked;
    await new Promise((r) => setTimeout(r, 250));
    expect([changed.mock.calls.length, s.results(), m.stats().aborted]).toEqual([0, [], 1]);
  });

  it('the secrets may come late: a search waits for them', async () => {
    const x = setup();
    await add(await x.service.load(), 'simple');
    m.reset();
    let read = (): void => undefined;
    const next = setup(x.disk, { hold: new Promise((r) => { read = r; }) });
    const s = open(await next.service.load());
    const asked = s.ask();
    await new Promise((r) => setTimeout(r, 30));
    expect([m.stats().requests, s.results()[0]!.status]).toEqual([[], 'loading']);
    read();
    await asked;
    expect(s.results()[0]!.status).toBe('done');
  });

  it('a lost URL is an error, not a request', async () => {
    const x = setup();
    const a = await add(await x.service.load(), 'simple');
    x.disk.secrets.clear();
    m.reset();
    const next = setup(x.disk);
    const rt = await next.service.load(), s = open(rt);
    await s.ask();
    expect(s.results()[0]).toMatchObject({ status: 'error', error: { reason: 'missing-url' } });
    expect(m.stats().requests).toEqual([]);
    expect((await rt.add(m.manifest('simple'), ctl.signal)).ok).toBe(true); // adding it again gives it back
    expect(savedAddons(next.settings).map((y) => y.id)).toEqual([a.id]);
  });
});

describe('the parental rule', () => {
  it('an adult add-on is neither asked nor shown before the PIN, also without a PIN', async () => {
    const x = setup();
    const rt = await x.service.load();
    const adult = await add(rt, 'adult');
    await add(rt, 'simple');
    expect(adult.adult).toBe(true);
    m.reset();
    const s = open(rt);
    await s.ask();
    expect([m.stats().requests.map((r: { name: string }) => r.name), s.results().map((r) => r.addon.name)]).toEqual([['simple'], ['Mock simple']]);
    expect(rt.allowed(adult.id)).toBe(false);
    await s.refresh(adult.id);
    expect(m.count('adult')).toBe(0);
    unlock();
    await s.ask();                                       // only the one that was not asked
    expect([m.count('adult'), m.count('simple')]).toEqual([1, 1]);
    expect(s.results()).toHaveLength(2);
    expect(rt.allowed(adult.id)).toBe(true);
  });

  it('a relock empties the search, ends its requests, drops late answers, and nothing comes back', async () => {
    const x = setup();
    const rt = await x.service.load();
    await add(rt, 'slow'); await add(rt, 'simple'); await add(rt, 'adult');
    unlock();
    m.state.slowMs = 150;
    const changed = vi.fn();
    const s = open(rt, FILM, changed);
    const asked = s.ask();
    await expect.poll(() => s.results().map((r) => r.status)).toEqual(['loading', 'done', 'done']);
    await expect.poll(() => m.count('slow')).toBe(1);
    changed.mockClear();
    lockNow();
    expect(s.results()).toEqual([]);
    expect(changed).toHaveBeenCalled();
    await asked;
    await new Promise((r) => setTimeout(r, 250));
    expect([s.results(), m.stats().aborted]).toEqual([[], 1]);
    unlock();
    expect([s.results(), open(rt).results()]).toEqual([[], []]);
  });

  it('while public content is locked nothing is asked or shown, also from before', async () => {
    const x = setup();
    const rt = await x.service.load();
    const a = await add(rt, 'simple');
    const s = open(rt);
    await s.ask();
    expect(s.results()).toHaveLength(1);
    await x.data.user.pin.set('1234');
    m.reset();
    expect([s.results(), rt.allowed(a.id)]).toEqual([[], false]);
    await s.refresh(a.id);
    await open(rt, { type: 'movie', imdb: 'tt0000002' }).ask();
    expect(m.stats().requests).toEqual([]);
  });

  it('an add-on whose manifest became adult is hidden at once, before its streams are asked', async () => {
    const x = setup();
    const a = await add(await x.service.load(), 'adult');
    void x.settings.set(PREF.addons, [{ ...a, adult: false }]); // as if it was installed before it became adult
    m.reset();
    const rt = await setup(x.disk).service.load(), s = open(rt);
    await s.ask();
    expect([m.count('adult', 'manifest'), m.count('adult'), s.results()]).toEqual([1, 0, []]);
    expect(JSON.parse(x.disk.prefs.get(`set:${PREF.addons}`)!)).toMatchObject([{ adult: true }]);
  });
});

describe('secrets', () => {
  it('URLs of requests, headers and streams are masked in the logs, also after a restart', async () => {
    const x: Setup = setup();
    await add(await x.service.load(), 'config', SECRET);
    const rt = await setup(x.disk).service.load();
    await add(rt, 'headers'); await add(rt, 'temporary');
    const s = open(rt);
    await s.ask();
    const streams = s.results().reduce<unknown[]>((l, r) => l.concat(r.versions.map((v) => rt.source(v.stream, 'Film'))), []);
    expect(JSON.stringify(streams)).toContain('mock-secret');
    const lines: string[] = [];
    const push = (...l: unknown[]): void => { lines.push(JSON.stringify(l)); };
    const log = createRedactingLogger({ debug: push, info: push, warn: push, error: push }, knownSecrets);
    log.info('requests', m.stats().requests.map((r: { path: string }) => `${m.url}${r.path}`));
    log.warn(...streams);
    log.error(new Error(`failed: ${m.manifest('config', SECRET)}`), streams.map((y) => String((y as { url: string }).url)));
    expect(lines).toHaveLength(3);
    expect(lines.join('\n')).not.toMatch(/S3cret|mock-secret|token=mock/);
    expect(JSON.stringify(s.results().map((r) => ({ ...r, versions: r.versions.map((v) => v.key) })))).not.toMatch(/S3cret|http/);
  });
});
