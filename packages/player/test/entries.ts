// Type-only (never run): each platform entry exports the whole PlayerEntry. tsc checks it under the package's
// tsconfig, which compiles every entry.
import type { PlayerEntry } from '../src/types';

type Entry<T extends PlayerEntry> = T;
export type Entries = [
  Entry<typeof import('../src/tizen/index')>,
  Entry<typeof import('../src/web/index')>,
  Entry<typeof import('../src/web/browser')>,
  Entry<typeof import('../src/desktop/index')>,
  Entry<typeof import('../src/vega/index')>,
  Entry<typeof import('../src/native/index')>,
  Entry<typeof import('../src/node')>,
];
