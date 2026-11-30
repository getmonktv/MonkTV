import { describe, expect, it } from 'vitest';
import {
  addSource, createHttpRouter, HttpError, loadActiveCfg, noteLiveSync, parseQuery, prepareInput, queryValue, reprobeSourceRecord, resolveSourceRecord,
  REPROBE_INTERVAL_MS, wipeSourceSecrets,
} from '../src/index';
import type { BuildTarget, Detection, ProbeResult, SecretStore, SourceDeps, SourceDescriptor, SourceInput, SourcePlugin } from '../src/index';

const H = 'http://panel.example.test';
const GET_PHP = `${H}/get.php?username=u1&password=p%40ss%2F1&type=m3u_plus&output=ts`;
const STALKER = `${H}/get.php?username=u1&password=live.php?mac=00:1A:79:00:00:01&stream=1&extension=ts&type=m3u`;

const caps = (forbiddenHeaders = false): SourceDescriptor['capabilities'] =>
  ({ kinds: ['live', 'movie', 'series'], detail: [], epg: [], catchup: false, account: true, ids: 'numeric', needs: { forbiddenHeaders } });

interface XCfg { base: string; user: string; pass: string }
const xtreamD: SourceDescriptor<XCfg> = {
  id: 'xtream', apiVersion: 1, label: 'Xtream Codes', priority: 30, capabilities: caps(), form: [], secrets: ['user', 'pass'],
  detect(i: SourceInput): Detection<XCfg> | null {
    const p = prepareInput(i);
    if (p.triplet && p.tripletBase) return { plugin: 'xtream', cfg: { base: p.tripletBase, user: p.triplet.user, pass: p.triplet.pass }, score: 85 };
    if (!p.url || !/\/get\.php$/i.test(p.url.path)) return null;
    const q = parseQuery(p.url.query);
    const user = queryValue(q, ['username']), pass = queryValue(q, ['password']);
    if (!user || !pass || pass.startsWith('live.php?')) return null;
    return { plugin: 'xtream', cfg: { base: p.url.origin, user, pass }, score: 90, fallback: { text: p.text } };
  },
};
interface MCfg { url: string }
const m3uD: SourceDescriptor<MCfg> = {
  id: 'm3u', apiVersion: 1, label: 'M3U playlist', priority: 10, capabilities: { ...caps(), account: false, ids: 'derived' }, form: [], secrets: ['url'],
  detect(i) { const p = prepareInput(i); return p.url ? { plugin: 'm3u', cfg: { url: p.text }, score: 10 } : null; },
};
const stalkerD: SourceDescriptor = {
  id: 'stalker', apiVersion: 1, label: 'Stalker', priority: 40, capabilities: caps(true), form: [], secrets: [],
  detect(i) { const t = prepareInput(i).text; return /password=live\.php\?/.test(t) ? { plugin: 'stalker', cfg: {}, score: 95 } : null; },
};

function setup(probeResult: ProbeResult<object> | (() => ProbeResult<object>), target: Partial<BuildTarget> = {}) {
  const store = new Map<string, string>();
  const secrets: SecretStore = { get: async (k) => store.get(k), set: async (k, v) => { store.set(k, v); }, del: async (k) => { store.delete(k); } };
  const probes: { plugin: string; cfg: object }[] = [];
  let now = 1_800_000_000_000;
  const plugin = (d: SourceDescriptor): SourcePlugin => ({
    ...d,
    probe: async (cfg) => { probes.push({ plugin: d.id, cfg }); const r = typeof probeResult === 'function' ? probeResult() : probeResult; return r.ok ? { ...r, cfg } : r; },
    open: () => { throw new Error('not used'); },
  });
  const deps: SourceDeps = {
    descriptors: [m3uD, xtreamD, stalkerD] as SourceDescriptor[],
    loadPlugin: async (id) => plugin([m3uD, xtreamD, stalkerD].find((d) => d.id === id) as SourceDescriptor),
    target: { id: 'web', liveFormats: ['m3u8', 'ts'], canSetForbiddenHeaders: false, corsApplies: true, deviceClass: 'desktop', ...target },
    http: createHttpRouter({ fetch: () => Promise.reject(new Error('no network in this test')), canSetForbiddenHeaders: false, corsApplies: true }),
    secrets, log: { debug() {}, info() {}, warn() {}, error() {} }, now: () => now, newId: () => 'src_test00000001',
  };
  return { deps, store, probes, advance: (ms: number) => { now += ms; }, now: () => now };
}

