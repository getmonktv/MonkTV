// Settings. Every page is an entry of this screen (`params.page`, and `id` for a source), so Back, the browser's Back
// and Android's Back step through them. Phones: the root is a list of categories, each pushed as a page (an iPhone
// pushes the root itself in the section shown, from Home's gear: then it has Back). Wide screens
// and TVs: the root is two panes, the categories on the left and the open one on the right (a focused category opens
// after the remote rests on it, OK enters it, Back in it returns to its category); deeper pages are pushed. The add /
// change-link form and the Home row form are pages of their own without the menu.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { View } from 'react-native';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { createCatalog } from '@monktv/catalog';
import { trailers } from '@monktv/player';
import { platform } from '../../platform';
import { config } from '../../config';
import { currentLocale, useStrings } from '../../i18n';
import { useBack, usePushed } from '../../nav';
import {
  getAccounts,
  settings,
  useAccounts,
  useCatalog,
  useKids,
  useProfile,
  useProfiles,
  useSettings,
  useSources,
  type Settings as SettingsState,
} from '../../state';
import { PinDialog, profileName } from '../../shell/Profiles';
import { shellStrings } from '../../shell/strings';
import {
  Button,
  Dialog,
  ACCENTS,
  ACCENT_TONES,
  Focusable,
  Icon,
  Line,
  ScrollPage,
  Text,
  TextField,
  motion,
  ringRoom,
  setFocus,
  toast,
  color,
  tint,
  useUi,
  veil,
  type IconName,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Actions, ChoiceSheet, Page, Section, type ChoiceOption } from './controls';
import { KindPage, SourceForm } from './Form';
import {
  MEDIA_LANGS,
  audioChoice,
  audioPatch,
  isAddKind,
  sourcesFocus,
  textChoice,
  textPatch,
  withCurrent,
  type AddKind,
  type MediaLang,
} from './model';
import { HomeRowsBody, RowForm, useHomeRows } from './HomeRows';
import { AccountsBody } from './Accounts';
import { ProfilePage, ProfilesBody } from './Profiles';
import { GroupsPage, SourcePage, SourcesBody, useSourcesValue, type Go } from './Sources';
import { strings, type CategoryId, type SettingsStrings } from './strings';
import { SetupPage, type SetupStep } from './Setup';

const ALL: readonly CategoryId[] = [
  'sources',
  'home',
  'playback',
  'languages',
  'appearance',
  'adult',
  'profiles',
  'accounts',
  'about',
];
/** Accounts only when the build has a Trakt or SIMKL key (asked at render: the shell configures the keys). */
const categories = (): CategoryId[] =>
  ALL.filter((c) => c !== 'accounts' || getAccounts().getState().available.length > 0);
/** A kids profile manages nothing but which profile is in use. */
const KIDS: readonly CategoryId[] = ['profiles'];
const ICONS: Record<CategoryId, IconName> = {
  sources: 'sources',
  home: 'home',
  accounts: 'refresh',
  playback: 'play',
  languages: 'language',
  appearance: 'appearance',
  adult: 'lock',
  profiles: 'profile',
  about: 'info',
};
/** Where the remote starts on a category page. */
const FIRST: Record<CategoryId, string> = {
  sources: 'settings-add',
  home: 'settings-home-add',
  accounts: 'settings-account-trakt',
  playback: 'settings-autoplay',
  languages: 'settings-lang-auto',
  appearance: 'settings-theme-blue',
  adult: 'settings-adult',
  profiles: 'settings-profile-switch',
  about: 'settings-tmdb',
};
const THEMES = ['blue', 'oled', 'light'] as const;
const tabKey = (id: CategoryId): string => `settings-tab-${id}`;
const PANE = 'settings-pane';
const VERSION = config.version ?? '';

