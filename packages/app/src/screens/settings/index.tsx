// Settings. Every page is an entry of this screen (`params.page`, and `id` for a source), so Back, the browser's Back
// and Android's Back step through them. Phones: the root is a list of categories, each pushed as a page (an iPhone
// pushes the root itself in the section shown, from Home's gear: then it has Back). Wide screens
// and TVs: the root is two panes, the categories on the left and the open one on the right (a focused category opens
// after the remote rests on it, OK enters it, Back in it returns to its category); deeper pages are pushed. The add /
// change-link form and the Home row form are pages of their own without the menu.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { Linking, View } from 'react-native';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { CatalogError, createCatalog } from '@monktv/catalog';
import { licences, trailers } from '@monktv/player';
import { languageName } from '@monktv/player/types';
import { platform } from '../../platform';
import { config } from '../../config';
import { LANGS, currentLocale, useLang, useStrings, type Lang } from '../../i18n';
import { useBack, usePushed } from '../../nav';
import {
  RELEASE_PAGE,
  getCatalog,
  playable,
  recentHeroes,
  settings,
  useCatalog,
  useKids,
  useProfile,
  useProfiles,
  useSettings,
  useSources,
  useUpdate,
  type Settings as SettingsState,
} from '../../state';
import { profileName } from '../../shell/Avatar';
import { PinDialog } from '../../shell/Profiles';
import { shellStrings } from '../../shell/strings';
import {
  groundOf,
  Icon,
  usePalette,
  Inverted,
  PageTitle,
  Lockup,
  color,
  Button,
  PhoneInput,
  Dialog,
  Focusable,
  Group,
  Line,
  ScrollPage,
  StatusFade,
  Text,
  TextField,
  useRailRest,
  ringRoom,
  setFocus,
  toast,
  useUi,
  type IconName,
  DialogActions,
  ChoiceLine,
  QrCode,
  Section,
  SettingSwitch,
} from '../../ui';
import { pushFrom, useFrame, useInitialFocus, type ScreenProps } from '../../shell/screen';
import { Page, after } from './controls';
import { CodeForm } from './CodeForm';
import { KindPage, SourceForm } from './Form';
import { CommunityPage } from './Community';
import { GroundTiles, LayoutTiles, ModePicker, Swatches } from './Looks';
import {
  MEDIA_LANGS,
  audioChoice,
  audioPatch,
  isAddKind,
  sourcesFocus,
  secondChoice,
  secondPatch,
  textChoice,
  textPatch,
  withCurrent,
  type AddKind,
} from './model';
import { HomeRowsBody, RowForm, useHomeRows } from './HomeRows';
import { AutoPick, QualityFilters } from './Playback';
import { ProfilePage, ProfilesBody } from './Profiles';
import { GroupsPage, SourcePage, SourcesBody, useSourcesValue, type Go } from './Sources';
import { strings, type CategoryId, type SettingsStrings } from './strings';
import { SubtitleLook } from '../player/Panels';
import { controls, downloads } from '../../play';
import { SetupPage } from './Setup';

/** The order: sources, playback, audio and subtitles, appearance, then the catalog (Home rows). */
const ALL: readonly CategoryId[] = [
  'sources',
  'playback',
  'tracks',
  'appearance',
  'home',
  'adult',
  'profiles',
  'about',
];
/** A kids profile manages nothing but which profile is in use. */
const KIDS: readonly CategoryId[] = ['profiles'];
const ICONS: Record<CategoryId, IconName> = {
  sources: 'sources',
  home: 'home',
  playback: 'play',
  tracks: 'tracks',
  appearance: 'appearance',
  adult: 'lock',
  profiles: 'profile',
  about: 'info',
};
/** Where the remote starts on a category page. */
const FIRST: Record<CategoryId, string> = {
  sources: 'settings-add',
  home: 'settings-home-add',
  playback: 'settings-autoplay',
  tracks: 'settings-audio',
  appearance: '',
  adult: 'settings-adult',
  profiles: 'settings-profile-switch',
  about: 'settings-tmdb',
};
const tabKey = (id: CategoryId): string => `settings-tab-${id}`;
const PANE = 'settings-pane';
const VERSION = config.version ?? '';

type PageId = CategoryId | 'add' | 'community' | 'edit' | 'source' | 'groups' | 'row' | 'profile' | 'setup';
/** `kind`: the kind of source the add page is for (absent: choose one); `url`: its link, already filled (an add-on
 *  site's Install button). `focus`: the control a page opens on (a source's guide link, from TV). */
