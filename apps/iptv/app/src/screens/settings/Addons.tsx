// Settings → Add-ons: add one by its URL, turn it on or off, remove it. The app has none of its own and suggests none.
// The URL is a secret: it is typed in a secret field, saved in the secret store, and never shown (name and host only).
// A configuration page is opened only by a press. Nothing is asked before the user accepted what add-ons receive.
import { useEffect, useRef, useState } from 'react';
import { savedAddons } from '../../addons/saved';
import { addonStrings, failureText } from '../../addons/strings';
import type { AddonAdded, AddonInfo, AddonRuntime } from '../../contracts';
import { openExternal } from '../../platform/dom';
import { useServices } from '../../services';
import { fmt } from '../../lib/text';
import { Button, FocusGroup, Heading, Label, Panel, Para, Row, TextField, Toggle } from '../../features/settings/controls';
import { PREF, settingsBackendOf } from '../../settings/prefs';
import { strings } from '../../features/settings/strings';

/** `unlocked`: the PIN was entered in Settings (as for the names of locked groups). */
export function AddonsSection(p: { unlocked: boolean }) {
  const services = useServices();
  const { addons, locale, target } = services;
  const s = strings[locale], backend = settingsBackendOf(services);
  const [, changed] = useState(0);
  useEffect(() => backend.on((k) => { if (k.indexOf('addons:') === 0) changed((n) => n + 1); }), [backend]);
  const open = p.unlocked;
  const list = savedAddons(backend);
  const accepted = backend.get(PREF.addonsAccepted) === true;
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<AddonAdded | 'failed' | undefined>();
  const [removing, setRemoving] = useState<string | undefined>();
  const [failed, setFailed] = useState<string | undefined>();
  const end = useRef<AbortController | undefined>(undefined);
  useEffect(() => {
    const c = end.current = new AbortController();       // leaving ends the check of a new add-on
    return () => c.abort();
  }, []);
  if (!addons) return <Para tone="dim">{s.addonsUnavailable}</Para>;

  const add = async (): Promise<void> => {
    const signal = end.current?.signal;
    if (busy || !url.trim() || !signal) return;
    setBusy(true);
    setAnswer(undefined);
    const r = await addons.load().then((x) => x.add(url, signal)).catch(() => 'failed' as const);
    if (signal.aborted) return;
    setBusy(false);
    setAnswer(r);
    if (r !== 'failed' && (r.ok || r.configureUrl)) setUrl('');
  };
  const act = (id: string, work: (x: AddonRuntime) => Promise<void>): void => {
    setFailed(undefined);
    setRemoving(undefined);
    addons.load().then(work).catch(() => { if (!end.current?.signal.aborted) setFailed(id); });
  };
  const configureUrl = answer && answer !== 'failed' && !answer.ok ? answer.configureUrl : undefined;
  return (
    <FocusGroup testID="settings-addons">
      <Para testID="addons-intro">{s.addonsIntro}</Para>
      <Panel>
        <Para tone="dim" testID="addons-disclosure">{addonStrings[locale].disclosure}</Para>
        {!accepted
          ? <Row><Button testID="addons-accept" tone="primary" label={s.addonsAccept} onPress={() => { void backend.set(PREF.addonsAccepted, true); }} /></Row>
          : <>
            <TextField testID="addons-url" label={s.addonsUrl} placeholder="https://…/manifest.json" value={url} onChangeText={setUrl} secret keyboard="url" onSubmit={() => { void add(); }} />
            <Row><Button testID="addons-add" tone="primary" label={busy ? s.addonsChecking : s.addonsAdd} onPress={() => { void add(); }} /></Row>
          </>}
        {answer === 'failed' ? <Para tone="err" testID="addons-msg">{s.addonsFailed}</Para>
          : answer && answer.ok
            ? <Para tone="ok" testID="addons-msg">{answer.addon.adult && !open ? s.addonsAddedAdult : fmt(s.addonsAdded, { name: answer.addon.name })}</Para>
            : answer ? <Para tone="err" testID="addons-msg">{failureText(answer.error, locale)}</Para> : null}
        {configureUrl ? <>
          <Label testID="addons-configure-url">{configureUrl}</Label>
          {target.id === 'web' || target.id === 'electron'
            ? <Row><Button testID="addons-configure" label={s.addonsConfigure} onPress={() => openExternal(configureUrl)} /></Row> : null}
        </> : null}
      </Panel>

      {!list.length ? <Para tone="dim" testID="addons-none">{s.addonsNone}</Para> : null}
      {list.map((a: AddonInfo, i) => (a.adult && !open ? (
        // Not even its id: a test id or a label could tell which one it is.
        <Panel key={a.id} testID={`addon-hidden-${i}`}><Label>{s.addonHidden}</Label></Panel>
      ) : (
        <Panel key={a.id} testID={`addon-${a.id}`}>
          <Heading>{a.name}</Heading>
          <Para tone="dim">{a.host}</Para>
          <Toggle testID={`addon-${a.id}-enabled`} label={s.addonEnabled} value={a.enabled} onText={s.on} offText={s.off} onChange={(on) => act(a.id, (x) => x.setEnabled(a.id, on))} />
          {removing === a.id ? <>
            <Para testID={`addon-${a.id}-confirm`}>{fmt(s.addonRemove, { name: a.name })}</Para>
            <Row>
              <Button testID={`addon-${a.id}-remove-yes`} tone="danger" label={s.remove} onPress={() => act(a.id, (x) => x.remove(a.id))} />
              <Button testID={`addon-${a.id}-remove-no`} label={s.cancel} onPress={() => setRemoving(undefined)} />
            </Row>
          </> : <Row><Button testID={`addon-${a.id}-remove`} label={s.remove} onPress={() => setRemoving(a.id)} /></Row>}
          {failed === a.id ? <Para tone="err" testID={`addon-${a.id}-failed`}>{s.addonsFailed}</Para> : null}
        </Panel>
      )))}
      <Toggle testID="addons-auto" label={s.addonsAuto} value={accepted && backend.get(PREF.addonsAuto) === true} disabled={!accepted} onText={s.on} offText={s.off}
        onChange={(on) => { if (backend.get(PREF.addonsAccepted) === true) void backend.set(PREF.addonsAuto, on); }} />
    </FocusGroup>
  );
}