type PageId = CategoryId | 'add' | 'edit' | 'source' | 'groups' | 'row' | 'profile' | 'setup';
/** `kind`: the kind of source the add page is for (absent: choose one). */
type Params = { page?: PageId; id?: string; kind?: AddKind };
/** What a page restores when Back returns to it: the open category (wide root) and the control the focus was on. */
interface Saved {
  section?: CategoryId;
  focus?: string;
  /** The guided setup's step. */
  step?: SetupStep;
}

const isCategory = (p: string | undefined): p is CategoryId => categories().indexOf(p as CategoryId) >= 0;

export default function Screen({ params, saved, save }: ScreenProps<Params, Saved>): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const go =
    (section?: CategoryId): Go =>
    (to, from) =>
      pushFrom(save, { ...(section ? { section } : {}), focus: from }, 'settings', to);
  // Before a change that remounts the screen (a theme): where it is, so the focus comes back to the same line.
  const keep =
    (section?: CategoryId) =>
    (focus: string): void =>
      save({ ...(section ? { section } : {}), focus });
  // A kids profile reaches only Profiles, whatever opened Settings (an empty state's Add a source).
  const kids = useKids();
  const page = kids && params.page !== 'profiles' ? undefined : params.page;
  if (params.page === 'setup')
    return (
      <SetupPage
        t={t}
        step={saved?.step}
        save={save}
        look={<AppearanceBody t={t} keep={(focus) => save({ ...saved, focus })} />}
      />
    );
  if (page === 'profile' && params.id) return <ProfilePage t={t} id={params.id} />;
  if (page === 'row') return <RowForm t={t} {...(params.id ? { id: params.id } : {})} />;
  if (page === 'add')
    return isAddKind(params.kind) ? (
      <SourceForm kind={params.kind} />
    ) : (
      <KindPage
        {...focusOf(saved)}
        onPick={(kind, from) => pushFrom(save, { focus: from }, 'settings', { page: 'add', kind })}
      />
    );
  if (page === 'edit' && params.id) return <SourceForm id={params.id} />;
  if (page === 'source' && params.id) return <SourcePage id={params.id} go={go()} {...focusOf(saved)} />;
  if (page === 'groups' && params.id) return <GroupsPage id={params.id} />;
  if (isCategory(page)) return <CategoryPage id={page} go={go()} keep={keep()} saved={saved} />;
  const shown = kids ? KIDS : categories();
  return u.stacked ? (
    <PhoneRoot go={go()} saved={saved} shown={shown} />
  ) : (
    <WideRoot go={go} keep={keep} saved={saved} shown={shown} />
  );
}

const focusOf = (saved: Saved | undefined): { focus?: string } => (saved?.focus ? { focus: saved.focus } : {});

/** The focus to restore on a category: the saved control, else the category's first. */
function useRestore(id: CategoryId, saved: Saved | undefined, ready = true): string {
  const count = useSources((s) => s.entries.length);
  // One profile: no Switch profile, its own line comes first.
  const only = useProfiles((s) => (s.list.length > 1 ? undefined : s.list[0]!.id));
  const first =
    id === 'profiles' && only
      ? `settings-profile-${only}`
      : id === 'accounts'
        ? `settings-account-${getAccounts().getState().available[0]}`
        : FIRST[id];
  const key = id === 'sources' ? sourcesFocus(saved?.focus, count) : (saved?.focus ?? first);
  useInitialFocus(key, ready);
  return key;
}

