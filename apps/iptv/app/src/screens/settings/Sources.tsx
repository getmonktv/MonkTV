// Settings → Sources (DESIGN §5.3 MUST): list with add/remove/refresh, active source, mode banner, account status,
// expiry, connections, "catalog too large" and per-source settings generated from the descriptor's `settings`.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { SourceRecord, SyncStatus } from '../../contracts';
import { useServices } from '../../services';
import { AddSource } from './AddSource';
import { Button, Choice, FocusGroup, Heading, Para, TextField, Toggle, styles } from './controls';
import { accountLines, allowanceLine, formatDate, partialLines, settingsFields } from './model';
import type { AccountView } from './model';
import { PREF, settingsBackendOf, sourceKeys } from './prefs';
import { fmt, strings } from './strings';

function SourceSettings(p: { rec: SourceRecord }) {
  const services = useServices();
  const s = strings[services.locale];
  const backend = settingsBackendOf(services);
  const d = services.plugins.sources.find((x) => x.id === p.rec.plugin);
  const stored = backend.get<Record<string, string>>(PREF.sourceSettings(p.rec.id));
  const [values, setValues] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    const cfg = p.rec.cfg as Record<string, unknown>;
    for (const f of (d && d.settings) || []) {
      const v = stored && stored[f.key] !== undefined ? stored[f.key] : cfg[f.key];
      if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') out[f.key] = String(v);
    }
    return out;
  });
  const [saved, setSaved] = useState(false);
  if (!d) return null;
  const fields = settingsFields(d, services.target, s);
  if (!fields.length) return null;
  const set = (k: string, v: string) => { setSaved(false); setValues((o) => ({ ...o, [k]: v })); };
  const save = async () => {
    const out: Record<string, string> = {};
    for (const f of fields) if (!f.disabled && values[f.key] !== undefined) out[f.key] = values[f.key]!;
    await backend.set(PREF.sourceSettings(p.rec.id), out);
    setSaved(true);
  };
  return (
    <View testID={`source-settings-${p.rec.id}`}>
      <Para tone="dim">{s.sourceSettings}</Para>
      {fields.map((f) => {
        const id = `setting-${p.rec.id}-${f.key}`;
        const note = f.reason === 'headers-unsupported' ? s.uaUnsupported : f.reason === 'native-only' ? s.nativeOnly : undefined;
        if (f.kind === 'select' && f.options) {
          const opts = f.options;
          const choice = <Choice key={f.key} testID={id} label={f.label} value={values[f.key] || opts[0] || ''} options={opts} display={(v) => (v === 'auto' ? s.auto : v === 'unlimited' ? s.connectionUnlimited : v)} onChange={(v) => set(f.key, v)} disabled={f.disabled} />;
          if (f.key !== 'connectionLimit') return choice;
          // This device's limit, with the provider allowance on its own line (Xtream reports max_connections).
          return (
            <View key={f.key}>
              {choice}
              <Para tone="dim" testID={`${id}-allowance`}>{allowanceLine(backend.get<AccountView>(PREF.sourceAccount(p.rec.id)), s)}</Para>
            </View>
          );
        }
        if (f.kind === 'toggle') {
          return <Toggle key={f.key} testID={id} label={f.label} value={values[f.key] === 'true'} onText={s.on} offText={s.off} onChange={(v) => set(f.key, String(v))} disabled={f.disabled} />;
        }
        return (
          <TextField key={f.key} testID={id} label={f.label} value={f.disabled ? '' : values[f.key] || ''} onChangeText={(v) => set(f.key, v)}
            secret={f.secret} disabled={f.disabled} keyboard={f.kind === 'number' ? 'numeric' : f.kind === 'url' ? 'url' : 'default'} {...(note ? { note } : {})} />
        );
      })}
      <View style={styles.row}>
        <Button testID={`setting-${p.rec.id}-save`} label={saved ? s.saved : s.save} onPress={() => { void save(); }} />
      </View>
    </View>
  );
}

