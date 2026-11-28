// Add-source flow shared by Onboarding and Settings (DESIGN §3, §5.3, §5.15): one tab per descriptor with fields
// generated from its `form`, a "paste a full link" field, a live detection preview (pure detectInput), submit →
// data.addSource, and the §3 outcome with its actions (keep as M3U, try again, done).
import { useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import type { AddSourceResult, SourceDescriptor, SourceInput, SyncStatus } from '../../contracts';
import { useServices } from '../../services';
import { Button, FocusGroup, Heading, Para, TextField, styles } from './controls';
import {
  detectPreview, formFields, formInput, keepAsM3uInput, outcomeView, partialLines, publicAccount, secretValuesOf, secretsOfDetection,
  unavailableReason, validateForm,
} from './model';
import { PREF, rememberSecrets, settingsBackendOf } from './prefs';
import { strings } from './strings';
import type { SettingsStrings } from './strings';

export interface AddSourceProps {
  /** Called when the user leaves the result with "Done" (any outcome that created a record) . */
  onDone?: (r: AddSourceResult) => void;
  /** Locale override (Onboarding renders in the language just picked). */
  locale?: 'it' | 'en';
  autoFocus?: boolean;
}

const hasRecord = (r: AddSourceResult): r is Extract<AddSourceResult, { record: unknown }> => 'record' in r;

function Fields(p: { d: SourceDescriptor; s: SettingsStrings; values: Record<string, string>; errors: Record<string, string>; set: (k: string, v: string) => void; onSubmit: () => void }) {
  const { target } = useServices();
  const fields = formFields(p.d, target, p.s);
  const blocked = unavailableReason(p.d, target);
  return (
    <View testID={`form-${p.d.id}`}>
      {blocked ? <Para tone="warn" testID={`form-${p.d.id}-unavailable`}>{p.s.needsNativeApp}</Para> : null}
      {fields.map((f) => {
        const note = f.reason === 'file-unsupported' ? p.s.fileNotHere : f.reason === 'headers-unsupported' ? p.s.uaUnsupported : f.reason === 'native-only' ? p.s.nativeOnly : undefined;
        if (f.reason === 'file-unsupported') return <Para key={f.key} tone="dim" testID={`field-${p.d.id}-${f.key}-note`}>{`${f.label}: ${p.s.fileNotHere}`}</Para>;
        return (
          <TextField
            key={f.key}
            testID={`field-${p.d.id}-${f.key}`}
            label={f.required ? `${f.label} *` : f.label}
            value={p.values[f.key] || ''}
            onChangeText={(v) => p.set(f.key, v)}
            secret={f.secret}
            disabled={f.disabled}
            keyboard={f.kind === 'url' ? 'url' : 'default'}
            onSubmit={p.onSubmit}
            {...(f.reason === 'plugin-unavailable' ? {} : note ? { note } : {})}
            {...(p.errors[f.key] ? { error: p.errors[f.key] } : {})}
          />
        );
      })}
    </View>
  );
}

export function AddSource(p: AddSourceProps) {
  const services = useServices();
  const { data, plugins, target } = services;
  const locale = p.locale || services.locale;
  const s = strings[locale];
  const descriptors = plugins.sources;
  const backend = settingsBackendOf(services);
  const [tab, setTab] = useState<string | undefined>(() => (descriptors.find((d) => !unavailableReason(d, target)) || descriptors[0])?.id);
  const [values, setValues] = useState<Record<string, string>>({});
  const [pasted, setPasted] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AddSourceResult | undefined>();
  const [sync, setSync] = useState<SyncStatus | undefined>();
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  useEffect(() => data.sync.on((st) => setSync(st)), [data]);

  const d = descriptors.find((x) => x.id === tab);
  const input: SourceInput = useMemo(() => (pasted.trim() ? { text: pasted.trim() } : d ? formInput(d, values) : {}), [pasted, d, values]);
  const preview = useMemo(() => detectPreview(input, descriptors, target, s), [input, descriptors, target, s]);

  const submitInput = async (inp: SourceInput) => {
    setBusy(true);
    try {
      const r = await data.addSource(inp);
      if (!alive.current) return;
      if (hasRecord(r)) {
        services.marks('source:probed');
        const acc = publicAccount('account' in r ? r.account : undefined);
        if (acc) await backend.set(PREF.sourceAccount(r.record.id), acc);
        if (r.status === 'added' || r.status === 'kept-m3u') data.setActiveSource(r.record.id);
      }
      setResult(r);
    } finally {
      if (alive.current) setBusy(false);
    }
  };

  const submit = () => {
    if (busy) return;
    if (!pasted.trim()) {
      if (!d) return;
      const e = validateForm(formFields(d, target, s), values, s);
      setErrors(e);
      if (Object.keys(e).length) return;
    }
    rememberSecrets([...secretValuesOf(pasted.trim() ? undefined : d, values, pasted), ...secretsOfDetection(preview && preview.result)]);
    void submitInput(input);
  };

  const reset = () => { setResult(undefined); setErrors({}); };

  if (result) {
    const v = outcomeView(result, s, locale);
    const extra = hasRecord(result) && sync && sync.source === result.record.id ? partialLines(sync, s) : [];
    return (
      <FocusGroup autoFocus={!!p.autoFocus} testID="add-source-result" style={styles.panel}>
        <View testID={`outcome-${v.id}`}>
          {v.lines.map((l, i) => <Para key={i} tone={v.tone === 'success' ? 'ok' : v.tone === 'warning' ? 'warn' : 'err'}>{l}</Para>)}
          {extra.map((l, i) => <Para key={`p${i}`} tone="warn" testID="outcome-partial">{l}</Para>)}
        </View>
        <View style={styles.row}>
          {v.actions.indexOf('keep-m3u') >= 0 && result.status === 'auth-rejected' ? (
            <Button testID="action-keep-m3u" label={s.outKeepM3u} onPress={() => { const k = keepAsM3uInput(result); if (k) { setResult(undefined); void submitInput(k); } }} />
          ) : null}
          {v.actions.indexOf('retry') >= 0 ? <Button testID="action-retry" label={s.tryAgain} onPress={reset} /> : null}
          {v.actions.indexOf('done') >= 0 ? <Button testID="action-done" tone="primary" label={s.done} onPress={() => { if (p.onDone) p.onDone(result); else reset(); }} /> : null}
        </View>
      </FocusGroup>
    );
  }

  return (
    <FocusGroup autoFocus={!!p.autoFocus} testID="add-source" style={styles.panel}>
      <Heading>{s.addSource}</Heading>
      <TextField testID="field-paste" label={s.pasteLink} placeholder={s.pasteHint} value={pasted} onChangeText={setPasted} keyboard="url" onSubmit={submit} />
      <Para tone="dim">{s.orFields}</Para>
      <View style={styles.row} accessibilityRole="tablist">
        {descriptors.map((x) => (
          <Button key={x.id} role="tab" selected={x.id === tab} testID={`tab-${x.id}`} label={x.id === 'xtream' ? 'Xtream' : x.label} onPress={() => { setTab(x.id); setErrors({}); }} />
        ))}
      </View>
      {d ? <Fields d={d} s={s} values={values} errors={errors} set={(k, v) => setValues((o) => ({ ...o, [k]: v }))} onSubmit={submit} /> : null}
      <Para tone={preview ? (preview.available ? 'ok' : 'warn') : 'dim'} testID="detect-preview">{preview ? preview.text : s.notRecognized}</Para>
      <View style={styles.row}>
        <Button testID="action-submit" tone="primary" label={busy ? s.adding : s.submit} disabled={busy} onPress={submit} />
      </View>
    </FocusGroup>
  );
}
