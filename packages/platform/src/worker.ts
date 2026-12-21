// What a sync worker on web and TV needs of the platform, with no DOM: fetch and the page's own storage (the same
// IndexedDB). A worker build resolves `@monktv/platform` here (apps/web), so no window, React or player comes along.
import { browserStorage } from './dom/storage';
import type { Platform } from './types';

export const platform = {
  name: 'worker',
  webSecurity: true,
  cors: typeof __MONKTV_CORS__ === 'undefined' || __MONKTV_CORS__,
  fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
  ...browserStorage(),
} satisfies Pick<Platform, 'name' | 'webSecurity' | 'cors' | 'fetch' | 'kv' | 'secrets'>;

export { lru } from './lru';