function PhoneRoot({
  go,
  saved,
  shown,
}: {
  go: Go;
  saved: Saved | undefined;
  shown: readonly CategoryId[];
}): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const t = useStrings(strings);
  const src = useSourcesValue(t);
  const language = useSettings((s) => s.language);
  const adult = useSettings((s) => s.showAdult);
  const themeId = useSettings((s) => s.theme);
  const accentId = useSettings((s) => s.accent);
  const rows = useHomeRows();
  const own = rows.filter((r) => r.custom).length;
  const deep = usePushed();
  const profile = useProfile();
  const main = useStrings(shellStrings).profiles.main;
  const linked = useAccounts((s) =>
    s.available
      .filter((id) => !!s.accounts[id])
      .map((id) => getAccounts().name(id))
      .join(', '),
  );
  useInitialFocus(saved?.focus ?? `settings-go-${shown[0]}`);
  const values: Record<CategoryId, { text: string; tone: 'ash' | 'ember' } | undefined> = {
    sources: src,
    home: {
      text: (own ? t.homeValueOwn : t.homeValue).replace('{n}', String(rows.length)).replace('{k}', String(own)),
      tone: 'ash',
    },
    accounts: { text: linked || t.accountsNone, tone: 'ash' },
    playback: undefined,
    languages: { text: endonym(language) ?? t.deviceLanguage, tone: 'ash' },
    appearance: {
      text: t.appearanceValue
        .replace('{theme}', t.themes[themeId] ?? t.themes.blue)
        .replace('{accent}', t.accents[accentId] ?? t.accents.gold),
      tone: 'ash',
    },
    adult: { text: adult ? t.adultShown : t.adultHidden, tone: 'ash' },
    profiles: { text: profileName(profile, main), tone: 'ash' },
    about: { text: VERSION, tone: 'ash' },
  };
  const lines = shown.map((id) => {
    const v = values[id];
    return (
      <Line
        key={id}
        icon={ICONS[id]}
        label={t.sections[id]}
        {...(v ? { value: v.text, valueTone: v.tone } : {})}
        chevron
        focusKey={`settings-go-${id}`}
        testID={`settings-go-${id}`}
        onPress={() => go({ page: id }, `settings-go-${id}`)}
      />
    );
  });
  // Pushed in a section (an iPhone's: Home's gear, a player error's Open settings): a page with Back.
  if (deep)
    return (
      <Page header={{ title: t.title }} testID="settings-root">
        {lines}
      </Page>
    );
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <ScrollPage
        contentStyle={{ paddingHorizontal: u.gutter, paddingTop: frame.top + 16, paddingBottom: frame.bottom + 24 }}
        testID="settings-root"
      >
        <Text variant="title" accessibilityRole="header" style={{ marginBottom: 20 }}>
          {t.title}
        </Text>
        {lines}
      </ScrollPage>
    </View>
  );
}

function WideRoot({
  go,
  keep,
  saved,
  shown,
}: {
  go(section: CategoryId): Go;
  keep(section: CategoryId): (focus: string) => void;
  saved: Saved | undefined;
  shown: readonly CategoryId[];
}): ReactElement {
  const frame = useFrame();
  const u = frame.u;
  const t = useStrings(strings);
  const [chosen, setSection] = useState<CategoryId>(saved?.section ?? shown[0]!);
  const section = shown.indexOf(chosen) >= 0 ? chosen : shown[0]!;
  const count = useSources((s) => s.entries.length);
  useInitialFocus(
    saved?.focus ? (section === 'sources' ? sourcesFocus(saved.focus, count) : saved.focus) : tabKey(section),
  );

  // A focused tab opens its pane once the remote rests on it.
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hold = (): void => {
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => hold, []);
  const onTabFocus = (id: CategoryId): void => {
    hold();
    timer.current = setTimeout(() => {
      timer.current = undefined;
      setSection(id);
    }, motion.railRestMs);
  };
  const onTabPress = (id: CategoryId): void => {
    hold();
    setSection(id);
    // OK enters the pane (it mounts with the section).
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
  });

  return (
    <View style={{ flex: 1, paddingTop: frame.top + u.px(72) }} testID="screen-settings">
      <View style={{ flex: 1 }} testID="settings-root">
        <Text variant="title" accessibilityRole="header" style={{ paddingLeft: u.gutter, marginBottom: u.px(40) }}>
          {t.title}
        </Text>
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <TabColumn section={section}>
            {shown.map((id) => (
              <Tab
                key={id}
                id={id}
                label={t.sections[id]}
                selected={id === section}
                onFocus={onTabFocus}
                onPress={onTabPress}
              />
            ))}
          </TabColumn>
          <FocusContext.Provider value={pane.focusKey}>
            <View ref={pane.ref} style={{ flex: 1 }}>
              <ScrollPage
                key={section}
                contentStyle={{
                  paddingLeft: u.px(56),
                  paddingRight: u.gutter,
                  paddingBottom: u.px(120),
                  maxWidth: u.px(1240),
                }}
              >
                <CategoryBody id={section} t={t} go={go(section)} keep={keep(section)} />
              </ScrollPage>
            </View>
          </FocusContext.Provider>
        </View>
      </View>
    </View>
  );
}

