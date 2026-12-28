// Public contract of @monktv/platform. Each target implements it in its own entry, selected by package export
// conditions, so a build contains only its own target. Every entry exports:
//   export const platform: Platform            (ends with `satisfies Platform`)
//   export const Root: RootComponent           wraps the app: safe area, Android key delivery, focus engine setup.
//   export const Gradient: GradientComponent
//   export const Picture: PictureComponent      a remote image of a fixed size, cached by the device.
//   export const Surface: SurfaceComponent      the material floating chrome is drawn on (glass where the device has it).
//   export const Tabs: TabsComponent            the app's sections, in the system's own tab bar where it has one.
//   export const animation: AnimationKit        the one animation kit (CSS on DOM, Animated on native, off in Node).
//   export function lru                          the one bounded in-memory cache (`Lru`), the same on every target.
import type { ComponentType, ReactNode } from 'react';

export type RootComponent = (props: { children: ReactNode }) => ReactNode;

export interface GradientProps {
  colors: string[];
  /** 'radial': from the centre of its box to its closest sides (a soft glow). */
  direction: 'up' | 'down' | 'left' | 'right' | 'radial';
  style?: unknown;
}
export type GradientComponent = (props: GradientProps) => ReactNode;

export interface PictureProps {
  /** http(s) URL of catalog art or a channel logo, a data URL (a profile's photo), or an image of the build (an
   *  import's value: a URL on the DOM, Metro's asset id on native). Never a stream. */
  uri: string | number;
  width: number;
  height: number;
  fit: 'cover' | 'contain';
  /** Where a 'contain' image sits in its box. Default 'center'. */
  position?: 'center' | 'bottom left' | 'bottom center';
  /** Fade in when the image came from the network; a cached image shows at once. False: show it as it decodes. */
  fade: boolean;
  /** A hint for the loader's queue. Default 'normal'. */
  priority?: 'low' | 'normal' | 'high';
  /** A new `uri` replaces the old image only once it has loaded: over 300 ms when `fade`, else at once (a cut). */
  crossfade?: boolean;
  onLoad?(): void;
  onError?(): void;
}
export type PictureComponent = (props: PictureProps) => ReactNode;

/** How this device draws the app's chrome (the tab bar, headers, sheets, dialogs, switches). Data, not a platform name:
 *  the app picks metrics from it and never branches on an OS. */
export interface Look {
  /** Shapes and controls of the system's own apps: 'apple' (iPhone, iPad), 'material' (Material 3: Android phones and
   *  tablets), 'plain' (TVs and the web: the app's own). */
  readonly idiom: 'apple' | 'material' | 'plain';
  /** Floating chrome is the system's glass (iOS 26 Liquid Glass) or the app's solid colours. */
  readonly material: 'glass' | 'solid';
  /** A pushed page follows a swipe from the left edge back to the page below (iOS). */
  readonly edgeSwipe: boolean;
  /** The system draws the sections' tab bar (`Tabs`: iPhone on iOS 26.1+, where it sets Search apart): the app draws
   *  no menu of its own. */
  readonly systemTabs: boolean;
  /** A focused card or poster: 'ring' around its art (the default), or 'shadow': it grows with one soft shadow and no
   *  ring, as the system's own cards (tvOS). Buttons keep their focus either way. */
  readonly cardFocus?: 'ring' | 'shadow';
  /** The smallest text the system allows, in the app's units, per text role (tvOS: 23, 23 and 26). Absent: no floor. */
  readonly minText?: { readonly label: number; readonly caption: number; readonly body: number };
}

export interface Tab {
  id: string;
  /** Its short name under the icon; what assistive technology reads is `label`. */
  title: string;
  label: string;
  /** SF Symbol name (the system's bar on iOS). */
  symbol: string;
  /** The system's search tab: set apart at the bar's end (iOS 26.1+). */
  search?: boolean;
  /** Something goes on there: a dot on its icon. */
  dot?: boolean;
  testID: string;
}