type Params = { page?: PageId; id?: string; kind?: AddKind; url?: string; focus?: string };
/** What a page restores when Back returns to it: the open category (wide root) and the control the focus was on. */
interface Saved {
  section?: CategoryId;
  focus?: string;
  /** The first run's List: how many sources the profile saw when a form was pushed from it. */
  had?: number;
}

const isCategory = (p: string | undefined): p is CategoryId => ALL.indexOf(p as CategoryId) >= 0;

export default function Screen({ params, saved, save }: ScreenProps<Params, Saved>): ReactElement {
  const u = useUi();
  const t = useStrings(strings);
  const go =
    (section?: CategoryId): Go =>
    (to, from) =>
      pushFrom(save, { section, focus: from }, 'settings', to);
  // Before a change that remounts the screen (a theme): where it is, so the focus comes back to the same line.
  const keep =
    (section?: CategoryId) =>
    (focus: string): void =>
      save({ section, focus });
  // A kids profile reaches only Profiles, whatever opened Settings (an empty state's Add a source).
  const kids = useKids();
  const page = kids && params.page !== 'profiles' ? undefined : params.page;
  if (params.page === 'setup') return <SetupPage t={t} saved={saved} save={save} />;
  if (page === 'profile' && params.id) return <ProfilePage t={t} id={params.id} />;
  if (page === 'row') return <RowForm t={t} id={params.id} />;
  if (page === 'add')
    return params.kind === 'plex' ? (
      <CodeForm />
    ) : isAddKind(params.kind) ? (
      <SourceForm kind={params.kind} url={params.url} />
    ) : (
      <KindPage
        focus={saved?.focus}
        onPick={(kind, from) => pushFrom(save, { focus: from }, 'settings', { page: 'add', kind })}
      />
    );
  if (page === 'community') return <CommunityPage />;
  if (page === 'edit' && params.id) return <EditPage id={params.id} />;
  if (page === 'source' && params.id)
    return <SourcePage id={params.id} go={go()} focus={saved?.focus ?? params.focus} />;
  if (page === 'groups' && params.id) return <GroupsPage id={params.id} />;
  if (isCategory(page)) return <CategoryPage id={page} go={go()} keep={keep()} saved={saved} />;
  const shown = kids ? KIDS : ALL;
  return u.stacked ? (
    <PhoneRoot go={go()} saved={saved} shown={shown} />
  ) : (
    <WideRoot go={go} keep={keep} saved={saved} shown={shown} />
  );
}

/** A source's link and sign-in, or for one signed in with a code, the sign-in again. */
function EditPage({ id }: { id: string }): ReactElement {
  const plex = useSources((s) => s.entries.find((e) => e.id === id)?.kind === 'plex');
  return plex ? <CodeForm id={id} /> : <SourceForm id={id} />;
}

/** The saved focus on the Sources page, or the row that took its place (sourcesFocus). */
function useSourcesFocus(focus: string | undefined): string {
  const plays = useSources((s) => s.entries.filter(playable).length);
  const extras = useSources((s) => s.builtins.length + s.entries.filter((e) => !playable(e)).length);
  return sourcesFocus(focus, plays, extras);
}

