// App shell (DESIGN §5.3, §5.8, §5.10, §5.12): section menu, screen stack, banners, source switcher pill, the blocking
// "Updating catalog" screen of the no-worker fallback, the exit prompt, key routing (Back ladder, CH±), lifecycle and
// perf marks. The persistent player layer is rendered by App.tsx below this, outside the stack; the shell is transparent
// so the video shows through the screens that leave room for it.
import { Suspense, memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { AppServices, BuildTarget, MediaKind, ScreenId, ScreenProps, SyncStatus } from '../contracts';
import { hiddenIn, useAccess } from '../data/access';
import { stopHiddenOnLock } from '../data/relock';
import type { AppDataClient } from '../data/client';
import { doesFocusableExist, getCurrentFocusKey, init as initFocus, setFocus, useFocusable } from '../focus';
import type { NavStore } from '../nav/store';
import type { AppPlaybackController } from '../player/controller';
import { onKeyDown } from '../platform/dom';
import { exitApp } from '../platform/exit';
import { watchLifecycle } from '../platform/lifecycle';
import { registerTargetKeys } from '../platform/keys';
import { setTimeLocale } from '../screens/live/format';
import { followPlayback, useLiveSession } from '../screens/live/session';
import { PREF } from '../screens/settings/prefs';
import { ServicesContext } from '../services';
import { Banner, FullScreenMessage } from '../ui';
import { color, themed, useUi } from '../ui/theme';
import { ROUTES } from './routes';
import type { ShellSettings } from './settings';
import { MASKED_HOST, SHELL_STRINGS, type ShellStrings } from './strings';
import { Pressable } from '../ui/Pressable';
import { textShadow } from '../ui/css';

/** Sections of the menu, in order (§5.3). Each one is a stack root: choosing it resets the stack. */
export const SECTIONS: readonly ScreenId[] = ['home', 'live', 'guide', 'movies', 'series', 'search', 'settings'];
/** Screens that hide the section menu (first run, full-screen video). */
const NO_MENU: readonly ScreenId[] = ['onboarding', 'player'];
/** Screens whose backdrop continues under the menu: the menu is transparent there (the backdrop's scrim darkens it). */
const CINEMA: readonly ScreenId[] = ['home', 'title', 'detail'];
const EXIT_PROMPT_MS = 4000;
/** app:first-focus gives up when no screen focuses anything within this many frames (e.g. onboarding used by mouse). */
const FIRST_FOCUS_MAX_FRAMES = 1200;

let focusReady = false;

/**
 * norigin init + target key registration, once per page. main.tsx calls it before the first render: the eager Live
 * screen registers focusables in its own effects, which run before the shell's (child effects first).
 */
export function initPlatform(target: BuildTarget): void {
  if (focusReady) return;
  focusReady = true;
  // norigin performance guide: throttle key presses on low-end TVs (§5.4).
  initFocus(target.deviceClass === 'tv-low' ? { throttle: 100, throttleKeypresses: true } : {});
  registerTargetKeys(target);
}

export interface ShellProps {
  services: AppServices & { data: AppDataClient; playback: AppPlaybackController; settings?: ShellSettings };
  nav: NavStore;
}

/** Typed error code → user message; provider hosts are always masked as HOST (§5.10). */
export function messageFor(code: string | undefined, t: ShellStrings): string | undefined {
  if (!code) return undefined;
  if (code === 'NETWORK_CORS') return t.cors(MASKED_HOST);
  if (code === 'NETWORK_MIXED_CONTENT') return t.mixed(MASKED_HOST);
  if (code === 'ACCOUNT_INACTIVE') return t.accountInactive;
  if (code === 'SIGN_IN_REQUIRED') return t.signInAgain;
  return t.syncFailed;
}

export function Shell({ services, nav }: ShellProps) {
  const { data, playback, target, settings } = services;
  const u = useUi(target.deviceClass);
  const s = styles(u);
  // The language chosen in onboarding/settings (`app:locale`) applies at once: screens below get a services object
  // with that locale.
  const [locale, setLocale] = useState(services.locale);
  // "OK previews first" (Settings → Player) becomes the Live screen's `okPreviews` param.
  const [previews, setPreviews] = useState(() => settings?.get<boolean>(PREF.previews) === true);
  useEffect(() => (settings ? settings.on((k) => {
    if (k === PREF.previews) { setPreviews(settings.get<boolean>(k) === true); return; }
    if (k !== 'app:locale') return;
    const l = settings.get<string>(k);
    if (l === 'it' || l === 'en') setLocale(l);
  }) : undefined), [settings]);
  const screenServices = useMemo(() => (locale === services.locale ? services : { ...services, locale }), [services, locale]);
  setTimeLocale(locale);
  const t = SHELL_STRINGS[locale];
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const firstFocus = useRef(false);
  const lastBacks = useRef(0);
  const menuFocused = useRef(false);
  const lastPlay = useRef<{ status: string; layout: string; error: unknown }>({ status: '', layout: '', error: null });

  useEffect(() => {
    initPlatform(target);
    followPlayback(data, playback);
    const offNav = nav.subscribe(() => bump());
    const offSync = data.sync.on(() => bump());
    // Only status/layout/error changes re-render the shell (banners), not every timeUpdate.
    const offPlay = playback.on((p) => {
      const l = lastPlay.current;
      if (p.status === l.status && p.layout === l.layout && p.error === l.error) return;
      lastPlay.current = { status: p.status, layout: p.layout, error: p.error };
      bump();
    });
    // Back at a section root: focus the section menu first, then the exit prompt, then the platform exit (§5.3).
    nav.setRootBack(() => {
      const top = nav.getState().stack[0]!;
      if (menuFocused.current || NO_MENU.indexOf(top.screen) >= 0) return false;
      void setFocus(`nav-${top.screen}`);
      return true;
    });
    nav.setExit(() => { exitApp(target); });
    let exitTimer: ReturnType<typeof setTimeout> | undefined;
    const offExit = nav.subscribe((st) => {
      if (exitTimer) { clearTimeout(exitTimer); exitTimer = undefined; }
      if (st.exitPrompt) exitTimer = setTimeout(() => nav.dismissExit(), EXIT_PROMPT_MS);
    });
    // CH± walks the channel list the user played from in Live (separators excluded), not the raw provider order.
    // Without the rows behind the parental PIN: fed again when the lock, the locked groups or the section change. An
    // empty result is fed too: the list before it may hold hidden rows.
    let fed: { source?: string; list?: readonly number[]; blocked?: Uint8Array | undefined } = {};
    const feedZap = (): void => {
      const { source, list } = useLiveSession.getState();
      // An emptied list is sent too, so CH± does not keep walking the old one.
      if (!source || (!list.length && fed.source !== source)) return;
      const { blocked } = hiddenIn(data, source, data.section(source, 'live'));
      if (fed.source === source && fed.list === list && fed.blocked === blocked) return;
      fed = { source, list, blocked };
      playback.setZapList(source, blocked ? list.filter((i) => !blocked[i]) : list);
    };
    feedZap();
    const offs = [useLiveSession.subscribe(feedZap), useAccess.subscribe(feedZap), data.user.on(feedZap), data.sync.on(feedZap)];
    const offKeys = onKeyDown((e) => {
      const a = services.keys.action(e);
      if (a === 'back') { e.preventDefault(); nav.back(); return; }
      // The focused element can be gone (a click opened another section): the first arrow brings the focus back to the
      // menu. OK does nothing until then, so it cannot press something the user did not choose.
      if (a === 'up' || a === 'down' || a === 'left' || a === 'right') {
        const cur = getCurrentFocusKey(), { stack } = nav.getState();
        const key = `nav-${stack[0]!.screen}`;
        if ((!cur || !doesFocusableExist(cur)) && doesFocusableExist(key)) void setFocus(key);
      }
      // Any other key dismisses the exit prompt.
      if (nav.getState().exitPrompt) nav.dismissExit();
      if ((a === 'chUp' || a === 'chDown') && playback.zap(a === 'chUp' ? 1 : -1)) e.preventDefault();
    });
    const offLife = watchLifecycle({
      hidden: () => { data.setActivity({ hidden: true }); void playback.setHidden(true); },
      shown: () => { data.setActivity({ hidden: false }); void playback.setHidden(false); },
    });
    return () => {
      offNav(); offSync(); offPlay(); offKeys(); offLife(); offExit(); offs.forEach((off) => off());
      if (exitTimer) clearTimeout(exitTimer);
      nav.setRootBack(undefined); nav.setExit(undefined);
    };
  }, [data, playback, nav, services.keys, target]);

  const st = nav.getState();
  const top = st.stack[st.stack.length - 1]!;

  // "Lock again" also stops a hidden item that is playing, and leaves its player.
  useEffect(() => stopHiddenOnLock(data, playback, () => {
    const { stack } = nav.getState();
    if (stack[stack.length - 1]!.screen === 'player') nav.back();
  }), [data, playback, nav]);

  // Only Live (its preview) and Player show the video. Coming from them to another screen stops what plays, and what waits
  // for the app to be shown: in the same commit, so nothing opens behind that screen.
  useLayoutEffect(() => {
    const p = playback.state();
    if (top.screen !== 'live' && top.screen !== 'player' && (p.ref || p.saved)) void playback.stop();
  }, [top.screen, playback]);

  const params = useMemo<ScreenProps['params'] | undefined>(() => {
    if (top.screen !== 'live') return top.params;
    return previews ? Object.assign({}, top.params, { okPreviews: 1 }) : top.params;
  }, [top, previews]);
  const sources = data.sources();
  const active = data.activeSource();
  const status: SyncStatus = data.sync.status();

  // Onboarding until a source exists (cold start path, §5.8). Onboarding leaves by itself (nav.replace('live')) after
  // the add-source result and the metadata step; the shell only skips it when sources show up for an already
  // onboarded device (e.g. the prefs cache was empty and the worker reported them).
  useEffect(() => {
    if (!sources.length && top.screen !== 'onboarding' && top.screen !== 'settings') nav.reset('onboarding');
    else if (sources.length && top.screen === 'onboarding' && settings?.get('app:onboarded') === true) nav.reset('live');
  });

  useEffect(() => {
    // app:first-focus once the first screen has a focused cell (norigin holds a registered focus key; screens set their
    // initial focus after their first paint), plus two frames for layout + paint (§6 "warm start → first focused cell").
    // Checked once per frame, for at most FIRST_FOCUS_MAX_FRAMES.
    if (!firstFocus.current) {
      firstFocus.current = true;
      let frames = 0;
      const poll = (): void => {
        const k = getCurrentFocusKey();
        if (k && doesFocusableExist(k)) requestAnimationFrame(() => requestAnimationFrame(() => services.marks('app:first-focus')));
        else if (++frames < FIRST_FOCUS_MAX_FRAMES) requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    }
    if (st.backs !== lastBacks.current) {
      lastBacks.current = st.backs;
      requestAnimationFrame(() => services.marks('nav:back-focused'));
    }
    if (active) {
      const has = (k: MediaKind): boolean => !!data.section(active, k);
      if (has('live')) services.marks('catalog:live-ready');
      if (has('live') && has('movie') && has('series')) services.marks('catalog:all-ready');
    }
  });

  const banners = (() => {
    const out: { key: string; tone: 'info' | 'warn' | 'error'; text: string }[] = [];
    if (status.mode === 'degraded') out.push({ key: 'degraded', tone: 'warn', text: t.degraded });
    const w = data.warnings();
    if (w.indexOf('memory-only') >= 0) out.push({ key: 'storage', tone: 'warn', text: t.storageMemory });
    else if (w.indexOf('quota') >= 0) out.push({ key: 'storage', tone: 'warn', text: t.storageQuota });
    if (status.partial) {
      for (const k of Object.keys(status.partial) as MediaKind[]) {
        const p = status.partial[k];
        if (p) out.push({ key: `partial-${k}`, tone: 'info', text: t.tooLarge(k, p.cap, p.seen) });
      }
    }
    const syncMsg = status.phase === 'error' ? messageFor(status.error?.code, t) : undefined;
    if (syncMsg) out.push({ key: 'sync', tone: 'error', text: syncMsg });
    const pe = playback.state().error;
    if (pe && (pe.code === 'NETWORK_CORS' || pe.code === 'NETWORK_MIXED_CONTENT')) out.push({ key: 'play', tone: 'error', text: messageFor(pe.code, t)! });
    return out;
  })();

  const Screen = ROUTES[top.screen];
  const activeRec = sources.find((r) => r.id === active);
  const switchSource = (): void => {
    if (sources.length < 2) return;
    const i = sources.findIndex((r) => r.id === active);
    data.setActiveSource(sources[(i + 1) % sources.length]!.id);
  };

  return (
    <View style={s.root} testID="shell">
      {banners.map((b) => <Banner key={b.key} tone={b.tone} testID={`banner-${b.key}`}>{b.text}</Banner>)}
      {activeRec && NO_MENU.indexOf(top.screen) < 0 ? (
        <View style={[s.bar, CINEMA.indexOf(top.screen) >= 0 ? null : s.barSolid]} testID="section-menu">
          {/* An iPhone has no Back of its own. The player has its button. */}
          {target.id === 'ios' && st.stack.length > 1 ? (
            <Pressable testID="shell-back" accessibilityRole="button" accessibilityLabel={t.back} hitSlop={8} onPress={() => { nav.back(); }} style={s.back}>
              <Text style={s.backText}>‹</Text>
            </Pressable>
          ) : null}
          {/* A phone scrolls the menu sideways; elsewhere it fits. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.menu} contentContainerStyle={s.menuRow}>
            {SECTIONS.map((id) => (
              <MenuItem key={id} id={id} label={t.sections[id]} active={st.stack[0]!.screen === id} styles={s}
                onFocusChange={(f) => { menuFocused.current = f; }}
                onPress={() => { if (top.screen !== id || st.stack.length > 1) nav.reset(id); }} />
            ))}
          </ScrollView>
          <SourcePill label={sources.length > 1 ? `${t.source}: ${activeRec.label}` : activeRec.label} switchable={sources.length > 1} styles={s} onPress={switchSource} />
          {u.stacked ? null : <Clock style={s.clock} />}
          {/* Diagnostics only (the thread that runs the catalog): never on screen. */}
          {data.thread() ? <Text style={s.thread} aria-hidden testID="data-thread">{data.thread()}</Text> : null}
        </View>
      ) : null}
      <View style={s.screen}>
        <ServicesContext.Provider value={screenServices}>
          <Suspense fallback={<View style={s.screen} />}>
            <Screen key={top.key} nav={nav} {...(params ? { params } : {})} />
          </Suspense>
        </ServicesContext.Provider>
      </View>
      {status.blocking ? <View style={s.overlay}><FullScreenMessage testID="blocking-sync" title={t.updating} detail={t.updatingDetail} /></View> : null}
      {st.exitPrompt ? <View style={s.exit} testID="exit-prompt"><Text style={s.exitText}>{t.exit}</Text></View> : null}
    </View>
  );
}

type Styles = ReturnType<typeof styles>;
type TypedStyle = Styles['clock'];

/** One section of the menu: focusable (remote), clickable (mouse/touch). */
const MenuItem = memo(function MenuItem(p: { id: ScreenId; label: string; active: boolean; styles: Styles; onPress(): void; onFocusChange(f: boolean): void }) {
  const { ref, focused } = useFocusable({ focusKey: `nav-${p.id}`, onEnterPress: p.onPress, onFocus: () => p.onFocusChange(true), onBlur: () => p.onFocusChange(false) });
  const s = p.styles;
  return (
    <Pressable ref={ref as never} testID={`nav-${p.id}`} dataSet={{ active: p.active ? 1 : 0 }} accessibilityRole="tab" accessibilityLabel={p.label}
      onPress={p.onPress} style={({ hovered }) => [s.item, p.active ? s.itemActive : hovered ? s.itemHover : null, focused ? s.itemFocused : null]}>
      <Text style={[s.itemText, p.active ? s.itemTextActive : null, focused ? s.itemTextFocused : null]} numberOfLines={1}>{p.label}</Text>
    </Pressable>
  );
});

/** The active source; with two or more it switches between them, with one it is only a quiet label. */
const SourcePill = memo(function SourcePill(p: { label: string; switchable: boolean; styles: Styles; onPress(): void }) {
  const { ref, focused } = useFocusable({ focusKey: 'source-pill', focusable: p.switchable, onEnterPress: p.onPress });
  const s = p.styles;
  return (
    <Pressable ref={ref as never} testID="source-pill" accessibilityRole={p.switchable ? 'button' : 'text'} accessibilityLabel={p.label}
      disabled={!p.switchable} onPress={p.onPress} style={[s.source, p.switchable ? s.sourceSwitch : null, focused ? s.itemFocused : null]}>
      <Text style={[s.sourceText, focused ? s.itemTextFocused : null]} numberOfLines={1}>{p.label}</Text>
    </Pressable>
  );
});

const two = (n: number): string => (n < 10 ? `0${n}` : String(n));
/** 24-hour clock, updated when the minute changes (only itself re-renders). */
const Clock = memo(function Clock({ style }: { style: TypedStyle }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setTimeout(() => setNow(new Date()), 60_000 - (Date.now() % 60_000) + 50);
    return () => clearTimeout(t);
  }, [now]);
  return <Text style={style} testID="clock">{`${two(now.getHours())}:${two(now.getMinutes())}`}</Text>;
});