export interface TabsProps {
  tabs: readonly Tab[];
  /** The tab shown. */
  selected: string;
  /** The user picked a tab (the one shown too: a page deep in it goes back to its root). */
  onSelect(id: string): void;
  /** The content of a tab. Each tab gets the device's own safe area (its bottom includes the system's bar). */
  render(id: string): ReactNode;
  /** No bar (the full-screen player, forms). */
  hidden: boolean;
  /** The app theme's appearance, so the bar matches it rather than the system's. */
  scheme: 'dark' | 'light';
  /** The selected tab's colour, from the app theme (the system's blue otherwise). */
  tint: string;
}
/** Where `look.systemTabs`: the system's tab bar (iOS: UITabBarController in Liquid Glass, content scrolling
 *  under it). The tabs already opened stay mounted but hidden (React Activity: no effects, so no focus, key or video
 *  box), so each keeps its pages. Everywhere else: only the selected tab's content, and the app draws its own menu.
 *  The backgrounds are transparent: the video under the app shows through. */
export type TabsComponent = (props: TabsProps) => ReactNode;

export interface SurfaceProps {
  /** The app's colour for this surface: drawn as is where the material is 'solid'. */
  fill: string;
  /** Over glass: a tint that keeps text legible on busy art. Ignored when solid. */
  tint?: string;
  /** Glass that reacts to touch (iOS 26 interactive glass): buttons. */
  interactive?: boolean;
  /** The app theme's appearance, so the glass matches it rather than the system's. */
  scheme: 'dark' | 'light';
  /** Size, position and corner radius (`borderRadius*`; the glass follows it). */
  style?: unknown;
  children?: ReactNode;
  testID?: string;
  pointerEvents?: 'auto' | 'none' | 'box-none';
}
export type SurfaceComponent = (props: SurfaceProps) => ReactNode;

/** The app's theme, as the system draws around it. */
export interface Appearance {
  /** Dark page: light status-bar icons, the native dark scheme. */
  dark: boolean;
  /** The page colour: the window behind the app, the browser's theme colour. */
  background: string;
  /** The app follows the device's appearance (Settings › Appearance › Auto): the native scheme is not forced. */
  auto?: boolean;
}

/** The device's light or dark appearance. */
export interface SystemScheme {
  dark(): boolean;
  /** Called when the device's appearance changes; returns the unsubscribe. */
  onChange(handler: () => void): () => void;
}

/** What `useTo` eases to and `useFrom` starts from. Only opacity and transform ever animate. */
export interface MotionValues {
  opacity?: number;
  x?: number;
  y?: number;
  scale?: number;
  /** Vertical scale alone (the mark's eyes opening), × `scale`. */
  scaleY?: number;
  /** Degrees, clockwise. Its origin is the view's `transformOrigin`, a static style. */
  rotate?: number;
}

/** The named curves (docs/motion.md › Curves): 'enter' what arrives, 'exit' what leaves (a sheet sliding off), 'move'
 *  state changes, 'stamp' lands with an overshoot, 'wipeIn' / 'wipeOut' the wipe's halves, 'lap' each lap of the
 *  Drawing arc, 'linear' the lids' fade. Each kit maps them to its own (CSS `cubic-bezier` strings, `Easing.bezier`). */
export type Curve = 'enter' | 'exit' | 'move' | 'stamp' | 'wipeIn' | 'wipeOut' | 'lap' | 'linear';

/** The sweep's styles (`AnimationKit.useSweep`): the ensō revealed clockwise from its brush start through two
 *  half-disc clips (the caller's half-boxes with `overflow: hidden`), each holding a rotor turned 0 → 180°, which holds
 *  the drawing counter-rotated so it stays still. Half 1 shows the first 180°, half 2 the rest. */
export interface Sweep {
  /** False when the ensō shows whole without the clips (held at 360° once there, or `clips` false): the caller draws
   *  the plain layer instead. */
  readonly clipped: boolean;
  readonly rotor1: unknown;
  readonly inner1: unknown;
  readonly rotor2: unknown;
  readonly inner2: unknown;
}

