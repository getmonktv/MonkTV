// Settings: section tabs on the left and their pane on the right (phones: chips on top, the pane below). The remote
// moves between tabs and the pane; a focused tab opens its pane after 200 ms of rest, OK enters it, Back in the pane
// returns to its tab before the shell's ladder. Overlays (add a source, remove, a choice) sit above both.
import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';
import { ScrollView, View } from 'react-native';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { createCatalog } from '@monktv/catalog';
import { config, type AppConfig } from '../../config';
import { currentLocale, useStrings } from '../../i18n';
import { useBack } from '../../nav';
import { settings, useCatalog, useSettings, type Settings as SettingsState } from '../../state';
import {
  Button,
  Dialog,
  Focusable,
  Line,
  ScrollPage,
  Text,
  TextField,
  color,
  focusIfLost,
  motion,
  setFocus,
  toast,
  useUi,
  veil,
} from '../../ui';
import { SCREEN_FOCUS, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Actions, ChoiceSheet, PaneHead, type ChoiceOption } from './controls';
import { MEDIA_LANGS, audioChoice, audioPatch, textChoice, textPatch, withCurrent, type MediaLang } from './model';
import { ADD_KEY, AddSheet, RemoveDialog, SourcesPane } from './Sources';
import { strings, type SettingsStrings } from './strings';

type SectionId = keyof SettingsStrings['sections'];
const SECTIONS: readonly SectionId[] = ['sources', 'catalog', 'playback', 'language', 'parental', 'about'];
const tabKey = (id: SectionId): string => `settings-${id}`;
const PANE = 'settings-pane';

type Overlay =
  | { kind: 'add' }
  | { kind: 'edit'; pos: number }
  | { kind: 'remove'; pos: number }
  | { kind: 'licenses' }
  | { kind: 'pin'; title: string; check?: string; onDone(pin: string): void }
  | { kind: 'choice'; title: string; options: ChoiceOption[]; value: string; onPick(v: string): void };

export default function Screen({ params }: ScreenProps): ReactElement {
  const frame = useFrame();
  const { u } = frame;
  const t = useStrings(strings);
  const [section, setSection] = useState<SectionId>('sources');
  // { pane: 'sources' } (the title page's "Add a source"): the add form is open on arrival.
  const [overlay, setOverlay] = useState<Overlay | undefined>(() =>
    params.pane === 'sources' ? { kind: 'add' } : undefined,
  );
  // An overlay that closes gives the focus back to what opened it; when that is gone (the form opened on arrival), to
  // the pane's main action.
  const close = useCallback(() => {
    setOverlay(undefined);
    requestAnimationFrame(() => requestAnimationFrame(() => focusIfLost(ADD_KEY, SCREEN_FOCUS)));
  }, []);

  // A focused tab opens its pane once the remote rests on it.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = (): void => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => hold, []);
  const onTabFocus = (id: SectionId): void => {
    hold();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setSection(id);
    }, motion.railRestMs);
  };
  const onTabPress = (id: SectionId): void => {
    hold();
    setSection(id);
    // OK enters the pane (it mounts with the section). A tap only switches.
    if (!u.stacked)
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          void setFocus(PANE);
        }),
      );
  };

  const pane = useFocusable({ focusKey: PANE, trackChildren: true, saveLastFocusedChild: false });
  // Back in the pane goes to its tab; on a tab it reaches the shell (menu, then the exit prompt).
  useBack(() => {
    if (!pane.hasFocusedChild) return false;
    void setFocus(tabKey(section));
    return true;
  }, !u.stacked && !overlay);

  useInitialFocus(params.pane === 'sources' ? undefined : tabKey('sources'));

  const content = <Pane id={section} t={t} open={setOverlay} />;
  const tabs = SECTIONS.map((id) => (
    <Tab key={id} id={id} label={t.sections[id]} selected={id === section} onFocus={onTabFocus} onPress={onTabPress} />
  ));

  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      {u.stacked ? (
        <View style={{ flex: 1, paddingTop: frame.top + 16 }}>
          <Text variant="title" style={{ paddingHorizontal: u.gutter, marginBottom: 12 }}>
            {t.title}
          </Text>
          <View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: u.gutter, paddingBottom: 12 }}
            >
              {tabs}
            </ScrollView>
          </View>
          <FocusContext.Provider value={pane.focusKey}>
            <View ref={pane.ref} style={{ flex: 1 }}>
              <ScrollPage
                key={section}
                contentStyle={{ paddingHorizontal: u.gutter, paddingTop: 8, paddingBottom: frame.bottom + 24 }}
              >
                {content}
              </ScrollPage>
            </View>
          </FocusContext.Provider>
        </View>
      ) : (
        <View style={{ flex: 1, paddingTop: frame.top + u.px(72) }}>
          <Text variant="title" style={{ paddingLeft: u.gutter, marginBottom: u.px(40) }}>
            {t.title}
          </Text>
          <View style={{ flex: 1, flexDirection: 'row' }}>
            <TabColumn section={section}>{tabs}</TabColumn>
            <FocusContext.Provider value={pane.focusKey}>
              <View ref={pane.ref} style={{ flex: 1 }}>
                <ScrollPage
                  key={section}
                  contentStyle={{
                    paddingLeft: u.px(56),
                    paddingRight: u.gutter,
                    paddingTop: u.px(8),
                    paddingBottom: u.px(120),
                    maxWidth: u.px(1240),
                  }}
                >
                  {content}
                </ScrollPage>
              </View>
            </FocusContext.Provider>
          </View>
        </View>
      )}
      {overlay?.kind === 'add' ? <AddSheet t={t} onClose={close} /> : null}
      {overlay?.kind === 'edit' ? <AddSheet t={t} edit={overlay.pos} onClose={close} /> : null}
      {overlay?.kind === 'remove' ? <RemoveDialog t={t} pos={overlay.pos} onClose={close} /> : null}
      {overlay?.kind === 'choice' ? (
        <ChoiceSheet
          title={overlay.title}
          options={overlay.options}
          value={overlay.value}
          onPick={overlay.onPick}
          onClose={close}
        />
      ) : null}
      {overlay?.kind === 'pin' ? (
        <PinDialog
          key={overlay.title}
          t={t}
          title={overlay.title}
          check={overlay.check}
          onDone={overlay.onDone}
          onClose={close}
        />
      ) : null}
      {overlay?.kind === 'licenses' ? (
        <Dialog
          title={t.licenses}
          focusKey="settings-licenses-dialog"
          onClose={close}
          testID="settings-licenses-dialog"
        >
          <Text variant="body" tone="ash">
            {t.licensesBody}
          </Text>
          <Actions top>
            <Button label={t.close} focusKey="licenses-close" onPress={close} />
          </Actions>
        </Dialog>
      ) : null}
    </View>
  );
}

