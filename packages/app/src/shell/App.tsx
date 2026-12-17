// The app root: platform Root → the one VideoSurface (under everything, never unmounted) → the sections in the platform's
// `Tabs` (the system's tab bar on an iPhone, else only the section shown), each a screen stack (transparent only where
// a screen wants the video behind it) → the app's own section menu where the system draws none → the overlay layer
// (sheets, dialogs, the account-in-use question) → toasts and the exit prompt. Everything after the VideoSurface is
// themed: a theme change remounts it once (the stores, the nav stacks and the player are module state and stay); the
// video never moves.
import {
  Component,
  Fragment,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Key } from '@monktv/platform/types';
import { StyleSheet, View, useWindowDimensions } from 'react-native';
import { doesFocusableExist, getCurrentFocusKey, setFocus } from '@noriginmedia/norigin-spatial-navigation';
import { animation, platform, Root, Tabs } from '../platform';
import { underPage, VideoSurface } from '@monktv/player';
import { channelLabel } from '@monktv/sources';
import { useStrings } from '../i18n';
import { nav, stackKey, useNav, useTop } from '../nav';
import { player, usePlay } from '../play';
import { config } from '../config';
import { openTitle, settings, startApp, user, useProfiles, type Settings as SettingsState } from '../state';
import { openFromLauncher } from '../state/launcher';
import { Grain } from '../ui/Image';
import { Button } from '../ui/Button';
import { okGoesToFocus, startKeyRest } from '../ui/keyRest';
import { LayerHost } from '../ui/Layer';
import { Mark } from '../ui/Mark';
import { MotionView, moves, useTo } from '../ui/motion';
import { Dialog } from '../ui/Sheet';
import { BRAND, UiContext, color, media, motion, scheme, setTheme, theme, uiFor, useChrome, useUi } from '../ui/theme';
import { Text } from '../ui/Text';
import { Toasts } from '../ui/Toast';
import { Menu } from './Menu';
import { ProfilePicker } from './Profiles';
import { menuOn, preloadRoutes, routes } from './routes';
import { SCREEN_FOCUS, setupHandoff, shownFrame, useFrame } from './screen';
import { Stack } from './Stack';
import {
  SEARCH,
  markedSection,
  menuKey,
  openSection,
  openSettings,
  phoneTabs,
  sectionAt,
  sectionOf,
  type SectionId,
} from './sections';
import { shellStrings } from './strings';
import { videoBox } from './video';
import { useStore } from 'zustand';

const EXIT_PROMPT_MS = 4000;
/** Hidden, never 0×0 (the player's rule). */
const HIDDEN = { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 } as const;

const ARROWS = { up: 1, down: 1, left: 1, right: 1 } as const;

let booted = false;
/** Once per app, during the first render: the shell's key handler is then the oldest, so every screen and overlay
 *  sees a key before it. */
function boot(): void {
  if (booted) return;
  booted = true;
  startKeyRest();
  nav.setExitMode(platform.rootBack);
  // Home is the first screen: load it while the stores load.
  void routes.home.load();
  platform.onKey((e) => {
    if (e.key === 'back') {
      if (e.type !== 'down' || e.repeat) return true;
      // 'leave': not consumed, so the platform leaves where it can (armed now if it was not yet).
      const r = nav.back();
      if (r === 'leave') platform.setBackLeaves(true);
      return r !== 'leave';
    }
    // A Magic Remote's OK with the pointer away from the focused control: its click (if any) is the press.
    if (e.key === 'ok' && !okGoesToFocus(getCurrentFocusKey())) return true;
    if (e.type !== 'down') return false;
    if (nav.getState().exitPrompt) nav.dismissExit();
    if (e.key in ARROWS) {
      // The focused element is gone (a click opened another screen): the first arrow brings the focus back.
      const cur = getCurrentFocusKey();
      if (!cur || !doesFocusableExist(cur)) {
        void setFocus(doesFocusableExist(SCREEN_FOCUS) ? SCREEN_FOCUS : 'menu');
        return true;
      }
    }
    if ((e.key === 'chup' || e.key === 'chdown') && routes[nav.top().screen].video)
      return player.zap(e.key === 'chup' ? 1 : -1);
    return false;
  });
}