export interface PanOptions {
  /** 'x': the iOS edge swipe (the page follows the finger to the right); 'y': a sheet dragged down. */
  axis: 'x' | 'y';
  /** Size of the moving view on that axis (page width, sheet height). */
  size: number;
  /** x only: a drag counts only when it starts left of this screen x (the iOS edge). The handlers then go on a view
   *  that holds the page: an edge drag is claimed before the views under the finger, which keep every tap and scroll. */
  edge?: number;
  /** On release: true slides out and then calls `done`; false settles back. d in px, v in px/ms. */
  decide(d: number, v: number, size: number): boolean;
  /** The finger took the drag (show the page below now). */
  onStart?(): void;
  /** It settled back (hide the page below again). */
  onCancel?(): void;
  done(): void;
}

export interface Pan {
  /** Spread on the handle: the view holding the page (with `edge`), or the sheet's grabber + title row. DOM and
   *  memory: {}. */
  readonly handlers: object;
  /** On the moving view (an `animatable` View): translate on the axis. Undefined when inert. */
  readonly style: unknown;
  /** x only: on the page below, parallax -0.3·size → 0; `shade`: a black overlay 0.25 → 0. Undefined when inert. */
  readonly below: unknown;
  readonly shade: unknown;
  /** True while sliding or settling after the finger left (not while it drags): the caller sets pointerEvents 'none'. */
  readonly busy: boolean;
  /** Slides out with no finger (the Back button on edge-swipe devices), then `done`. Inert or off: `done` at once. */
  slide(): void;
}

/**
 * The one animation kit (docs/motion.md). Only opacity and transform (translate, scale, scaleY, rotate) animate; every
 * transition is 320 ms or less (the mark's stamp; a held press's sink lasts its hold, 500 ms at most), loops aside;
 * nothing waits for an animation (enter-only: closing, popping and unmounting are instant). Curves come by name.
 * Loops (`useSpin`, `usePulse`) stop while the app is hidden and under reduced motion.
 */
export interface AnimationKit {
  /** False on slow devices (lowEnd) or when the user turned animations off. */
  readonly on: boolean;
  /** The system asks for reduced motion: movement snaps, opacity still fades, no pulse. */
  readonly reduced: boolean;
  /** The user's switch (Settings › Appearance › Animations). lowEnd stays off whatever it says. */
  setOff(off: boolean): void;
  /** The component, able to take the styles below (native: Animated.createAnimatedComponent; DOM: itself). */
  animatable<P extends object>(c: ComponentType<P>): ComponentType<P>;
  /** Whether a view with `overflow: hidden` clips its rotated children (the sweep needs it): false on Vega until seen
   *  on a device; the sweep then shows the whole ensō. */
  readonly clips: boolean;
  /** Hook: a style that eases to `to` whenever a value changes (≤ 320 ms; a held press's sink ≤ 500 ms), on `curve`
   *  ('move' by default). Off: the values at once. Reduced motion: only opacity moves. */
  useTo(to: MotionValues, ms: number, curve?: Curve): unknown;
  /** Hook: a style that plays once at mount from `from` to rest (opacity 1, no offset, scale 1, no turn), on `curve`
   *  ('enter' by default). Key the element to play it again; a hidden page shown again does not replay it. Undefined
   *  `from` or off: no style. Reduced motion: only opacity, ≤ 200 ms. */
  useFrom(from: MotionValues | undefined, ms: number, delay?: number, curve?: Curve): unknown;
  /** Hook: the skeleton wash for one container (1400 ms a period; every container in phase). Off or reduced: no style. */
  usePulse(): unknown;
  /** Hook: a turn of 360° every `lapMs` on the 'lap' curve, while `active`; one shared loop per lap length, so any
   *  number of views count as one. Off, reduced or inactive: undefined (the caller shows its still pose). */
  useSpin(active: boolean, lapMs: number): unknown;
  /** Hook: the ensō's two clips held at `deg` (0–360) clockwise from the brush start (docs/motion.md › Wipe). `from`,
   *  read at mount: the angle it turns from then (the wipe: 0 to 360); later a larger `deg` turns from the angle it
   *  was at, a smaller one snaps. A turn of the whole ring (0 → 360) is the wipe: half 1 270 ms 'wipeIn', half 2 300 ms
   *  'wipeOut'; any other is a third drawn: 240 ms on 'wipeOut', split between the halves by angle (`sweepLegs`).
   *  Off or reduced: held at `deg` at once, as still frames. At 360 once there: not clipped (the plain layer). */
  useSweep(deg: number, from?: number): Sweep;
  /** Hook: a view the finger drags on one axis (native touch only; inert on DOM and in Node). */
  usePan(o: PanOptions): Pan;
}