/** The focus to restore on a category: the saved control, else the category's first. */
function useRestore(id: CategoryId, saved: Saved | undefined): void {
  const sourcesKey = useSourcesFocus(saved?.focus);
  // One profile: no Switch profile, its own line comes first.
  const only = useProfiles((s) => (s.list.length > 1 ? undefined : s.list[0]!.id));
  // Appearance starts on the chosen ground.
  const ground = useSettings((s) => groundOf(s.theme));
  const first =
    id === 'profiles' && only
      ? `settings-profile-${only}`
      : id === 'appearance'
        ? `settings-theme-${ground}`
        : FIRST[id];
  useInitialFocus(id === 'sources' ? sourcesKey : (saved?.focus ?? first));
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
  const adult = useSettings((s) => s.showAdult);
  const themeId = useSettings((s) => s.theme);
  const accentId = useSettings((s) => s.accent);
  const rows = useHomeRows();
  const deep = usePushed();
  const profile = useProfile();
  const newer = useUpdate((s) => !!s.version);
  const main = useStrings(shellStrings).profiles.main;
  useInitialFocus(saved?.focus ?? `settings-go-${shown[0]}`);
  const values: Record<CategoryId, string | undefined> = {
    sources: src.text,
    home: String(rows.filter((r) => !r.hidden).length),
    playback: undefined,
    tracks: undefined,
    appearance: t.appearanceValue
      .replace('{theme}', t.themes[themeId] ?? t.themes.warm)
      .replace('{accent}', t.accents[accentId] ?? t.accents.vermilion),
    adult: adult ? t.adultShown : t.adultHidden,
    profiles: profileName(profile, main),
    about: newer ? t.newVersion : VERSION,
  };
  const lines = shown.map((id) => (
    <Line
      key={id}
      icon={ICONS[id]}
      label={t.sections[id]}
      value={values[id]}
      attention={(id === 'sources' && src.tone === 'bone') || (id === 'about' && newer)}
      chevron
      focusKey={`settings-go-${id}`}
      testID={`settings-go-${id}`}
      onPress={() => go({ page: id }, `settings-go-${id}`)}
    />
  ));
  // Pushed in a section (an iPhone's: Home's gear, a player error's Open settings): a page with Back.
  if (deep)
    return (
      <Page header={{ title: t.title }} testID="settings-root">
        <Group>{lines}</Group>
      </Page>
    );
  return (
    <View style={{ flex: 1 }} testID="screen-settings">
      <ScrollPage
        contentStyle={{ paddingHorizontal: u.gutter, paddingTop: frame.top + 16, paddingBottom: frame.bottom + 24 }}
        testID="settings-root"
      >
        <PageTitle title={t.title} style={{ marginBottom: 20 }} />
        <Group>{lines}</Group>
      </ScrollPage>
      <StatusFade />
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
  const sourcesKey = useSourcesFocus(saved?.focus);
  useInitialFocus(saved?.focus ? (section === 'sources' ? sourcesKey : saved.focus) : tabKey(section));

  // A focused tab opens its pane once the remote rests on it.
  const rest = useRailRest((id: CategoryId) => setSection(id));
  const onTabPress = (id: CategoryId): void => {
    rest.now(id);
    // OK enters the pane (it mounts with the section).
    after(() => void setFocus(PANE));
  };

  const pane = useFocusable({ focusKey: PANE, trackChildren: true, saveLastFocusedChild: false });
  // The pane tracks its children (Back in it), so it re-renders as the focus enters or leaves it: the open category
  // does not.
  const body = useMemo(
    () => <CategoryBody id={section} t={t} go={go(section)} keep={keep(section)} />,
    [section, t, go, keep],
  );
  // Back in the pane goes to its tab; on a tab it reaches the shell (menu, then the exit prompt).
  useBack(() => {
    if (!pane.hasFocusedChild) return false;
    void setFocus(tabKey(section));
    return true;
  });

  return (
    <View style={{ flex: 1, paddingTop: frame.top + u.px(72) }} testID="screen-settings">
      <View style={{ flex: 1 }} testID="settings-root">
        <PageTitle title={t.title} style={{ marginLeft: u.gutter, marginRight: u.gutter, marginBottom: u.px(40) }} />
        <View style={{ flex: 1, flexDirection: 'row' }}>
          <TabColumn section={section}>
            {shown.map((id) => (
              <Tab
                key={id}
                id={id}
                label={t.sections[id]}
                selected={id === section}
                onFocus={rest.later}
                onPress={onTabPress}
              />
            ))}
          </TabColumn>
          <FocusContext.Provider value={pane.focusKey}>
            <View ref={pane.ref} style={{ flex: 1 }}>
              <ScrollPage
                key={section}
                keep={section}
                contentStyle={{
                  paddingLeft: u.px(56),
                  paddingRight: u.gutter,
                  paddingBottom: u.px(120),
                  maxWidth: u.px(1240),
                }}
              >
                {body}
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
      <View ref={ref} style={{ width: u.px(490), paddingLeft: u.gutter, paddingTop: ringRoom(u) + u.px(8) }}>
        {children}
      </View>
    </FocusContext.Provider>
  );
}

/** A category's icon and name, as on the phone's list: the shape is found before the word is read. */
function TabLabel({ icon, label, lit }: { icon: IconName; label: string; lit: boolean }): ReactElement {
  const u = useUi();
  const p = usePalette();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      <View style={{ flexShrink: 0 }}>
        <Icon name={icon} size={u.px(36)} color={lit ? p.bone : p.ash} />
      </View>
      <Text
        variant="heading"
        tone={lit ? 'bone' : 'ash'}
        numberOfLines={1}
        style={{ marginLeft: u.px(20), flexShrink: 1 }}
      >
        {label}
      </Text>
    </View>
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
      ringRadius={u.radius.control}
      lift={false}
      style={{
        height: u.px(72),
        paddingHorizontal: u.px(28),
        marginBottom: u.px(8),
        borderRadius: u.radius.control,
        justifyContent: 'center',
        backgroundColor: selected ? color.cardFocus : 'transparent',
      }}
      focusStyle={{ backgroundColor: u.tv ? color.solid : color.cardFocus }}
      onFocus={() => onFocus(id)}
      onPress={() => onPress(id)}
    >
      {(focused) => (
        // A remote's focus inverts it: solid with the onSolid label.
        <Inverted.Provider value={u.tv && focused}>
          <TabLabel icon={ICONS[id]} label={label} lit={selected || focused} />
        </Inverted.Provider>
      )}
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
    case 'playback':
      return <PlaybackBody t={t} />;
    case 'tracks':
      return <TracksBody t={t} />;
    case 'appearance':
      return <AppearanceBody t={t} keep={keep} />;
    case 'adult':
      return <AdultBody t={t} />;
    case 'profiles':
      return <ProfilesBody t={t} go={go} keep={keep} />;
    case 'about':
      return <AboutBody t={t} />;
  }
}

