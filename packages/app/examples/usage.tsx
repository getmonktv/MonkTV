// The README's examples, typechecked by `pnpm check` (tests/readmes.test.ts keeps them equal to the README).
import { AppRegistry } from 'react-native';
import { createRoot } from 'react-dom/client';
import { App, configure } from '@monktv/app';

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