/** The tab column remembers its last tab, and enters on the open one. */
function TabColumn({ section, children }: { section: SectionId; children: ReactElement[] }): ReactElement {
  const u = useUi();
  const { ref, focusKey } = useFocusable({
    focusKey: 'settings-tabs',
    saveLastFocusedChild: true,
    trackChildren: false,
    preferredChildFocusKey: tabKey(section),
  });
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={{ width: u.px(420), paddingLeft: u.gutter }}>
        {children}
      </View>
    </FocusContext.Provider>
  );
}

function Tab({
  id,
  label,
  selected,
  onFocus,
  onPress,
}: {
  id: SectionId;
  label: string;
  selected: boolean;
  onFocus(id: SectionId): void;
  onPress(id: SectionId): void;
}): ReactElement {
  const u = useUi();
  const st = u.stacked
    ? {
        height: 40,
        paddingHorizontal: 16,
        marginRight: 8,
        borderRadius: u.radius.pill,
        justifyContent: 'center' as const,
        backgroundColor: selected ? color.bone : color.stone,
      }
    : {
        height: u.px(72),
        paddingHorizontal: u.px(28),
        marginBottom: u.px(8),
        borderRadius: u.radius.pill,
        justifyContent: 'center' as const,
        backgroundColor: selected ? veil(0.1) : 'transparent',
      };
  const tone = u.stacked ? (selected ? 'ink' : 'bone') : selected ? 'bone' : 'ash';
  return (
    <Focusable
      focusKey={tabKey(id)}
      testID={`settings-tab-${id}`}
      role="tab"
      label={label}
      ringRadius={u.radius.pill}
      lift={false}
      style={st}
      onFocus={() => onFocus(id)}
      onPress={() => onPress(id)}
    >
      <Text
        variant={u.stacked ? 'caption' : 'heading'}
        tone={tone}
        numberOfLines={1}
        style={{ fontWeight: selected ? '700' : '500' }}
      >
        {label}
      </Text>
    </Focusable>
  );
}

function Pane({ id, t, open }: { id: SectionId; t: SettingsStrings; open(o: Overlay): void }): ReactElement {
  switch (id) {
    case 'sources':
      return (
        <SourcesPane
          t={t}
          onAdd={() => open({ kind: 'add' })}
          onEdit={(pos) => open({ kind: 'edit', pos })}
          onRemove={(pos) => open({ kind: 'remove', pos })}
        />
      );
    case 'catalog':
      return <CatalogPane t={t} />;
    case 'playback':
      return <PlaybackPane t={t} open={open} />;
    case 'language':
      return <LanguagePane t={t} />;
    case 'parental':
      return <ParentalPane t={t} open={open} />;
    case 'about':
      return <AboutPane t={t} open={open} />;
  }
}

