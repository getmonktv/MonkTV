// SourceRecord orchestration (DESIGN §2.3, §3): the only place that knows about upgrades and fallbacks. No plugin
// knows another: detect → best candidate → its single probe → a typed record. Secrets always go through deps.secrets.
//
// Credential-record layout (all values JSON):
//   `<secretsKey>`           secret cfg fields of record.plugin (descriptor.secrets)
//   `<secretsKey>:fallback`  the original input (SourceInput) = record.fallback.inputKey
//   `<secretsKey>:upgrade`   full cfg of the upgrade candidate of a kept-M3U record
//   `<secretsKey>:degraded`  secret cfg fields of the fallback plugin while degraded
import { detectInput } from './detect';
import { isHttpError } from './http';
import type {
  AbortSignalLike, AccountInfo, ActiveSource, AddSourceResult, DetectResult, ProbeResult, SourceContext, SourceDeps,
  SourceDescriptor, SourceInput, SourceRecord,
} from './types';

export const REPROBE_INTERVAL_MS = 24 * 3600 * 1000;
const with_ = (rec: SourceRecord, patch: Partial<SourceRecord>): SourceRecord => Object.assign({}, rec, patch);
const INACTIVE = /^(expired|banned|disabled|inactive)$/i;
type FailReason = Extract<ProbeResult<object>, { ok: false }>['reason'];

const NEVER: AbortSignalLike = { aborted: false, addEventListener() { /* never fires */ }, removeEventListener() { /* noop */ } };

/** 'src_' + 12 base36 chars; never derived from credentials. */
export function newSourceId(): string {
  let s = '';
  while (s.length < 12) s += Math.floor(Math.random() * 36).toString(36);
  return `src_${s}`;
}

export function isInactiveStatus(status: string | undefined): boolean {
  return !!status && INACTIVE.test(status.trim());
}

/** Splits a cfg into its public part and the descriptor's secret fields. */
export function splitCfg(cfg: object, secretKeys: readonly string[]): { pub: Record<string, unknown>; sec: Record<string, unknown> } {
  const pub: Record<string, unknown> = {}, sec: Record<string, unknown> = {};
  for (const k of Object.keys(cfg)) {
    const v = (cfg as Record<string, unknown>)[k];
    if (secretKeys.indexOf(k) >= 0) sec[k] = v; else pub[k] = v;
  }
  return { pub, sec };
}

function ctxOf(deps: SourceDeps): SourceContext {
  return { http: deps.http, signal: deps.signal ?? NEVER, log: deps.log, target: deps.target, now: () => deps.now() };
}

/** The probe did not reach the provider (router cooldown, caller abort): not a §3 outcome, never recorded. */
interface LocalOutcome { ok: false; local: true; reason: 'cooldown' | 'aborted'; retryAt?: number }

async function probeOnce(id: string, cfg: object, deps: SourceDeps): Promise<ProbeResult<object> | LocalOutcome> {
  try {
    const plugin = await deps.loadPlugin(id);
    return await plugin.probe(cfg, ctxOf(deps));
  } catch (e) {
    if (isHttpError(e) && (e.kind === 'cooldown' || e.kind === 'aborted')) {
      const out: LocalOutcome = { ok: false, local: true, reason: e.kind };
      if (e.retryAt !== undefined) out.retryAt = e.retryAt;
      return out;
    }
    const reason: FailReason = isHttpError(e)
      ? (e.kind === 'cors' ? 'cors' : e.kind === 'timeout' ? 'timeout' : e.kind === 'mixed-content' ? 'mixed-content' : e.kind === 'parse' ? 'not-this-protocol' : 'network')
      : 'network';
    return { ok: false, reason };
  }
}

function descriptorOf(deps: SourceDeps, id: string): SourceDescriptor | undefined {
  for (const d of deps.descriptors) if (d.id === id) return d;
  return undefined;
}

/** Best other plugin that recognises the fallback input (pure detect; usually m3u for a get.php). */
function pickFallback(input: SourceInput, primary: string, deps: SourceDeps): DetectResult | undefined {
  for (const r of detectInput(input, deps.descriptors, deps.target)) if (r.descriptor.id !== primary && r.available) return r;
  return undefined;
}

async function storeSecrets(deps: SourceDeps, key: string, sec: Record<string, unknown>): Promise<void> {
  await deps.secrets.set(key, JSON.stringify(sec));
}

async function readJson<T>(deps: SourceDeps, key: string): Promise<T | undefined> {
  const raw = await deps.secrets.get(key);
  if (raw === undefined) return undefined;
  try { return JSON.parse(raw) as T; } catch (_e) { return undefined; }
}

function labelOf(input: SourceInput, d: SourceDescriptor): string {
  const l = input.fields && input.fields.label;
  return l && l.trim() ? l.trim() : d.label;
}