type Looks = Pick<SettingsState, 'theme' | 'mode' | 'oled' | 'accent'>;
/** The theme of these settings: Auto is the device's appearance where it reports one, else Night (TVs). */
const drawTheme = (s: Looks, force = false): void => {
  const auto = s.mode === 'auto';
  const dark = auto ? (platform.systemScheme?.dark() ?? true) : s.mode === 'dark';
  setTheme({ ground: s.theme, dark, oled: s.oled, pigment: s.accent }, { auto, force });
};

/** The user's theme, accent and Animations switch, now and whenever they change (and the device's appearance, in
 *  Auto). */
function followSettings(): void {
  const s = settings.getState();
  drawTheme(s, true);
  animation.setOff(!s.motion);
  settings.subscribe((n, o) => {
    if (n.theme !== o.theme || n.mode !== o.mode || n.oled !== o.oled || n.accent !== o.accent) drawTheme(n);
    if (n.motion !== o.motion) animation.setOff(!n.motion);
  });
  platform.systemScheme?.onChange(() => {
    if (settings.getState().mode === 'auto') drawTheme(settings.getState());
  });
}

/** A part of the app that throws leaves this, not a blank app: the stream stops (one stream rule) and Start again
 *  draws the sections again, from Home. */
class Crash extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(): void {
    void player.stop();
  }
  override render(): ReactNode {
    return this.state.failed ? (
      <CrashScreen
        onRestart={() => {
          nav.restart();
          this.setState({ failed: false });
        }}
      />
    ) : (
      this.props.children
    );
  }
}

function CrashScreen({ onRestart }: { onRestart(): void }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings).crash;
  useEffect(() => {
    void setFocus('crash-restart');
  }, []);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: u.gutter }} testID="crash">
      <View style={{ marginBottom: u.size(24, 48) }}>
        <Mark mood="one-eye-open" size={u.size(88, 176)} />
      </View>
      <Text variant="title" style={{ textAlign: 'center' }}>
        {t.title}
      </Text>
      <Text variant="body" tone="ash" style={{ textAlign: 'center', marginTop: 8, marginBottom: u.size(24, 48) }}>
        {t.body}
      </Text>
      <Button primary label={t.restart} focusKey="crash-restart" testID="crash-restart" onPress={onRestart} />
    </View>
  );
}

export function App(): ReactElement {
  useState(boot);
  // The root's background and the Ui follow the theme (its accent too: themed styles are made per Ui).
  useStore(theme, (s) => `${s.id}-${s.pigment}`);
  const { width, height } = useWindowDimensions();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The first screen waits for the stores and for the font (web, TVs), so no text is drawn twice, and draws in the
    // user's theme from its first frame.
    let off: (() => void) | undefined;
    let gone = false;
    const done = (): void => {
      if (gone) return;
      followSettings();
      const offLauncher = platform.launcher?.onOpen((id) =>
        openFromLauncher(id, { nav, user, stop: () => void player.stop(), opened: openTitle }),
      );
      // An add-on site's Install button: its add form, filled, over Settings › Sources, where Add lands as it does
      // from there; Add stays the user's. What was playing stops, as for a launcher card: a player left under the
      // form would play on unseen.
      const offLinks = platform.onAddonLink?.((url) => {
        void player.stop();
        nav.drop('player');
        openSettings({ page: 'sources' });
        nav.push('settings', { page: 'add', kind: 'stremio', url });
      });
      off = () => {
        offLauncher?.();
        offLinks?.();
      };
      setReady(true);
    };
    void Promise.all([startApp(), config.fontsReady]).then(done, done);
    return () => {
      gone = true;
      off?.();
    };
  }, []);
  return (
    <Root>
      <UiContext.Provider value={uiFor(width, height)}>
        {/* Where the picture is under the page (desktop), the VideoSurface paints the ink around it. */}
        <View style={{ flex: 1, backgroundColor: underPage ? undefined : color.ink, overflow: 'hidden' }}>
          {underPage ? null : <Grain />}
          {ready ? (
            <Crash>
              <Shell />
            </Crash>
          ) : null}
        </View>
      </UiContext.Provider>
    </Root>
  );
}

/** The system's tab bar keeps each tab's pages, as the system's own apps do: a tab shows its section as it was left
 *  (the one shown: back to its root). Its search tab starts Search on everything, as the app's menus do. */