/** The tab column remembers its last tab, and enters on the open one. */
function TabColumn({ section, children }: { section: CategoryId; children: ReactElement[] }): ReactElement {
  const u = useUi();
  const { ref, focusKey } = useFocusable({
    focusKey: 'settings-tabs',
    saveLastFocusedChild: true,
    trackChildren: false,
    preferredChildFocusKey: tabKey(section),
  });
  return (
    <FocusContext.Provider value={focusKey}>
      {/* The first tab's name in line with the pane's first line (taller, below the ring's room the pane keeps). */}
      <View ref={ref} style={{ width: u.px(420), paddingLeft: u.gutter, paddingTop: ringRoom(u) + u.px(8) }}>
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
  id: CategoryId;
  label: string;
  selected: boolean;
  onFocus(id: CategoryId): void;
  onPress(id: CategoryId): void;
}): ReactElement {
  const u = useUi();
  return (
    <Focusable
      focusKey={tabKey(id)}
      testID={tabKey(id)}
      role="tab"
      label={label}
      ringRadius={u.radius.pill}
      lift={false}
      style={{
        height: u.px(72),
        paddingHorizontal: u.px(28),
        marginBottom: u.px(8),
        borderRadius: u.radius.pill,
        justifyContent: 'center',
        backgroundColor: selected ? tint(0.12) : 'transparent',
      }}
      focusStyle={{ backgroundColor: selected ? tint(0.16) : veil(0.1) }}
      onFocus={() => onFocus(id)}
      onPress={() => onPress(id)}
    >
      <Text
        variant="heading"
        tone={selected ? 'accent' : 'ash'}
        numberOfLines={1}
        style={{ fontWeight: selected ? '700' : '500' }}
      >
        {label}
      </Text>
    </Focusable>
  );
}

/** A category pushed as a page (phones). */
function CategoryPage({
  id,
  go,
  keep,
  saved,
}: {
  id: CategoryId;
  go: Go;
  keep(focus: string): void;
  saved: Saved | undefined;
}): ReactElement {
  const t = useStrings(strings);
  useRestore(id, saved);
  return (
    <Page header={{ title: t.sections[id] }} testID={`settings-${id}-page`}>
      <CategoryBody id={id} t={t} go={go} keep={keep} />
    </Page>
  );
}

function CategoryBody({
  id,
  t,
  go,
  keep,
}: {
  id: CategoryId;
  t: SettingsStrings;
  go: Go;
  keep(focus: string): void;
}): ReactElement {
  switch (id) {
    case 'sources':
      return <SourcesBody t={t} go={go} />;
    case 'home':
      return <HomeRowsBody t={t} go={go} />;
    case 'accounts':
      return <AccountsBody />;
    case 'playback':
      return <PlaybackBody t={t} />;
    case 'languages':
      return <LanguagesBody t={t} />;
    case 'appearance':
      return <AppearanceBody t={t} keep={keep} />;
    case 'adult':
      return <AdultBody t={t} />;
    case 'profiles':
      return <ProfilesBody t={t} go={go} />;
    case 'about':
      return <AboutBody t={t} />;
  }
}

