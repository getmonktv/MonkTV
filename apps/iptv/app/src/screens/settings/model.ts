// Pure view-model of the add-source flow and the Settings rows (no React, no I/O), so every rule is unit-tested:
// descriptor-driven form generation (DESIGN §2.3, §5.15), the live detection preview (pure detectInput), and the
// message for every DESIGN §3 probe outcome. Provider hosts and credentials never appear in any string built here.
import { detectInput, prepareInput } from '@tuo/source-core';
import type {
  AccountInfo, AddSourceResult, BuildTarget, DetectResult, SettingField, SourceDescriptor, SourceInput, SyncStatus,
} from '../../contracts';
import { fieldLabel } from './strings';
import { fmt } from '../text';
import type { SettingsStrings } from './strings';

// ── form generation ───────────────────────────────────────────────────────

export interface FieldModel {
  key: string;
  kind: SettingField['kind'];
  label: string;
  required: boolean;
  /** Rendered as a masked input; the value is never shown back after save. */
  secret: boolean;
  options?: readonly string[];
  /** Field cannot be used in this build; `reason` says why and `note` is shown next to the disabled field (none for
   *  plugin-unavailable: the form says it once). */
  disabled: boolean;
  reason?: 'native-only' | 'headers-unsupported' | 'file-unsupported' | 'plugin-unavailable';
  note?: string;
  validate?: (v: string) => string | null;
}

/** Short name of a source type. */
export function sourceLabel(d: Pick<SourceDescriptor, 'id' | 'label'>): string { return d.id === 'xtream' ? 'Xtream' : d.label; }

/** Why a descriptor cannot run in this build, or undefined when it can. */
export function unavailableReason(d: SourceDescriptor, target: BuildTarget): 'transport-unsupported' | undefined {
  return d.capabilities.needs.forbiddenHeaders && !target.canSetForbiddenHeaders ? 'transport-unsupported' : undefined;
}

function fieldModel(f: SettingField, target: BuildTarget, s: SettingsStrings, pluginBlocked: boolean): FieldModel {
  const reason: FieldModel['reason'] = pluginBlocked ? 'plugin-unavailable'
    : f.nativeOnly && !target.canSetForbiddenHeaders ? (f.key === 'userAgent' ? 'headers-unsupported' : 'native-only')
    : f.kind === 'file' ? 'file-unsupported' : undefined;
  const note = reason === 'headers-unsupported' ? s.uaUnsupported : reason === 'native-only' ? s.nativeOnly
    : reason === 'file-unsupported' ? s.fileNotHere : undefined;
  return {
    key: f.key, kind: f.kind, label: fieldLabel(s, f.key, f.label), required: !!f.required, secret: f.kind === 'secret',
    options: f.options, validate: f.validate && f.validate.bind(f), disabled: reason !== undefined, reason, note,
  };
}

/** The add-source fields of a descriptor (`form`), in descriptor order. */
export function formFields(d: SourceDescriptor, target: BuildTarget, s: SettingsStrings): FieldModel[] {
  const blocked = unavailableReason(d, target) !== undefined;
  return d.form.map((f) => fieldModel(f, target, s, blocked));
}

/** Values of the per-source "Connection limit on this device" (PlaybackController.effectiveLimit reads them). */
export const CONNECTION_LIMIT_OPTIONS: readonly string[] = ['auto', '1', '2', '3', 'unlimited'];

/** The per-source settings fields of a descriptor (`settings`), plus the app's connection limit (every source kind). */
export function settingsFields(d: SourceDescriptor, target: BuildTarget, s: SettingsStrings): FieldModel[] {
  const out = (d.settings || []).map((f) => fieldModel(f, target, s, false));
  out.push(fieldModel({ key: 'connectionLimit', kind: 'select', label: s.field_connectionLimit, options: CONNECTION_LIMIT_OPTIONS }, target, s, false));
  return out;
}

/** The provider allowance line under the connection limit (max_connections, shown apart from this device's limit). */
export function allowanceLine(a: AccountView | undefined, s: SettingsStrings): string {
  return a && typeof a.maxConnections === 'number' && a.maxConnections > 0 ? fmt(s.providerAllowance, { max: a.maxConnections }) : s.providerAllowanceUnknown;
}