const onTab = (id: string): void => {
  const s = sectionOf(id as SectionId);
  if (s === SEARCH) openSection(s);
  else nav.select(s.screen, s.params);
};

function Shell(): ReactElement {
  const top = useTop();
  const route = routes[top.screen];
  const section = sectionAt(useNav((s) => s.section));
  const { gear, tabs: bar } = useChrome();
  const active = markedSection(gear, section, top)?.id;
  const stacks = useNav((s) => s.stacks);
  const exitPrompt = useNav((s) => s.exitPrompt);
  const frame = useFrame();
  const bottom = useStore(shownFrame, (s) => s.bottom);
  const menu = menuOn(top);
  const box = useStore(videoBox, (s) => s.box);
  const fit = useStore(videoBox, (s) => s.fit);
  const themeId = useStore(theme, (s) => `${s.id}-${s.pigment}`);
  const picking = !!useProfiles((s) => s.picking);
  // The profile in use is new: its first run takes the sections' place (Settings' page, no menu) until it is done, as
  // the root of its section, so Back on its first step is the root's (the exit dialog, leaving). Where Settings is a
  // page of each tab (an iPhone's bar has no Settings tab), it is Home's root until then.
  const setup = useProfiles((s) => !s.picking && s.loaded && !!s.list.find((p) => p.id === s.current)?.setup);
  const inSetup = top.screen === 'settings';
  useEffect(() => {
    if (!setup || inSetup) return;
    if (gear) {
      nav.reset('home');
      nav.replace('settings', { page: 'setup' });
    } else nav.reset('settings', { page: 'setup' });
  }, [setup, inSetup, gear]);
  const t = useStrings(shellStrings);
  const tabs = useMemo(
    () =>
      phoneTabs({ gear })
        .concat([SEARCH])
        .map((s) => ({
          id: s.id,
          title: t.sections[s.id],
          label: t.sections[s.id],
          symbol: s.symbol,
          search: s === SEARCH,
          testID: menuKey(s.id),
        })),
    [t, gear],
  );
  const selected = section?.id ?? 'home';
  /** A tab's content: its section's stack (a tab is drawn once it was shown, so its stack exists). */
  const render = (tab: string): ReactElement => {
    const s = sectionOf(tab as SectionId);
    const key = stackKey(s.screen, s.params);
    return <Stack key={key} stack={stacks[key]!} left={frame.rail} top={frame.bar} shown={tab === selected} />;
  };
  // After Home's first paint: the other screens load one per idle moment.
  useEffect(() => preloadRoutes(), []);
  // The first screen is drawn: the launch screen goes (native: under the app's copy of it, which then wakes and fades).
  const [launch, setLaunch] = useState(!!platform.splashCopy);
  useEffect(() => {
    const r = requestAnimationFrame(() => platform.ready());
    return () => cancelAnimationFrame(r);
  }, []);

  // Back at a section root moves the focus to the menu before the exit prompt.
  useEffect(() => {
    nav.setRootBack(() => {
      if (picking || !menu || frame.u.stacked || !active) return false;
      const cur = getCurrentFocusKey();
      if (cur && cur.indexOf('menu-') === 0) return false;
      void setFocus(menuKey(active));
      return true;
    });
    return () => nav.setRootBack(undefined);
  }, [picking, menu, frame.u.stacked, active]);

  // Leaving at once: armed while the focus rests on the menu at the root, for a while. Asking: the dialog stays until
  // it is answered, and only its Exit leaves.
  useEffect(() => {
    const leaves = platform.rootBack === 'leave';
    platform.setBackLeaves(exitPrompt && leaves);
    if (!exitPrompt || !leaves) return undefined;
    const t = setTimeout(() => nav.dismissExit(), EXIT_PROMPT_MS);
    return () => clearTimeout(t);
  }, [exitPrompt]);

  // A screen without video stops what plays, opens or waits to open (a CH± press that has not opened yet), in the same
  // commit, so nothing plays behind it.
  useLayoutEffect(() => {
    if (route.video) return;
    const p = player.getState();
    if (p.playing || p.working || p.zapping || p.failure) void player.stop();
  }, [route]);

  return (
    <>
      {/* On media's ink: the letterbox around a video stays dark in Light. */}
      <VideoSurface
        style={
          route.video === 'full'
            ? { ...StyleSheet.absoluteFill, backgroundColor: media.ink }
            : route.video === 'box' && box
              ? { position: 'absolute', ...box, top: box.top + frame.bar, backgroundColor: media.ink }
              : HIDDEN
        }
        fit={route.video === 'full' ? fit : 'contain'}
        ink={color.ink}
      />
      <Fragment key={themeId}>
        {/* The picker takes the sections' place: nothing of a profile shows or starts before one is chosen. */}
        {picking ? (
          <ProfilePicker />
        ) : (
          <Tabs
            tabs={tabs}
            selected={selected}
            onSelect={onTab}
            render={render}
            hidden={!menu}
            scheme={scheme()}
            tint={color.bone}
          />
        )}
        {menu && !picking && bar !== 'system' ? <Menu active={active} /> : null}
        <SetupHandoff />
        <LayerHost />
        <InUseDialog />
        <Toasts bottom={bottom} hold={launch} />
        {exitPrompt && platform.rootBack === 'ask' ? <ExitDialog /> : null}
      </Fragment>
      {launch ? <LaunchCopy done={() => setLaunch(false)} /> : null}
    </>
  );
}

