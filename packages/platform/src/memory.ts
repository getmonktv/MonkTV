// Node and tests: nothing is saved, no keys arrive, always visible and online, no images.
import type { ReactNode } from 'react';
import { PLAIN, keyHub, memoryKv, memorySecrets, stillKit } from './common';
import type {
  AnimationKit,
  GradientComponent,
  Platform,
  PictureComponent,
  RootComponent,
  SurfaceComponent,
} from './types';

const keys = keyHub(() => undefined);
const none = (): (() => void) => () => undefined;

export const platform = {
  name: 'memory',
  isTV: false,
  lowEnd: false,
  look: PLAIN,
  locale: 'en-US',
  webSecurity: false,
  cors: false,
  listScroll: {},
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
  rootBack: 'stay',
  prefetchImages: () => undefined,
  imageCached: () => false,
  imageFailed: () => false,
  noteImageFailed: () => undefined,
  setAppearance: () => undefined,
  ready: () => undefined,
} satisfies Platform;

export const Root: RootComponent = (props): ReactNode => props.children;
export const Gradient: GradientComponent = () => null;
export const Picture: PictureComponent = () => null;
export const Surface: SurfaceComponent = (props): ReactNode => props.children;
export const animation: AnimationKit = stillKit;
export { SelectedTab as Tabs } from './common';
export { lru } from './lru';
export type * from './types';