function PlaybackBody({ t }: { t: SettingsStrings }): ReactElement {
  return (
    <View testID="settings-playback">
      <Group>
        <SettingSwitch name="autoplayNext" label={t.autoplay} id="settings-autoplay" />
        <SettingSwitch name="autoSkip" label={t.autoSkip} id="settings-auto-skip" />
        <SettingSwitch name="checkInUse" label={t.checkInUse} id="settings-check-in-use" />
        {downloads && platform.mobileData ? (
          <SettingSwitch name="downloadMobileData" label={t.downloadMobile} id="settings-download-mobile" />
        ) : null}
        {trailers ? <SettingSwitch name="trailers" label={t.trailers} id="settings-trailers" /> : null}
      </Group>
      <AutoPick t={t} />
      <QualityFilters t={t} />
    </View>
  );
}

/** The theme, the accent and the layout, drawn (the whole app turns at once; the focus stays on the chosen tile), and the
 *  Animations switch (not on slow devices, which have none). */
function AppearanceBody({ t, keep }: { t: SettingsStrings; keep(focus: string): void }): ReactElement {
  const u = useUi();
  return (
    <View testID="settings-appearance">
      <Section label={t.themeSection} />
      <GroundTiles t={t} keep={keep} />
      <Section label={t.modeSection} />
      <ModePicker t={t} keep={keep} />
      <Section label={t.accentSection} />
      <Swatches t={t} keep={keep} />
      {/* Every device: each adapts it (a phone keeps its bar at the bottom). */}
      <Section label={t.layoutSection} />
      <LayoutTiles t={t} keep={keep} />
      <View style={{ marginTop: u.size(16, 32) }}>
        <Group>
          <AppLanguage t={t} />
          {platform.lowEnd ? null : <SettingSwitch name="motion" label={t.animations} id="settings-motion" />}
        </Group>
      </View>
    </View>
  );
}

const APP_LANGS: ReadonlyArray<{ value: SettingsState['language']; endonym?: string }> = [
  { value: 'auto' },
  ...(Object.keys(LANGS) as Lang[]).map((l) => ({ value: l, endonym: LANGS[l].endonym })),
];
const endonym = (l: SettingsState['language']): string | undefined => APP_LANGS.find((x) => x.value === l)?.endonym;

/** The languages: the audio track and the subtitles a video starts with, each opening a choice sheet;
 *  then the subtitles' look (the same setting as the player's Subtitles panel changes), over a picture Home showed. */