function PlaybackBody({ t }: { t: SettingsStrings }): ReactElement {
  const autoplay = useSettings((s) => s.autoplayNext);
  const autoSkip = useSettings((s) => s.autoSkip);
  const check = useSettings((s) => s.checkInUse);
  const trailerOn = useSettings((s) => s.trailers);
  return (
    <View testID="settings-playback">
      <Line
        label={t.autoplay}
        note={t.autoplayNote}
        checked={autoplay}
        focusKey="settings-autoplay"
        testID="settings-autoplay"
        onPress={() => settings.update({ autoplayNext: !settings.getState().autoplayNext })}
      />
      <Line
        label={t.autoSkip}
        note={t.autoSkipNote}
        checked={autoSkip}
        focusKey="settings-auto-skip"
        testID="settings-auto-skip"
        onPress={() => settings.update({ autoSkip: !settings.getState().autoSkip })}
      />
      <Line
        label={t.checkInUse}
        note={t.checkInUseNote}
        checked={check}
        focusKey="settings-check-in-use"
        testID="settings-check-in-use"
        onPress={() => settings.update({ checkInUse: !settings.getState().checkInUse })}
      />
      {trailers ? (
        <Line
          label={t.trailers}
          note={t.trailersNote}
          checked={trailerOn}
          focusKey="settings-trailers"
          testID="settings-trailers"
          onPress={() => settings.update({ trailers: !settings.getState().trailers })}
        />
      ) : null}
    </View>
  );
}

/** The theme and the accent (the whole app turns at once; the focus stays on the chosen line or swatch) and the
 *  Animations switch (not on slow devices, which have none). */
const LAYOUTS = ['monktv', 'cards'] as const;

function AppearanceBody({ t, keep }: { t: SettingsStrings; keep(focus: string): void }): ReactElement {
  const u = useUi();
  const id = useSettings((s) => s.theme);
  const layout = useSettings((s) => (s.layout === 'cards' ? 'cards' : 'monktv'));
  const motionOn = useSettings((s) => s.motion);
  return (
    <View testID="settings-appearance">
      <Section label={t.themeSection} />
      {THEMES.map((v) => (
        <Line
          key={v}
          label={t.themes[v]}
          note={t.themeNotes[v]}
          selected={id === v}
          focusKey={`settings-theme-${v}`}
          testID={`settings-theme-${v}`}
          onPress={() => {
            keep(`settings-theme-${v}`);
            settings.update({ theme: v });
          }}
        />
      ))}
      <Section label={t.accentSection} />
      <Swatches t={t} keep={keep} />
      {/* Wide screens only: phones keep their bar and Home either way. */}
      {u.stacked ? null : (
        <>
          <Section label={t.layoutSection} />
          {LAYOUTS.map((v) => (
            <Line
              key={v}
              label={t.layouts[v]}
              note={t.layoutNotes[v]}
              selected={layout === v}
              focusKey={`settings-layout-${v}`}
              testID={`settings-layout-${v}`}
              onPress={() => {
                keep(`settings-layout-${v}`);
                settings.update({ layout: v });
              }}
            />
          ))}
        </>
      )}
      {platform.lowEnd ? null : (
        <>
          <Section label={t.motionSection} />
          <Line
            label={t.animations}
            note={t.animationsNote}
            checked={motionOn}
            focusKey="settings-motion"
            testID="settings-motion"
            onPress={() => settings.update({ motion: !settings.getState().motion })}
          />
        </>
      )}
    </View>
  );
}

/** One round swatch per accent (in this theme's tone), in a row; the chosen one has a check. */
function Swatches({ t, keep }: { t: SettingsStrings; keep(focus: string): void }): ReactElement {
  const u = useUi();
  const id = useSettings((s) => s.accent);
  const d = u.stacked ? 44 : u.px(72);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: u.stacked ? 8 : u.px(12) }}>
      {ACCENTS.map((a) => {
        const tone = ACCENT_TONES[a][color.dark ? 'dark' : 'light'];
        const on = a === id;
        return (
          <Focusable
            key={a}
            focusKey={`settings-accent-${a}`}
            testID={`settings-accent-${a}`}
            label={t.accents[a]}
            role="button"
            ringRadius={u.radius.panel}
            style={{
              alignItems: 'center',
              width: u.stacked ? 72 : u.px(132),
              paddingVertical: u.stacked ? 8 : u.px(14),
              marginRight: u.stacked ? 4 : u.px(12),
              borderRadius: u.radius.panel,
            }}
            onPress={() => {
              keep(`settings-accent-${a}`);
              settings.update({ accent: a });
            }}
          >
            <View
              style={{
                width: d,
                height: d,
                borderRadius: d / 2,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: tone.accent,
                backgroundImage: `linear-gradient(to bottom, ${tone.accentHi}, ${tone.accent})`,
              }}
            >
              {on ? <Icon name="check" size={Math.round(d * 0.46)} color={tone.onAccent} /> : null}
            </View>
            <Text
              variant="caption"
              tone={on ? 'bone' : 'ash'}
              numberOfLines={1}
              style={{ marginTop: u.stacked ? 6 : u.px(10) }}
            >
              {t.accents[a]}
            </Text>
          </Focusable>
        );
      })}
    </View>
  );
}