const noSecretsIn = (o: unknown): void => {
  const json = JSON.stringify(o);
  expect(json).not.toContain('p@ss/1');
  expect(json).not.toContain('p%40ss%2F1');
  expect(json).not.toContain('"u1"');
};

describe('addSource: §3 probe-outcome table', () => {
  it('auth ok + active → typed Xtream record with the M3U fallback; secrets only in deps.secrets', async () => {
    const s = setup({ ok: true, cfg: {}, account: { status: 'Active', maxConnections: 3 } });
    const r = await addSource({ text: GET_PHP }, s.deps);
    expect(r.status).toBe('added');
    if (r.status !== 'added') return;
    expect(r.upgraded).toBe(true);
    expect(r.record).toMatchObject({ id: 'src_test00000001', plugin: 'xtream', cfg: { base: H }, mode: 'primary', fallback: { plugin: 'm3u', inputKey: 'source:src_test00000001:fallback' } });
    noSecretsIn(r.record);
    expect(JSON.parse(s.store.get('source:src_test00000001')!)).toEqual({ user: 'u1', pass: 'p@ss/1' });
    expect(JSON.parse(s.store.get('source:src_test00000001:fallback')!).text).toContain('get.php');
    expect(s.probes).toHaveLength(1);
  });

  it.each(['Expired', 'Banned', 'Disabled'])('auth ok + %s → account-inactive, record kept, no sync', async (status) => {
    const s = setup({ ok: true, cfg: {}, account: { status, expiresAt: 1_700_000_000 } });
    const r = await addSource({ text: GET_PHP }, s.deps);
    expect(r).toMatchObject({ status: 'account-inactive', account: { status }, record: { plugin: 'xtream' } });
  });

  it('auth 0 → auth-rejected with the M3U input to keep', async () => {
    const s = setup({ ok: false, reason: 'auth-rejected' });
    const r = await addSource({ text: GET_PHP }, s.deps);
    expect(r.status).toBe('auth-rejected');
    if (r.status === 'auth-rejected') expect(r.keepAsM3u?.text).toContain('get.php');
    expect(s.store.size).toBe(0);
  });

  it.each(['network', 'timeout', 'not-this-protocol', 'cors'] as const)('%s → plain M3U with upgrade.nextProbeAt = now + 24 h', async (reason) => {
    const s = setup({ ok: false, reason });
    const r = await addSource({ text: GET_PHP }, s.deps);
    expect(r.status).toBe('kept-m3u');
    if (r.status !== 'kept-m3u') return;
    expect(r.reason).toBe(reason);
    expect(r.record).toMatchObject({ plugin: 'm3u', cfg: {}, upgrade: { plugin: 'xtream', nextProbeAt: s.now() + REPROBE_INTERVAL_MS } });
    expect(r.nextProbeAt).toBe(s.now() + 24 * 3600 * 1000);
    noSecretsIn(r.record);
    expect(JSON.parse(s.store.get('source:src_test00000001')!).url).toContain('get.php');
  });

  it('a thrown probe error counts as network', async () => {
    const s = setup(() => { throw new Error('boom'); });
    expect((await addSource({ text: GET_PHP }, s.deps)).status).toBe('kept-m3u');
  });

  it('Stalker claim → no xtream request; web → unavailable, native → stalker probe', async () => {
    const s = setup({ ok: true, cfg: {} });
    const r = await addSource({ text: STALKER }, s.deps);
    expect(r).toMatchObject({ status: 'unavailable', detection: { descriptor: { id: 'stalker' }, reason: 'transport-unsupported' } });
    expect(s.probes).toHaveLength(0);
    const n = setup({ ok: true, cfg: {} }, { id: 'android', canSetForbiddenHeaders: true, corsApplies: false });
    await addSource({ text: STALKER }, n.deps);
    expect(n.probes.map((p) => p.plugin)).toEqual(['stalker']);
  });

  it('device-rejected and moved → failed, no record; only moved has an origin', async () => {
    for (const probe of [{ ok: false, reason: 'device-rejected' }, { ok: false, reason: 'moved', origin: 'https://new.example.test' }] as const) {
      const s = setup(probe, { id: 'android', canSetForbiddenHeaders: true, corsApplies: false });
      const r = await addSource({ text: STALKER }, s.deps);
      expect(r).toMatchObject({ status: 'failed', reason: probe.reason });
      expect((r as { origin?: string }).origin).toBe('origin' in probe ? probe.origin : undefined);
      expect(s.store.size).toBe(0);
    }
  });

  it('a router cooldown or caller abort is not a probe outcome: retry-later, no kept-M3U record, nothing scheduled', async () => {
    const s = setup({ ok: true, cfg: {} });
    let status = 403;
    const fetched: string[] = [];
    s.deps.http = createHttpRouter({
      fetch: async (url) => {
        fetched.push(url);
        const body = status === 403 ? 'denied' : '{"user_info":{"auth":1,"status":"Active"}}';
        return { status, ok: status === 200, url, redirected: false, type: 'basic', headers: { get: () => null }, body: null,
          text: async () => body, json: async () => JSON.parse(body), arrayBuffer: async () => new TextEncoder().encode(body).buffer as ArrayBuffer };
      },
      canSetForbiddenHeaders: false, corsApplies: true,
    }, { now: s.now });
    const httpPlugin: SourcePlugin = {
      ...(xtreamD as SourceDescriptor),
      probe: async (cfg, ctx) => {
        const r = await ctx.http.for(H).get(`${H}/player_api.php`, { lane: 'foreground', as: 'text', signal: ctx.signal });
        return r.status === 403 ? { ok: false, reason: 'auth-rejected' } : { ok: true, cfg };
      },
      open: () => { throw new Error('not used'); },
    };
    const base = s.deps.loadPlugin;
    s.deps.loadPlugin = async (id) => (id === 'xtream' ? httpPlugin : base(id));
    // Wrong password: the panel answers 403, the host enters the 300 s auth cooldown.
    expect((await addSource({ text: GET_PHP }, s.deps)).status).toBe('auth-rejected');
    // Corrected password within the cooldown: the probe never reaches the network.
    status = 200;
    const r = await addSource({ text: GET_PHP.replace('p%40ss%2F1', 'fixed') }, s.deps);
    expect(r).toMatchObject({ status: 'retry-later', reason: 'cooldown' });
    if (r.status === 'retry-later') expect(r.retryAt).toBe(s.now() + 300_000);
    expect(fetched).toHaveLength(1);
    expect(s.store.size).toBe(0); // no kept-M3U record, no upgrade scheduled
    // After the cooldown the same input upgrades normally.
    s.advance(300_001);
    expect(await addSource({ text: GET_PHP.replace('p%40ss%2F1', 'fixed') }, s.deps)).toMatchObject({ status: 'added', record: { plugin: 'xtream' } });
    // A caller abort is reported the same way.
    const ac = new AbortController();
    ac.abort();
    s.deps.signal = ac.signal;
    expect(await addSource({ text: GET_PHP }, s.deps)).toMatchObject({ status: 'retry-later', reason: 'aborted' });
  });

  it('triplet without fallback: network → failed; no-match', async () => {
    const s = setup({ ok: false, reason: 'network' });
    expect(await addSource({ text: 'panel.example.test u1 p1' }, s.deps)).toMatchObject({ status: 'failed', reason: 'network' });
    expect(await addSource({ text: 'hello' }, s.deps)).toEqual({ status: 'no-match' });
  });
});