/** The player's touch gestures (`Platform.useGestures`). Sides are the halves of `width`. */
export interface GestureOptions {
  /** The view's size in px (the screen). */
  width: number;
  height: number;
  /** One tap, once no second one followed (300 ms later). */
  onTap(): void;
  /** A second tap within 300 ms, and each quick tap after it. x: where, 0–1 across the width. */
  onDoubleTap(x: number): void;
  /** The finger rested 500 ms without moving. True takes it: `onHoldEnd` when it lifts. */
  onHold(): boolean;
  /** A held finger moved: its distance from where it started, as a fraction of the height; up is positive. */
  onHoldSlide(d: number): void;
  onHoldEnd(): void;
  /** A vertical drag began on that side. True takes it: `onSlide` as it moves, `onSlideEnd` when it lifts. */
  onSlideStart(side: 'left' | 'right'): boolean;
  /** Distance from where it started, as a fraction of the height; up is positive. */
  onSlide(d: number): void;
  onSlideEnd(): void;
  /** A horizontal drag began. True takes it: `onScrub` as it moves, `onScrubEnd` when it lifts (false: the system took
   *  the touch, nothing to commit). */
  onScrubStart(): boolean;
  /** Distance from where it started, as a fraction of the width; right is positive. */
  onScrub(d: number): void;
  onScrubEnd(commit: boolean): void;
}

/** A sideways drag over a list that scrolls up and down (the Guide's time, `Platform.useDragX`). The direction is decided
 *  once per touch, after the slop: up or down leaves the touch to the list, sideways takes it. */
export interface DragXOptions {
  /** A finger touched the view (whatever it does next). */
  onDown?(): void;
  /** The finger took the drag sideways (the caller stops its list's vertical scroll and any glide). */
  onStart(): void;
  /** px from where the touch started; positive to the right. */
  onMove(dx: number): void;
  /** Lifted, or the system took the touch: the finger's speed in px/ms (positive to the right). */
  onEnd(vx: number): void;
}

export interface DragX {
  /** Spread on a view that holds the list. */
  readonly handlers: object;
  /** On the list's scroll view: DOM keeps the browser to vertical pans (touch-action), native none. */
  readonly scrollStyle: object | undefined;
  /** Native: the list's scrollEnabled (false while the finger drags sideways). DOM: undefined (the browser keeps the
   *  direction it started with). */
  readonly scrollEnabled: boolean | undefined;
}

/** A page pulled down from its top (a phone's way to Search, `Platform.usePullDown`), with the device's own overscroll:
 *  iOS's rubber band (its distance read from the scroll offset), Android's stretch (which reports no distance: a pull
 *  that began at the top, went down and was held `PULL_MS` counts), a browser's touches. */
export interface PullDownOptions {
  /** False: nothing pulls (a page pushed over a section's root, a wide screen). */
  enabled: boolean;
  /** The page's own scroll handler: the pull wraps it. */
  onScroll?(e: { nativeEvent: { contentOffset: { y: number } } }): void;
  /** The pull went past the threshold (true) or back under it (false), the finger still down. Not on Android. */
  onArm?(armed: boolean): void;
  /** Let go past the threshold. */
  onPull(): void;
}

