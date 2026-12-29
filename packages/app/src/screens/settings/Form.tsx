// Add a source: first the kind (KindPage; the first run's List shows its lines, KindList), then that kind's form
// (SourceForm), each a full-screen page without the menu, so Back steps from the form to the chooser. A kind's form shows its fields at once and tries only that kind;
// "Paste any link" is the one field of old: the sign-in fields appear only while the link is the one the source asked
// them for, and a link that does not look like a playlist is asked about before anything is fetched. Changing a
// source's link (`id`) goes straight to its kind's form, filled with what it has now, each value with a button that
// copies it. On a phone the main action sits on the keyboard (FormPage);
// elsewhere it follows the fields.
import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { Linking, View } from 'react-native';
import { kindAvailable, sourceInput } from '@monktv/sources';
import { config } from '../../config';
import { platform } from '../../platform';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { playable, profiles, sources, useProfiles, useSources, type SourceItem } from '../../state';
import {
  Button,
  Group,
  Line,
  PhoneInput,
  Segmented,
  Text,
  TextField,
  copyText,
  doesFocusableExist,
  setFocus,
  toast,
  useUi,
  Actions,
} from '../../ui';
import type { IconName, TextFieldHandle } from '../../ui';
import { useInitialFocus } from '../../shell/screen';
import { reasonOf } from '../../state/sources';
import { AppButton, FormPage, Page, after } from './controls';
import { GonePage } from './Sources';
import {
  ADD_BLOCKS,
  KIND_FORM,
  addInput,
  visibleNeeds,
  type AddErrorKey,
  type AddForm,
  type AddKind,
  type Asked,
  type Need,
} from './model';
import { strings } from './strings';

const NEED_ORDER: readonly Need[] = ['user', 'pass', 'mac'];

/** The row of the source just added: in Play order, or in Extras. */
function addedRow(id: string): string {
  const { entries, builtins } = sources.getState();
  const e = entries.find((x) => x.id === id);
  if (!e) return 'settings-add';
  if (playable(e)) return `src-${entries.filter(playable).indexOf(e)}`;
  return `ext-${builtins.length + entries.filter((x) => !playable(x)).indexOf(e)}`;
}
const EMPTY: AddForm = { url: '', user: '', pass: '', mac: '', epg: '' };
type Field = 'url' | Need | 'epg';
const KIND_ICON: Record<AddKind, IconName> = {
  xtream: 'sources',
  m3u: 'list',
  stalker: 'live',
  jellyfin: 'movies',
  emby: 'movies',
  plex: 'movies',
  stremio: 'addon',
  link: 'link',
};

/** The pages a source was added through (the chooser, the community add-ons, the form a pick came from): they go
 *  with the form once it added. */
const isAddPage = (e: { screen: string; params: Readonly<Record<string, unknown>> }): boolean =>
  e.screen === 'settings' && (e.params.page === 'add' || e.params.page === 'community');

/** Leaves a form, and the pages it was reached through with it. */
export function leaveForm(): void {
  nav.back();
  while (isAddPage(nav.top())) nav.back();
}

/** A new source is in: says so, leaves its form and puts the focus on its row, where the list shows it. */
export function leaveAdded(id: string, added: string): void {
  toast(added, 'success');
  const row = addedRow(id);
  leaveForm();
  after(() => {
    if (doesFocusableExist(row)) void setFocus(row);
  });
}

/** "What do you want to add?": the kind chooser as a page. `focus`: the line to come back to. */
export function KindPage({
  focus,
  onPick,
}: {
  focus?: string;
  onPick(kind: AddKind, from: string): void;
}): ReactElement {
  const t = useStrings(strings);
  return (
    <Page header={{ title: t.addTitle, close: true }} form testID="settings-chooser">
      <KindList focus={focus} onPick={onPick} />
    </Page>
  );
}

/** The kinds a source can be: any link first, then each kind; the
 *  ones this build cannot add are dimmed and say why. The chooser's page and the first run's List step. `focus`: the
 *  line the remote starts on (the one a form was opened from). */
export function KindList({
  focus,
  onPick,
}: {
  focus?: string;
  onPick(kind: AddKind, from: string): void;
}): ReactElement {
  const t = useStrings(strings);
  const u = useUi();
  useInitialFocus(focus ?? 'add-kind-link');
  const line = (k: AddKind): ReactElement => {
    const off = k !== 'link' && !kindAvailable(k);
    const key = `add-kind-${k}`;
    // Why it is dimmed: on the right where there is room, else in place of the note.
    // In a browser the app has it, one press away.
    const url = config.appLink?.();
    const said = url ? t.onlyApp : t.errors['app-only'];
    const why = !off ? { chevron: true } : u.stacked ? { note: said } : { value: said };
    return (
      <Line
        key={k}
        icon={KIND_ICON[k]}
        label={t.kindName[k]}
        note={t.kindNote[k]}
        {...why}
        dim={off}
        focusKey={key}
        testID={key}
        onPress={() => {
          if (!off) onPick(k, key);
          else if (url) void Linking.openURL(url).catch(() => undefined);
          else toast(said, 'error');
        }}
      />
    );
  };
  return (
    <View>
      {ADD_BLOCKS.map((kinds) => (
        <Group key={kinds[0]}>{kinds.map(line)}</Group>
      ))}
    </View>
  );
}