describe('runtime fallback: degraded switch keeps the SourceId', () => {
  it('two live-sync failures → degraded; favorite ItemKey resolves in both modes; recover', async () => {
    const s = setup({ ok: true, cfg: {}, account: { status: 'Active' } });
    const added = await addSource({ text: GET_PHP }, s.deps);
    if (added.status !== 'added') throw new Error('expected added');
    let rec = added.record;
    const favorite = `${rec.id}|live|123`;
    rec = noteLiveSync(rec, { kind: 'failed' }, s.now());
    expect(rec.mode).toBe('primary');
    rec = noteLiveSync(rec, { kind: 'failed' }, s.now());
    expect(rec.mode).toBe('degraded');
    expect(rec.id).toBe(added.record.id);
    const active = await resolveSourceRecord(rec, s.deps);
    expect(active).toMatchObject({ plugin: 'm3u', mode: 'degraded', cfg: {}, reprobeDue: false });
    noSecretsIn(active.cfg);
    expect(await loadActiveCfg(active, s.deps)).toEqual({ url: GET_PHP });
    expect(`${active.record.id}|live|123`).toBe(favorite);
    // Re-probe at most once per 24 h.
    expect((await reprobeSourceRecord(rec, s.deps)).probed).toBe(false);
    s.advance(REPROBE_INTERVAL_MS);
    expect((await resolveSourceRecord(rec, s.deps)).reprobeDue).toBe(true);
    const back = await reprobeSourceRecord(rec, s.deps);
    expect(back.probed).toBe(true);
    expect(back.record).toMatchObject({ id: added.record.id, mode: 'primary', plugin: 'xtream' });
    expect(s.probes[s.probes.length - 1]!.cfg).toEqual({ base: H, user: 'u1', pass: 'p@ss/1' });
    expect((await resolveSourceRecord(back.record, s.deps)).plugin).toBe('xtream');
  });

  it('empty live list after the account check passed → degraded at once; inactive account never triggers it', async () => {
    const s = setup({ ok: true, cfg: {}, account: { status: 'Active' } });
    const added = await addSource({ text: GET_PHP }, s.deps);
    if (added.status !== 'added') throw new Error('expected added');
    expect(noteLiveSync(added.record, { kind: 'ok', rows: 0, accountOk: true }, s.now()).mode).toBe('degraded');
    expect(noteLiveSync(added.record, { kind: 'ok', rows: 0, accountOk: false }, s.now()).mode).toBe('primary');
    let rec = added.record;
    for (let i = 0; i < 5; i++) rec = noteLiveSync(rec, { kind: 'account-inactive' }, s.now());
    expect(rec.mode).toBe('primary');
    rec = noteLiveSync(rec, { kind: 'failed' }, s.now());
    rec = noteLiveSync(rec, { kind: 'ok', rows: 10, accountOk: true }, s.now());
    expect(rec.health?.liveFailures).toBe(0);
  });

  it('kept-M3U upgrade: re-probe once per 24 h, success → Xtream with the M3U fallback and the same SourceId', async () => {
    let outcome: ProbeResult<object> = { ok: false, reason: 'network' };
    let cool = false;
    const s = setup(() => { if (cool) throw new HttpError('cooldown', 'cooling down', { retryAt: s.now() + 60_000 }); return outcome; });
    const kept = await addSource({ text: GET_PHP }, s.deps);
    if (kept.status !== 'kept-m3u') throw new Error('expected kept-m3u');
    expect((await reprobeSourceRecord(kept.record, s.deps)).probed).toBe(false);
    s.advance(REPROBE_INTERVAL_MS);
    // A local cooldown at re-probe time is no attempt: the record is unchanged and the re-probe stays due.
    cool = true;
    const cooled = await reprobeSourceRecord(kept.record, s.deps);
    expect(cooled).toEqual({ record: kept.record, probed: false });
    cool = false;
    const failed = await reprobeSourceRecord(kept.record, s.deps);
    expect(failed.probed).toBe(true);
    expect(failed.record.upgrade?.nextProbeAt).toBe(s.now() + REPROBE_INTERVAL_MS);
    s.advance(REPROBE_INTERVAL_MS);
    outcome = { ok: true, cfg: {}, account: { status: 'Active' } };
    const up = await reprobeSourceRecord(failed.record, s.deps);
    expect(up.record).toMatchObject({ id: kept.record.id, plugin: 'xtream', cfg: { base: H }, mode: 'primary', fallback: { plugin: 'm3u' } });
    expect(up.record.upgrade).toBeUndefined();
    noSecretsIn(up.record);
    await wipeSourceSecrets(up.record, s.deps);
    expect(s.store.size).toBe(0);
  });
});