const APP_LANGS: ReadonlyArray<{ value: SettingsState['language']; endonym?: string }> = [
  { value: 'auto' },
  { value: 'en', endonym: 'English' },
  { value: 'it', endonym: 'Italiano' },
];
const endonym = (l: SettingsState['language']): string | undefined => APP_LANGS.find((x) => x.value === l)?.endonym;

type Choice = { title: string; options: ChoiceOption[]; value: string; onPick(v: string): void };

function LanguagesBody({ t }: { t: SettingsStrings }): ReactElement {
  const language = useSettings((s) => s.language);
  const audio = useSettings(audioChoice);
  const text = useSettings(textChoice);
  const [choice, setChoice] = useState<Choice | undefined>();
  const name = (v: string): string => (v ? (t.langs[v as MediaLang] ?? v) : t.deviceLanguage);
  const textName = (v: string): string => (v === 'off' ? t.subtitlesOff : name(v));
  return (
    <View testID="settings-languages">
      <Section label={t.appLanguage} />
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
      <Section label={t.videoSection} />
      <Line
        label={t.audio}
        value={name(audio)}
        chevron
        focusKey="settings-audio"
        testID="settings-audio"
        onPress={() =>
          setChoice({
            title: t.audio,
            options: withCurrent([''].concat(MEDIA_LANGS), audio).map((v) => ({ value: v, label: name(v) })),
            value: audio,
            onPick: (v) => settings.update(audioPatch(v)),
          })
        }
      />
      <Line
        label={t.subtitles}
        value={textName(text)}
        chevron
        focusKey="settings-subtitles"
        testID="settings-subtitles"
        onPress={() =>
          setChoice({
            title: t.subtitles,
            options: withCurrent(['off'].concat(MEDIA_LANGS), text).map((v) => ({ value: v, label: textName(v) })),
            value: text,
            onPick: (v) => settings.update(textPatch(v)),
          })
        }
      />
      {choice ? (
        <ChoiceSheet
          title={choice.title}
          options={choice.options}
          value={choice.value}
          onPick={choice.onPick}
          onClose={() => setChoice(undefined)}
        />
      ) : null}
    </View>
  );
}

type PinAsk = { title: string; check?: string; onDone(pin: string): void };

function AdultBody({ t }: { t: SettingsStrings }): ReactElement {
  const adult = useSettings((s) => s.showAdult);
  const pin = useSettings((s) => s.pin);
  const [ask, setAsk] = useState<PinAsk | undefined>();
  // Showing adult content needs the PIN; hiding it never does.
  const toggle = (): void => {
    if (adult || !pin) {
      settings.update({ showAdult: !adult });
      return;
    }
    setAsk({ title: t.pinEnter, check: pin, onDone: () => settings.update({ showAdult: true }) });
  };
  const setPin = (): void =>
    setAsk({
      title: t.pinNew,
      onDone: (p) => {
        settings.update({ pin: p, showAdult: false });
        toast(t.pinSaved);
      },
    });
  const change = (): void => setAsk({ title: t.pinEnter, check: pin, onDone: setPin });
  const remove = (): void =>
    setAsk({
      title: t.pinEnter,
      check: pin,
      onDone: () => {
        settings.update({ pin: '' });
        toast(t.pinRemoved);
      },
    });
  return (
    <View testID="settings-adult-page">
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
        {...(pin ? {} : { note: t.pinNote })}
        focusKey="settings-pin"
        testID="settings-pin"
        onPress={pin ? change : setPin}
      />
      {pin ? (
        <Line label={t.pinRemove} focusKey="settings-pin-remove" testID="settings-pin-remove" onPress={remove} />
      ) : null}
      {ask ? (
        <PinDialog
          key={ask.title + String(ask.check === undefined)}
          title={ask.title}
          {...(ask.check !== undefined ? { check: ask.check } : {})}
          onDone={ask.onDone}
          onClose={() => setAsk(undefined)}
        />
      ) : null}
    </View>
  );
}