function TracksBody({ t }: { t: SettingsStrings }): ReactElement {
  const audio = useSettings(audioChoice);
  const text = useSettings(textChoice);
  const second = useSettings(secondChoice);
  const both = useSettings((s) => s.bothSubtitles);
  const art = useSampleArt();
  const lang = useLang();
  const name = (v: string): string => (v ? (languageName(v, lang) ?? v) : t.deviceLanguage);
  const textName = (v: string): string => (v === 'off' ? t.subtitlesOff : name(v));
  const secondName = (v: string): string => (v ? name(v) : t.secondNone);
  return (
    <View testID="settings-tracks">
      <Section label={t.languagesSection} />
      <Group>
        <ChoiceLine
          label={t.audioLanguage}
          shown={name(audio)}
          id="settings-audio"
          options={withCurrent([''].concat(MEDIA_LANGS), audio).map((v) => ({ value: v, label: name(v) }))}
          value={audio}
          onPick={(v) => settings.update(audioPatch(v))}
        />
        <ChoiceLine
          label={t.subtitleLanguage}
          shown={textName(text)}
          id="settings-subtitles"
          options={withCurrent(['off'].concat(MEDIA_LANGS), text).map((v) => ({ value: v, label: textName(v) }))}
          value={text}
          onPick={(v) => settings.update(textPatch(v, settings.getState()))}
        />
        {text === 'off' ? null : (
          <ChoiceLine
            label={t.secondSubtitleLanguage}
            note={both && second && controls.secondText ? undefined : t.secondSubtitleNote}
            shown={secondName(second)}
            id="settings-subtitles-second"
            options={withCurrent([''].concat(MEDIA_LANGS.filter((v) => v !== text)), second).map((v) => ({
              value: v,
              label: secondName(v),
            }))}
            value={second}
            onPick={(v) => settings.update(secondPatch(v, settings.getState()))}
          />
        )}
        {text !== 'off' && second && controls.secondText ? (
          <SettingSwitch name="bothSubtitles" label={t.bothSubtitles} id="settings-subtitles-both" />
        ) : null}
        {text === 'off' ? null : (
          <SettingSwitch name="subtitleFilter" label={t.subtitleFilter} id="settings-subtitle-filter" />
        )}
      </Group>
      <Section label={t.lookSection} />
      <SubtitleLook id="settings-sub" art={art} />
    </View>
  );
}

/** The backdrop of the last title Home showed (the catalog only), for the subtitles' sample. */
function useSampleArt(): string | undefined {
  const [art, setArt] = useState<string | undefined>();
  useEffect(() => {
    const id = recentHeroes()[0];
    if (!id) return undefined;
    const ctl = new AbortController();
    getCatalog()
      .title(id, ctl.signal)
      .then(
        (d) => setArt(d.backdrop),
        () => undefined,
      );
    return () => ctl.abort();
  }, []);
  return art;
}

/** The app's own language (Appearance), with its choice sheet. */
function AppLanguage({ t }: { t: SettingsStrings }): ReactElement {
  const language = useSettings((s) => s.language);
  return (
    <ChoiceLine
      label={t.appLanguage}
      shown={endonym(language) ?? t.deviceLanguage}
      id="settings-lang"
      options={APP_LANGS.map((l) => ({ value: l.value, label: l.endonym ?? t.deviceLanguage }))}
      value={language}
      onPick={(v) => settings.update({ language: v as SettingsState['language'] })}
    />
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
        toast(t.pinSaved, 'success');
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
      <Group>
        <Line
          label={t.showAdult}
          note={pin ? t.showAdultPinNote : undefined}
          checked={adult}
          focusKey="settings-adult"
          testID="settings-adult"
          onPress={toggle}
        />
        <Line
          label={pin ? t.pinChange : t.pinSet}
          chevron
          focusKey="settings-pin"
          testID="settings-pin"
          onPress={pin ? change : setPin}
        />
        {pin ? (
          <Line label={t.pinRemove} focusKey="settings-pin-remove" testID="settings-pin-remove" onPress={remove} />
        ) : null}
      </Group>
      {ask ? (
        <PinDialog
          key={ask.title + String(ask.check === undefined)}
          title={ask.title}
          check={ask.check}
          onDone={ask.onDone}
          onClose={() => setAsk(undefined)}
        />
      ) : null}
    </View>
  );
}

/** The privacy page on the website, in the app's language (the stores want it reachable from inside the app). */
const privacyUrl = (lang: Lang): string => `https://getmonktv.github.io/website/${lang === 'it' ? 'it/' : ''}privacy/`;

const COMMUNITY = 'https://www.reddit.com/r/MonkTV/';

/** Who makes MonkTV, by their GitHub names. */
const AUTHORS = ['orls0xF', 'edomod'];