/** The native launch screen's copy (docs/motion.md › Launch): the app icon's drawing, off (the ink at .4, the Play
 *  Stone), 118 pt on Night where the system drew it, over the first screen. From its first frame (the system's screen
 *  hidden under it): he lights up and the Play is stamped, he wakes at 260 ms and the copy fades at 420 ms. Motion off
 *  or reduced: a cut to Awake, then the fade. It never takes a touch. */
function LaunchCopy({ done }: { done(): void }): ReactElement {
  // 0 off, 1 lit, 2 awake, 3 fading.
  const [step, setStep] = useState(0);
  useEffect(() => {
    const cut = !moves();
    const timers: ReturnType<typeof setTimeout>[] = [];
    const r = requestAnimationFrame(() => {
      setStep(cut ? 3 : 1);
      if (!cut)
        timers.push(
          setTimeout(() => setStep(2), 260),
          setTimeout(() => setStep(3), 420),
        );
    });
    return () => {
      cancelAnimationFrame(r);
      timers.forEach(clearTimeout);
    };
  }, []);
  useEffect(() => {
    if (step < 3) return undefined;
    const t = setTimeout(done, animation.on ? 220 : 0);
    return () => clearTimeout(t);
  }, [step]);
  const fade = useTo({ opacity: step === 3 ? 0 : 1 }, 200);
  return (
    <MotionView
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: BRAND.night, alignItems: 'center', justifyContent: 'center', pointerEvents: 'none' },
        fade as object,
      ]}
      testID="launch"
    >
      <Mark mood={step >= 2 ? 'awake' : 'still'} off={step === 0} size={118} ink={BRAND.paper} />
    </MotionView>
  );
}

/** The way into Home after a first run (docs/motion.md › First run), over Home, which is already mounted and has the
 *  focus: the page's ground (its grain where the page has it) and the monk where he was on the last step, his ring
 *  whole and no Play. His Seal Play is stamped (320 ms) as he wakes (160 ms), then the ground fades over Home (200 ms)
 *  and goes: 520 ms, the launch's hand-off less its lead-in, since he is already lit. Reduced motion: Awake at once,
 *  then the fade. Over the menu, under layers and toasts (a source just added says so over it). It takes no touch,
 *  key or focus, so nothing waits for it; with motion off it never starts. */
function SetupHandoff(): ReactElement | null {
  const at = useStore(setupHandoff, (s) => s.at);
  return at ? <Handoff key={at.n} at={at} /> : null;
}
function Handoff({ at }: { at: { x: number; y: number; size: number } }): ReactElement {
  // 0 the last step's frame, 1 stamped and awake, 2 fading.
  const [step, setStep] = useState(animation.reduced ? 1 : 0);
  useEffect(() => {
    const r = requestAnimationFrame(() => setStep(animation.reduced ? 2 : 1));
    return () => cancelAnimationFrame(r);
  }, []);
  useEffect(() => {
    if (step === 0) return undefined;
    const t = setTimeout(
      () => (step === 1 ? setStep(2) : setupHandoff.setState({ at: undefined })),
      step === 1 ? motion.stampMs : 220,
    );
    return () => clearTimeout(t);
  }, [step]);
  const fade = useTo({ opacity: step === 2 ? 0 : 1 }, 200, 'linear');
  return (
    <MotionView
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: color.ink, pointerEvents: 'none', zIndex: 20 },
        fade as object,
      ]}
      testID="setup-handoff"
    >
      <Grain />
      <View style={{ position: 'absolute', left: at.x, top: at.y }}>
        {step ? <Mark mood="awake" size={at.size} /> : <Mark mood="still" drawn={3} size={at.size} />}
      </View>
    </MotionView>
  );
}