/** Validation errors of filled form values (required + descriptor validators), keyed by field. */
export function validateForm(fields: readonly FieldModel[], values: Readonly<Record<string, string>>, s: SettingsStrings): Record<string, string> {
  const out: Record<string, string> = {};
  for (const f of fields) {
    if (f.disabled) continue;
    const v = (values[f.key] || '').trim();
    if (!v) { if (f.required) out[f.key] = fmt(s.required, { field: f.label }); continue; }
    const e = f.validate ? f.validate(v) : null;
    if (e) out[f.key] = e;
  }
  return out;
}

/**
 * SourceInput of a descriptor form: every non-empty value goes to `fields` (source-core prepareInput reads
 * url/server/host/base + user/username + pass/password from there), and the first URL field also goes to `text`, which
 * is where Stalker's detect reads the portal and where M3U's detect reads a get.php URL (so a get.php link typed into
 * the M3U form still takes the §3 upgrade path).
 */
export function formInput(d: SourceDescriptor, values: Readonly<Record<string, string>>): SourceInput {
  const fields: Record<string, string> = {};
  let text: string | undefined;
  for (const f of d.form) {
    // A password may start or end with a space.
    const raw = values[f.key] || '', v = raw.trim();
    if (!v) continue;
    fields[f.key] = f.kind === 'secret' ? raw : v;
    if (text === undefined && f.kind === 'url' && !hasTriplet(d, values)) text = v;
  }
  const input: SourceInput = { fields };
  if (text !== undefined) input.text = text;
  return input;
}

function hasTriplet(d: SourceDescriptor, values: Readonly<Record<string, string>>): boolean {
  // A form with user + pass fields (Xtream) is a triplet: the server URL must not also be offered as a bare URL text,
  // or M3U's detect would claim "any http(s) URL" for it.
  const keys = d.form.map((f) => f.key);
  return (keys.indexOf('user') >= 0 || keys.indexOf('username') >= 0) && !!(values.user || values.username);
}

// ── detection preview ─────────────────────────────────────────────────────

export interface Preview {
  available: boolean;
  text: string;
  /** The best candidate. */
  result: DetectResult;
}

function viaOf(input: SourceInput, plugin: string, s: SettingsStrings): string {
  const raw = input.text || '';
  if (/^﻿?\s*#EXTM3U/.test(raw.slice(0, 64))) return s.viaPlaylistText;
  const p = prepareInput(input);
  if (p.triplet) return s.viaFields;
  const path = p.url ? p.url.path.toLowerCase() : '';
  if (/\/get\.php$/.test(path)) return s.viaGetPhp;
  if (/\/player_api\.php$/.test(path)) return s.viaPlayerApi;
  if (/\/xmltv\.php$/.test(path)) return s.viaXmltv;
  if (plugin === 'stalker') return s.viaPortal;
  if (plugin === 'xtream' && /\/(live|movie|series)\//.test(path)) return s.viaStreamUrl;
  if (plugin === 'm3u' && /\.m3u8?$/.test(path)) return s.viaPlaylistUrl;
  return s.viaLink;
}

/** Live preview while the user types: pure, no network (DESIGN §2.3 `detect`). Undefined = nothing recognised yet. */
export function detectPreview(input: SourceInput, descriptors: readonly SourceDescriptor[], target: BuildTarget, s: SettingsStrings): Preview | undefined {
  if (!(input.text && input.text.trim()) && !(input.fields && Object.keys(input.fields).length)) return undefined;
  const best = detectInput(input, descriptors, target)[0];
  if (!best) return undefined;
  const via = viaOf(input, best.descriptor.id, s);
  const text = fmt(best.available ? s.recognized : s.recognizedUnavailable, { plugin: sourceLabel(best.descriptor), via });
  return { available: best.available, text, result: best };
}

// ── dates ─────────────────────────────────────────────────────────────────

const dateFmts = new Map<string, Intl.DateTimeFormat>();
/** One cached Intl.DateTimeFormat per locale and style (DESIGN §2.5: never one per call). */
function dtf(locale: string, style: 'date' | 'time'): Intl.DateTimeFormat {
  const k = `${locale}|${style}`;
  let f = dateFmts.get(k);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, style === 'date' ? { year: 'numeric', month: 'long', day: 'numeric' } : { hour: '2-digit', minute: '2-digit' });
    dateFmts.set(k, f);
  }
  return f;
}
/** AccountInfo.expiresAt is epoch seconds (Xtream exp_date) or ms; values below 1e12 are treated as seconds. */
export function toMs(t: number): number { return t < 1e12 ? t * 1000 : t; }
export function formatDate(t: number, locale: string): string { return dtf(locale, 'date').format(new Date(toMs(t))); }
export function formatTime(t: number, locale: string): string { return dtf(locale, 'time').format(new Date(toMs(t))); }

