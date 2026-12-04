// Remote input, Root, Gradient and Picture of the native builds.
// Keys go to the onKey handlers first; only what none consumed reaches norigin, through a layout adapter fed by the
// remote. Not norigin's React Native adapter: it never reports a key as released (pressedKeys only grows and every OK
// after the first is refused), sends a held arrow once, and moves Android's own focus too, which presses a button twice.
import { memo, useEffect, useRef, type ReactNode } from 'react';
import {
  AppState,
  BackHandler,
  Dimensions,
  Keyboard,
  Platform as RN,
  TVEventControl,
  TVEventHandler,
  TVFocusGuideView,
  View,
} from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { init } from '@noriginmedia/norigin-spatial-navigation';
import { keyHub } from '../common';
import type {
  GradientComponent,
  GradientProps,
  KeyEvent,
  PictureComponent,
  PictureProps,
  RootComponent,
  SurfaceComponent,
  SurfaceProps,
} from '../types';
import { createRemote } from './remote';

type NavKey = 'left' | 'right' | 'up' | 'down' | 'enter';
const NAV: Partial<Record<string, NavKey>> = { left: 'left', right: 'right', up: 'up', down: 'down', ok: 'enter' };
const toFocus = new Set<(e: KeyEvent) => void>();
let backLeaves = false;

export const keys = keyHub((e) => {
  if (e.key === 'back') {
    // tvOS: Menu leaves through the system once setBackLeaves turned the app's Menu handling off.
    if (e.type === 'down' && backLeaves && RN.OS === 'android') BackHandler.exitApp();
    return;
  }
  toFocus.forEach((l) => l(e));
});
const remote = createRemote(keys.dispatch);

/** iOS `major.minor` or later (`Platform.Version` is the system's version text there, '26.1'); false elsewhere. */
export function iosAtLeast(major: number, minor = 0): boolean {
  if (RN.OS !== 'ios') return false;
  const [a = 0, b = 0] = String(RN.Version).split('.').map(Number);
  return a > major || (a === major && b >= minor);
}

/** A phone (not a tablet, not a TV): the screen's short side is under 600 pt. */
export function isPhone(): boolean {
  const { width, height } = Dimensions.get('screen');
  return !RN.isTV && Math.min(width, height) < 600;
}

/** tvOS decides whether Menu leaves before the press reaches JavaScript, so there no handler can consume Back while
 *  this is on: the app must turn it off while anything on the root screen wants Back. */
export function setBackLeaves(on: boolean): void {
  backLeaves = on;
  if (RN.isTV && RN.OS === 'ios') {
    if (on) TVEventControl.disableTVMenuKey();
    else TVEventControl.enableTVMenuKey();
  }
}

let started = false;
/** Once per app, at the first onKey or Root. */
export function startInput(): void {
  if (started) return;
  started = true;
  setBackLeaves(backLeaves);
  TVEventHandler.addListener((e) => {
    // tvOS Menu reaches BackHandler by itself.
    if (RN.OS === 'ios' && e.eventType === 'menu') return;
    // The on-screen keyboard has the remote while it is open.
    if (Keyboard.isVisible()) remote.release();
    else remote.event(e);
  });
  // Back is always the app's: unconsumed, it leaves only when setBackLeaves says so.
  BackHandler.addEventListener('hardwareBackPress', () => {
    remote.press('back');
    return true;
  });
  // Android closes the keyboard with Back but leaves the text field its focus: an arrow would then move that focus to
  // another field, beside norigin's. dismiss() takes it away; KeyCatcher takes it back.
  Keyboard.addListener('keyboardDidHide', () => Keyboard.dismiss());
  AppState.addEventListener('change', (s) => {
    if (s !== 'active') remote.release();
  });
}

interface HostNode {
  measureInWindow(cb: (x: number, y: number, width: number, height: number) => void): void;
}
interface Listeners {
  keyDown?: (key: NavKey, event: Event) => void;
  keyUp?: (key: NavKey) => void;
}

class NativeLayoutAdapter {
  private off: (() => void) | undefined;
  addEventListeners = ({ keyDown, keyUp }: Listeners): void => {
    this.removeEventListeners();
    const l = (e: KeyEvent): void => {
      const k = NAV[e.key];
      if (!k) return;
      // There is no DOM event; norigin only passes it on.
      if (e.type === 'down') keyDown?.(k, undefined as unknown as Event);
      else keyUp?.(k);
    };
    toFocus.add(l);
    this.off = () => {
      toFocus.delete(l);
    };
  };
  removeEventListeners = (): void => {
    this.off?.();
    this.off = undefined;
  };
  measureLayout = ({ node }: { node: unknown }) =>
    new Promise((resolve) => {
      const n = node as HostNode | null;
      const box = (x: number, y: number, width: number, height: number) =>
        resolve({ x, y, left: x, top: y, width, height, right: x + width, bottom: y + height, node });
      if (n && typeof n.measureInWindow === 'function') n.measureInWindow(box);
      else box(0, 0, 0, 0);
    });
  // The focus is drawn from norigin's state: there is no native focus to move.
  focusNode = (): void => undefined;
  blurNode = (): void => undefined;
}

const box = { position: 'absolute', left: 0, top: 0, width: 1, height: 1 } as const;

/** Android TV sends remote keys only to a window where some view has the focus, and no button takes it (the focus is
 *  norigin's). This invisible view has it; the guide keeps arrows from moving it to a text field, which would open
 *  the keyboard by itself. */
