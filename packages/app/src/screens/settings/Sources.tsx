// The Sources pane: one ordered list (IPTV, servers and Stremio add-ons alike), and the add / remove overlays.
// Rows are keyed and focus-keyed by position, so moving a source keeps the focus on the same control of the row it went to.
import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { SourceEntry } from '@monktv/sources';
import { formatDate, formatTime, useLang } from '../../i18n';
import { platform } from '../../platform';
import { sources, useSources } from '../../state';
import { Button, Chip, Dialog, IconButton, Sheet, Text, TextField, focusIfLost, setFocus, toast, useUi, veil } from '../../ui';
import { Actions, PaneHead, SwitchButton, styles } from './controls';
import { addErrorKey, addInput, syncDay, type AddErrorKey, type AddForm, type Need } from './model';
import type { SettingsStrings } from './strings';

/** When each source last synced (the sources store keeps it in kv). Read again after every sync. */
function useLastSync(syncing: string | undefined): Readonly<Record<string, number>> {
  const [last, setLast] = useState<Readonly<Record<string, number>>>({});
  useEffect(() => {
    if (syncing) return undefined;
    let live = true;
    platform.kv.get<Record<string, number>>('app:sync').then((v) => { if (live) setLast(v ?? {}); }, () => undefined);
    return () => { live = false; };
  }, [syncing]);
  return last;
}

const after = (f: () => void): void => { requestAnimationFrame(() => requestAnimationFrame(f)); };

export const ADD_KEY = 'settings-add';

export function SourcesPane({ t, onAdd, onRemove }: { t: SettingsStrings; onAdd(): void; onRemove(pos: number): void }): ReactElement {
  const entries = useSources((s) => s.entries);
  const syncing = useSources((s) => s.syncing);
  const last = useLastSync(syncing);
  return (
    <View testID="settings-sources">
      <PaneHead body={entries.length ? t.sourcesBody : t.noSources} />
      {entries.map((e, i) => (
        <SourceRow key={i} pos={i} entry={e} count={entries.length} t={t} syncing={syncing === e.id} last={last[e.id]} onRemove={onRemove} />
      ))}
      <Actions top={entries.length > 0}>
        <Button primary icon="plus" label={t.add} focusKey={ADD_KEY} testID={ADD_KEY} onPress={onAdd} />
      </Actions>
    </View>
  );
}

const SourceRow = memo(function SourceRow({ pos, entry, count, t, syncing, last, onRemove }: {
  pos: number; entry: SourceEntry; count: number; t: SettingsStrings; syncing: boolean; last: number | undefined; onRemove(pos: number): void;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  const lang = useLang();
  const status = !entry.enabled ? t.off : syncing ? t.syncing : last
    ? syncDay(last, Date.now()) === 'today' ? t.syncedToday.replace('{time}', formatTime(last / 1000, lang)) : t.synced.replace('{date}', formatDate(last / 1000, lang))
    : '';
  const move = (by: -1 | 1, key: 'up' | 'down'): void => {
    const to = pos + by;
    if (to < 0 || to >= count) return;
    sources.move(entry.id, by);
    // The focus follows the source to its new place.
    after(() => { void setFocus(`src-${to}-${key}`); });
  };
  const controls = (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? st.gap : 0, alignSelf: u.stacked ? 'flex-end' : 'auto' }}>
      <SwitchButton on={entry.enabled} state={entry.enabled ? t.on : t.off} label={`${entry.name}: ${entry.enabled ? t.on : t.off}`} focusKey={`src-${pos}-on`} testID={`src-${pos}-on`}
        onPress={() => sources.setEnabled(entry.id, !entry.enabled)} />
      <View style={{ marginLeft: st.gap }}>
        <IconButton icon="back" turn={90} label={t.moveUp} dim={pos === 0} focusKey={`src-${pos}-up`} testID={`src-${pos}-up`} onPress={() => move(-1, 'up')} />
      </View>
      <View style={{ marginLeft: st.gap }}>
        <IconButton icon="back" turn={-90} label={t.moveDown} dim={pos === count - 1} focusKey={`src-${pos}-down`} testID={`src-${pos}-down`} onPress={() => move(1, 'down')} />
      </View>
      <View style={{ marginLeft: st.gap }}>
        <Button label={t.remove} focusKey={`src-${pos}-remove`} testID={`src-${pos}-remove`} onPress={() => onRemove(pos)} />
      </View>
    </View>
  );
  return (
    <View style={[st.plainRow, u.stacked ? { flexDirection: 'column', alignItems: 'stretch' } : null, pos === count - 1 ? { borderBottomWidth: 1, borderBottomColor: veil(0.08) } : null]} testID={`src-${pos}`}>
      <View style={st.lineText}>
        <Text variant={u.stacked ? 'body' : 'heading'} tone={entry.enabled ? 'bone' : 'ash'} numberOfLines={1} style={u.stacked ? { fontWeight: '600' } : null}>
          {entry.name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 6 : u.px(10) }}>
          <Chip label={t.kinds[entry.kind] ?? entry.kind} style={{ marginRight: st.gap }} />
          {status ? <Text variant="caption" tone="ash" numberOfLines={1} style={{ flexShrink: 1 }}>{status}</Text> : null}
        </View>
      </View>
      {controls}
    </View>
  );
});

