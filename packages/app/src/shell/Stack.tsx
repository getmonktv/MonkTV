// A section's screen stack (nav keeps one per section; the shell draws the one shown, or, under a system tab bar,
// each tab opened so far). Every device mounts the top screen; devices with the iOS edge swipe (`look.edgeSwipe`)
// also keep the page below it, hidden inside an Activity (state kept, effects off: it registers no focus, key or
// video box), so a swipe from the left edge shows the real page under the finger and Back returns to it at once,
// scrolled where it was. The page below never opens anything: it only reads caches (one stream rule). Between
// pages, the page that goes fades out while the new one fades in (LEAVE_MS): it is not on top meanwhile (it starts
// nothing, its trailer stops) and takes no key, touch or focus. Never for the player or a live TV page (one video).
import {
  Activity,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { StyleSheet, View } from 'react-native';
import type { Look } from '@monktv/platform/types';
import { FocusContext, useFocusable } from '@noriginmedia/norigin-spatial-navigation';
import { animation, platform } from '../platform';
import { EntryContext, nav, PushedContext, TopContext, type NavEntry } from '../nav';
import { LeavingContext } from '../nav/keys';
import { Grain } from '../ui/Image';
import { MotionView, enterOf, useFrom, useTo } from '../ui/motion';
import { color, useUi } from '../ui/theme';
import { menuOn, routes, type Route } from './routes';
import { SCREEN_FOCUS, shownFrame, useFrame } from './screen';

const SHADOW = {
  shadowColor: '#000',
  shadowOpacity: 0.25,
  shadowRadius: 12,
  shadowOffset: { width: -4, height: 0 },
} as const;
/** A swipe starts this close to the left edge (iOS reserves the same width). */
const EDGE = 20;
/** The page that goes fades out over this (140 ms while the new one fades in over 180). */
const LEAVE_MS = 140;

/** What a released edge swipe does. dx in px, vx in px/ms (PanResponder), the page's width. */
export function swipeEnd(dx: number, vx: number, width: number): 'pop' | 'stay' {
  if (dx <= 0) return 'stay';
  if (vx > 0.35) return 'pop';
  return vx > -0.2 && dx > width * 0.4 ? 'pop' : 'stay';
}

/** The entries to mount, bottom first: the top one, and the one below it where an edge swipe can reveal it. Video
 *  routes (the player, TV) and pages without the menu (forms: a swipe could lose what was typed) are never
 *  swiped away. */
export function stackLayers(stack: readonly NavEntry[], look: Look): NavEntry[] {
  const top = stack[stack.length - 1]!;
  const below = stack[stack.length - 2];
  const swipeable = !routes[top.screen].video && menuOn(top);
  return look.edgeSwipe && below && swipeable ? [below, top] : [top];
}

let slideBack: (() => void) | undefined;
/** Back on touch (a page's back button): on edge-swipe devices the same slide a swipe ends with, elsewhere nav.back(). */
export function goBack(): void {
  if (slideBack) slideBack();
  else nav.back();
}

/** The screens' box starts after the section rail (below the Cards layout's top bar): norigin compares the boxes of
 *  focus containers, and a screen under the menu would never let the remote leave it to the left (or upwards). Only the stack shown runs effects (a hidden tab's is
 *  inside an Activity): it alone registers the screen's focus box and says where its content ends. Memoized: nav keeps
 *  the array of a section it does not change, so a hidden tab's stack does not render again. */
export const Stack = memo(function Stack({
  stack,
  left,
  top: barH,
  shown,
}: {
  stack: readonly NavEntry[];
  left: number;
  top: number;
  /** The section shown (false: a hidden tab's, kept for when it comes back). */
  shown: boolean;
}): ReactElement {
  const { ref, focusKey } = useFocusable({ focusKey: SCREEN_FOCUS, saveLastFocusedChild: true, trackChildren: false });
  const u = useUi();
  const bottom = useFrame().bottom;
  useLayoutEffect(() => shownFrame.setState({ bottom }), [bottom]);
  const layers = stackLayers(stack, platform.look);
  const top = layers[layers.length - 1]!;
  const [peek, setPeek] = useState(false);
  const swiping = useRef<number | undefined>(undefined);
  const pan = animation.usePan({
    axis: 'x',
    size: u.width - left,
    edge: left + EDGE,
    decide: (d, v, w) => swipeEnd(d, v, w) === 'pop',
    onStart: () => {
      swiping.current = nav.top().key;
      setPeek(true);
    },
    onCancel: () => {
      swiping.current = undefined;
      setPeek(false);
    },
    done: () => {
      const k = swiping.current;
      swiping.current = undefined;
      setPeek(false);
      // A Back key may have popped the page meanwhile.
      if (k === undefined || nav.top().key === k) nav.back();
    },
  });
  // The page that was on top and is no longer mounted stays for LEAVE_MS, fading out under the new one. Decided in
  // this render (not after its commit): the page never unmounts and mounts again as a fresh one, which would read and
  // save its state anew.
  const [leaving, setLeaving] = useState<NavEntry | undefined>();
  const wasTop = useRef(top);
  if (wasTop.current.key !== top.key) {
    const old = wasTop.current;
    wasTop.current = top;
    const fades =
      shown &&
      animation.on &&
      !layers.some((e) => e.key === old.key) &&
      // The player and live TV hold the video; an iPhone's pages slide (a swipe or Back) instead.
      !routes[old.screen].video &&
      !routes[top.screen].video &&
      !platform.look.edgeSwipe &&
      // Two pages of one screen (a title opened from a title) share every focus key, and norigin keeps one component
      // per key: the leaving page's unmount would take the new page's controls away from the remote.
      old.screen !== top.screen;
    if (fades || leaving) setLeaving(fades ? old : undefined);
  }
  useEffect(() => {
    if (!leaving) return undefined;
    const t = setTimeout(() => setLeaving(undefined), LEAVE_MS);
    return () => clearTimeout(t);
  }, [leaving]);
  // The leaving page keeps its place in the DOM: below the new one after a push, above it after a Back (its zIndex
  // puts it under either way). A moved node would lose every scroll inside it: a quick Back would find the page
  // below scrolled to its top.
  const drawn =
    leaving && !layers.some((e) => e.key === leaving.key)
      ? stack.some((e) => e.key === leaving.key)
        ? [leaving, ...layers]
        : [...layers, leaving]
      : layers;
  const swipe = layers.length > 1;
  const slide = pan.slide;
  useEffect(() => {
    if (!swipe) return undefined;
    slideBack = slide;
    return () => {
      if (slideBack === slide) slideBack = undefined;
    };
  }, [swipe, slide]);
  return (
    <FocusContext.Provider value={focusKey}>
      <View
        ref={ref}
        style={[StyleSheet.absoluteFill, { left, top: barH }]}
        {...(swipe ? (pan.handlers as object) : {})}
        {...(pan.busy ? { pointerEvents: 'none' as const } : {})}
      >
        {drawn.map((e) => {
          const isTop = e === top;
          const gone = e === leaving && !layers.includes(e);
          const route = routes[e.screen];
          return (
            <Activity key={e.key} mode={isTop || peek || gone ? 'visible' : 'hidden'}>
              <Page
                gone={gone}
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: route.video || barH ? 'transparent' : color.ink },
                  // Only while a swipe or its slide runs: afterwards every page rests where it is. The page that moves
                  // casts a shadow on the one below (iOS).
                  (swipe && (peek || pan.busy) ? (isTop ? pan.style : pan.below) : undefined) as object,
                  isTop && peek ? SHADOW : undefined,
                ]}
              >
                {route.video || !barH ? null : (
                  // The page's colour runs on under the top bar: one page, no seam.
                  <View
                    style={[StyleSheet.absoluteFill, { top: -barH, backgroundColor: color.ink, pointerEvents: 'none' }]}
                  />
                )}
                {route.video ? null : <Grain />}
                <PushedContext.Provider value={e.key !== stack[0]!.key}>
                  <EntryContext.Provider value={e.key}>
                    <Suspense fallback={null}>
                      <ScreenSlot route={route} entry={e} top={isTop && shown} />
                    </Suspense>
                  </EntryContext.Provider>
                </PushedContext.Provider>
                {!isTop && peek ? (
                  <MotionView
                    style={[
                      StyleSheet.absoluteFill,
                      { backgroundColor: '#000', pointerEvents: 'none' },
                      pan.shade as object,
                    ]}
                  />
                ) : null}
              </Page>
            </Activity>
          );
        })}
      </View>
    </FocusContext.Provider>
  );
});

