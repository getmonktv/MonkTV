// App shell (DESIGN §5.3, §5.8, §5.10, §5.12): section menu, screen stack, banners, source switcher pill, the blocking
// "Updating catalog" screen of the no-worker fallback, the exit prompt, key routing (Back ladder, CH±), lifecycle and
// perf marks. The persistent player layer is rendered by App.tsx below this, outside the stack; the shell is transparent
// so the video shows through the screens that leave room for it.
import { Suspense, memo, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { AppServices, BuildTarget, MediaKind, ScreenId, ScreenProps, SyncStatus } from '../contracts';
import type { AppDataClient } from '../data/client';
import { doesFocusableExist, getCurrentFocusKey, init as initFocus, setFocus, useFocusable } from '../focus';
import type { NavStore } from '../nav/store';
import type { AppPlaybackController } from '../player/controller';
import { onKeyDown } from '../platform/dom';
import { exitApp } from '../platform/exit';
import { watchLifecycle } from '../platform/lifecycle';
import { registerTargetKeys } from '../platform/keys';
import { useLiveSession } from '../screens/live/session';
import { PREF } from '../screens/settings/prefs';
import { ServicesContext } from '../services';
import { Banner, FullScreenMessage, Pill, colors } from '../ui';
import { ROUTES } from './routes';
import type { ShellSettings } from './settings';
import { MASKED_HOST, SHELL_STRINGS, type ShellStrings } from './strings';

/** Sections of the menu, in order (§5.3). Each one is a stack root: choosing it resets the stack. */
export const SECTIONS: readonly ScreenId[] = ['home', 'live', 'guide', 'movies', 'series', 'search', 'settings'];
/** Screens that hide the section menu (first run, full-screen video). */
const NO_MENU: readonly ScreenId[] = ['onboarding', 'player'];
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
  return t.syncFailed;
}

export function Shell({ services, nav }: ShellProps) {
  const { data, playback, target, settings } = services;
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
  const t = SHELL_STRINGS[locale];
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const firstFocus = useRef(false);
  const lastBacks = useRef(0);
  const menuFocused = useRef(false);
  const lastPlay = useRef<{ status: string; layout: string; error: unknown }>({ status: '', layout: '', error: null });

  useEffect(() => {
    initPlatform(target);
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
    const feedZap = (ls: { source?: string; list: readonly number[] }): void => { if (ls.source && ls.list.length) playback.setZapList(ls.source, ls.list); };
    feedZap(useLiveSession.getState());
    const offZap = useLiveSession.subscribe((ls, prev) => { if (ls.list !== prev.list || ls.source !== prev.source) feedZap(ls); });
    const offKeys = onKeyDown((e) => {
      const a = services.keys.action(e);
      if (a === 'back') { e.preventDefault(); nav.back(); return; }
      // Any other key dismisses the exit prompt.
      if (nav.getState().exitPrompt) nav.dismissExit();
      if ((a === 'chUp' || a === 'chDown') && playback.state().ref?.kind === 'live') { e.preventDefault(); playback.zap(a === 'chUp' ? 1 : -1); }
    });
    const offLife = watchLifecycle({
      hidden: () => { data.setActivity({ hidden: true }); void playback.setHidden(true); },
      shown: () => { data.setActivity({ hidden: false }); void playback.setHidden(false); },
    });
    return () => {
      offNav(); offSync(); offPlay(); offKeys(); offLife(); offExit(); offZap();
      if (exitTimer) clearTimeout(exitTimer);
      nav.setRootBack(undefined); nav.setExit(undefined);
    };
  }, [data, playback, nav, services.keys, target]);

  const st = nav.getState();
  const top = st.stack[st.stack.length - 1]!;

  // Leaving Live with a preview still playing (OK-previews mode): stop it, so no hidden stream holds a connection.
  useEffect(() => {
    const p = playback.state();
    if (p.layout === 'preview' && top.screen !== 'live' && top.screen !== 'player' && p.status !== 'idle') void playback.stop();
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
        <View style={s.bar} testID="section-menu">
          {SECTIONS.map((id) => (
            <MenuItem key={id} id={id} label={t.sections[id]} active={st.stack[0]!.screen === id}
              onFocusChange={(f) => { menuFocused.current = f; }}
              onPress={() => { if (top.screen !== id || st.stack.length > 1) nav.reset(id); }} />
          ))}
          <View style={s.spacer} />
          <Pill testID="source-pill" focusKey="source-pill" label={`${t.source}: ${activeRec.label}`} onPress={switchSource} />
          {data.thread() ? <Text style={s.thread} testID="data-thread">{data.thread()}</Text> : null}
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

/** One section of the menu: focusable (remote), clickable (mouse/touch). */
const MenuItem = memo(function MenuItem(p: { id: ScreenId; label: string; active: boolean; onPress(): void; onFocusChange(f: boolean): void }) {
  const { ref, focused } = useFocusable({ focusKey: `nav-${p.id}`, onEnterPress: p.onPress, onFocus: () => p.onFocusChange(true), onBlur: () => p.onFocusChange(false) });
  return (
    <Pressable ref={ref as never} testID={`nav-${p.id}`} dataSet={{ active: p.active ? 1 : 0 }} accessibilityRole="tab" accessibilityLabel={p.label}
      onPress={p.onPress} style={[s.menuItem, p.active ? s.menuActive : null, focused ? s.menuFocused : null]}>
      <Text style={[s.menuText, p.active ? s.menuTextActive : null]} numberOfLines={1}>{p.label}</Text>
    </Pressable>
  );
});

const s = StyleSheet.create({
  // Transparent: the page background is on the app root, below the player layer (App.tsx).
  root: { flex: 1, backgroundColor: 'transparent' },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8, backgroundColor: colors.bg },
  spacer: { flex: 1 },
  menuItem: { paddingVertical: 6, paddingHorizontal: 12, marginRight: 4, borderRadius: 6, borderWidth: 2, borderColor: 'transparent' },
  menuActive: { backgroundColor: colors.panel },
  menuFocused: { borderColor: colors.accent },
  menuText: { color: colors.dim, fontSize: 16 },
  menuTextActive: { color: colors.text },
  thread: { color: colors.dim, marginLeft: 12, fontSize: 12 },
  screen: { flex: 1, display: 'flex' },
  overlay: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 10 },
  exit: { position: 'absolute', bottom: 40, alignSelf: 'center', backgroundColor: colors.panel, padding: 16, borderRadius: 8 },
  exitText: { color: colors.text, fontSize: 18 },
});