/** detect → probe → record, per the DESIGN §3 probe-outcome table. Makes at most one probe request. */
export async function addSource(input: SourceInput, deps: SourceDeps): Promise<AddSourceResult> {
  const results = detectInput(input, deps.descriptors, deps.target, deps.inBuild ? { inBuild: deps.inBuild } : {});
  const best = results[0];
  if (!best) return { status: 'no-match' };
  if (!best.available) return { status: 'unavailable', detection: best };
  const d = best.descriptor;
  const fbInput = best.detection.fallback;
  const fb = fbInput ? pickFallback(fbInput, d.id, deps) : undefined;
  const probe = await probeOnce(d.id, best.detection.cfg, deps);
  const now = deps.now();
  const id = (deps.newId ?? newSourceId)();
  const secretsKey = `source:${id}`;
  const fallbackKey = `${secretsKey}:fallback`;

  const primaryRecord = async (cfg: object): Promise<SourceRecord> => {
    const { pub, sec } = splitCfg(cfg, d.secrets);
    await storeSecrets(deps, secretsKey, sec);
    const rec: SourceRecord = { id, plugin: d.id, label: labelOf(input, d), cfg: pub, secretsKey, mode: 'primary', addedAt: now };
    if (fb && fbInput) {
      await deps.secrets.set(fallbackKey, JSON.stringify(fbInput));
      rec.fallback = { plugin: fb.descriptor.id, inputKey: fallbackKey };
    }
    return rec;
  };

  if (probe.ok) {
    const record = await primaryRecord(probe.cfg);
    const account = probe.account;
    if (account && isInactiveStatus(account.status)) return { status: 'account-inactive', record, detection: best, account };
    const out: AddSourceResult = { status: 'added', record, detection: best, upgraded: !!record.fallback };
    if (account) out.account = account;
    return out;
  }
  if ('local' in probe) {
    const out: AddSourceResult = { status: 'retry-later', detection: best, reason: probe.reason };
    if (probe.retryAt !== undefined) out.retryAt = probe.retryAt;
    return out;
  }
  switch (probe.reason) {
    case 'account-inactive': {
      const record = await primaryRecord(best.detection.cfg);
      const account: AccountInfo = { status: 'inactive' };
      return { status: 'account-inactive', record, detection: best, account };
    }
    case 'auth-rejected': {
      const out: AddSourceResult = { status: 'auth-rejected', detection: best };
      if (fbInput) out.keepAsM3u = fbInput;
      return out;
    }
    case 'network': case 'timeout': case 'not-this-protocol': case 'cors': case 'mixed-content': {
      if (!fb || !fbInput) return { status: 'failed', detection: best, reason: probe.reason };
      // Plain M3U with a scheduled re-probe (OwnTV SourceImporter.kt:253-287). No further request now.
      const fd = fb.descriptor;
      const { pub, sec } = splitCfg(fb.detection.cfg, fd.secrets);
      await storeSecrets(deps, secretsKey, sec);
      await deps.secrets.set(`${secretsKey}:upgrade`, JSON.stringify(best.detection.cfg));
      await deps.secrets.set(fallbackKey, JSON.stringify(fbInput));
      const nextProbeAt = now + REPROBE_INTERVAL_MS;
      const record: SourceRecord = {
        id, plugin: fd.id, label: labelOf(input, fd), cfg: pub, secretsKey, mode: 'primary', addedAt: now,
        upgrade: { plugin: d.id, nextProbeAt },
      };
      return { status: 'kept-m3u', record, detection: best, reason: probe.reason, nextProbeAt };
    }
    default:
      return { status: 'failed', detection: best, reason: probe.reason };
  }
}

/** Picks primary or degraded for this session; never makes a request. */
export async function resolveSourceRecord(rec: SourceRecord, deps: SourceDeps): Promise<ActiveSource> {
  const now = deps.now();
  const reprobeDue = rec.upgrade ? now >= rec.upgrade.nextProbeAt
    : rec.mode === 'degraded' && !!rec.health && rec.health.nextProbeAt !== undefined && now >= rec.health.nextProbeAt;
  if (rec.mode === 'degraded' && rec.fallback) {
    const d = descriptorOf(deps, rec.fallback.plugin);
    const input = await readJson<SourceInput>(deps, rec.fallback.inputKey);
    let detection = null;
    if (d && input) { try { detection = d.detect(input); } catch (_e) { detection = null; } }
    if (d && detection) {
      const { pub, sec } = splitCfg(detection.cfg, d.secrets);
      const key = `${rec.secretsKey}:degraded`;
      await storeSecrets(deps, key, sec);
      return { record: rec, plugin: d.id, mode: 'degraded', cfg: pub, secretsKey: key, reprobeDue };
    }
  }
  return { record: rec, plugin: rec.plugin, mode: 'primary', cfg: rec.cfg, secretsKey: rec.secretsKey, reprobeDue };
}

/** Public cfg + the secret fields from the credential record: what the plugin's probe/open/resolver need. */
export async function loadActiveCfg(active: Pick<ActiveSource, 'cfg' | 'secretsKey'>, deps: Pick<SourceDeps, 'secrets'>): Promise<object> {
  const raw = await deps.secrets.get(active.secretsKey);
  let sec: Record<string, unknown> = {};
  if (raw !== undefined) { try { sec = JSON.parse(raw) as Record<string, unknown>; } catch (_e) { sec = {}; } }
  return Object.assign({}, active.cfg, sec);
}

