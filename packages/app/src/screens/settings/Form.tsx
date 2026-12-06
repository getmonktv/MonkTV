// Add a source: first the kind (KindPage), then that kind's form (SourceForm), each a full-screen page without the
// menu, so Back steps from the form to the chooser. A kind's form shows its fields at once and tries only that kind;
// "Paste any link" is the one field of old: the sign-in fields appear only while the link is the one the source asked
// them for, and a link that does not look like a playlist is asked about before anything is fetched. Changing a
// source's link (`id`) goes straight to its kind's form. On a phone the main action sits on the keyboard
// (KeyboardAvoidingView pads the page by the keyboard); elsewhere it follows the fields.
import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { KeyboardAvoidingView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { platform } from '../../platform';
import { plural, useLang, useStrings, type Lang } from '../../i18n';
import { nav } from '../../nav';
import { playable, profiles, sources, useSources } from '../../state';
import {
  Button,
  Header,
  Line,
  PhoneInput,
  ScrollPage,
  Segmented,
  Text,
  TextField,
  color,
  doesFocusableExist,
  setFocus,
  toast,
  veil,
} from '../../ui';
import type { IconName, TextFieldHandle } from '../../ui';
import { useFrame, useInitialFocus } from '../../shell/screen';
import { Actions, AppButton, Page, Section, after } from './controls';
import { GonePage, givesText } from './Sources';
import {
  ADD_GROUP,
  ADD_KINDS,
  KIND_FORM,
  addErrorKey,
  addInput,
  visibleNeeds,
  type AddErrorKey,
  type AddForm,
  type AddKind,
  type Asked,
  type Need,
} from './model';
import { strings, type SettingsStrings } from './strings';

const NEED_ORDER: readonly Need[] = ['user', 'pass', 'mac'];

/** Where a new source went: "Added · 3rd in Play order · 2 Home rows" or "Added to Extras · Subtitles", and its row. */
function addedPlace(id: string, t: SettingsStrings, lang: Lang): { text: string; row: string } {
  const { entries, builtins } = sources.getState();
  const e = entries.find((x) => x.id === id);
  if (!e) return { text: t.addedExtras, row: 'settings-add' };
  if (playable(e)) {
    const at = entries.filter(playable).indexOf(e);
    const rows = e.offers?.rows ? plural(e.offers.rows, lang, { one: t.rowsOne, other: t.rowsOther }) : '';
    return {
      text: [t.addedPlay.replace('{nth}', t.nth(at + 1)), rows].filter(Boolean).join(' · '),
      row: `src-${at}`,
    };
  }
  const at = builtins.length + entries.filter((x) => !playable(x)).indexOf(e);
  return { text: [t.addedExtras, givesText(e.offers, t, lang)].filter(Boolean).join(' · '), row: `ext-${at}` };
}
const EMPTY: AddForm = { url: '', user: '', pass: '', mac: '', epg: '' };
type Field = 'url' | Need | 'epg';
const KIND_ICON: Record<AddKind, IconName> = {
  xtream: 'sources',
  m3u: 'list',
  stalker: 'live',
  jellyfin: 'movies',
  stremio: 'addon',
  link: 'link',
};
/** Portals need headers a browser cannot send: web and TV builds offer them dimmed. */
const PORTALS = !platform.webSecurity;

/** The settings entry of the chooser: what a form added from it leaves along with itself. */
const isChooser = (e: { screen: string; params: Readonly<Record<string, unknown>> }): boolean =>
  e.screen === 'settings' && e.params.page === 'add' && e.params.kind === undefined;

/** "What do you want to add?": any link first, then the kinds under their groups (IPTV, media server, add-ons).
 *  `focus`: the line to come back to. */
export function KindPage({
  focus,
  onPick,
}: {
  focus?: string;
  onPick(kind: AddKind, from: string): void;
}): ReactElement {
  const t = useStrings(strings);
  const u = useFrame().u;
  useInitialFocus(focus ?? 'add-kind-link');
  return (
    <Page header={{ title: t.addTitle, close: true }} narrow testID="settings-chooser">
      <Text variant="body" tone="ash" style={{ marginBottom: u.stacked ? 12 : u.px(24) }}>
        {t.chooseKind}
      </Text>
      {ADD_KINDS.map((k, i) => {
        const group = ADD_GROUP[k];
        const off = k === 'stalker' && !PORTALS;
        const key = `add-kind-${k}`;
        // Why it is dimmed: on the right where there is room, else in place of the note.
        const why = !off ? { chevron: true } : u.stacked ? { note: t.appOnly } : { value: t.appOnly };
        return (
          <View key={k}>
            {group && group !== ADD_GROUP[ADD_KINDS[i - 1]!] ? <Section label={t.addGroups[group]} /> : null}
            <Line
              icon={KIND_ICON[k]}
              label={t.kindName[k]}
              note={t.kindNote[k]}
              {...why}
              {...(off ? { dim: true } : {})}
              focusKey={key}
              testID={key}
              onPress={() => (off ? toast(t.errors['app-only'], 'error') : onPick(k, key))}
            />
          </View>
        );
      })}
    </Page>
  );
}

/** A kind's form (`kind`), or the form that changes the link and sign-in of source `id` (its own kind's). */
export function SourceForm({ id, kind }: { id?: string; kind?: AddKind }): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const insets = useSafeAreaInsets();
  const t = useStrings(strings);
  const lang = useLang();
  const entry = useSources((s) => (id === undefined ? undefined : s.entries.find((e) => e.id === id)));
  const k: AddKind = entry?.kind ?? kind ?? 'link';
  const spec = KIND_FORM[k];
  const [form, setForm] = useState<AddForm>(EMPTY);
  const [asked, setAsked] = useState<Asked | undefined>();
  /** The link the playlist question is about. */
  const [askedPlaylist, setAskedPlaylist] = useState<string | undefined>();
  const [guides, setGuides] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AddErrorKey | undefined>();
  /** A kind's field the source still needs ('missing' under it). */
  const [lack, setLack] = useState<Need | undefined>();
  /** A new source: every profile's, or only the profile in use's. */
  const [scope, setScope] = useState<'all' | 'me'>('all');
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  const refs: Record<Field, RefObject<TextFieldHandle | null>> = {
    url: useRef<TextFieldHandle>(null),
    user: useRef<TextFieldHandle>(null),
    pass: useRef<TextFieldHandle>(null),
    mac: useRef<TextFieldHandle>(null),
    epg: useRef<TextFieldHandle>(null),
  };
  useInitialFocus(id !== undefined && !entry ? 'gone-back' : 'add-url');
  if (id !== undefined && !entry) return <GonePage t={t} />;

  const link = k === 'link';
  const optional = spec.optional ?? [];
  const needs = visibleNeeds(asked, form.url);
  const shown: readonly Need[] = link ? needs : spec.fields.concat(optional);
  const ask = askedPlaylist !== undefined && askedPlaylist === form.url.trim();
  const filled = (n: Need): boolean => (n === 'pass' ? !!form.pass : !!form[n].trim());
  const missing = error !== 'missing' ? undefined : link ? needs.find((n) => !filled(n)) : lack;
  /** The remote's focus, and on touch the keyboard (`type`), on a field. */
  const focusField = (f: Field, type: boolean): void => {
    void setFocus(`add-${f}`);
    if (type && !u.tv) refs[f].current?.focus();
  };
  // Return goes down the fields in order; the last one submits.
  const order: Field[] = ['url', ...shown, ...(guides ? (['epg'] as const) : [])];
  const nextOf = (f: Field): (() => void) | undefined => {
    const n = order[order.indexOf(f) + 1];
    return n ? () => focusField(n, true) : undefined;
  };
  const set =
    (key: keyof AddForm) =>
    (v: string): void => {
      setForm((f) => ({ ...f, [key]: v }));
      setError(undefined);
      // A new link drops the check of the old one.
      if (key === 'url' && busy) {
        ctl.current?.abort();
        setBusy(false);
      }
    };
  const close = (): void => {
    ctl.current?.abort();
    nav.back();
  };
  /** Added: the form goes, and the chooser it came from with it. */
  const done = (): void => {
    nav.back();
    if (isChooser(nav.top())) nav.back();
  };

  const submit = (playlist?: boolean): void => {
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
    sources.add(input, c.signal, entry?.id, !entry && scope === 'me' ? profiles.now().id : undefined).then(
      (r) => {
        if (c.signal.aborted) return;
        setBusy(false);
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
        if (entry) {
          toast(t.saved.replace('{name}', name));
          done();
          return;
        }
        // Where it went (Play order or Extras), and the focus on its row.
        const went = addedPlace(r.entry.id, t, lang);
        toast(went.text);
        done();
        after(() => {
          if (doesFocusableExist(went.row)) void setFocus(went.row);
        });
      },
      (e: unknown) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setAskedPlaylist(undefined);
        setError(addErrorKey(e));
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
      : error && error !== 'empty' && (error !== 'missing' || !missing)
        ? t.errors[error]
        : undefined;
  const gap = u.stacked ? 12 : u.px(24);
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
  // The source's own guide comes by itself: a link of the user's is an extra, below the main action.
  const guideAdd =
    guides || !spec.guide || ask ? null : (
      <View testID="add-guide-extra" style={{ marginTop: gap * 2, alignItems: u.stacked ? 'stretch' : 'flex-start' }}>
        <Text variant="caption" tone="ash" style={{ marginBottom: u.stacked ? 8 : u.px(12) }}>
          {t.guideAuto}
        </Text>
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
  const title = entry ? t.editLink : link ? t.addTitle : t.kindName[k];
  // Android TV: the fields on the page, typed on a phone; what it sends fills them, and Add stays the user's.
  const phone = platform.phoneInput ? (
    <PhoneInput
      title={title}
      fields={order.map((f) => ({
        id: f,
        label: f === 'url' ? urlLabel : f === 'epg' ? t.guide : label(f),
        ...(f === 'pass' ? { secret: true } : {}),
        ...(f === 'url' || f === 'epg' ? { url: true } : {}),
      }))}
      onValues={(v) => {
        setForm((f) => ({ ...f, ...v }));
        setError(undefined);
        if (v.url !== undefined && busy) {
          ctl.current?.abort();
          setBusy(false);
        }
        after(() => {
          void setFocus('add-go');
        });
      }}
      focusKey="add-phone"
    />
  ) : null;
  const column = { paddingHorizontal: u.gutter, maxWidth: u.stacked ? undefined : u.px(1000) + 2 * u.gutter };
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      {/* The bar below keeps clear of the home indicator, which the keyboard covers too: the padding leaves it out. */}
      <KeyboardAvoidingView
        enabled={!platform.keyboardOverlay}
        behavior="padding"
        keyboardVerticalOffset={-insets.bottom}
        style={{ flex: 1 }}
        testID="settings-form"
      >
        <View style={column}>
          <Header close title={title} onBack={close} />
        </View>
        <ScrollPage contentStyle={[column, { paddingTop: u.stacked ? 12 : u.px(24), paddingBottom: gap * 2 }]}>
          {/* Above the link: the remote starts on the link, Up reaches it; Down from the link is still the button. */}
          {entry ? null : (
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
              <Text variant="caption" tone="ash" style={{ marginTop: 8 }}>
                {scope === 'all' ? t.scopeAllNote : t.scopeMeNote}
              </Text>
            </View>
          )}
          <TextField
            ref={refs.url}
            label={urlLabel}
            value={form.url}
            onChangeText={set('url')}
            keyboard="url"
            placeholder={spec.placeholder}
            autoFocus={!entry}
            returnKeyType={nextOf('url') ? 'next' : 'go'}
            {...(nextOf('url') ? { nextFocus: nextOf('url')! } : {})}
            focusKey="add-url"
            testID="add-url"
            {...(entry ? { note: t.editNote } : link ? { note: t.linkNote } : {})}
            {...(error === 'empty' ? { error: t.errors.empty } : {})}
            onSubmit={() => submit()}
          />
          {message ? (
            <Text variant="body" tone="ember" testID="add-error" style={{ marginBottom: gap }}>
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
              returnKeyType={nextOf(n) ? 'next' : 'go'}
              {...(nextOf(n) ? { nextFocus: nextOf(n)! } : {})}
              focusKey={`add-${n}`}
              testID={`add-${n}`}
              {...(n === 'mac' ? { placeholder: '00:1A:79:00:00:00' } : {})}
              {...(missing === n ? { error: t.errors.missing } : {})}
              onSubmit={() => submit()}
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
              returnKeyType="go"
              focusKey="add-epg"
              testID="add-epg"
              note={entry ? t.guideEditNote : t.guideNote}
              onSubmit={() => submit()}
            />
          ) : null}
          {ask ? (
            <View testID="add-playlist-ask" style={{ marginTop: gap }}>
              <Text variant="body" style={{ marginBottom: gap }}>
                {t.playlistAsk}
              </Text>
              <Actions stack={u.stacked}>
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
          ) : u.stacked ? null : (
            <View style={{ marginTop: gap }}>
              <Actions>
                {go}
                {phone}
              </Actions>
            </View>
          )}
          {guideAdd}
        </ScrollPage>
        {u.stacked && !ask ? (
          <View
            style={{
              paddingHorizontal: u.gutter,
              paddingTop: 12,
              paddingBottom: 12 + insets.bottom,
              backgroundColor: color.ink,
              borderTopWidth: 1,
              borderTopColor: veil(0.08),
            }}
          >
            {go}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </View>
  );
}
