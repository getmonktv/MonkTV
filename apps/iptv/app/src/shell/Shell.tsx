// App shell (DESIGN §5.3, §5.8, §5.10, §5.12): screen stack, banners, source switcher pill, the blocking "Updating
// catalog" screen of the no-worker fallback, the exit prompt, key routing (Back ladder, CH±), lifecycle and perf marks.
// The persistent player layer is rendered by App.tsx next to this, outside the stack.
import { Suspense, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { AppServices, BuildTarget, MediaKind, SyncStatus } from '../contracts';
import type { AppDataClient } from '../data/client';
import { init as initFocus } from '../focus';
import type { NavStore } from '../nav/store';
import type { AppPlaybackController } from '../player/controller';
import { onKeyDown } from '../platform/dom';
import { watchLifecycle } from '../platform/lifecycle';
import { registerTargetKeys } from '../platform/keys';
import { ServicesContext } from '../services';
import { Banner, FullScreenMessage, Pill, colors } from '../ui';
import { ROUTES } from './routes';
import type { ShellSettings } from './settings';
import { MASKED_HOST, SHELL_STRINGS, type ShellStrings } from './strings';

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
  useEffect(() => (settings ? settings.on((k) => {
    if (k !== 'app:locale') return;
    const l = settings.get<string>(k);
    if (l === 'it' || l === 'en') setLocale(l);
  }) : undefined), [settings]);
  const screenServices = useMemo(() => (locale === services.locale ? services : { ...services, locale }), [services, locale]);
  const t = SHELL_STRINGS[locale];
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const firstFocus = useRef(false);
  const lastBacks = useRef(0);

  useEffect(() => {
    initPlatform(target);
    const offNav = nav.subscribe(() => bump());
    const offSync = data.sync.on(() => bump());
    const offPlay = playback.on(() => bump());
    const offKeys = onKeyDown((e) => {
      const a = services.keys.action(e);
      if (a === 'back') { e.preventDefault(); nav.back(); }
      else if ((a === 'chUp' || a === 'chDown') && playback.state().ref?.kind === 'live') { e.preventDefault(); playback.zap(a === 'chUp' ? 1 : -1); }
    });
    const offLife = watchLifecycle({
      hidden: () => { data.setActivity({ hidden: true }); void playback.setHidden(true); },
      shown: () => { data.setActivity({ hidden: false }); void playback.setHidden(false); },
    });
    return () => { offNav(); offSync(); offPlay(); offKeys(); offLife(); };
  }, [data, playback, nav, services.keys, target]);

  const st = nav.getState();
  const top = st.stack[st.stack.length - 1]!;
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
    // app:first-focus after the first screen painted (two frames: layout + paint).
    if (!firstFocus.current) {
      firstFocus.current = true;
      requestAnimationFrame(() => requestAnimationFrame(() => services.marks('app:first-focus')));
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
      {activeRec ? (
        <View style={s.bar}>
          <Pill testID="source-pill" focusKey="source-pill" label={`${t.source}: ${activeRec.label}`} onPress={switchSource} />
          {data.thread() ? <Text style={s.thread} testID="data-thread">{data.thread()}</Text> : null}
        </View>
      ) : null}
      <View style={s.screen}>
        <ServicesContext.Provider value={screenServices}>
          <Suspense fallback={<View style={s.screen} />}>
            <Screen key={top.key} nav={nav} {...(top.params ? { params: top.params } : {})} />
          </Suspense>
        </ServicesContext.Provider>
      </View>
      {status.blocking ? <View style={s.overlay}><FullScreenMessage testID="blocking-sync" title={t.updating} detail={t.updatingDetail} /></View> : null}
      {st.exitPrompt ? <View style={s.exit} testID="exit-prompt"><Text style={s.exitText}>{t.exit}</Text></View> : null}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  bar: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 8 },
  thread: { color: colors.dim, marginLeft: 12, fontSize: 12 },
  screen: { flex: 1, display: 'flex' },
  overlay: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, zIndex: 10 },
  exit: { position: 'absolute', bottom: 40, alignSelf: 'center', backgroundColor: colors.panel, padding: 16, borderRadius: 8 },
  exitText: { color: colors.text, fontSize: 18 },
});
