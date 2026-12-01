// The Sources pane: one ordered list (IPTV, servers and Stremio add-ons alike), and the add / edit / remove overlays.
// Rows are keyed and focus-keyed by position, so moving a source keeps the focus on the same control of the row it went to.
import { memo, useEffect, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import type { Account, SourceEntry } from '@monktv/sources';
import { formatDate, formatTime, useLang } from '../../i18n';
import { platform } from '../../platform';
import { sources, useSources } from '../../state';
import type { SyncFailure } from '../../state/sources';
import {
  Button,
  Chip,
  Dialog,
  IconButton,
  ScrollPage,
  Sheet,
  Text,
  TextField,
  focusIfLost,
  setFocus,
  toast,
  useUi,
  veil,
} from '../../ui';
import { Actions, PaneHead, SwitchButton, styles } from './controls';
import { accountLine, addErrorKey, addInput, syncDay, type AddErrorKey, type AddForm, type Need } from './model';
import type { SettingsStrings } from './strings';

/** When each source last synced (the sources store keeps it in kv). Read again after every sync. */
function useLastSync(syncing: string | undefined): Readonly<Record<string, number>> {
  const [last, setLast] = useState<Readonly<Record<string, number>>>({});
  useEffect(() => {
    if (syncing) return undefined;
    let live = true;
    platform.kv.get<Record<string, number>>('app:sync').then(
      (v) => {
        if (live) setLast(v ?? {});
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [syncing]);
  return last;
}

/** What the source knows about its account (end date, streams allowed), read again after every sync. */
function useAccount(entry: SourceEntry, syncing: boolean): Account | undefined {
  const [account, setAccount] = useState<Account | undefined>();
  useEffect(() => {
    if (syncing) return undefined;
    let live = true;
    sources
      .open(entry)
      .then((s) => s.account?.())
      .then(
        (a) => {
          if (live) setAccount(a);
        },
        () => undefined,
      );
    return () => {
      live = false;
    };
  }, [entry, syncing]);
  return account;
}

const after = (f: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(f));
};

export const ADD_KEY = 'settings-add';

export function SourcesPane({
  t,
  onAdd,
  onEdit,
  onRemove,
}: {
  t: SettingsStrings;
  onAdd(): void;
  onEdit(pos: number): void;
  onRemove(pos: number): void;
}): ReactElement {
  const entries = useSources((s) => s.entries);
  const syncing = useSources((s) => s.syncing);
  const failed = useSources((s) => s.failed);
  const last = useLastSync(syncing);
  return (
    <View testID="settings-sources">
      <PaneHead body={entries.length ? t.sourcesBody : t.noSources} />
      {entries.map((e, i) => (
        <SourceRow
          key={i}
          pos={i}
          entry={e}
          count={entries.length}
          t={t}
          syncing={syncing === e.id}
          failed={failed[e.id]}
          last={last[e.id]}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      ))}
      <Actions top={entries.length > 0}>
        <Button primary icon="plus" label={t.add} focusKey={ADD_KEY} testID={ADD_KEY} onPress={onAdd} />
      </Actions>
    </View>
  );
}

const SourceRow = memo(function SourceRow({
  pos,
  entry,
  count,
  t,
  syncing,
  failed,
  last,
  onEdit,
  onRemove,
}: {
  pos: number;
  entry: SourceEntry;
  count: number;
  t: SettingsStrings;
  syncing: boolean;
  failed: SyncFailure | undefined;
  last: number | undefined;
  onEdit(pos: number): void;
  onRemove(pos: number): void;
}): ReactElement {
  const u = useUi();
  const st = styles(u);
  const lang = useLang();
  const account = accountLine(useAccount(entry, syncing), Date.now());
  const status = !entry.enabled
    ? t.off
    : syncing
      ? t.syncing
      : failed
        ? t.syncFailed.replace('{why}', t.syncErrors[failed])
        : last
          ? syncDay(last, Date.now()) === 'today'
            ? t.syncedToday.replace('{time}', formatTime(last / 1000, lang))
            : t.synced.replace('{date}', formatDate(last / 1000, lang))
          : '';
  const accountText = account
    ? [
        account.expires
          ? (account.expired ? t.expired : t.expires).replace('{date}', formatDate(account.expires, lang))
          : '',
        account.connections
          ? (account.connections === 1 ? t.connection : t.connections).replace('{n}', String(account.connections))
          : '',
      ]
        .filter(Boolean)
        .join(' · ')
    : '';
  const move = (by: -1 | 1, key: 'up' | 'down'): void => {
    const to = pos + by;
    if (to < 0 || to >= count) return;
    sources.move(entry.id, by);
    // The focus follows the source to its new place.
    after(() => {
      void setFocus(`src-${to}-${key}`);
    });
  };
  const refresh = (): void => {
    if (!entry.enabled) return;
    if (!sources.refresh(entry.id)) toast(t.refreshPlaying);
  };
  const gap = { marginLeft: st.gap };
  const controls = (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        marginTop: u.stacked ? st.gap : 0,
        alignSelf: u.stacked ? 'flex-end' : 'auto',
      }}
    >
      <SwitchButton
        on={entry.enabled}
        state={entry.enabled ? t.on : t.off}
        label={`${entry.name}: ${entry.enabled ? t.on : t.off}`}
        focusKey={`src-${pos}-on`}
        testID={`src-${pos}-on`}
        onPress={() => sources.setEnabled(entry.id, !entry.enabled)}
      />
      <View style={gap}>
        <IconButton
          icon="refresh"
          label={t.refresh}
          dim={!entry.enabled || syncing}
          focusKey={`src-${pos}-refresh`}
          testID={`src-${pos}-refresh`}
          onPress={refresh}
        />
      </View>
      <View style={gap}>
        <IconButton
          icon="edit"
          label={t.edit}
          focusKey={`src-${pos}-edit`}
          testID={`src-${pos}-edit`}
          onPress={() => onEdit(pos)}
        />
      </View>
      <View style={gap}>
        <IconButton
          icon="back"
          turn={90}
          label={t.moveUp}
          dim={pos === 0}
          focusKey={`src-${pos}-up`}
          testID={`src-${pos}-up`}
          onPress={() => move(-1, 'up')}
        />
      </View>
      <View style={gap}>
        <IconButton
          icon="back"
          turn={-90}
          label={t.moveDown}
          dim={pos === count - 1}
          focusKey={`src-${pos}-down`}
          testID={`src-${pos}-down`}
          onPress={() => move(1, 'down')}
        />
      </View>
      <View style={gap}>
        <Button
          label={t.remove}
          focusKey={`src-${pos}-remove`}
          testID={`src-${pos}-remove`}
          onPress={() => onRemove(pos)}
        />
      </View>
    </View>
  );
  return (
    <View
      style={[
        st.plainRow,
        u.stacked ? { flexDirection: 'column', alignItems: 'stretch' } : null,
        pos === count - 1 ? { borderBottomWidth: 1, borderBottomColor: veil(0.08) } : null,
      ]}
      testID={`src-${pos}`}
    >
      <View style={st.lineText}>
        <Text
          variant={u.stacked ? 'body' : 'heading'}
          tone={entry.enabled ? 'bone' : 'ash'}
          numberOfLines={1}
          style={u.stacked ? { fontWeight: '600' } : null}
        >
          {entry.name}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: u.stacked ? 6 : u.px(10) }}>
          <Chip label={t.kinds[entry.kind] ?? entry.kind} style={{ marginRight: st.gap }} />
          {status ? (
            <Text
              variant="caption"
              tone={failed && entry.enabled && !syncing ? 'ember' : 'ash'}
              numberOfLines={2}
              style={{ flexShrink: 1 }}
              testID={`src-${pos}-status`}
            >
              {status}
            </Text>
          ) : null}
        </View>
        {accountText ? (
          <Text
            variant="caption"
            tone={account?.expired ? 'ember' : 'ash'}
            numberOfLines={1}
            style={{ marginTop: u.stacked ? 4 : u.px(6) }}
            testID={`src-${pos}-account`}
          >
            {accountText}
          </Text>
        ) : null}
      </View>
      {controls}
    </View>
  );
});