function CatalogPane({ t }: { t: SettingsStrings }): ReactElement {
  const u = useUi();
  const catalog = useCatalog();
  const saved = useSettings((s) => s.tmdbKey);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  // A key is checked with one catalog request before it replaces the one in use.
  const submit = (): void => {
    const key = draft.trim();
    if (busy || key === saved) return;
    if (!key) {
      settings.update({ tmdbKey: '' });
      toast(t.keyCleared);
      return;
    }
    const c = new AbortController();
    ctl.current = c;
    setBusy(true);
    setError(undefined);
    const row = createCatalog({ tmdbKey: key, language: currentLocale() }).rows()[0];
    (row ? row.load(1, c.signal) : Promise.resolve([])).then(
      () => {
        if (c.signal.aborted) return;
        setBusy(false);
        settings.update({ tmdbKey: key });
        toast(t.keySaved);
      },
      (e: { status?: number }) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setError(e && (e.status === 401 || e.status === 403) ? t.keyRejected : t.keyUnchecked);
      },
    );
  };
  const clear = (): void => {
    ctl.current?.abort();
    setBusy(false);
    setDraft('');
    setError(undefined);
    settings.update({ tmdbKey: '' });
    toast(t.keyCleared);
  };
  return (
    <View testID="settings-catalog">
      <PaneHead body={t.catalogBody} />
      <TextField
        label={t.tmdbKey}
        value={draft}
        onChangeText={(v) => {
          setDraft(v);
          setError(undefined);
        }}
        focusKey="settings-tmdb"
        testID="settings-tmdb"
        note={config.tmdbKey ? t.tmdbKeyNote : t.tmdbKeyNoteNoBundled}
        {...(error ? { error } : {})}
        onSubmit={submit}
      />
      <Actions>
        <Button
          primary
          label={busy ? `${t.save}…` : t.save}
          focusKey="settings-tmdb-save"
          testID="settings-tmdb-save"
          onPress={submit}
        />
        {saved ? (
          <Button label={t.clearKey} focusKey="settings-tmdb-clear" testID="settings-tmdb-clear" onPress={clear} />
        ) : null}
      </Actions>
      {/* The catalogue's credit: plain text, not a setting. */}
      <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 24 : u.px(48) }} testID="settings-attribution">
        {catalog.attribution}
      </Text>
    </View>
  );
}

function PlaybackPane({ t, open }: { t: SettingsStrings; open(o: Overlay): void }): ReactElement {
  const audio = useSettings(audioChoice);
  const text = useSettings(textChoice);
  const autoplay = useSettings((s) => s.autoplayNext);
  const name = (v: string): string => (v ? (t.langs[v as MediaLang] ?? v) : t.deviceLanguage);
  const audioOptions = withCurrent([''].concat(MEDIA_LANGS), audio).map((v) => ({ value: v, label: name(v) }));
  const textOptions = withCurrent(['off'].concat(MEDIA_LANGS), text).map((v) => ({
    value: v,
    label: v === 'off' ? t.off : name(v),
  }));
  return (
    <View testID="settings-playback">
      <PaneHead body={t.playbackBody} />
      <Line
        label={t.audio}
        value={name(audio)}
        focusKey="settings-audio"
        testID="settings-audio"
        onPress={() =>
          open({
            kind: 'choice',
            title: t.audio,
            options: audioOptions,
            value: audio,
            onPick: (v) => settings.update(audioPatch(v)),
          })
        }
      />
      <Line
        label={t.subtitles}
        value={text === 'off' ? t.off : name(text)}
        focusKey="settings-subtitles"
        testID="settings-subtitles"
        onPress={() =>
          open({
            kind: 'choice',
            title: t.subtitles,
            options: textOptions,
            value: text,
            onPick: (v) => settings.update(textPatch(v)),
          })
        }
      />
      <Line
        label={t.autoplay}
        note={t.autoplayNote}
        checked={autoplay}
        focusKey="settings-autoplay"
        testID="settings-autoplay"
        onPress={() => settings.update({ autoplayNext: !settings.getState().autoplayNext })}
      />
    </View>
  );
}

const APP_LANGS: ReadonlyArray<{ value: SettingsState['language']; endonym?: string }> = [
  { value: 'auto' },
  { value: 'en', endonym: 'English' },
  { value: 'it', endonym: 'Italiano' },
];

