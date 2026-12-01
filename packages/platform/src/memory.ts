// Node and tests: nothing is saved, no keys arrive, always visible and online.
import type { ReactNode } from 'react';
import { keyHub, memoryKv, memorySecrets } from './common';
import type { Platform } from './types';

const keys = keyHub(() => undefined);
const none = (): (() => void) => () => undefined;

export const platform = {
  name: 'memory',
  isTV: false,
  lowEnd: false,
  locale: 'en-US',
  webSecurity: false,
  fetch: (input: RequestInfo | URL, init?: RequestInit) => fetch(input, init),
  kv: memoryKv(),
  secrets: memorySecrets(),
  onKey: keys.onKey,
  watchKeys: keys.watchKeys,
  onVisibility: none,
  onNetwork: none,
  online: true,
  visible: true,
  keepAwake: () => undefined,
  immersive: () => undefined,
  setBackLeaves: () => undefined,
} satisfies Platform;

export function Root(props: { children: ReactNode }): ReactNode {
  return props.children;
}

export function Gradient(_props: {
  colors: string[];
  direction: 'up' | 'down' | 'left' | 'right';
  style?: unknown;
}): ReactNode {
  return null;
}