/** Asks before removing; the focus then goes to the row that took its place, or to Add. */
export function RemoveDialog({
  t,
  pos,
  onClose,
}: {
  t: SettingsStrings;
  pos: number;
  onClose(): void;
}): ReactElement | null {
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
    <Dialog
      title={t.removeTitle.replace('{name}', e.name)}
      focusKey="settings-remove"
      onClose={onClose}
      testID="settings-remove"
    >
      <Text variant="body" tone="ash">
        {t.removeBody}
      </Text>
      <Actions top>
        <Button label={t.cancel} focusKey="remove-cancel" testID="remove-cancel" onPress={onClose} />
        {/* The dialog's one action; the focus starts on Cancel. */}
        <Button primary label={t.remove} focusKey="remove-confirm" testID="remove-confirm" onPress={confirm} />
      </Actions>
    </Dialog>
  );
}

const NEED_ORDER: readonly Need[] = ['user', 'pass', 'mac'];

/**
 * Adds a source (one field: paste a link), or edits the one at `edit`: its name, its guide link, or a new link and
 * sign-in, which replaces it in place so favourites and history stay. The sign-in fields appear only when the source
 * asks for them; a link that does not look like a playlist is asked about before anything is fetched.
 */
export function AddSheet({
  t,
  edit,
  onClose,
}: {
  t: SettingsStrings;
  edit?: number;
  onClose(): void;
}): ReactElement | null {
  const u = useUi();
  const gap = styles(u).gap;
  const entry = useSources((s) => (edit === undefined ? undefined : s.entries[edit]));
  const [form, setForm] = useState<AddForm>({ url: '', user: '', pass: '', mac: '', epg: '' });
  const [name, setName] = useState(entry?.name ?? '');
  const [needs, setNeeds] = useState<readonly Need[]>([]);
  const [ask, setAsk] = useState(false);
  // Adding: the guide field opens from its own button, so the form stays one field. Editing: shown where the kind has one.
  const [guides, setGuides] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AddErrorKey | undefined>();
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  // Only sources that read a guide offer the field when editing.
  useEffect(() => {
    if (!entry) return undefined;
    let live = true;
    sources.open(entry).then(
      (s) => {
        if (live) setGuides(!!s.setGuide);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [entry?.id]);
  if (edit !== undefined && !entry) return null;
  const set =
    (k: keyof AddForm) =>
    (v: string): void => {
      setForm((f) => ({ ...f, [k]: v }));
      setError(undefined);
      if (k === 'url') setAsk(false);
    };

  const done = (text: string): void => {
    toast(text);
    onClose();
  };
  const saveEdit = async (e: SourceEntry, signal: AbortSignal): Promise<void> => {
    const epg = form.epg.trim();
    if (epg) {
      const s = await sources.open(e);
      if (signal.aborted) return;
      await s.setGuide?.(epg);
      sources.refresh(e.id);
    }
    if (name.trim() && name.trim() !== e.name) sources.rename(e.id, name);
    done(t.saved.replace('{name}', name.trim() || e.name));
  };

  const submit = (playlist?: boolean): void => {
    if (busy) return;
    const c = new AbortController();
    if (entry && !form.url.trim()) {
      ctl.current = c;
      setBusy(true);
      saveEdit(entry, c.signal).then(
        () => setBusy(false),
        (e: unknown) => {
          if (!c.signal.aborted) {
            setBusy(false);
            setError(addErrorKey(e));
          }
        },
      );
      return;
    }
    const input = addInput(form, needs, playlist);
    if (typeof input === 'string') {
      setError(input);
      const empty = input === 'empty' ? 'url' : needs.find((n) => !form[n].trim());
      if (empty) void setFocus(`add-${empty}`);
      return;
    }
    ctl.current = c;
    setBusy(true);
    setError(undefined);
    sources.add(input, c.signal, entry?.id).then(
      (r) => {
        if (c.signal.aborted) return;
        setBusy(false);
        if ('needs' in r) {
          if (r.needs.indexOf('playlist') >= 0) {
            setAsk(true);
            after(() => {
              void setFocus('add-playlist-yes');
            });
            return;
          }
          const all = NEED_ORDER.filter((n) => r.needs.indexOf(n) >= 0 || needs.indexOf(n) >= 0);
          setNeeds(all);
          const first = all.find((n) => !form[n].trim()) ?? all[0];
          if (first)
            after(() => {
              void setFocus(`add-${first}`);
            });
          return;
        }
        setAsk(false);
        if (entry) {
          if (name.trim() && name.trim() !== entry.name) sources.rename(entry.id, name);
          done(t.saved.replace('{name}', name.trim() || entry.name));
        } else done(t.added.replace('{name}', r.entry.name));
      },
      (e: unknown) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setAsk(false);
        setError(addErrorKey(e));
      },
    );
  };
  const cancel = (): void => {
    ctl.current?.abort();
    onClose();
  };

  const labels: Record<Need, string> = { user: t.user, pass: t.pass, mac: t.mac };
  const last = needs.length ? undefined : () => submit();
  return (
    <Sheet
      title={entry ? t.editTitle.replace('{name}', entry.name) : t.addTitle}
      focusKey="settings-add-sheet"
      onClose={cancel}
      testID="settings-add-sheet"
    >
      <ScrollPage fit>
        {entry ? (
          <TextField
            label={t.name}
            value={name}
            onChangeText={(v) => {
              setName(v);
              setError(undefined);
            }}
            focusKey="add-name"
            testID="add-name"
          />
        ) : null}
        <TextField
          label={entry ? t.newLink : t.link}
          value={form.url}
          onChangeText={set('url')}
          keyboard="url"
          placeholder="http://"
          focusKey="add-url"
          testID="add-url"
          note={entry ? t.newLinkNote : t.linkNote}
          {...(error === 'empty' ? { error: t.errors.empty } : {})}
          onSubmit={guides ? undefined : last}
        />
        {guides ? (
          <TextField
            label={t.guide}
            value={form.epg}
            onChangeText={set('epg')}
            keyboard="url"
            placeholder="http://"
            focusKey="add-epg"
            testID="add-epg"
            note={entry ? t.guideEditNote : t.guideNote}
            onSubmit={last}
          />
        ) : null}
        {needs.length ? (
          <Text variant="caption" tone="ash" style={{ marginBottom: gap }}>
            {t.needsNote}
          </Text>
        ) : null}
        {needs.map((n, i) => (
          <TextField
            key={n}
            label={labels[n]}
            value={form[n]}
            onChangeText={set(n)}
            secret={n === 'pass'}
            focusKey={`add-${n}`}
            testID={`add-${n}`}
            {...(n === 'mac' ? { placeholder: '00:1A:79:00:00:00' } : {})}
            onSubmit={i === needs.length - 1 ? () => submit() : undefined}
          />
        ))}
        {error && error !== 'empty' ? (
          <Text variant="body" tone="ember" testID="add-error" style={{ marginBottom: gap }}>
            {t.errors[error]}
          </Text>
        ) : null}
        {busy ? (
          <Text variant="body" tone="ash" style={{ marginBottom: gap }}>
            {t.checking}
          </Text>
        ) : null}
        {ask ? (
          <View testID="add-playlist-ask">
            <Text variant="body" style={{ marginBottom: gap }}>
              {t.playlistAsk}
            </Text>
            <Actions>
              <Button
                primary
                label={t.playlistYes}
                focusKey="add-playlist-yes"
                testID="add-playlist-yes"
                onPress={() => submit(true)}
              />
              <Button
                label={t.playlistNo}
                focusKey="add-playlist-no"
                testID="add-playlist-no"
                onPress={() => submit(false)}
              />
            </Actions>
          </View>
        ) : (
          <Actions>
            <Button
              primary
              label={entry ? t.save : t.addGo}
              focusKey="add-go"
              testID="add-go"
              onPress={() => submit()}
            />
            <Button label={t.cancel} focusKey="add-cancel" testID="add-cancel" onPress={cancel} />
            {!entry && !guides ? (
              <Button
                label={t.guideAdd}
                focusKey="add-guide"
                testID="add-guide"
                onPress={() => {
                  setGuides(true);
                  after(() => {
                    void setFocus('add-epg');
                  });
                }}
              />
            ) : null}
          </Actions>
        )}
      </ScrollPage>
    </Sheet>
  );
}
