// Add a source, or change the link and sign-in of one (`id`): a full-screen page without the menu. One field (paste a
// link); the sign-in fields appear only while the link is the one the source asked them for; a link that does not
// look like a playlist is asked about before anything is fetched. On a phone the main action sits on the keyboard
// (KeyboardAvoidingView pads the page by the keyboard); elsewhere it follows the fields.
import { useEffect, useRef, useState, type ReactElement, type RefObject } from 'react';
import { KeyboardAvoidingView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStrings } from '../../i18n';
import { nav } from '../../nav';
import { sources, useSources } from '../../state';
import { Button, Header, ScrollPage, Text, TextField, color, setFocus, toast, veil } from '../../ui';
import type { TextFieldHandle } from '../../ui';
import { useFrame, useInitialFocus } from '../../shell/screen';
import { Actions } from './controls';
import { GonePage } from './Sources';
import { addErrorKey, addInput, visibleNeeds, type AddErrorKey, type AddForm, type Asked, type Need } from './model';
import { strings } from './strings';

const NEED_ORDER: readonly Need[] = ['user', 'pass', 'mac'];
const EMPTY: AddForm = { url: '', user: '', pass: '', mac: '', epg: '' };
type Field = 'url' | Need | 'epg';

const after = (f: () => void): void => {
  requestAnimationFrame(() => requestAnimationFrame(f));
};

export function SourceForm({ id }: { id?: string }): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const insets = useSafeAreaInsets();
  const t = useStrings(strings);
  const entry = useSources((s) => (id === undefined ? undefined : s.entries.find((e) => e.id === id)));
  const [form, setForm] = useState<AddForm>(EMPTY);
  const [asked, setAsked] = useState<Asked | undefined>();
  /** The link the playlist question is about. */
  const [askedPlaylist, setAskedPlaylist] = useState<string | undefined>();
  const [guides, setGuides] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AddErrorKey | undefined>();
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

  const needs = visibleNeeds(asked, form.url);
  const ask = askedPlaylist !== undefined && askedPlaylist === form.url.trim();
  const filled = (n: Need): boolean => (n === 'pass' ? !!form.pass : !!form[n].trim());
  /** The remote's focus, and on touch the keyboard (`type`), on a field. */
  const focusField = (f: Field, type: boolean): void => {
    void setFocus(`add-${f}`);
    if (type && !u.tv) refs[f].current?.focus();
  };
  // Return goes down the fields in order; the last one submits.
  const order: Field[] = ['url', ...needs, ...(guides ? (['epg'] as const) : [])];
  const nextOf = (f: Field): (() => void) | undefined => {
    const n = order[order.indexOf(f) + 1];
    return n ? () => focusField(n, true) : undefined;
  };
  const set =
    (k: keyof AddForm) =>
    (v: string): void => {
      setForm((f) => ({ ...f, [k]: v }));
      setError(undefined);
      // A new link drops the check of the old one.
      if (k === 'url' && busy) {
        ctl.current?.abort();
        setBusy(false);
      }
    };
  const close = (): void => {
    ctl.current?.abort();
    nav.back();
  };

  const submit = (playlist?: boolean): void => {
    if (busy) return;
    const input = addInput(form, needs, playlist);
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
    sources.add(input, c.signal, entry?.id).then(
      (r) => {
        if (c.signal.aborted) return;
        setBusy(false);
        if ('needs' in r) {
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
        toast((entry ? t.saved : t.added).replace('{name}', name));
        nav.back();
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
  const guideAdd = guides ? null : (
    <Button
      icon="plus"
      label={t.guideAdd}
      focusKey="add-guide"
      testID="add-guide"
      onPress={() => {
        setGuides(true);
        after(() => focusField('epg', true));
      }}
    />
  );
  const column = { paddingHorizontal: u.gutter, maxWidth: u.stacked ? undefined : u.px(1000) + 2 * u.gutter };
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      {/* The bar below keeps clear of the home indicator, which the keyboard covers too: the padding leaves it out. */}
      <KeyboardAvoidingView
        behavior="padding"
        keyboardVerticalOffset={-insets.bottom}
        style={{ flex: 1 }}
        testID="settings-form"
      >
        <View style={column}>
          <Header close title={entry ? t.editLink : t.addTitle} onBack={close} />
        </View>
        <ScrollPage contentStyle={[column, { paddingTop: u.stacked ? 12 : u.px(24), paddingBottom: gap * 2 }]}>
          <TextField
            ref={refs.url}
            label={t.link}
            value={form.url}
            onChangeText={set('url')}
            keyboard="url"
            placeholder="http://"
            autoFocus={!entry}
            returnKeyType={nextOf('url') ? 'next' : 'go'}
            {...(nextOf('url') ? { nextFocus: nextOf('url')! } : {})}
            focusKey="add-url"
            testID="add-url"
            note={entry ? t.editNote : t.linkNote}
            {...(error === 'empty' ? { error: t.errors.empty } : {})}
            onSubmit={() => submit()}
          />
          {error && error !== 'empty' && error !== 'missing' ? (
            <Text variant="body" tone="ember" testID="add-error" style={{ marginBottom: gap }}>
              {t.errors[error]}
            </Text>
          ) : null}
          {needs.length ? (
            <Text variant="caption" tone="ash" style={{ marginBottom: gap }}>
              {t.needsNote}
            </Text>
          ) : null}
          {needs.map((n) => (
            <TextField
              key={n}
              ref={refs[n]}
              label={labels[n]}
              value={form[n]}
              onChangeText={set(n)}
              secret={n === 'pass'}
              returnKeyType={nextOf(n) ? 'next' : 'go'}
              {...(nextOf(n) ? { nextFocus: nextOf(n)! } : {})}
              focusKey={`add-${n}`}
              testID={`add-${n}`}
              {...(n === 'mac' ? { placeholder: '00:1A:79:00:00:00' } : {})}
              {...(error === 'missing' && n === needs.find((x) => !filled(x)) ? { error: t.errors.missing } : {})}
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
          ) : u.stacked ? (
            guideAdd ? (
              <View style={{ alignItems: 'flex-start', marginTop: gap }}>{guideAdd}</View>
            ) : null
          ) : (
            <View style={{ marginTop: gap }}>
              <Actions>
                {go}
                {guideAdd}
              </Actions>
            </View>
          )}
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