function SourceRow(p: { rec: SourceRecord; active: boolean; sync: SyncStatus | undefined; onChanged: () => void }) {
  const services = useServices();
  const { data, locale } = services;
  const s = strings[locale];
  const backend = settingsBackendOf(services);
  const [confirming, setConfirming] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [open, setOpen] = useState(false);
  const r = p.rec;
  const account = backend.get<AccountView>(PREF.sourceAccount(r.id));
  const remove = async () => {
    setConfirming(false);
    await data.removeSource(r.id); // the data layer wipes the credential record (source-core wipeSourceSecrets)
    for (const k of sourceKeys(r.id)) await backend.del(k);
    p.onChanged();
  };
  const refresh = async () => {
    setRefreshing(true);
    try { await data.sync.refresh(r.id); } finally { setRefreshing(false); }
  };
  const mine = p.sync && p.sync.source === r.id ? p.sync : undefined;
  return (
    <View style={styles.panel} testID={`source-${r.id}`}>
      <Heading>{p.active ? `${r.label} · ${s.active}` : r.label}</Heading>
      <Para tone={r.mode === 'degraded' ? 'warn' : 'dim'} testID={`source-${r.id}-mode`}>{r.mode === 'degraded' ? s.modeDegraded : s.modePrimary}</Para>
      {r.upgrade ? <Para tone="dim">{fmt(s.upgradePending, { date: formatDate(r.upgrade.nextProbeAt, locale) })}</Para> : null}
      {accountLines(account, s, locale).map((l, i) => <Para key={i} testID={`source-${r.id}-account-${i}`}>{l}</Para>)}
      {partialLines(mine, s).map((l, i) => <Para key={`p${i}`} tone="warn">{l}</Para>)}
      {confirming ? (
        <View testID={`source-${r.id}-confirm`}>
          <Para tone="warn">{fmt(s.removeConfirm, { label: r.label })}</Para>
          <View style={styles.row}>
            <Button testID={`source-${r.id}-confirm-yes`} tone="danger" label={s.remove} onPress={() => { void remove(); }} />
            <Button testID={`source-${r.id}-confirm-no`} label={s.cancel} onPress={() => setConfirming(false)} />
          </View>
        </View>
      ) : (
        <View style={styles.row}>
          {!p.active ? <Button testID={`source-${r.id}-activate`} label={s.makeActive} onPress={() => { data.setActiveSource(r.id); p.onChanged(); }} /> : null}
          <Button testID={`source-${r.id}-refresh`} label={refreshing ? s.refreshing : s.refresh} disabled={refreshing} onPress={() => { void refresh(); }} />
          <Button testID={`source-${r.id}-settings`} label={s.sourceSettings} selected={open} onPress={() => setOpen(!open)} />
          <Button testID={`source-${r.id}-remove`} tone="danger" label={s.remove} onPress={() => setConfirming(true)} />
        </View>
      )}
      {open ? <SourceSettings rec={r} /> : null}
    </View>
  );
}

export function SourcesSection() {
  const { data, locale } = useServices();
  const s = strings[locale];
  const [, setTick] = useState(0);
  const bump = () => setTick((t) => t + 1);
  const [adding, setAdding] = useState(false);
  const [sync, setSync] = useState<SyncStatus | undefined>(() => data.sync.status());
  useEffect(() => data.sync.on((st) => setSync(st)), [data]);
  const records = data.sources();
  const active = data.activeSource();
  return (
    <FocusGroup testID="settings-sources">
      {records.length ? records.map((r) => <SourceRow key={r.id} rec={r} active={r.id === active} sync={sync} onChanged={bump} />) : <Para tone="dim">{s.noSources}</Para>}
      {adding ? (
        <AddSource autoFocus onDone={() => { setAdding(false); bump(); }} />
      ) : (
        <View style={styles.row}><Button testID="sources-add" tone="primary" label={s.addSource} onPress={() => setAdding(true)} /></View>
      )}
    </FocusGroup>
  );
}
