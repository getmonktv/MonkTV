# @monktv/platform

Everything that differs by device, behind one `Platform` contract: remote keys, lifecycle and network, storage (`kv`
and `secrets`), `fetch`, locale, the device's `look` and chrome, images, the animation kit, haptics, brightness, speech,
the photo picker, the launcher row and typing on a phone. Each build carries only its own implementation, picked by
export conditions. The app never knows which one it runs: it reads data (`isTV`, `lowEnd`, `look`, an optional feature
present or not), never a platform name (`name` is for diagnostics only).

The contract is [src/types.ts](src/types.ts); each ecosystem's conventions are in
[docs/platforms.md](../../docs/platforms.md); selection and traps in
[docs/architecture.md](../../docs/architecture.md#platform-selection).

## API

From `@monktv/platform`:

- `platform`: the device: `isTV`, `lowEnd`, `look`, `locale`, `webSecurity`, `cors`, `fetch`, `kv`, `secrets`, `onKey`
  (newest first; `onKey(h, { layer: true })`: an overlay's, before every other handler), `watchKeys`, visibility and
  network, `keepAwake`, `immersive`, `rootBack`, images, `setAppearance`, `setLanguage`, `ready`, and the optional features below
- `platform.look`: how the device draws: `idiom`, `material`, `edgeSwipe`, `systemTabs`, and where the system asks
  for them (tvOS) `cardFocus` (a focused card's shadow instead of the ring) and `minText` (the smallest text per role)
- `Root`: wraps the app: safe area, key delivery, focus engine
- `Picture`: a remote image of a fixed size, cached by the device
- `Gradient`: a linear or radial gradient
- `Surface`: the material floating chrome is drawn on (glass where the device has it)
- `Tabs`: the sections, in the system's own tab bar where there is one (iPhone)
- `animation`: the one animation kit: `useTo`, `useFrom` (named curves: `Curve`), `usePulse`, `useSpin`, `useSweep`,
  `usePan`, `clips`; off on `lowEnd` (Vega's motion counts as `lowEnd` until measured)
- `lru`: the one bounded in-memory cache

Optional features are `undefined` where a build has none, so the app shows no control for them: `speech`,
`pickPhoto`, `window` (where the app is a window the user sizes: its full screen, the user's choice), `haptic`, `copy`, `brightness`, `useGestures`, `useDragX`, `useDragY`, `usePullDown`, `launcher`, `onAddonLink`, `phoneInput`,
`systemScheme`, `watchPointer`, `watchPointerPress`, `exit`; so are the flags `keyboardOverlay`, `fieldsOneLine`,
`mouse` and `splashCopy`. Its types too: `Platform`, `Key`, `KeyEvent`, `Kv`, `SecretStore`, `Look`,
`AnimationKit`, `Lru`, the components' props and each feature's options. `@monktv/platform/types` has the same types
and no implementation, for code that must not pull one in (other packages' contracts, tests).

`@monktv/platform/worker` is the part a web worker can have: `platform` with `name`, `webSecurity`, `cors`, `fetch`, `kv` and
`secrets` (the page's own IndexedDB, so both read what the other wrote), and `lru`. No window, React or player. The
web and TV builds resolve `@monktv/platform` to it inside the sources' sync worker.

## Usage

```ts
// Typed by the contract, so optional features read as optional whatever the build.
export const platform: Platform = current;

// Storage: kv for data (JSON or a Uint8Array), secrets for credentials (the Keychain, the Keystore…).
export async function remember(): Promise<number> {
  const opened = ((await platform.kv.get<number>('app:opened')) ?? 0) + 1;
  await platform.kv.set('app:opened', opened);
  await platform.secrets.set('source:example', 'a password');
  return opened;
}

// Keys: newest handler first; true consumes the key. Returns the unsubscribe.
export const offKeys = platform.onKey((e: KeyEvent) => {
  if (e.type !== 'down' || e.key !== 'back') return;
  console.log('Back');
  return true;
});

// What the device is and has: data, never a platform name.
export function describe(): string {
  const touch = platform.useGestures ? 'touch' : 'keys';
  return `${platform.isTV ? 'TV' : 'screen'}, ${touch}, ${platform.lowEnd ? 'slow: no animations' : 'animated'}`;
}

// A feature some builds lack is undefined there: show its control only where it exists.
export async function photo(): Promise<string | undefined> {
  if (!platform.pickPhoto) return undefined; // Apple TV, Tizen, webOS, VIDAA, Vega
  return platform.pickPhoto(256); // a JPEG data URL of the centre square, or undefined when cancelled
}

// The one bounded cache: by count or weight, optional expiry.
export const posters = lru<string, string>(300, { ttl: 30 * 60_000 });
```

With its imports: [examples/usage.ts](examples/usage.ts).

## Platforms

Export conditions in [package.json](package.json), one entry each, every one ending in `satisfies Platform`:

- `tizen` → `src/tizen.ts`: Samsung TVs (apps/web `--mode tizen`)
- `webos` → `src/webos.ts`: LG TVs; adds the DOM methods webOS 3 and 4 lack; `rootBack` is `'leave'` from webOS 23
  (Chromium 94, LG's self-checklist: Back on Home shows the TV's Home; not yet tried on such a set), `'ask'` before
- `vidaa` → `src/vidaa.ts`: Hisense TVs
- `desktop` → `src/desktop.ts`: the page of the Qt desktop app
- `vega` → `src/vega/index.ts`: Fire TV on Vega OS (`.kepler.tsx` files by its Metro)
- `react-native` → `src/native/index.ts`: iPhone, iPad, Android, Android TV, Apple TV (`.ios` / `.android` files by
  Metro; `EXPO_PUBLIC_TV` drops touch code from TV builds)
- `web` → `src/web.ts`: browsers
- `default` → `src/memory.ts`: Node and tests: memory storage, no keys, no images

The DOM entries share `src/dom/`; VIDAA's "Type on your phone" goes through the computer serving the app
(`serve:vidaa`). Android TV's Watch Next and "Type on your phone" are Kotlin modules in
[android/](android) ([expo-module.config.json](expo-module.config.json)).

## Tests

```sh
pnpm vitest run packages/platform
pnpm --filter @monktv/platform typecheck   # tsconfig.json (DOM and Node) and tsconfig.native.json (react-native)
```

Native and TV behaviour is checked on devices, simulators and old Chromium builds.
