// The app root: platform Root → the one VideoSurface (under everything, never unmounted) → the top screen (transparent
// only when it wants the video behind it) → the section menu → the overlay layer (sheets, dialogs, the account-in-use
// question) → toasts and the exit prompt.
import { Suspense, useCallback, useEffect, useLayoutEffect, useState, type ReactElement } from 'react';
import type { Key } from '@monktv/platform/types';
import { View } from 'react-native';
import {
  FocusContext,
  doesFocusableExist,
  getCurrentFocusKey,
  setFocus,
  useFocusable,
} from '@noriginmedia/norigin-spatial-navigation';
import { platform, Root } from '../platform';
import { VideoSurface } from '@monktv/player';
import { channelLabel } from '@monktv/sources';
import { useStrings } from '../i18n';
import { nav, useNav, useTop, type NavEntry } from '../nav';
import { player, usePlay } from '../play';
import { config } from '../config';
import { startApp } from '../state';
import { Button } from '../ui/Button';
import { startKeyRest } from '../ui/keyRest';
import { LayerHost } from '../ui/Layer';
import { Dialog } from '../ui/Sheet';
import { color, scrim, useUi } from '../ui/theme';
import { Text } from '../ui/Text';
import { Toasts } from '../ui/Toast';
import { Menu } from './Menu';
import { menuOn, preloadRoutes, routes, type Route } from './routes';
import { SCREEN_FOCUS, useFrame } from './screen';
import { menuKey, sectionOf } from './sections';
import { shellStrings } from './strings';
import { videoBox } from './video';
import { useStore } from 'zustand';

const EXIT_PROMPT_MS = 4000;
const FILL = { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 } as const;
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
  // Home is the first screen: load it while the stores load.
  void routes.home.load();
  platform.onKey((e) => {
    if (e.key === 'back') {
      if (e.type !== 'down' || e.repeat) return true;
      // 'leave': not consumed, so the platform leaves where it can (setBackLeaves is on while the prompt shows).
      return nav.back() !== 'leave';
    }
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

export function App(): ReactElement {
  useState(boot);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // The first screen waits for the stores and for the font (web, TVs), so no text is drawn twice.
    const done = (): void => setReady(true);
    void Promise.all([startApp(), config.fontsReady]).then(done, done);
  }, []);
  return (
    <Root>
      <View style={{ flex: 1, backgroundColor: color.ink, overflow: 'hidden' }}>{ready ? <Shell /> : null}</View>
    </Root>
  );
}

function Shell(): ReactElement {
  const top = useTop();
  const route = routes[top.screen];
  // The section on top (Settings opened from a title is Settings), else the section the stack started from.
  const root = useNav((s) => s.stack[0]!);
  const active = sectionOf(top) ?? sectionOf(root);
  const exitPrompt = useNav((s) => s.exitPrompt);
  const frame = useFrame();
  const menu = menuOn(top);
  const box = useStore(videoBox, (s) => s.box);
  // After Home's first paint: the other screens load one per idle moment.
  useEffect(() => preloadRoutes(), []);

  // Back at a section root moves the focus to the menu before the exit prompt.
  useEffect(() => {
    nav.setRootBack(() => {
      if (!menu || frame.u.stacked || !active) return false;
      const cur = getCurrentFocusKey();
      if (cur && cur.indexOf('menu-') === 0) return false;
      void setFocus(menuKey(active));
      return true;
    });
    return () => nav.setRootBack(undefined);
  }, [menu, frame.u.stacked, active]);

  useEffect(() => {
    platform.setBackLeaves(exitPrompt);
    if (!exitPrompt) return undefined;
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
      <VideoSurface
        style={route.video === 'full' ? FILL : route.video === 'box' && box ? { position: 'absolute', ...box } : HIDDEN}
        fit="contain"
      />
      <ScreenHost entry={top} route={route} left={frame.rail} />
      {menu ? <Menu active={active} /> : null}
      <LayerHost />
      <InUseDialog />
      <Toasts bottom={frame.bottom} />
      {exitPrompt ? <ExitPrompt bottom={frame.bottom} /> : null}
    </>
  );
}

const CH: readonly Key[] = ['chup', 'chdown'];

/** The account looked full before anything was opened: Retry (one more check), Open anyway, or Cancel. Over every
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
  const gap = u.stacked ? 12 : u.px(24);
  // Margins, not flex gap: Chromium 68 (the TVs) lacks it.
  const step = u.stacked ? { marginBottom: gap } : { marginRight: gap };
  return (
    <Dialog
      title={t.title}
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
        <View style={step}>
          <Button
            primary={!ask.recent}
            label={t.retry}
            focusKey="inuse-retry"
            testID="inuse-retry"
            onPress={() => player.answer('retry')}
          />
        </View>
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
      <Text variant="caption" tone="ash" style={{ marginTop: u.stacked ? 16 : u.px(32) }}>
        {t.hint}
      </Text>
    </Dialog>
  );
}

/** The screen's box starts after the section rail: norigin compares the boxes of focus containers, and a screen under
 *  the rail would never let the remote leave it to the left. */
function ScreenHost({ entry, route, left }: { entry: NavEntry; route: Route; left: number }): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: SCREEN_FOCUS, saveLastFocusedChild: true, trackChildren: false });
  const save = useCallback((state: unknown) => nav.save(entry.key, state), [entry.key]);
  return (
    <FocusContext.Provider value={focusKey}>
      <View ref={ref} style={[FILL, { left, backgroundColor: route.video ? 'transparent' : color.ink }]}>
        <Suspense fallback={null}>
          <ScreenSlot key={entry.key} route={route} entry={entry} save={save} />
        </Suspense>
      </View>
    </FocusContext.Provider>
  );
}

type AnyScreen = (p: { params: unknown; saved: unknown; save(s: unknown): void }) => ReactElement;
/** The loaded module when there is one (React.lazy suspends once even for a loaded chunk: a blank frame), else the
 *  lazy one. Chosen once per entry. */
function ScreenSlot({ route, entry, save }: { route: Route; entry: NavEntry; save(s: unknown): void }): ReactElement {
  const [Screen] = useState(() => (route.loaded() ?? route.Screen) as unknown as AnyScreen);
  return <Screen params={entry.params} saved={entry.state} save={save} />;
}

function ExitPrompt({ bottom }: { bottom: number }): ReactElement {
  const u = useUi();
  const t = useStrings(shellStrings);
  return (
    <View
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: bottom + (u.stacked ? 16 : u.px(64)),
        alignItems: 'center',
        zIndex: 40,
        pointerEvents: 'none',
      }}
      testID="exit-prompt"
    >
      <View
        style={{
          paddingVertical: u.stacked ? 12 : u.px(20),
          paddingHorizontal: u.stacked ? 20 : u.px(40),
          borderRadius: u.radius.pill,
          backgroundColor: color.stone,
          borderWidth: 1,
          borderColor: scrim(0.4),
        }}
      >
        <Text variant="heading">{t.exit}</Text>
      </View>
    </View>
  );
}