const CH: readonly Key[] = ['chup', 'chdown'];

/** The account looked full before anything was opened: Retry (one more check), Open anyway, or Cancel; when the stream
 *  counted is likely ours (after 3 quiet checks), no Retry: it goes by itself once that frees. Over every
 *  screen and the video; CH± goes on to the zap. */
function InUseDialog(): ReactElement | null {
  const ask = usePlay((s) => s.ask);
  const t = useStrings(shellStrings).inUse;
  const u = useUi();
  if (!ask) return null;
  const name = ask.item.kind === 'channel' ? channelLabel(ask.item.channel).name : ask.item.title.name;
  const body = (ask.recent ? t.recent : t.other)
    .replace('{active}', String(ask.active))
    .replace('{max}', String(ask.max));
  const gap = u.size(12, 24);
  // Margins, not flex gap: Chromium 68 (the TVs) lacks it.
  const step = u.stacked ? { marginBottom: gap } : { marginRight: gap };
  return (
    <Dialog
      title={t.title}
      mark={{ mood: 'one-eye-open', size: u.size(48, 72) }}
      focusKey="inuse-dialog"
      initialFocus={ask.recent ? 'inuse-open' : 'inuse-retry'}
      pass={CH}
      onClose={() => player.answer('cancel')}
      testID="inuse-dialog"
    >
      <Text variant="body" tone="ash">
        {body}
      </Text>
      <Text variant="caption" tone="ash" numberOfLines={1} style={{ marginTop: gap }}>
        {`${name} · ${ask.item.sourceName}`}
      </Text>
      <View style={u.stacked ? { marginTop: 20 } : { flexDirection: 'row', marginTop: u.px(40) }}>
        {/* Likely our own stream: the controller checks again each second by itself. */}
        {ask.recent ? null : (
          <View style={step}>
            <Button
              primary
              label={t.retry}
              focusKey="inuse-retry"
              testID="inuse-retry"
              onPress={() => player.answer('retry')}
            />
          </View>
        )}
        <View style={step}>
          <Button
            primary={ask.recent}
            label={t.open}
            focusKey="inuse-open"
            testID="inuse-open"
            onPress={() => player.answer('open')}
          />
        </View>
        <Button
          label={t.cancel}
          focusKey="inuse-cancel"
          testID="inuse-cancel"
          onPress={() => player.answer('cancel')}
        />
      </View>
      <Text variant="caption" tone="ash" style={{ marginTop: u.size(16, 32) }}>
        {t.hint}
      </Text>
    </Dialog>
  );
}

/** Leaving from Home on a TV whose store asks for it (Samsung, LG, Hisense): only Exit leaves; Back or Cancel stays. */
function ExitDialog(): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  // He closes his eyes as it opens (docs/motion.md › Exit dialog).
  const [still, setStill] = useState(false);
  useEffect(() => {
    const r = requestAnimationFrame(() => setStill(true));
    return () => cancelAnimationFrame(r);
  }, []);
  return (
    <Dialog
      title={t.exitTitle}
      mark={{ mood: still ? 'still' : 'awake', size: u.size(64, 96) }}
      focusKey="exit-dialog"
      initialFocus="exit-cancel"
      onClose={() => nav.dismissExit()}
      testID="exit-dialog"
    >
      <View
        style={{
          flexDirection: u.stacked ? 'column' : 'row',
          justifyContent: 'center',
          marginTop: u.size(8, 16),
        }}
      >
        <View style={u.stacked ? { marginBottom: 12 } : { marginRight: u.px(24) }}>
          <Button label={t.exitCancel} focusKey="exit-cancel" testID="exit-cancel" onPress={() => nav.dismissExit()} />
        </View>
        <Button label={t.exitLeave} focusKey="exit-leave" testID="exit-leave" onPress={() => platform.exit?.()} />
      </View>
    </Dialog>
  );
}