function AboutBody({ t }: { t: SettingsStrings }): ReactElement {
  const u = useUi();
  const catalog = useCatalog();
  const own = useSettings((s) => s.tmdbKey);
  const [open, setOpen] = useState(false);
  const value = own ? t.tmdbOwn : config.tmdbKey ? t.tmdbBuiltIn : t.tmdbNone;
  return (
    <View testID="settings-about">
      <Text variant="heading" style={{ marginBottom: u.stacked ? 4 : u.px(8) }}>
        {`MonkTV · ${t.version.replace('{v}', VERSION)}`}
      </Text>
      <Text variant="body" tone="ash">
        {t.privacy}
      </Text>
      <Section label={t.catalogSection} />
      <Line
        label={t.tmdbKey}
        value={value}
        chevron
        focusKey="settings-tmdb"
        testID="settings-tmdb"
        onPress={() => setOpen(true)}
      />
      <Section label={t.credits} />
      <Text variant="body" tone="ash" testID="settings-attribution">
        {catalog.attribution}
      </Text>
      {open ? <TmdbDialog t={t} onClose={() => setOpen(false)} /> : null}
    </View>
  );
}

/** The user's own TMDB key: checked with one catalog request before it replaces the one in use. */
function TmdbDialog({ t, onClose }: { t: SettingsStrings; onClose(): void }): ReactElement {
  const saved = useSettings((s) => s.tmdbKey);
  const [draft, setDraft] = useState(saved);
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const ctl = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => ctl.current?.abort(), []);
  const drop = (): void => {
    settings.update({ tmdbKey: '' });
    if (config.tmdbKey) toast(t.keyCleared);
    onClose();
  };
  const submit = (): void => {
    const key = draft.trim();
    if (busy) return;
    if (key === saved) {
      onClose();
      return;
    }
    if (!key) {
      drop();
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
        settings.update({ tmdbKey: key });
        toast(t.keySaved);
        onClose();
      },
      (e: { status?: number }) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setError(e && (e.status === 401 || e.status === 403) ? t.keyRejected : t.keyUnchecked);
      },
    );
  };
  return (
    <Dialog title={t.tmdbKey} focusKey="tmdb-dialog" onClose={onClose} testID="tmdb-dialog">
      <TextField
        label={t.tmdbKey}
        value={draft}
        onChangeText={(v) => {
          setDraft(v);
          setError(undefined);
        }}
        autoFocus
        returnKeyType="done"
        focusKey="tmdb-input"
        testID="tmdb-input"
        note={config.tmdbKey ? t.tmdbNote : t.tmdbNoteNoBundled}
        {...(error ? { error } : {})}
        onSubmit={submit}
      />
      <Actions>
        <Button primary label={t.save} disabled={busy} focusKey="tmdb-save" testID="tmdb-save" onPress={submit} />
        {saved && config.tmdbKey ? (
          <Button label={t.clearKey} focusKey="tmdb-clear" testID="tmdb-clear" onPress={drop} />
        ) : null}
        <Button label={t.cancel} focusKey="tmdb-cancel" testID="tmdb-cancel" onPress={onClose} />
      </Actions>
    </Dialog>
  );
}