/** A row dragged up and down to a new place in a short list (`Platform.useDragY`). */
export interface DragYOptions {
  /** The finger may drag now: always on a row's grip, on a row only after a long press lifted it. */
  armed(): boolean;
  onStart(): void;
  /** `dy`: px from where the drag started; `y`: the finger on the screen. */
  onMove(dy: number, y: number): void;
  onEnd(): void;
}

export interface DragY {
  /** Spread on the view the finger drags (a grip, or a whole row). */
  readonly handlers: object;
  /** On a grip: the browser leaves its touches to the drag (touch-action); native none. */
  readonly gripStyle: object | undefined;
}

/** The screen's brightness, for the player's slide (phones and tablets). */
export interface Brightness {
  /** 0–1, now. */
  get(): Promise<number>;
  /** 0–1. Android: this app's window only; iOS: the screen, until restore or the device locks. */
  set(level: number): void;
  /** Back to the system's level (Android), or the one before the first set (iOS). */
  restore(): void;
}

/** The app's window: the desktop shell's own, or the page's full screen in a browser. */
export interface AppWindow {
  readonly full: boolean;
  /** A browser allows it only from a press or a key. */
  setFull(on: boolean): void;
  onFull(handler: (full: boolean) => void): () => void;
}

export type Key =
  | 'up'
  | 'down'
  | 'left'
  | 'right'
  | 'ok'
  | 'back'
  | 'play'
  | 'pause'
  | 'playpause'
  | 'stop'
  | 'ff'
  | 'rw'
  | 'next'
  | 'prev'
  | 'chup'
  | 'chdown'
  | 'info'
  | 'menu'
  | 'guide'
  /** A keyboard's F: the window's full screen (`window`). */
  | 'full'
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9';

export interface KeyEvent {
  key: Key;
  type: 'down' | 'up';
  /** True for repeats while the key is held. */
  repeat: boolean;
}

/** Values are JSON or a Uint8Array (compact indexes). */
export interface Kv {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  del(key: string): Promise<void>;
}

/** Strings only, no listing (the Keychain and Keystore cannot list). Values may be larger than 2 KB. */
export interface SecretStore {
  get(key: string): Promise<string | undefined>;
  set(key: string, value: string): Promise<void>;
  del(key: string): Promise<void>;
}

/** Why listening gave no phrase: the microphone or speech service is not allowed, nothing was heard, or the service
 *  failed (offline, busy). */
export type SpeechError = 'denied' | 'no-speech' | 'failed';

export interface SpeechSession {
  /** Stops listening: the words heard so far are the phrase. */
  stop(): void;
  /** Stops at once: `done` is never called. */
  cancel(): void;
}

/** Speech to text, one phrase at a time (the system's recognizer, which may send the audio to its own service). */
export interface Speech {
  /** Listens for one phrase in `lang` (BCP 47, with a region: 'it-IT'), asking for the microphone the first time.
   *  `heard` gets the words so far while they are spoken; `done` comes once, last and never synchronously: the phrase,
   *  or why there is none. A new `listen` cancels the one before. Nothing is recorded or kept. */
  listen(
    lang: string,
    heard: (text: string) => void,
    done: (r: { text: string } | { error: SpeechError }) => void,
  ): SpeechSession;
}

/** A TV form typed on a phone: the page shows `fields`, empty (no value leaves the TV), in the app's words. */
export interface PhoneForm {
  title: string;
  fields: readonly { id: string; label: string; secret?: boolean; url?: boolean }[];
  /** The page's wording: its button, and what it says once the TV has the values or not. */
  texts: { send: string; sent: string; failed: string };
}

/** The phone side of a form, open: its address (the app shows it as a QR code). */
export interface PhoneSession {
  url: string;
  /** Stops the page's server. Idempotent. */
  close(): void;
}

/**
 * A form filled from a phone on the same network. A server of the device (on VIDAA: the computer serving the app on the
 * owner's network) answers at a random one-time path, only while the session is open; it serves the page and takes one
 * answer, then stops. The values are never logged.
 */
