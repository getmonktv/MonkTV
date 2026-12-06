// This build's platform (chosen by package export conditions), typed by its contract.
import { animation as currentAnimation, platform as current } from '@monktv/platform';
import type { AnimationKit, Platform } from '@monktv/platform/types';

export const platform: Platform = current;
/** The one animation kit: CSS on the web and TVs, Animated on native, nothing in Node. */
export const animation: AnimationKit = currentAnimation;
export { Root, Gradient, Picture, Surface, Tabs, lru } from '@monktv/platform';
export type { Lru } from '@monktv/platform/types';