function LanguagePane({ t }: { t: SettingsStrings }): ReactElement {
  const language = useSettings((s) => s.language);
  return (
    <View testID="settings-language">
      <PaneHead body={t.languageBody} />
      {APP_LANGS.map((l) => (
        <Line
          key={l.value}
          label={l.endonym ?? t.deviceLanguage}
          selected={language === l.value}
          focusKey={`settings-lang-${l.value}`}
          testID={`settings-lang-${l.value}`}
          onPress={() => settings.update({ language: l.value })}
        />
      ))}
    </View>
  );
}

function ParentalPane({ t, open }: { t: SettingsStrings; open(o: Overlay): void }): ReactElement {
  const adult = useSettings((s) => s.showAdult);
  const pin = useSettings((s) => s.pin);
  const focusBack = (key: string): void => {
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        void setFocus(key);
      }),
    );
  };
  // Showing adult content needs the PIN; hiding it never does.
  const toggle = (): void => {
    if (adult || !pin) {
      settings.update({ showAdult: !adult });
      return;
    }
    open({
      kind: 'pin',
      title: t.pinEnter,
      check: pin,
      onDone: () => {
        settings.update({ showAdult: true });
        focusBack('settings-adult');
      },
    });
  };
  const setPin = (): void =>
    open({
      kind: 'pin',
      title: t.pinNew,
      onDone: (p) => {
        settings.update({ pin: p, showAdult: false });
        toast(t.pinSaved);
        focusBack('settings-pin');
      },
    });
  const change = (): void => open({ kind: 'pin', title: t.pinEnter, check: pin, onDone: () => setPin() });
  const remove = (): void =>
    open({
      kind: 'pin',
      title: t.pinEnter,
      check: pin,
      onDone: () => {
        settings.update({ pin: '' });
        toast(t.pinRemoved);
        focusBack('settings-pin');
      },
    });
  return (
    <View testID="settings-parental">
      <PaneHead body={t.parentalBody} />
      <Line
        label={t.showAdult}
        note={pin ? t.showAdultNotePin : t.showAdultNote}
        checked={adult}
        focusKey="settings-adult"
        testID="settings-adult"
        onPress={toggle}
      />
      <Line
        label={pin ? t.pinChange : t.pinSet}
        note={pin ? undefined : t.pinNote}
        focusKey="settings-pin"
        testID="settings-pin"
        onPress={pin ? change : setPin}
      />
      {pin ? (
        <Line label={t.pinRemove} focusKey="settings-pin-remove" testID="settings-pin-remove" onPress={remove} />
      ) : null}
    </View>
  );
}

/** Asks for a PIN: the current one (`check`), or a new one (4 to 8 digits). */
function PinDialog({
  t,
  title,
  check,
  onDone,
  onClose,
}: {
  t: SettingsStrings;
  title: string;
  check?: string;
  onDone(pin: string): void;
  onClose(): void;
}): ReactElement {
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | undefined>();
  const submit = (): void => {
    const v = value.trim();
    if (check !== undefined ? v !== check : !/^\d{4,8}$/.test(v)) {
      setError(check !== undefined ? t.pinWrong : t.pinShape);
      return;
    }
    onClose();
    onDone(v);
  };
  return (
    <Dialog title={title} focusKey="settings-pin-dialog" onClose={onClose} testID="settings-pin-dialog">
      <TextField
        label={t.pin}
        value={value}
        onChangeText={(v) => {
          setValue(v.replace(/\D/g, '').slice(0, 8));
          setError(undefined);
        }}
        secret
        keyboard="numeric"
        focusKey="pin-input"
        testID="pin-input"
        {...(error ? { error } : {})}
        onSubmit={submit}
      />
      <Actions>
        <Button primary label={t.pinOk} focusKey="pin-ok" testID="pin-ok" onPress={submit} />
        <Button label={t.cancel} focusKey="pin-cancel" testID="pin-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}

function AboutPane({ t, open }: { t: SettingsStrings; open(o: Overlay): void }): ReactElement {
  const u = useUi();
  const version = (config as AppConfig & { version?: string }).version ?? '0.1.0';
  return (
    <View testID="settings-about">
      <PaneHead title="MonkTV" body={t.version.replace('{v}', version)} />
      <Text variant="body" style={{ marginBottom: u.stacked ? 20 : u.px(40) }}>
        {t.privacy}
      </Text>
      <Line
        label={t.licenses}
        focusKey="settings-licenses"
        testID="settings-licenses"
        onPress={() => open({ kind: 'licenses' })}
      />
    </View>
  );
}
