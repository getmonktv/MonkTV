# @monktv/app

The whole app as one React component: screens, navigation, focus, state, settings and the Play walk, drawn with React
Native primitives (react-native-web on the DOM). A shell (apps/web, apps/native, apps/vega) configures it and mounts
it. It never knows which device it runs on: what differs comes from `@monktv/platform`, `@monktv/player`,
`@monktv/sources` and `@monktv/catalog`, imported by their root or `/types` only, never their files, engines, Expo
modules or `react-dom` (oxlint enforces it). It never reads `process.env` or `import.meta.env`, and only `src/play/`
opens a stream.

Layout and mechanisms: [docs/architecture.md](../../docs/architecture.md#app); how every screen looks and behaves:
[docs/design.md](../../docs/design.md).

## API

From `@monktv/app`:

- `App`: the app, as a component with no props
- `configure(config)`: what the shell knows at build time; call it before the first render
- `AppConfig`: `version`, `tmdbKey`, `trakt`, `simklClientId`, `appLink` (browsers), `fontFamily`, `fontsReady`

A key left out turns its feature off: no TMDB key means Cinemeta, no Trakt or SIMKL keys means no Accounts.

## Usage

```tsx
// Before the first render: what the shell knows at build time. Absent keys turn their features off.
export function setUp(tmdbKey: string): void {
  configure({
    version: '0.1.0',
    tmdbKey, // '' or undefined: Cinemeta. Never logged.
    // trakt: { clientId, clientSecret }, simklClientId: Settings › Accounts only with them
  });
}

// A DOM shell (apps/web) renders it into the page.
export const mountDom = (root: HTMLElement): void => createRoot(root).render(<App />);

// A React Native shell (apps/native, apps/vega) registers it.
export const mountNative = (): string => AppRegistry.registerComponent('MonkTV', () => App);
```

With its imports: [examples/usage.tsx](examples/usage.tsx). The real shells:
[apps/web/src/main.tsx](../../apps/web/src/main.tsx), [apps/native/index.ts](../../apps/native/index.ts),
[apps/vega/main.ts](../../apps/vega/main.ts).

## Platforms

One source for every build: the shell's bundler picks the packages' entries by export condition
([@monktv/platform](../platform/README.md#platforms)), and `react-native` is react-native-web in Vite builds.

## Tests

```sh
pnpm vitest run packages/app   # logic: state, navigation, keys, themes, strings (Node, memory platform)
pnpm e2e                       # the app like a user, in the web build, against the mocks
```

`pnpm e2e` and its variants are described in [docs/architecture.md](../../docs/architecture.md#tooling-and-tests).
Screens are checked by looking at screenshots, not by tests.