describe('secret storage', () => {
  /** Records every write and delete in order; a write that is not awaited would end after the next one starts. */
  function opsOf(deps: SourceDeps): string[] {
    const ops: string[] = [];
    const { set, del } = deps.secrets;
    const slow = async (name: string, op: () => Promise<void>): Promise<void> => {
      ops.push(name);
      await new Promise((r) => setTimeout(r, 1));
      await op();
      ops.push('done');
    };
    deps.secrets.set = (k, v) => slow(`set ${k} ${v}`, () => set(k, v));
    deps.secrets.del = (k) => slow(`del ${k}`, () => del(k));
    return ops;
  }
  const KEY = 'source:src_test00000001';
  const SECRET = `set ${KEY} {"user":"u1","pass":"p@ss/1"}`;
  const FALLBACK = `set ${KEY}:fallback ${JSON.stringify({ text: GET_PHP })}`;

  it('loadActiveCfg: a missing or invalid secret leaves the public settings; a stored one overrides them', async () => {
    const s = setup({ ok: true, cfg: {} });
    const active = { cfg: { base: H, user: 'public' }, secretsKey: 'k' };
    expect(await loadActiveCfg(active, s.deps)).toEqual({ base: H, user: 'public' });
    for (const bad of ['', '{"user":', 'null']) {
      s.store.set('k', bad);
      expect(await loadActiveCfg(active, s.deps)).toEqual({ base: H, user: 'public' });
    }
    s.store.set('k', '{"pass":"x","user":"u1"}');
    const cfg = await loadActiveCfg(active, s.deps);
    expect(JSON.stringify(cfg)).toBe(`{"base":"${H}","user":"u1","pass":"x"}`);
    expect(active.cfg).toEqual({ base: H, user: 'public' });
  });

  it('a primary record writes its secret, then the fallback input', async () => {
    const s = setup({ ok: true, cfg: {} });
    const ops = opsOf(s.deps);
    const r = await addSource({ text: GET_PHP }, s.deps);
    expect(ops).toEqual([SECRET, 'done', FALLBACK, 'done']);
    expect('record' in r && JSON.stringify(r.record)).toBe(`{"id":"src_test00000001","plugin":"xtream","label":"Xtream Codes","cfg":{"base":"${H}"},` +
      `"secretsKey":"${KEY}","mode":"primary","addedAt":${s.now()},"fallback":{"plugin":"m3u","inputKey":"${KEY}:fallback"}}`);
  });

  it('a kept M3U writes its secret, :upgrade, then :fallback; a completed upgrade writes its secret before it deletes :upgrade; degraded writes its own key', async () => {
    let outcome: ProbeResult<object> = { ok: false, reason: 'network' };
    const s = setup(() => outcome);
    const ops = opsOf(s.deps);
    const kept = await addSource({ text: GET_PHP }, s.deps);
    if (kept.status !== 'kept-m3u') throw new Error('expected kept-m3u');
    const M3U = `{"url":${JSON.stringify(GET_PHP)}}`;
    expect(ops).toEqual([`set ${KEY} ${M3U}`, 'done', `set ${KEY}:upgrade {"base":"${H}","user":"u1","pass":"p@ss/1"}`, 'done', FALLBACK, 'done']);
    ops.length = 0;
    s.advance(REPROBE_INTERVAL_MS);
    outcome = { ok: true, cfg: {} };
    const up = await reprobeSourceRecord(kept.record, s.deps);
    expect(ops).toEqual([SECRET, 'done', `del ${KEY}:upgrade`, 'done']);
    expect(JSON.stringify(up.record)).toBe(`{"id":"src_test00000001","plugin":"xtream","label":"M3U playlist","cfg":{"base":"${H}"},` +
      `"secretsKey":"${KEY}","mode":"primary","addedAt":${kept.record.addedAt},"fallback":{"plugin":"m3u","inputKey":"${KEY}:fallback"}}`);
    ops.length = 0;
    await resolveSourceRecord({ ...up.record, mode: 'degraded' }, s.deps);
    expect(ops).toEqual([`set ${KEY}:degraded ${M3U}`, 'done']);
  });
});