/** A page on the web. A TV has no browser to hand it to: its address goes to the phone as a QR code. */
function PageLine({ id, label, value, url }: { id: string; label: string; value?: string; url: string }): ReactElement {
  const u = useUi();
  const [qr, setQr] = useState(false);
  return (
    <>
      <Line
        label={label}
        value={value}
        chevron
        focusKey={`settings-${id}`}
        testID={`settings-${id}`}
        onPress={() => (platform.isTV ? setQr(true) : void Linking.openURL(url).catch(() => undefined))}
      />
      {qr ? (
        <Dialog title={label} focusKey={`${id}-dialog`} onClose={() => setQr(false)} testID={`${id}-dialog`}>
          <View style={{ alignItems: 'center', marginBottom: u.size(12, 24) }}>
            <QrCode text={url} side={u.size(160, 240)} label={label} testID={`${id}-qr`} />
          </View>
          <Text variant="body" tone="ash" style={{ textAlign: 'center' }}>
            {url.replace('https://', '')}
          </Text>
        </Dialog>
      ) : null}
    </>
  );
}

function AboutBody({ t }: { t: SettingsStrings }): ReactElement {
  const u = useUi();
  const catalog = useCatalog();
  const own = useSettings((s) => s.tmdbKey);
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const newer = useUpdate((s) => s.version);
  const value = own ? t.tmdbOwn : config.tmdbKey ? t.tmdbBuiltIn : t.tmdbNone;
  return (
    <View testID="settings-about">
      <View style={{ marginBottom: u.size(12, 24) }}>
        <Lockup height={u.size(40, 44)} />
      </View>
      <Text variant="heading" style={{ marginBottom: u.size(12, 24) }}>
        {t.version.replace('{v}', VERSION)}
      </Text>
      {newer ? <PageLine id="update" label={t.newVersion} value={newer} url={RELEASE_PAGE} /> : null}
      <PageLine id="privacy" label={t.privacyPolicy} url={privacyUrl(lang)} />
      <PageLine id="community" label={t.communityPage} value="r/MonkTV" url={COMMUNITY} />
      <Section label={t.madeBy} />
      {AUTHORS.map((x) => (
        <PageLine key={x} id={`author-${x}`} label={x} value="GitHub" url={`https://github.com/${x}`} />
      ))}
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
      <Text variant="body" tone="ash" style={{ marginHorizontal: u.size(4, 8) }} testID="settings-attribution">
        {t.attribution[catalog.attribution]}
      </Text>
      <Section label={t.licences} />
      <Text variant="body" tone="ash" style={{ marginHorizontal: u.size(4, 8) }} testID="settings-licences">
        {[t.licenceList, ...licences].join('\n')}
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
    onClose();
  };
  const submit = (typed = draft): void => {
    const key = typed.trim();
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
        toast(t.keySaved, 'success');
        onClose();
      },
      (e: unknown) => {
        if (c.signal.aborted) return;
        setBusy(false);
        setError(e instanceof CatalogError && (e.status === 401 || e.status === 403) ? t.keyRejected : t.keyUnchecked);
      },
    );
  };
  return (
    <Dialog title={t.tmdbKey} focusKey="tmdb-dialog" onClose={onClose} testID="tmdb-dialog">
      <TextField
        label={t.tmdbKey}
        hideLabel
        value={draft}
        onChangeText={(v) => {
          setDraft(v);
          setError(undefined);
        }}
        autoFocus
        focusKey="tmdb-input"
        testID="tmdb-input"
        then="tmdb-save"
        note={config.tmdbKey ? undefined : t.tmdbNoteNoBundled}
        error={error}
      />
      <DialogActions>
        <Button
          primary
          label={busy ? t.checking : t.save}
          disabled={busy}
          focusKey="tmdb-save"
          testID="tmdb-save"
          onPress={() => submit()}
        />
        <PhoneInput
          title={t.tmdbKey}
          fields={[{ id: 'key', label: t.tmdbKey, secret: true }]}
          onValues={(v) => {
            if (!v.key) return;
            setDraft(v.key);
            submit(v.key);
          }}
          focusKey="tmdb-phone"
        />
        {saved && config.tmdbKey ? (
          <Button label={t.clearKey} focusKey="tmdb-clear" testID="tmdb-clear" onPress={drop} />
        ) : null}
        <Button label={t.cancel} focusKey="tmdb-cancel" testID="tmdb-cancel" onPress={onClose} />
      </DialogActions>
    </Dialog>
  );
}