/** Asks before removing; the focus then goes to the row that took its place, or to Add. */
export function RemoveDialog({ t, pos, onClose }: { t: SettingsStrings; pos: number; onClose(): void }): ReactElement | null {
  const entry = useSources((s) => s.entries[pos]);
  const entryNow = useRef(entry);
  if (entry) entryNow.current = entry;
  const e = entryNow.current;
  if (!e) return null;
  const confirm = (): void => {
    const left = sources.getState().entries.length - 1;
    void sources.remove(e.id).catch(() => undefined);
    toast(t.removed.replace('{name}', e.name));
    onClose();
    after(() => focusIfLost(left > 0 ? `src-${Math.min(pos, left - 1)}-remove` : ADD_KEY, 'screen'));
  };
  return (
    <Dialog title={t.removeTitle.replace('{name}', e.name)} focusKey="settings-remove" onClose={onClose} testID="settings-remove">
      <Text variant="body" tone="ash">{t.removeBody}</Text>
      <Actions top>
        <Button label={t.cancel} focusKey="remove-cancel" testID="remove-cancel" onPress={onClose} />
        {/* The dialog's one action; the focus starts on Cancel. */}
        <Button primary label={t.remove} focusKey="remove-confirm" testID="remove-confirm" onPress={confirm} />
      </Actions>
    </Dialog>
  );
}

const NEED_ORDER: readonly Need[] = ['user', 'pass', 'mac'];

/** One field: paste a link. The sign-in fields appear only when the source asks for them. */
export function AddSheet({ t, onClose }: { t: SettingsStrings; onClose(): void }): ReactElement {
  const u = useUi();
  const [form, setForm] = useState<AddForm>({ url: '', user: '', pass: '', mac: '' });
  const [needs, setNeeds] = useState<readonly Need[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AddErrorKey | undefined>();
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  const set = (k: keyof AddForm) => (v: string): void => { setForm((f) => ({ ...f, [k]: v })); setError(undefined); };

  const submit = (): void => {
    if (busy) return;
    const input = addInput(form, needs);
    if (typeof input === 'string') {
      setError(input);
      const empty = input === 'empty' ? 'url' : needs.find((n) => !form[n].trim());
      if (empty) void setFocus(`add-${empty}`);
      return;
    }
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setError(undefined);
    sources.add(input, c.signal).then((r) => {
      if (c.signal.aborted) return;
      setBusy(false);
      if ('needs' in r) {
        const all = NEED_ORDER.filter((n) => r.needs.indexOf(n) >= 0 || needs.indexOf(n) >= 0);
        setNeeds(all);
        const first = all.find((n) => !form[n].trim()) ?? all[0];
        if (first) after(() => { void setFocus(`add-${first}`); });
        return;
      }
      toast(t.added.replace('{name}', r.entry.name));
      onClose();
    }, (e: unknown) => {
      if (c.signal.aborted) return;
      setBusy(false);
      setError(addErrorKey(e));
    });
  };
  const cancel = (): void => { ctl.current?.abort(); onClose(); };

  const labels: Record<Need, string> = { user: t.user, pass: t.pass, mac: t.mac };
  return (
    <Sheet title={t.addTitle} focusKey="settings-add-sheet" onClose={cancel} testID="settings-add-sheet">
      <View>
        <TextField label={t.link} value={form.url} onChangeText={set('url')} keyboard="url" placeholder="http://" focusKey="add-url" testID="add-url"
          note={t.linkNote} {...(error === 'empty' ? { error: t.errors.empty } : {})} onSubmit={needs.length ? undefined : submit} />
        {needs.length ? <Text variant="caption" tone="ash" style={{ marginBottom: styles(u).gap }}>{t.needsNote}</Text> : null}
        {needs.map((n, i) => (
          <TextField key={n} label={labels[n]} value={form[n]} onChangeText={set(n)} secret={n === 'pass'} focusKey={`add-${n}`} testID={`add-${n}`}
            {...(n === 'mac' ? { placeholder: '00:1A:79:00:00:00' } : {})} onSubmit={i === needs.length - 1 ? submit : undefined} />
        ))}
        {error && error !== 'empty' ? <Text variant="body" tone="ember" testID="add-error" style={{ marginBottom: styles(u).gap }}>{t.errors[error]}</Text> : null}
        {busy ? <Text variant="body" tone="ash" style={{ marginBottom: styles(u).gap }}>{t.checking}</Text> : null}
        <Actions>
          <Button primary label={t.addGo} focusKey="add-go" testID="add-go" onPress={submit} />
          <Button label={t.cancel} focusKey="add-cancel" testID="add-cancel" onPress={cancel} />
        </Actions>
      </View>
    </Sheet>
  );
}