/** One page of the stack; `gone`: it fades out, taking no key, touch or focus. The same element either way, so the
 *  page keeps its state. */
function Page({ gone, style, children }: { gone: boolean; style: unknown[]; children: ReactNode }): ReactElement {
  const fade = useTo({ opacity: gone ? 0 : 1 }, LEAVE_MS);
  return (
    <MotionView style={[...(style as object[]), fade as object, gone ? GONE : SHOWN]}>
      <LeavingContext.Provider value={gone}>{children}</LeavingContext.Provider>
    </MotionView>
  );
}
const GONE = { pointerEvents: 'none', zIndex: 0 } as const;
const SHOWN = { zIndex: 1 } as const;

type AnyScreen = (p: { params: unknown; saved: unknown; save(s: unknown): void; top: boolean }) => ReactElement;
/** The loaded module when there is one (React.lazy suspends once even for a loaded chunk: a blank frame), else the
 *  lazy one. Chosen once per entry. The screen enters with the way it came on top (nav `last`); a page shown again
 *  after it was kept below does not enter again. */
const ScreenSlot = memo(function ScreenSlot({
  route,
  entry,
  top,
}: {
  route: Route;
  entry: NavEntry;
  top: boolean;
}): ReactElement {
  const u = useUi();
  const [Screen] = useState(() => (route.loaded() ?? route.Screen) as unknown as AnyScreen);
  const [enter] = useState(() => enterOf(u, nav.getState().last, !!route.video));
  const fresh = useRef(true);
  if (!top) fresh.current = false;
  const style = useFrom(fresh.current ? enter.from : undefined, enter.ms);
  const save = useCallback((state: unknown) => nav.save(entry.key, state), [entry.key]);
  return (
    <MotionView style={[{ flex: 1 }, style as object]}>
      <TopContext.Provider value={top}>
        <Screen params={entry.params} saved={entry.state} save={save} top={top} />
      </TopContext.Provider>
    </MotionView>
  );
});