function KeyCatcher(): ReactNode {
  const view = useRef<{ requestTVFocus?(): void }>(null);
  useEffect(() => {
    const sub = Keyboard.addListener('keyboardDidHide', () => {
      view.current?.requestTVFocus?.();
    });
    return () => sub.remove();
  }, []);
  if (!RN.isTV) return null;
  return (
    <TVFocusGuideView trapFocusUp trapFocusDown trapFocusLeft trapFocusRight style={box}>
      <View
        ref={view as never}
        focusable
        hasTVPreferredFocus
        collapsable={false}
        accessible={false}
        importantForAccessibility="no"
        style={box}
      />
    </TVFocusGuideView>
  );
}

let focusReady = false;
export function nativeRoot(lowEnd: boolean, onStart: () => void): RootComponent {
  return function Root(props: { children: ReactNode }): ReactNode {
    // During the first render: children register focusables in their effects, which run before ours.
    if (!focusReady) {
      focusReady = true;
      startInput();
      onStart();
      init({
        ...(lowEnd ? { throttle: 100, throttleKeypresses: true } : {}),
        layoutAdapter: NativeLayoutAdapter as never,
      });
    }
    return (
      <SafeAreaProvider style={{ flex: 1 }}>
        {props.children}
        <KeyCatcher />
      </SafeAreaProvider>
    );
  };
}

const POINTS = {
  down: [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ],
  up: [
    { x: 0, y: 1 },
    { x: 0, y: 0 },
  ],
  right: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ],
  left: [
    { x: 1, y: 0 },
    { x: 0, y: 0 },
  ],
} as const;

export const Gradient: GradientComponent = function Gradient(props: GradientProps): ReactNode {
  // React Native draws CSS radial gradients itself (backgroundImage); expo-linear-gradient has no radial one.
  if (props.direction === 'radial')
    return (
      <View
        pointerEvents="none"
        style={[{ backgroundImage: `radial-gradient(closest-side, ${props.colors.join(', ')})` }, props.style as never]}
      />
    );
  const [start, end] = POINTS[props.direction];
  const c = props.colors;
  // LinearGradient needs two colors at least.
  const colors = (c.length > 1 ? c : [c[0] ?? 'transparent', c[0] ?? 'transparent']) as unknown as readonly [
    string,
    string,
    ...string[],
  ];
  return <LinearGradient colors={colors} start={start} end={end} pointerEvents="none" style={props.style as never} />;
};

/** Only network loads fade: a disk or memory hit (a poster seen before, a prefetched one) shows at once. */
const FADE = { duration: 150, effect: 'cross-dissolve', timing: 'ease-out', skipOnCacheHit: 'all' } as const;
/** The hero: the old image dissolves into the new one, cached or not. */
const CROSSFADE = { duration: 300, effect: 'cross-dissolve', timing: 'ease-out' } as const;

/** expo-image: memory and disk cache (SDWebImage on iOS, Glide on Android). The stone box around it is the placeholder. */
export const Picture: PictureComponent = memo(function Picture(p: PictureProps): ReactNode {
  return (
    <Image
      source={p.uri}
      style={{ width: p.width, height: p.height }}
      contentFit={p.fit}
      contentPosition={p.position ?? 'center'}
      cachePolicy="memory-disk"
      // Cards keep their slot when a row's items change: the old poster must not show while the new one loads. A
      // crossfade keeps it on purpose, until the new one dissolves in.
      {...(p.crossfade ? {} : { recyclingKey: p.uri })}
      priority={p.priority ?? 'normal'}
      transition={p.fade ? (p.crossfade ? CROSSFADE : FADE) : null}
      {...(p.onLoad ? { onLoad: p.onLoad } : {})}
      {...(p.onError ? { onError: p.onError } : {})}
    />
  );
});

const asked = new Set<string>();
/** Into expo-image's memory and disk cache, the same key (the URL) a Picture reads. */
export function prefetchImages(urls: readonly string[]): void {
  const fresh = urls.filter((u) => !!u && !asked.has(u));
  if (!fresh.length) return;
  if (asked.size > 1000) asked.clear();
  for (const u of fresh) asked.add(u);
  Image.prefetch(fresh, 'memory-disk').catch(() => undefined);
}

declare const process: { env: { EXPO_PUBLIC_TV?: string } };
declare const require: (id: string) => unknown;
/** Never on a TV: TV builds (EXPO_PUBLIC_TV) leave the module out (Apple TV does not link it). */
const G =
  process.env.EXPO_PUBLIC_TV === '1' ? undefined : (require('expo-glass-effect') as typeof import('expo-glass-effect'));
const GlassView = G?.GlassView;

/** iOS 26 Liquid Glass (and an Xcode 26 build); computed once. Never on a TV. */
export const glass = ((): boolean => {
  try {
    return !!G && !RN.isTV && RN.OS === 'ios' && G.isLiquidGlassAvailable() && G.isGlassEffectAPIAvailable();
  } catch (_e) {
    return false;
  }
})();

/** The chrome's material: the system's glass where there is one (Reduce Transparency makes it frosted by itself), the
 *  app's colour elsewhere. */
export const Surface: SurfaceComponent = function Surface(p: SurfaceProps): ReactNode {
  const common = {
    ...(p.testID ? { testID: p.testID } : {}),
    ...(p.pointerEvents ? { pointerEvents: p.pointerEvents } : {}),
  };
  if (glass && GlassView)
    return (
      <GlassView
        glassEffectStyle="regular"
        colorScheme={p.scheme}
        isInteractive={!!p.interactive}
        {...(p.tint ? { tintColor: p.tint } : {})}
        style={p.style as never}
        {...common}
      >
        {p.children}
      </GlassView>
    );
  return (
    <View style={[p.style as never, { backgroundColor: p.fill }]} {...common}>
      {p.children}
    </View>
  );
};