/** A kind's form (`kind`), or the form that changes the link and sign-in of source `id` (its own kind's). */
/** `url`: the link, already filled (an add-on site's Install button): Add is the user's, and the focus is on it. */
export function SourceForm({ id, kind, url }: { id?: string; kind?: AddKind; url?: string }): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const entry = useSources((s) => (id === undefined ? undefined : s.entries.find((e) => e.id === id)));
  /** Whose source it is matters only with more than one profile. */
  const several = useProfiles((s) => s.list.length > 1);
  const k: AddKind = entry?.kind ?? kind ?? 'link';
  const spec = KIND_FORM[k];
  const [form, setForm] = useState<AddForm>(() => ({ ...EMPTY, url: url ?? '' }));
  const [asked, setAsked] = useState<Asked | undefined>();
  /** The one link with a panel's server and sign-in, to copy. */
  const [whole, setWhole] = useState<string | undefined>();
  /** The link the playlist question is about. */
  const [askedPlaylist, setAskedPlaylist] = useState<string | undefined>();
  /** The source the link repeats (the same add-on with other settings), asked about while the link stays. */
  const [twin, setTwin] = useState<{ url: string; entry: SourceItem } | undefined>();
  const [guides, setGuides] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AddErrorKey | undefined>();
  /** A kind's field the source still needs ('missing' under it). */
  const [lack, setLack] = useState<Need | undefined>();
  /** A new source: every profile's, or only the profile in use's. */
  const [scope, setScope] = useState<'all' | 'me'>('all');
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  // A source's own link and sign-in, unless the user has already typed something.
  useEffect(() => {
    let on = true;
    if (entry)
      sourceInput(entry).then(
        ({ url: link, user = '', pass = '', mac = '', whole: all }) => {
          if (!on) return;
          setWhole(all);
          setForm((f) => (f.url || f.user || f.pass || f.mac ? f : { ...f, url: link, user, pass, mac }));
        },
        () => undefined, // nothing stored: the empty form
      );
    return () => {
      on = false;
    };
  }, [id]);
  const refs: Record<Field, RefObject<TextFieldHandle | null>> = {
    url: useRef<TextFieldHandle>(null),
    user: useRef<TextFieldHandle>(null),
    pass: useRef<TextFieldHandle>(null),
    mac: useRef<TextFieldHandle>(null),
    epg: useRef<TextFieldHandle>(null),
  };
  useInitialFocus(id !== undefined && !entry ? 'gone-back' : url ? 'add-go' : 'add-url');
  if (id !== undefined && !entry) return <GonePage t={t} />;

  const link = k === 'link';
  const optional = spec.optional ?? [];
  const needs = visibleNeeds(asked, form.url);
  const shown: readonly Need[] = link ? needs : spec.fields.concat(optional);
  const ask = askedPlaylist !== undefined && askedPlaylist === form.url.trim();
  const repeats = twin && twin.url === form.url.trim() ? twin.entry : undefined;
  const question = ask || !!repeats;
  const filled = (n: Need): boolean => (n === 'pass' ? !!form.pass : !!form[n].trim());
  const missing = error !== 'missing' ? undefined : link ? needs.find((n) => !filled(n)) : lack;
  /** The remote's focus, and on touch the keyboard (`type`), on a field. */
  const focusField = (f: Field, type: boolean): void => {
    void setFocus(`add-${f}`);
    if (type && !u.tv) refs[f].current?.focus();
  };
  // Return goes down the fields in order; on the last one it closes the keyboard and the remote goes to the main
  // button (Add, or Yes to the playlist question), which is what submits.
  const order: Field[] = ['url', ...shown, ...(guides ? (['epg'] as const) : [])];
  const main = ask ? 'add-playlist-yes' : repeats ? 'add-twin-yes' : 'add-go';
  const nextOf = (f: Field): (() => void) | undefined => {
    const n = order[order.indexOf(f) + 1];
    return n ? () => focusField(n, true) : undefined;
  };
  const edit = (v: Partial<AddForm>): void => {
    setForm((f) => ({ ...f, ...v }));
    setError(undefined);
    // A new link drops the check of the old one.
    if (v.url !== undefined && busy) {
      ctl.current?.abort();
      setBusy(false);
    }
  };
  const set =
    (key: keyof AddForm) =>
    (v: string): void =>
      edit({ [key]: v });
  const close = (): void => {
    ctl.current?.abort();
    nav.back();
  };
  /** `playlist`: the answer to the playlist question; `replace` and `both`: the answer to the twin question. */
  const submit = ({ playlist, replace, both }: { playlist?: boolean; replace?: string; both?: true } = {}): void => {
    if (busy) return;
    const input = addInput(form, k, needs, playlist);
    if (typeof input === 'string') {
      setError(input);
      const empty = input === 'empty' ? 'url' : needs.find((n) => !filled(n));
      if (empty) focusField(empty, true);
      return;
    }
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setError(undefined);
    const owner = !entry && scope === 'me' ? profiles.now().id : undefined;
    sources.add(input, c.signal, { replace: entry?.id ?? replace, owner, both }).then(
      (r) => {
        if (c.signal.aborted) return;
        setBusy(false);
        if ('twin' in r) {
          setTwin({ url: input.url, entry: r.twin });
          after(() => {
            void setFocus('add-twin-yes');
          });
          return;
        }
        if ('needs' in r) {
          if (!link) {
            // Every field is on the page: the first one the source needs is marked.
            const n = shown.find((x) => r.needs.indexOf(x) >= 0 && !filled(x));
            setLack(n);
            setError('missing');
            focusField(n ?? 'url', true);
            return;
          }
          if (r.needs.indexOf('playlist') >= 0) {
            setAskedPlaylist(input.url);
            after(() => {
              void setFocus('add-playlist-yes');
            });
            return;
          }
          // The fields asked before for this same link stay.
          const before = visibleNeeds(asked, input.url);
          const all = NEED_ORDER.filter((n) => r.needs.indexOf(n) >= 0 || before.indexOf(n) >= 0);
          setAsked({ url: input.url, needs: all });
          const first = all.find((n) => !filled(n)) ?? all[0];
          if (first) after(() => focusField(first, true));
          return;
        }
        setAskedPlaylist(undefined);
        const name = sources.getState().entries.find((e) => e.id === r.entry.id)?.name ?? r.entry.name;
        if (entry || replace) {
          toast(t.saved.replace('{name}', name), 'success');
          leaveForm();
          return;
        }
        leaveAdded(r.entry.id, t.added);
      },
      (e: unknown) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setAskedPlaylist(undefined);
        setError(reasonOf(e));
        void setFocus('add-url');
      },
    );
  };

  const labels: Record<Need, string> = { user: t.user, pass: t.pass, mac: t.mac };
  const label = (n: Need): string => (optional.indexOf(n) >= 0 ? t.optional.replace('{label}', labels[n]) : labels[n]);
  const urlLabel = { server: t.server, playlist: t.playlist, portal: t.portal, addon: t.addon, link: t.link }[spec.url];
  const message =
    error === 'not-a-source' && !link
      ? t.errors.notKind[k]
      : error === 'missing'
        ? missing
          ? undefined
          : t.errors.auth
        : error && error !== 'empty'
          ? t.errors[error]
          : undefined;
  const gap = u.size(12, 24);
  const go = (
    <Button
      primary
      label={busy ? t.checking : entry ? t.save : t.addGo}
      disabled={busy}
      focusKey="add-go"
      testID="add-go"
      onPress={() => submit()}
    />
  );
  const questionOf = (
    id: string,
    text: string,
    yes: { label: string; onPress(): void },
    no: { label: string; onPress(): void },
  ): ReactElement => (
    <View testID={`add-${id}-ask`} style={{ marginTop: gap }}>
      <Text variant="body" style={{ marginBottom: gap }}>
        {text}
      </Text>
      <Actions stack={u.stacked}>
        <Button primary label={yes.label} focusKey={`add-${id}-yes`} testID={`add-${id}-yes`} onPress={yes.onPress} />
        <Button label={no.label} focusKey={`add-${id}-no`} testID={`add-${id}-no`} onPress={no.onPress} />
      </Actions>
    </View>
  );
  // The source's own guide comes by itself: a link of the user's is an extra, below the main action (a source already
  // added keeps its own, changed on its page).
  const guideAdd =
    entry || guides || !spec.guide || question ? null : (
      <View testID="add-guide-extra" style={{ marginTop: gap * 2, alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
        <Button
          label={t.guideAdd}
          focusKey="add-guide"
          testID="add-guide"
          onPress={() => {
            setGuides(true);
            after(() => focusField('epg', true));
          }}
        />
      </View>
    );
  // The add-on form, empty: the community's add-ons to pick from.
  const browse =
    k === 'stremio' && !entry && !url && !question ? (
      <View style={{ marginTop: gap * 2, alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
        <Button
          label={t.browse}
          icon="addon"
          focusKey="add-browse"
          testID="add-browse"
          onPress={() => nav.push('settings', { page: 'community' })}
        />
      </View>
    ) : null;
  const copyWhole =
    whole && platform.copy && !question ? (
      <View style={{ marginTop: gap * 2, alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
        <Button label={t.copyWhole} icon="copy" focusKey="add-copy" testID="add-copy" onPress={() => copyText(whole)} />
      </View>
    ) : null;
  const title = entry ? (KIND_FORM[k].fields.length ? t.editLink : t.link) : link ? t.addTitle : t.kindName[k];
  // Android TV: the fields on the page, typed on a phone; what it sends fills them, and Add stays the user's.
  const phone = platform.phoneInput ? (
    <PhoneInput
      title={title}
      fields={order.map((f) => ({
        id: f,
        label: f === 'url' ? urlLabel : f === 'epg' ? t.guide : label(f),
        secret: f === 'pass',
        url: f === 'url' || f === 'epg',
      }))}
      onValues={(v) => {
        edit(v);
        after(() => {
          void setFocus('add-go');
        });
      }}
      focusKey="add-phone"
    />
  ) : null;
  return (
    <FormPage header={{ close: true, title, onBack: close }} bar={question ? undefined : go} testID="settings-form">
      {/* Above the link: the remote starts on the link, Up reaches it; Down from the link is still the button. */}
      {entry || !several ? null : (
        <View testID="add-scope" style={{ marginBottom: gap }}>
          <Text variant="label" tone="ash" style={{ marginBottom: 8 }}>
            {t.scopeLabel}
          </Text>
          <Segmented
            focusKey="add-scope"
            value={scope}
            onChange={(v) => setScope(v === 'me' ? 'me' : 'all')}
            options={[
              { id: 'all', label: t.scopeAll, testID: 'add-scope-all' },
              { id: 'me', label: t.scopeMe, testID: 'add-scope-me' },
            ]}
          />
        </View>
      )}
      <TextField
        ref={refs.url}
        label={urlLabel}
        value={form.url}
        onChangeText={set('url')}
        keyboard="url"
        placeholder={spec.placeholder}
        // A link already there (a source's own, or one an Install button gave) needs no keyboard.
        autoFocus={!entry && !url}
        next={nextOf('url')}
        then={main}
        focusKey="add-url"
        testID="add-url"
        note={entry ? t.editNote : undefined}
        copies={!!entry}
        error={error === 'empty' ? t.errors.empty : undefined}
      />
      {message ? (
        <Text variant="body" testID="add-error" style={{ marginBottom: gap }}>
          {message}
        </Text>
      ) : null}
      {error === 'blocked-here' || error === 'app-only' ? (
        <View style={{ marginBottom: gap }}>
          <AppButton testID="add-app" />
        </View>
      ) : null}
      {link && needs.length ? (
        <Text variant="caption" tone="ash" style={{ marginBottom: gap }}>
          {t.needsNote}
        </Text>
      ) : null}
      {shown.map((n) => (
        <TextField
          key={n}
          ref={refs[n]}
          label={label(n)}
          value={form[n]}
          onChangeText={set(n)}
          secret={n === 'pass'}
          copies={!!entry}
          note={n === 'pass' && (k === 'jellyfin' || k === 'emby') && entry ? t.passNote : undefined}
          next={nextOf(n)}
          then={main}
          focusKey={`add-${n}`}
          testID={`add-${n}`}
          placeholder={n === 'mac' ? '00:1A:79:00:00:00' : undefined}
          error={missing === n ? t.errors.missing : undefined}
        />
      ))}
      {guides ? (
        <TextField
          ref={refs.epg}
          label={t.guide}
          value={form.epg}
          onChangeText={set('epg')}
          keyboard="url"
          placeholder="http://"
          then={main}
          focusKey="add-epg"
          testID="add-epg"
        />
      ) : null}
      {ask ? (
        questionOf(
          'playlist',
          t.playlistAsk,
          { label: t.playlistYes, onPress: () => submit({ playlist: true }) },
          { label: t.playlistNo, onPress: () => submit({ playlist: false }) },
        )
      ) : repeats ? (
        questionOf(
          'twin',
          t.twinAsk.replace('{name}', repeats.name),
          { label: t.twinReplace, onPress: () => submit({ replace: repeats.id }) },
          { label: t.twinBoth, onPress: () => submit({ both: true }) },
        )
      ) : u.stacked ? null : (
        <View style={{ marginTop: gap }}>
          <Actions>
            {go}
            {phone}
          </Actions>
        </View>
      )}
      {guideAdd}
      {browse}
      {copyWhole}
    </FormPage>
  );
}
