// One metadata provider (its notice, keys and switch), shared by Settings and the first set-up.
import { useState } from 'react';
import { View } from 'react-native';
import type { MetaProviderEntry } from '../../contracts';
import { fmt } from '../../lib/text';
import { useServices } from '../../services';
import { useLocal, useSavedSecrets } from '../../settings/hooks';
import { PREF, type SettingsBackend, settingsBackendOf } from '../../settings/prefs';
import { Button, Heading, Label, Panel, Para, Row, TextField, Toggle } from './controls';
import { fieldLabel, type SettingsStrings, strings } from './strings';

export function disclosureOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'cinemeta') return s.cinemetaDisclosure;
  return e.descriptor.disclosure;
}
export function attributionOf(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  if (e.id === 'tmdb') return s.tmdbAttribution;
  return e.descriptor.attribution;
}

/** A write-only secret: masked after save, never echoed back (only "Saved (hidden)"). `has`: one is saved; it can be read
 *  while this is open, and then the empty field goes, unless it is being used to replace it or already typed in. */
function SecretSetting(p: { backend: SettingsBackend; skey: string; has: boolean; label: string; testID: string; s: SettingsStrings; onChange: () => void }) {
  const [draft, setDraft] = useState('');
  const [replacing, setReplacing] = useState(false);
  if (p.has && !replacing && !draft) {
    return (
      <View testID={p.testID}>
        <Label testID={`${p.testID}-masked`}>{`${p.label}: •••••••• ${p.s.secretSaved}`}</Label>
        <Row>
          <Button testID={`${p.testID}-replace`} label={p.s.replace} onPress={() => setReplacing(true)} />
          <Button testID={`${p.testID}-clear`} tone="danger" label={p.s.clear} onPress={() => { void p.backend.secrets.del(p.skey).then(p.onChange); }} />
        </Row>
      </View>
    );
  }
  return (
    <View testID={p.testID}>
      <TextField testID={`${p.testID}-input`} label={p.label} value={draft} onChangeText={setDraft} secret />
      <Row>
        <Button testID={`${p.testID}-save`} label={p.s.save} onPress={() => {
          const v = draft.trim();
          if (!v) return;
          void p.backend.secrets.set(p.skey, v).then(() => { setDraft(''); setReplacing(false); p.onChange(); });
        }} />
        {p.has ? <Button testID={`${p.testID}-cancel`} label={p.s.cancel} onPress={() => { setDraft(''); setReplacing(false); }} /> : null}
      </Row>
    </View>
  );
}

/** What a provider needs and which language it has, in one line. */
export function metaSummary(e: MetaProviderEntry, s: SettingsStrings): string | undefined {
  return e.id === 'tmdb' ? s.tmdbSummary : e.id === 'cinemeta' ? s.cinemetaSummary : e.descriptor.needsKey ? s.metaKeyNeeded : undefined;
}

/** One metadata provider: opt-in with disclosure (Cinemeta, U8: off until accepted), keys (TMDB), enable toggle. */
export function MetaProviderRow(p: { entry: MetaProviderEntry; locale?: 'it' | 'en' }) {
  const services = useServices();
  const s = strings[p.locale || services.locale];
  const backend = settingsBackendOf(services);
  const e = p.entry;
  const d = e.descriptor;
  const [accepted, setAccepted] = useLocal<boolean>(backend, PREF.metaAccepted(e.id), false);
  const [enabled, setEnabled] = useLocal<boolean>(backend, PREF.metaEnabled(e.id), false);
  const secretKey = (k: string) => PREF.metaSecret(e.id, k);
  const keysSaved = useSavedSecrets(backend, d.secrets.map(secretKey)) === d.secrets.length;
  const disclosure = disclosureOf(e, s), summary = metaSummary(e, s);
  const canEnable = (!d.optIn || accepted) && (!d.needsKey || keysSaved);
  return (
    <Panel testID={`meta-${e.id}`}>
      <Heading>{d.label}</Heading>
      {summary ? <Para testID={`meta-${e.id}-summary`}>{summary}</Para> : null}
      {disclosure ? <Para tone="dim" testID={`meta-${e.id}-disclosure`}>{disclosure}</Para> : null}
      {d.secrets.map((k) => {
        const f = d.settings.find((x) => x.key === k);
        return <SecretSetting key={k} backend={backend} skey={secretKey(k)} has={backend.secrets.has(secretKey(k))} label={fieldLabel(s, k, f ? f.label : k)} testID={`meta-${e.id}-${k}`} s={s}
          // A saved key turns the provider on, a removed one turns it off.
          onChange={() => setEnabled(d.secrets.every((x) => backend.secrets.has(secretKey(x))))} />;
      })}
      {d.optIn && !accepted ? (
        <Row><Button testID={`meta-${e.id}-accept`} tone="primary" label={s.metaAccept} onPress={() => { setAccepted(true); setEnabled(true); }} /></Row>
      ) : (
        <Toggle testID={`meta-${e.id}-enabled`} label={fmt(s.metaEnable, { label: d.label })} value={enabled && canEnable} onText={s.on} offText={s.off} disabled={!canEnable} onChange={setEnabled} />
      )}
    </Panel>
  );
}