const styles = themed((u) => StyleSheet.create({
  // Transparent: the page background is on the app root, below the player layer (App.tsx).
  root: { flex: 1, backgroundColor: 'transparent' },
  // Above the screen: cinematic backdrops continue under it.
  bar: { flexDirection: 'row', alignItems: 'center', height: u.bar, paddingLeft: u.gutter, paddingRight: u.gutter, zIndex: 2 },
  barSolid: { backgroundColor: color.bg },
  back: { width: 44, height: 44, marginLeft: -8, marginRight: 4, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: color.pill },
  backText: { color: color.text, fontSize: 30, lineHeight: 34, fontWeight: '600' },
  menu: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  menuRow: { alignItems: 'center' },
  item: { height: u.stacked ? 44 : u.px(60), justifyContent: 'center', paddingHorizontal: u.stacked ? 14 : u.px(26), marginRight: u.stacked ? 2 : u.px(10), borderRadius: 999 },
  itemActive: { backgroundColor: color.pill },
  itemHover: { backgroundColor: 'rgba(255,255,255,.08)' },
  itemFocused: { backgroundColor: color.focus },
  itemText: { ...u.type.title, color: color.text2 },
  itemTextActive: { color: color.text },
  itemTextFocused: { color: color.onFocus },
  source: { height: u.stacked ? 36 : u.px(60), justifyContent: 'center', marginLeft: u.px(16), borderRadius: 999, maxWidth: u.stacked ? 110 : u.px(340) },
  sourceSwitch: { backgroundColor: color.pill, paddingHorizontal: u.stacked ? 12 : u.px(26) },
  sourceText: { ...u.type.meta, color: color.text2, ...textShadow(1, 4) },
  clock: { color: color.text, fontSize: u.px(34), fontVariant: ['tabular-nums'], marginLeft: u.px(32) },
  thread: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 },
  screen: { flex: 1, display: 'flex' },
  overlay: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 10 },
  exit: { position: 'absolute', bottom: 40, alignSelf: 'center', zIndex: 5, backgroundColor: color.glass, padding: 20, borderRadius: 20 },
  exitText: { color: color.text, fontSize: 18, fontWeight: '600' },
}));