export type LiveSyncOutcome =
  | { kind: 'ok'; rows: number; /** account()/probe status was checked and active before this sync */ accountOk: boolean }
  | { kind: 'failed' }
  | { kind: 'account-inactive' };

/**
 * Runtime fallback (ARVIO IR:5328-5359): in primary mode with a fallback, two consecutive live-sync failures, or an
 * empty live list after the account check passed, switch to mode 'degraded' (same SourceId, same rids). An inactive
 * account never triggers it. Pure: returns the updated record.
 */
export function noteLiveSync(rec: SourceRecord, outcome: LiveSyncOutcome, now: number): SourceRecord {
  if (!rec.fallback || rec.mode === 'degraded' || outcome.kind === 'account-inactive') return rec;
  const failures = rec.health ? rec.health.liveFailures : 0;
  const degrade = (): SourceRecord => with_(rec, { mode: 'degraded', health: { liveFailures: 0, degradedAt: now, nextProbeAt: now + REPROBE_INTERVAL_MS } });
  if (outcome.kind === 'failed') {
    if (failures + 1 >= 2) return degrade();
    return with_(rec, { health: { liveFailures: failures + 1 } });
  }
  if (outcome.rows === 0 && outcome.accountOk) return degrade();
  if (outcome.rows > 0 && failures) return with_(rec, { health: { liveFailures: 0 } });
  return rec;
}

export interface ReprobeResult { record: SourceRecord; probed: boolean; result?: ProbeResult<object> }

/**
 * One re-probe when due (≤ 1 per 24 h): a kept-M3U record tries its upgrade plugin (success → typed record with the M3U
 * as fallback, same SourceId); a degraded record tries its primary (success → mode 'primary'). Not due: no request.
 */
export async function reprobeSourceRecord(rec: SourceRecord, deps: SourceDeps): Promise<ReprobeResult> {
  const now = deps.now();
  if (rec.upgrade) {
    if (now < rec.upgrade.nextProbeAt) return { record: rec, probed: false };
    const cfg = await readJson<object>(deps, `${rec.secretsKey}:upgrade`);
    const d = descriptorOf(deps, rec.upgrade.plugin);
    if (!cfg || !d) return { record: with_(rec, { upgrade: { plugin: rec.upgrade.plugin, nextProbeAt: now + REPROBE_INTERVAL_MS } }), probed: false };
    const result = await probeOnce(d.id, cfg, deps);
    if ('local' in result) return { record: rec, probed: false }; // cooldown/abort: try again on the next refresh
    if (result.ok && !(result.account && isInactiveStatus(result.account.status))) {
      const { pub, sec } = splitCfg(result.cfg, d.secrets);
      await storeSecrets(deps, rec.secretsKey, sec);
      await deps.secrets.del(`${rec.secretsKey}:upgrade`);
      const next: SourceRecord = { id: rec.id, plugin: d.id, label: rec.label, cfg: pub, secretsKey: rec.secretsKey, mode: 'primary', addedAt: rec.addedAt,
        fallback: { plugin: rec.plugin, inputKey: `${rec.secretsKey}:fallback` } };
      return { record: next, probed: true, result };
    }
    return { record: with_(rec, { upgrade: { plugin: rec.upgrade.plugin, nextProbeAt: now + REPROBE_INTERVAL_MS } }), probed: true, result };
  }
  if (rec.mode === 'degraded') {
    const due = !rec.health || rec.health.nextProbeAt === undefined || now >= rec.health.nextProbeAt;
    if (!due) return { record: rec, probed: false };
    const cfg = await loadActiveCfg({ cfg: rec.cfg, secretsKey: rec.secretsKey }, deps);
    const result = await probeOnce(rec.plugin, cfg, deps);
    if ('local' in result) return { record: rec, probed: false };
    if (result.ok && !(result.account && isInactiveStatus(result.account.status))) {
      return { record: with_(rec, { mode: 'primary', health: { liveFailures: 0 } }), probed: true, result };
    }
    const health = { liveFailures: 0, nextProbeAt: now + REPROBE_INTERVAL_MS } as NonNullable<SourceRecord['health']>;
    if (rec.health && rec.health.degradedAt !== undefined) health.degradedAt = rec.health.degradedAt;
    return { record: with_(rec, { health }), probed: true, result };
  }
  return { record: rec, probed: false };
}

/** Removes every credential-record entry of a source (on source removal). */
export async function wipeSourceSecrets(rec: SourceRecord, deps: Pick<SourceDeps, 'secrets'>): Promise<void> {
  for (const k of [rec.secretsKey, `${rec.secretsKey}:fallback`, `${rec.secretsKey}:upgrade`, `${rec.secretsKey}:degraded`]) await deps.secrets.del(k);
}