// ── account ───────────────────────────────────────────────────────────────

export function statusLabel(status: string | undefined, s: SettingsStrings): string {
  const k = (status || '').trim().toLowerCase();
  switch (k) {
    case 'active': return s.statusActive;
    case 'expired': return s.statusExpired;
    case 'banned': return s.statusBanned;
    case 'disabled': return s.statusDisabled;
    case 'inactive': return s.statusInactive;
    default: return k || s.statusInactive;
  }
}

/** Public account facts kept for the Settings row (no credentials). */
export interface AccountView { status?: string; expiresAt?: number; maxConnections?: number; activeConnections?: number }
export function publicAccount(a: AccountInfo | undefined): AccountView | undefined {
  if (!a) return undefined;
  const { status, expiresAt, maxConnections, activeConnections } = a; // never spread: an account may hold more
  return { status, expiresAt, maxConnections, activeConnections };
}

export function accountLines(a: AccountView | undefined, s: SettingsStrings, locale: string): string[] {
  if (!a || a.status === undefined && a.expiresAt === undefined && a.maxConnections === undefined) return [s.accountUnknown];
  const out = [fmt(s.accountStatus, { status: statusLabel(a.status || 'active', s) })];
  if (a.expiresAt) out.push(fmt(s.accountExpires, { date: formatDate(a.expiresAt, locale) }));
  if (a.maxConnections !== undefined) out.push(fmt(s.accountConnections, { active: a.activeConnections ?? 0, max: a.maxConnections }));
  return out;
}

// ── §3 outcomes ───────────────────────────────────────────────────────────

export type OutcomeAction = 'done' | 'keep-m3u' | 'retry';
export interface OutcomeView {
  tone: 'success' | 'warning' | 'error';
  /** Stable id of the outcome, for tests and e2e. */
  id: string;
  lines: string[];
  actions: OutcomeAction[];
}

type FailReason = Extract<AddSourceResult, { status: 'failed' }>['reason'];
function reasonLines(r: FailReason, s: SettingsStrings, origin?: string): string[] {
  switch (r) {
    case 'cors': return [s.outCors, s.outCorsFix];
    case 'mixed-content': return [s.outMixed, s.outMixedFix];
    case 'timeout': return [s.outTimeout];
    case 'not-this-protocol': return [s.outNotProtocol];
    case 'transport-unsupported': return [s.outTransport, s.needsNativeApp];
    case 'auth-rejected': return [s.outAuthRejected];
    case 'account-inactive': return [fmt(s.outAccountInactive, { status: s.statusInactive })];
    case 'device-rejected': return [s.outDeviceRejected];
    case 'moved': return [fmt(s.outMoved, { origin: origin ?? '—' })];
    default: return [s.outNetwork];
  }
}