export interface PhoneInput {
  /** Starts the page (closing any other); undefined when the device has no local network address or no free port.
   *  `onValues` gets the fields the phone filled, by id, once: empty when the answer filled none. */
  open(
    form: PhoneForm,
    onValues: (values: Readonly<Record<string, string>>) => void,
  ): Promise<PhoneSession | undefined>;
}

/** One card of the system launcher's own Continue watching row. Catalog data only: never a stream, a source or a
 *  credential (the launcher loads the art itself). */
export interface LauncherItem {
  /** The title's catalog id: one card per title, given back to `onOpen`. */
  id: string;
  kind: 'movie' | 'episode';
  /** In progress, or the episode after a finished one (from its start). */
  next: boolean;
  /** The film, or the series of an episode. */
  title: string;
  description?: string;
  season?: number;
  episode?: number;
  /** Catalog art: the 16:9 backdrop is preferred, else the 2:3 poster. */
  backdrop?: string;
  poster?: string;
  /** Seconds. */
  position?: number;
  duration?: number;
  /** When the user last watched it, epoch ms. */
  at: number;
}

/** The system launcher's Continue watching row (Android TV's Watch Next). */
export interface Launcher {
  /** The row shows these cards of the app's, in this order, and no other: each publish replaces the last. Rejects when
   *  the launcher took none of it. */
  publish(items: readonly LauncherItem[]): Promise<void>;
  /** The user opened a card from the launcher (the one that started the app too): its `id`. Returns an unsubscribe. */
  onOpen(handler: (id: string) => void): () => void;
}

/** A haptic tap: 'impact' as a held press opens options or lifts a row (iOS's context menu, Android's long press);
 *  'select' for a switch toggled, a segmented choice, a dropped row. */
export type Haptic = 'impact' | 'select';