/** The message and the actions for one AddSourceResult (DESIGN §3 table, §5.10 network messages). */
export function outcomeView(r: AddSourceResult, s: SettingsStrings, locale: string, now: number = Date.now()): OutcomeView {
  switch (r.status) {
    case 'added':
      return r.upgraded
        ? { tone: 'success', id: 'upgraded', lines: [s.outUpgraded], actions: ['done'] }
        : { tone: 'success', id: 'added', lines: [fmt(s.outAdded, { label: sourceLabel(r.detection.descriptor) })], actions: ['done'] };
    case 'account-inactive': {
      const a = r.account;
      const lines = [fmt(s.outAccountInactive, { status: statusLabel(a.status, s) })];
      if (a.expiresAt) lines.push(fmt(toMs(a.expiresAt) <= now ? s.outExpiredOn : s.outExpiresOn, { date: formatDate(a.expiresAt, locale) }));
      lines.push(s.outNoList);
      return { tone: 'error', id: 'account-inactive', lines, actions: ['done'] };
    }
    case 'auth-rejected':
      return r.keepAsM3u
        ? { tone: 'error', id: 'auth-rejected', lines: [s.outAuthRejected, s.outKeepM3uNote], actions: ['keep-m3u', 'retry'] }
        : { tone: 'error', id: 'auth-rejected', lines: [s.outAuthRejected], actions: ['retry'] };
    case 'kept-m3u': {
      const lines = [s.outKeptM3u, fmt(s.outReprobe, { date: formatDate(r.nextProbeAt, locale) })];
      if (r.reason === 'cors') lines.push(s.outCors, s.outCorsFix);
      if (r.reason === 'mixed-content') lines.push(s.outMixed, s.outMixedFix);
      return { tone: 'warning', id: `kept-m3u${r.reason === 'cors' || r.reason === 'mixed-content' ? `:${r.reason}` : ''}`, lines, actions: ['done'] };
    }
    case 'unavailable':
      return {
        tone: 'error', id: 'unavailable',
        lines: r.detection.reason === 'plugin-not-in-build' ? [s.notInBuild] : [fmt(s.outUnavailable, { plugin: sourceLabel(r.detection.descriptor) }), s.needsNativeApp],
        actions: ['retry'],
      };
    case 'failed':
      return { tone: 'error', id: `failed:${r.reason}`, lines: [s.outFailed, ...reasonLines(r.reason, s, r.origin)], actions: ['retry'] };
    case 'retry-later':
      return r.reason === 'aborted'
        ? { tone: 'warning', id: 'aborted', lines: [s.outAborted], actions: ['retry'] }
        : { tone: 'warning', id: 'retry-later', lines: [fmt(s.outRetryLater, { date: r.retryAt ? `${formatDate(r.retryAt, locale)} ${formatTime(r.retryAt, locale)}` : '—' })], actions: ['retry'] };
    case 'no-match':
    default:
      return { tone: 'error', id: 'no-match', lines: [s.outNoMatch], actions: ['retry'] };
  }
}

/** "Catalog too large for this device (N of M shown)" lines from a SyncStatus (§2.8), one per capped kind. */
export function partialLines(st: SyncStatus | undefined, s: SettingsStrings): string[] {
  if (!st || !st.partial) return [];
  const out: string[] = [];
  const names: Record<string, string> = { live: s.kindLive, movie: s.kindMovie, series: s.kindSeries };
  for (const k of ['live', 'movie', 'series'] as const) {
    const p = st.partial[k];
    if (p) out.push(`${names[k]}: ${fmt(s.outPartial, { shown: p.cap, total: p.seen })}`);
  }
  return out;
}

/** Secret values a detection carries (e.g. Xtream user/pass parsed out of a pasted get.php link). */
export function secretsOfDetection(r: DetectResult | undefined): string[] {
  if (!r) return [];
  const cfg = r.detection.cfg as Record<string, unknown>;
  const out: string[] = [];
  for (const k of r.descriptor.secrets as readonly string[]) { const v = cfg[k]; if (typeof v === 'string' && v) out.push(v); }
  return out;
}

/** Secret values typed into a form (descriptor `secrets` + every secret-kind field + a pasted link). */
export function secretValuesOf(d: SourceDescriptor | undefined, values: Readonly<Record<string, string>>, pasted: string): string[] {
  const out: string[] = [];
  if (pasted.trim()) out.push(pasted.trim());
  if (d) {
    for (const f of d.form) {
      const v = (values[f.key] || '').trim();
      if (v && (f.kind === 'secret' || (d.secrets as readonly string[]).indexOf(f.key) >= 0)) out.push(v);
    }
  }
  return out;
}

/**
 * Input that re-submits an auth-rejected get.php as a plain M3U (DESIGN §3 "keep it as M3U anyway"). The URL goes in
 * `fields.url` only: the m3u descriptor reads that field, while the xtream and stalker descriptors detect from `text`,
 * so the resubmission cannot take the Xtream path again.
 */
export function keepAsM3uInput(r: Extract<AddSourceResult, { status: 'auth-rejected' }>): SourceInput | undefined {
  const k = r.keepAsM3u;
  if (!k) return undefined;
  const url = (k.text || (k.fields && k.fields.url) || '').trim();
  return url ? { fields: { url } } : undefined;
}