export interface Platform {
  /** Where the system's launcher has a Continue watching row of its own (Android TV builds). */
  readonly launcher?: Launcher;
  /** An add-on site's Install button opened the app with its stremio:// link (the one that started the app too).
   *  Where the system hands such links to an app: the Android, Apple and desktop builds. Returns an unsubscribe. */
  onAddonLink?(handler: (url: string) => void): () => void;
  /** Typing a form on a phone: Android TV builds on a TV, and VIDAA (where typing with a remote is slow). */
  readonly phoneInput?: PhoneInput;
  /** For display and diagnostics only. Never branch on it. */
  readonly name: string;
  /** TV-style device: remote control, 10-foot UI, no touch. */
  readonly isTV: boolean;
  /** Slow device: smaller images, no animations, key throttling. */
  readonly lowEnd: boolean;
  /** How this device draws chrome: data, never an OS name. */
  readonly look: Look;
  /** BCP 47 of the device, e.g. 'it-IT'. */
  readonly locale: string;
  /** Browser rules apply: mixed content, no User-Agent/Cookie/Referer headers, and CORS unless `cors` says otherwise. */
  readonly webSecurity: boolean;
  /** Another server's answer reaches the app only when the server allows it (CORS): the web and VIDAA, pages
   *  of a site. False where the requests are the app's own: native, the desktop, Samsung and LG. */
  readonly cors: boolean;
  /** Extra props for a virtual list's scroll view (LegendList): on a native ScrollView a tap on a row with the keyboard
   *  open presses it instead of only closing the keyboard, and a drag closes the keyboard (the rows under it come into
   *  reach). Empty where the list is DOM (a tap always presses). */
  readonly listScroll: { readonly keyboardShouldPersistTaps?: 'handled'; readonly keyboardDismissMode?: 'on-drag' };
  /** The system keyboard is a window of its own (Vega, VIDAA): the app makes no room for it, and every key the app gets
   *  is the remote's (the keyboard fills the field without keys): once it closes, the field is the remote's again. */
  readonly keyboardOverlay?: boolean;
  /** A text field cannot wrap what is typed in it (tvOS, whose multiline field is not editable; Vega, whose full-screen
   *  keyboard shows the whole text): a long link scrolls sideways in one line there. */
  readonly fieldsOneLine?: boolean;
  /** Bound and abortable, with a streaming body (`response.body.getReader()`). */
  readonly fetch: typeof fetch;
  readonly kv: Kv;
  readonly secrets: SecretStore;
  /**
   * Newest handler first, before the focus system. true consumes the key; 'focus' gives it to the focus system at once
   * (no older handler sees it: an overlay holds the remote). `layer`: an overlay's handler; layer handlers always run
   * before the others, whenever either was added. Returns an unsubscribe.
   */
  onKey(handler: (e: KeyEvent) => boolean | 'focus' | void, opts?: { readonly layer?: boolean }): () => void;
  /** Every key event, held repeats included, whoever takes it; a watcher cannot consume one. Returns an unsubscribe. */
  watchKeys(watcher: (e: KeyEvent) => void): () => void;
  /** Whether the app is shown now. */
  readonly visible: boolean;
  /** false when the app is hidden or backgrounded, true when shown again. */
  onVisibility(handler: (visible: boolean) => void): () => void;
  /** true when the device comes back online (or its connection becomes or stops being mobile data), false when it goes
   *  offline. */
  onNetwork(handler: (online: boolean) => void): () => void;
  readonly online: boolean;
  /** Phones and tablets: whether the connection is mobile data now. Absent elsewhere. */
  readonly mobileData?: () => boolean;
  keepAwake(on: boolean): void;
  /** Full-screen video: hides system bars and allows landscape on phones, a touch screen's browser fills the screen;
   *  no-op on TVs and where the app is a window (`window`). */
  immersive(on: boolean): void;
  /** Where the app is a window the user sizes (the desktop app, a page with a mouse): full screen is the user's choice,
   *  the player never takes it by itself. Absent elsewhere. */
  readonly window?: AppWindow;
  /** On the root screen an unconsumed Back leaves the app the platform's way (no-op where apps cannot quit). */
  setBackLeaves(on: boolean): void;
  /** What Back on the root screen does, as each ecosystem asks (docs/platforms.md): 'ask', a dialog where only Exit
   *  leaves (Samsung, LG to webOS 22 and Hisense store rules); 'leave', at once (Google forbids an exit prompt; LG wants
   *  Home from webOS 23; Fire TV and Apple TV leave through the system); 'stay', nothing (a web page or the desktop
   *  window). */
  readonly rootBack: 'ask' | 'leave' | 'stay';
  /** TVs on the web engine with a pointer (LG's Magic Remote, a mouse on a Samsung, VIDAA's browser): `true` on every
   *  move (not a scroll under a still pointer) and when it shows, `false` when it hides (webOS `cursorStateChange`).
   *  Repeats are the caller's to ignore. Absent elsewhere. Returns an unsubscribe. */
  watchPointer?(h: (visible: boolean) => void): () => void;
  /** Browsers and the desktop with a mouse (`(hover: hover) and (pointer: fine)`): what the pointer is over shows a
   *  wash. Absent elsewhere. */
  readonly mouse?: boolean;
  /** Browsers and the desktop: a press of the mouse, a finger or a pen. The keyboard's focus ring goes until the next
   *  key, as the browsers' own `:focus-visible` does. Absent elsewhere. Returns an unsubscribe. */
  watchPointerPress?(h: () => void): () => void;
  /** Leaves the app now (the exit dialog's Exit); absent where an app cannot quit itself. */
  exit?(): void;
  /** Loads images into this device's image cache, so a Picture of the same URL shows at once. Fire and forget,
   *  deduped, never throws; a URL that failed lately (`imageFailed`) is skipped. Catalog art and channel logos only:
   *  never a stream. The app calls it only while the keys rest (a held key must start no request). */
  prefetchImages(urls: readonly string[]): void;
  /** An image already loaded or prefetched in this session (the device's memory has it): it may show while a key is
   *  held, as it starts no request. */
  imageCached(uri: string): boolean;
  /** A prefetch or a Picture of it failed lately (a logo that 404s): not asked again for 10 minutes. */
  imageFailed(uri: string): boolean;
  /** A Picture of it failed: `imageFailed` says so for 10 minutes, so no prefetch asks for it again. */
  noteImageFailed(uri: string): void;
  /** System bars, the native colour scheme (keyboards, alerts, glass) and the window background follow the app's
   *  theme. Re-applied after immersive(false). */
  setAppearance(a: Appearance): void;
  /** The language of the texts shown (BCP 47), where the page says it (browsers and TVs): it picks the glyphs of Chinese,
   *  Japanese and Korean, the hyphenation and a screen reader's voice. */
  setLanguage?(tag: string): void;
  /** The device's appearance, where it reports one (phones, tablets, browsers, desktops; not TVs, which are dark). */
  readonly systemScheme?: SystemScheme;
  /** Speech to text; absent where the device has none (TVs' web builds, a browser without the Web Speech API or on
   *  http://): the app shows no microphone. */
  readonly speech?: Speech;
  /** Touch builds (phones, tablets, browsers on a touch screen): a hook giving the handlers of the player's gestures. Undefined in TV
   *  builds (Tizen, webOS, EXPO_TV=1), which carry no gesture code. Static: call it on every render where it exists. */
  readonly useGestures?: (o: GestureOptions) => object;
  /** Touch builds: a hook giving a sideways drag over a vertical list (the Guide's time). Undefined where useGestures
   *  is. Static: call it on every render where it exists. */
  readonly useDragX?: (o: DragXOptions) => DragX;
  /** Touch builds: a hook giving a row dragged to a new place (reordering). Undefined where useGestures is. Static. */
  readonly useDragY?: (o: DragYOptions) => DragY;
  /** Touch builds: a hook giving the handlers that turn a page pulled down from its top into `onPull`; spread on the page's
   *  vertical scroll view in place of its onScroll. Undefined where useGestures is. Static. */
  readonly usePullDown?: (o: PullDownOptions) => object;
  /** Phones and tablets (native): the system's haptics (iOS's feedback generators, Android's view feedback), off where
   *  the user turned them off in the system. Undefined on the DOM and in TV builds. */
  readonly haptic?: (kind: Haptic) => void;
  /** Puts a text on the clipboard; rejects where the system refuses. Phones, tablets, browsers and the desktop: a TV has
   *  nowhere to paste it. */
  readonly copy?: (text: string) => Promise<void>;
  /** The device's photos (phones, tablets, Android TV, browsers, desktop): the one the user picks, cut to its centre
   *  square and made at most `side` px (`squareCrop`), as a JPEG data URL; undefined when the user cancels. Rejects
   *  where the system has no picker (an Android TV without one). Undefined in builds that have none (Apple TV, Tizen,
   *  webOS, VIDAA, Vega). */
  readonly pickPhoto?: (side: number) => Promise<string | undefined>;
  /** Phones and tablets (native): the screen's brightness. Undefined on the DOM and in TV builds. */
  readonly brightness?: Brightness;
  /** The first screen is ready: the launch screen goes (native: at once, under the app's copy of it, `splashCopy`; DOM:
   *  #splash's mark lights up, is stamped and wakes, then it fades; animations off, a cut to Awake, then the fade).
   *  Idempotent. */
  ready(): void;
  /** The system's launch screen cannot animate (native): the app draws a copy of it (the Still lockup on Night) over
   *  the first screen, calls `ready()` under it, then the copy wakes and fades. */
  readonly splashCopy?: boolean;
}

/** `lru(max, options)`: a map bounded by count or weight, least recently used out first. */
export interface Lru<K, V> {
  /** The value, now the most recently used; undefined when absent or expired. */
  get(key: K): V | undefined;
  set(key: K, value: V): void;
  delete(key: K): void;
  clear(): void;
  readonly size: number;
}
export interface LruOptions<K, V> {
  /** Ms an entry lives after its write. */
  ttl?: number;
  /** An entry's weight against `max` (1 by default). */
  weigh?(value: V): number;
  /** Told of every entry that leaves (evicted, expired or deleted), not of one a write replaces. */
  drop?(key: K, value: V): void;
}
